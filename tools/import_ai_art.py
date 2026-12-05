#!/usr/bin/env python3
"""Prepare actual generated-image outputs for later addon integration.
Never draws replacement guns and never marks a missing image as generated.
Original temporary generator output is kept in .cache (not versioned).
"""
from pathlib import Path
import hashlib, io, json, zipfile
import numpy as np
from PIL import Image

ROOT=Path(__file__).resolve().parent.parent
SOURCE=ROOT/'.cache/generated_guns'
DEST=ROOT/'art/weapons'
SIZE=(768,512)
PROMPTS={
'glock17': 'One Glock 17 pistol, complete single weapon, isolated on a perfectly plain pure white background. Strict flat 2D side-view game inventory illustration, muzzle pointing LEFT, grip downward. Beautiful hand-painted stylized realism, crisp dark outlines, layered charcoal polymer and brushed steel highlights, tasteful wear, readable silhouette. Entire weapon inside frame with generous white margins. No hands, no person, no ground shadow, no text, no labels, no other objects. Landscape composition.',
'usp45':'One USP .45 pistol, angular black slide and textured dark polymer grip, complete gun isolated on pure white. Strict flat 2D side view, muzzle pointing LEFT. High quality hand-painted game inventory art, stylized realism, crisp dark outlines, blue-gray steel highlights, realistic proportions and tasteful wear. Whole weapon inside landscape frame with white padding. No hands, people, text, background shadows, labels, accessories or extra objects.',
'p226':'One P226 pistol, two-tone brushed silver slide and charcoal metal frame with black grip, isolated on pure white. Flat 2D side-view painted video game item, muzzle facing LEFT, grip downward. Stylized realism, clean outlines, beautiful steel highlights, restrained wear and recognizable silhouette. Entire weapon visible with generous margins, landscape. No hands, people, text, ground shadow, labels or extra objects.',
'beretta92':'One Beretta 92 pistol, classic open-top blued steel slide, exposed barrel and black grip panels, isolated on pure white. Flat 2D side-view video game inventory art, muzzle LEFT, grip down. Detailed hand-painted stylized realism with crisp outline, cool metal highlights and restrained wear. Full weapon uncropped with white margins. No person, hands, text, ground shadow, labels or extra objects. Landscape.',
'deagle':'One Desert Eagle heavy pistol, large angular brushed steel slide and black grip, isolated on pure white. Flat 2D side profile game item illustration, muzzle pointing LEFT and grip downward. Hand-painted stylized realism, beautifully shaded silver metal, clean dark outline, restrained scratches, bold readable silhouette. Entire weapon visible with white margins. No hands, person, text, labels, background shadows or other objects. Landscape.',
'cz75':'One CZ 75 pistol, slim classic blued steel frame and slide with warm wooden grip panels, isolated on pure white. Strict flat 2D side-profile game inventory illustration, barrel points LEFT, grip downward. Hand-painted stylized realism, crisp outline, beautiful metal edge highlights and subtle wear, recognizable silhouette. Whole weapon visible with generous margins. No hands, people, text, labels, ground shadows or extra objects. Landscape.',
'five7':'One Five-Seven pistol with distinctive tall rounded black slide and sand-tan polymer grip frame, isolated on pure white. Flat 2D side view painted video game item, muzzle LEFT, grip down. High quality stylized realism, clean dark outlines, subtle surface wear, charcoal and tan shading, readable silhouette. Entire weapon visible with white margins. No hands, people, text, labels, background shadows or other objects. Landscape.',
}

def prepare(source):
    image=Image.open(source).convert('RGB')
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
    DEST.mkdir(parents=True,exist_ok=True)
    for gun in catalog['weapons']:
        id=gun['id'];source=SOURCE/f'{id}.png';dest=DEST/f'{id}.png'
        record=records.get(id,dict(id=id,name=gun['name'],status='pending'))
        if source.is_file():
            image,original_size=prepare(source);image.save(dest,optimize=True)
            record.update(status='ready',path=dest.relative_to(ROOT).as_posix(),source_type='generated_image',original_dimensions=list(original_size),dimensions=list(SIZE),orientation='muzzle_left',processing='white-background removal, transparent padding and Lanczos downscale only')
            if id in PROMPTS:record['prompt']=PROMPTS[id]
        if dest.is_file() and record.get('status')=='ready':record['sha256']=hashlib.sha256(dest.read_bytes()).hexdigest()
        records[id]=record
    output=dict(target_count=50,ready_count=sum(r['status']=='ready' for r in records.values()),integrated_into_addon=False,
        note='Actual generated-image artwork in progress. Stable addon 1.2.0 still uses the earlier programmatic pixel sprites. Do not claim all 50 images are ready.',
        weapons=[records[g['id']] for g in catalog['weapons']])
    previous_path.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n')
    ready=[r for r in output['weapons'] if r['status']=='ready']
    with zipfile.ZipFile(ROOT/'art/Guns_and_Hunts_AI_art_batch_01.zip','w',zipfile.ZIP_DEFLATED) as z:
        for record in ready:
            p=ROOT/record['path'];z.write(p,'weapons/'+p.name)
        z.writestr('manifest.json',json.dumps(output,ensure_ascii=False,indent=2))
    lines=['# AI-изображения для всех 50 оружий — работа продолжается','',f'**Готово {len(ready)} из 50.** Это настоящие результаты генератора изображений, не программно нарисованные пиксельные спрайты из версии 1.2.','',
        'В текущем ответе генератор разрешил 10 запросов: 7 успешных, 3 отклонены фильтром. Последующие запросы остановлены лимитом. Недостающие картинки не подменяются старыми спрайтами.','',
        '**В аддон пока не включены:** стабильная сборка 1.2.0 не изменилась. После завершения полного набора нужно обновить иконки и кадры перезарядки, сохранив размещение справа внизу.','',
        '[Скачать готовые PNG одним архивом](../art/Guns_and_Hunts_AI_art_batch_01.zip)','',
        'PNG 768×512 с прозрачным фоном. После генерации выполнены только удаление белого фона, обрезка полей и уменьшение размера. Направление ствола — влево. Перечень и контрольные суммы: `art/manifest.json`.','']
    for record in ready:lines += ['## '+record['name'],f'![{record["name"]}](../{record["path"]})','']
    lines += ['## Осталось сгенерировать','',', '.join(r['name'] for r in output['weapons'] if r['status']!='ready'),'']
    (ROOT/'docs/AI_ART_PROGRESS.md').write_text('\n'.join(lines))
    print(f'Prepared actual generated artwork: {len(ready)}/50; addon deliberately unchanged.')
if __name__=='__main__':main()
