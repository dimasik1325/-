#!/usr/bin/env python3
"""Prepare actual generated-image outputs for later addon integration.
Never draws replacement guns and never marks a missing image as generated.
Original temporary generator output is kept in .cache (not versioned).
"""
from pathlib import Path
import hashlib, json, zipfile
import numpy as np
from PIL import Image, ImageDraw

ROOT=Path(__file__).resolve().parent.parent
SOURCE=ROOT/'.cache/generated_guns'
DEST=ROOT/'art/weapons'
SIZE=(768,512)
def generation_metadata():
    latest={};batches=[]
    for path in sorted((ROOT/'art/generation_batches').glob('*.json')):
        batch=json.loads(path.read_text());batches.append(batch)
        for attempt in batch['attempts']:latest[attempt['id']]={**attempt,'batch':batch['batch']}
    return latest,batches


def prepare(source):
    image=Image.open(source).convert('RGB')
    cleanup_path=ROOT/'art/cleanup'/f'{source.stem}.json'
    if cleanup_path.exists():
        cleanup=json.loads(cleanup_path.read_text())
        if cleanup['source_sha256']==hashlib.sha256(source.read_bytes()).hexdigest():
            draw=ImageDraw.Draw(image)
            for polygon in cleanup.get('white_fill_polygons',[]):draw.polygon([tuple(p) for p in polygon],fill='white')
    rgb=np.asarray(image).copy()
    # Pure-white generated background, including the inside of the trigger guard.
    # Feather only almost-white edge pixels; no generated gun is drawn by this tool.
    minimum=rgb.min(axis=2).astype(float)
    neutral=(rgb.max(axis=2).astype(float)-minimum)<20
    alpha=np.full(minimum.shape,255,dtype=np.uint8)
    alpha[neutral]=np.clip((248-minimum[neutral])*255/13,0,255).astype(np.uint8)
    rgba=Image.fromarray(np.dstack([rgb,alpha]))
    bbox=rgba.getbbox()
    if not bbox:raise ValueError(f'Empty generated image: {source.name}')
    rgba=rgba.crop(bbox)
    rgba.thumbnail((SIZE[0]-48,SIZE[1]-48),Image.Resampling.LANCZOS)
    canvas=Image.new('RGBA',SIZE)
    canvas.alpha_composite(rgba,((SIZE[0]-rgba.width)//2,(SIZE[1]-rgba.height)//2))
    return canvas,image.size

def main():
    catalog=json.loads((ROOT/'data/catalog.json').read_text())
    previous_path=ROOT/'art/manifest.json'
    previous=json.loads(previous_path.read_text()) if previous_path.exists() else {}
    records={a['id']:a for a in previous.get('weapons',[])}
    metadata,batches=generation_metadata()
    review_path=ROOT/'art/reviews.json'
    reviews=json.loads(review_path.read_text()) if review_path.exists() else {}
    DEST.mkdir(parents=True,exist_ok=True)
    for gun in catalog['weapons']:
        id=gun['id'];source=SOURCE/f'{id}.png';dest=DEST/f'{id}.png'
        record=records.get(id,dict(id=id,name=gun['name'],status='pending'))
        if source.is_file():
            image,original_size=prepare(source);image.save(dest,optimize=True)
            record.update(status='ready',path=dest.relative_to(ROOT).as_posix(),source_type='generated_image',original_dimensions=list(original_size),dimensions=list(SIZE),orientation='muzzle_left',processing='white-background removal, transparent padding and Lanczos downscale only')
            provenance=metadata.get(id,{})
            if provenance.get('status')=='generated':
                record['prompt']=provenance['prompt'];record['generation_batch']=provenance['batch']
                if provenance.get('reference_image'):record['reference_image']=provenance['reference_image']
            cleanup_path=ROOT/'art/cleanup'/f'{id}.json'
            if cleanup_path.exists():
                cleanup=json.loads(cleanup_path.read_text())
                if cleanup['source_sha256']==hashlib.sha256(source.read_bytes()).hexdigest():
                    record['cleanup_note']=cleanup['description']
                    record['processing']='documented generated-artifact cleanup; white-background removal, transparent padding and Lanczos downscale'
            record.pop('last_generation_error',None)
        elif record.get('status')!='ready' and metadata.get(id,{}).get('status')=='failed':
            record['last_generation_error']=metadata[id]['error']
        if dest.is_file() and record.get('status') in ('ready','needs_revision'):
            record['sha256']=hashlib.sha256(dest.read_bytes()).hexdigest()
            review=reviews.get(id)
            if review and review['source_sha256']==record['sha256']:
                record['status']=review['status'];record['review_note']=review['reason']
            else:record.pop('review_note',None)
        records[id]=record
    integration_path=ROOT/'art/integration.json'
    integration=json.loads(integration_path.read_text()) if integration_path.exists() else None
    integrated=False
    if integration:
        artifact=ROOT/integration['artifact']
        integrated=(artifact.is_file() and hashlib.sha256(artifact.read_bytes()).hexdigest()==integration['artifact_sha256']
                    and integration['sources']=={id:r.get('sha256') for id,r in records.items()})
    output=dict(target_count=50,ready_count=sum(r['status']=='ready' for r in records.values()),generated_count=sum(r['status'] in ('ready','needs_revision') for r in records.values()),integrated_into_addon=integrated,
        integration=integration if integrated else None,
        note=('All 50 generated illustrations integrated in addon '+'.'.join(map(str,integration['version'])) if integrated else 'Generated-image artwork separate from the addon; not yet integrated.'),
        batches=[dict(batch=b['batch'],requests=len(b['attempts']),generated=sum(a['status']=='generated' for a in b['attempts']),archive=f'art/Guns_and_Hunts_AI_art_batch_{b["batch"]:02d}.zip') for b in batches],
        weapons=[records[g['id']] for g in catalog['weapons']])
    previous_path.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n')
    ready=[r for r in output['weapons'] if r['status']=='ready']
    available=[r for r in output['weapons'] if r['status'] in ('ready','needs_revision')]
    drafts=[r for r in available if r['status']=='needs_revision']
    def write_archive(path,items,manifest):
        with zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED) as z:
            for record in items:
                p=ROOT/record['path'];info=zipfile.ZipInfo('weapons/'+p.name,(2026,12,5,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED
                z.writestr(info,p.read_bytes())
            info=zipfile.ZipInfo('manifest.json',(2026,12,5,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED
            z.writestr(info,json.dumps(manifest,ensure_ascii=False,indent=2))
    # Individual batches are immutable; the cumulative ZIP includes labeled drafts, if any.
    for b in batches:
        dest=ROOT/f'art/Guns_and_Hunts_AI_art_batch_{b["batch"]:02d}.zip'
        if dest.exists():continue
        ids={a['id'] for a in b['attempts'] if a['status']=='generated'}
        items=[r for r in available if r['id'] in ids]
        if len(items)!=len(ids):raise ValueError('Generated batch has a missing PNG')
        write_archive(dest,items,dict(batch=b['batch'],count=len(items),weapons=items))
    write_archive(ROOT/'art/Guns_and_Hunts_AI_art_progress.zip',available,output)
    complete=len(ready)==len(catalog['weapons'])==50
    title='# AI-изображения для всех 50 оружий — набор готов' if complete else '# AI-изображения для всех 50 оружий — работа продолжается'
    lines=[title,'',f'**Готово к использованию {len(ready)} из 50; всего сгенерировано {len(available)}. Осталось подготовить {50-len(ready)}.** Это настоящие результаты генератора изображений, не программно нарисованные пиксельные спрайты из версии 1.2.','',
        'Генерация идёт партиями: инструмент разрешает не более 10 запросов за ответ, включая неудачные. Недостающие картинки не подменяются старыми спрайтами.','',
        (f'**Включены в аддон {".".join(map(str,integration["version"]))}:** все 50 AI-изображений используются для иконок инвентаря. В руке — объёмные силуэты этих же PNG: настоящая толщина, исходный рисунок на боковых гранях, цветные торцы. Это неглубокая экструзия, а не восстановленная со всех сторон 3D-модель. Оружие включено в скелет игрока как дочерняя кость rightItem (−6, 15, 1); прежний bound-bone rig с Y=24 удалён. Игровая проверка новой позы не выполнена. Экранные PNG оружия удалены. [Скачать сборку](../{integration["artifact"]}). Проверка в самом Minecraft ещё не выполнена.' if integrated else '**В аддон пока не включены.** Следующий этап — обновить иконки и кадры перезарядки, сохранив размещение справа внизу, и проверить новую сборку в игре.'),'',
        ('[Скачать полный набор — 50 PNG](../art/Guns_and_Hunts_AI_art_progress.zip)' if complete else '[Скачать все сгенерированные PNG одним архивом (черновики отмечены в манифесте)](../art/Guns_and_Hunts_AI_art_progress.zip)'),'',
        'PNG 768×512 с прозрачным фоном. После генерации выполнены удаление белого фона, обрезка полей и уменьшение размера. У Glock 18 удалён ошибочно нарисованный лишний объект, а у F2000, Galil, AA-12, Scout, MG 42 и M60 — тонкая линия на краю фона. Оружие не перерисовывалось; правки задокументированы в `art/cleanup/`. Направление ствола — влево. Перечень, промпты и контрольные суммы: `art/manifest.json`.','',
        '## Партии','', '| Партия | Успешных изображений | Запросов | Архив |', '|---|---:|---:|---|']
    for b in output['batches']:lines.append(f'| {b["batch"]} | {b["generated"]} | {b["requests"]} | [Скачать](../{b["archive"]}) |')
    lines+=['']
    for record in ready:lines += ['## '+record['name'],f'![{record["name"]}](../{record["path"]})','']
    if drafts:
        lines+=['## Требуют перегенерации — не включать в финальный аддон','']
        for record in drafts:lines += ['### '+record['name'],record['review_note'],f'![Черновик {record["name"]}](../{record["path"]})','']
    pending=[r['name'] for r in output['weapons'] if r['status']!='ready']
    lines += ['## Осталось сгенерировать или исправить','',', '.join(pending) if pending else 'Нет. Все 50 отдельных изображений сгенерированы и подготовлены. Набор графики завершён; статус включения в аддон указан выше.','']
    (ROOT/'docs/AI_ART_PROGRESS.md').write_text('\n'.join(lines))
    print(f'Prepared artwork: {len(ready)}/50 ready; {len(available)} generated; {len(drafts)} need revision; integrated={integrated}.')
if __name__=='__main__':main()
