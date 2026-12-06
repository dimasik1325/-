#!/usr/bin/env python3
"""Static validation, asset references and byte-for-byte release archive checks.
Does not claim to be the Minecraft engine's content validator.
"""
import io,json,re,struct,uuid,zipfile,hashlib,math
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
BP=ROOT/'packs/GunsAndHunts_BP';RP=ROOT/'packs/GunsAndHunts_RP'
def load(path):return json.loads(path.read_text(encoding='utf-8'))
def require(test,message):
    if not test:raise AssertionError(message)
def main():
    data=load(ROOT/'data/catalog.json');all_json=list(BP.rglob('*.json'))+list(RP.rglob('*.json'))
    for p in all_json:load(p)
    bm=load(BP/'manifest.json');rm=load(RP/'manifest.json')
    version_label='.'.join(map(str,data['version']))
    for m in [bm,rm]:
        require(version_label in m['header']['name'],'Displayed pack name must contain its version')
        require(m['header']['version']==data['version'],'Catalog and manifest versions differ')
    require(bm['header']['name']!=rm['header']['name'],'Behavior and Resource names must differ')
    uuids=[m['header']['uuid'] for m in [bm,rm]]+[x['uuid'] for m in [bm,rm] for x in m['modules']]
    require(len(uuids)==len(set(uuids)),'Duplicate manifest UUID')
    for u in uuids:uuid.UUID(u)
    require(bm['dependencies'][0]['uuid']==rm['header']['uuid'],'Resource dependency mismatch')
    require(bm['dependencies'][0]['version']==rm['header']['version'],'Resource version mismatch')
    require(bm['header']['version']==data['version']==rm['header']['version'],'Manifest/catalogue versions differ')
    require(bm['modules'][1]['entry']=='scripts/main.js','Invalid script entry')
    for mod in ['@minecraft/server','@minecraft/server-ui']:
        require(any(d.get('module_name')==mod and d['version']=='2.0.0' for d in bm['dependencies']),f'Unstable/missing API: {mod}')
    items={}
    for p in (BP/'items').glob('*.json'):
        d=load(p)['minecraft:item'];id=d['description']['identifier'];require(id not in items,'Duplicate item');items[id]=d
    require(len(data['weapons'])==50,'Not 50 guns');require(len(items)==109,'Expected 50 guns + 50 hidden reload variants + 8 ammo + guide')
    atlas=load(RP/'textures/item_texture.json')['texture_data']
    animations=load(RP/'animations/weapons.animation.json')['animations']
    controllers=load(RP/'animation_controllers/reload.json')['animation_controllers']
    renders=load(RP/'render_controllers/weapons.json')['render_controllers']
    geometries={}
    for p in (RP/'models').rglob('*.json'):
        for g in load(p)['minecraft:geometry']:geometries[g['description']['identifier']]=g
    langs={}
    for language in ['ru_RU','en_US']:
        lines=(RP/f'texts/{language}.lang').read_text().splitlines();langs[language]=dict(line.split('=',1) for line in lines if '=' in line)
    require(langs['ru_RU'].keys()==langs['en_US'].keys(),'Localization mismatch')
    for g in data['weapons']:
        for suffix in ['', '_reloading']:
            id=g['id']+suffix;item=items['gh:'+id];c=item['components']
            require(c['minecraft:max_stack_size']==1,f'Stackable gun {id}')
            require(c['minecraft:display_name']['value'] in langs['ru_RU'],f'Untranslated gun {id}')
            if suffix: require('menu_category' not in item['description'],'Technical item appears in creative')
            else:
                require(c['minecraft:food']['can_always_eat'],'Gun unusable at full hunger')
                require(c['minecraft:use_modifiers']['use_duration']>60,'Gun can be eaten during normal use')
                require(c['minecraft:use_animation']=='none','Native bow pose can recenter the weapon')
            a=load(RP/f'attachables/{id}.json')['minecraft:attachable']['description']
            require(a['identifier']=='gh:'+id,'Attachable identifier mismatch')
            require(a['geometry']['default'] in geometries,'Missing geometry')
            require((RP/(a['textures']['default']+'.png')).exists(),'Missing native model texture')
            for animation in a['animations'].values():require(animation in animations or animation in controllers,'Missing animation')
            for render in a['render_controllers']:require(render in renders,'Missing render controller')
        animation=animations[f'animation.gh.{g["id"]}.reload']
        require(abs(animation['animation_length']*20-g['reloadTicks'])<.001,'Reload timing mismatch')
        require('weapon_body' in animation['bones'],'No animated weapon-only bone')
        require('body' not in animation['bones'],'Reload must not animate the player torso')
        require('gh:'+g['ammo'] in items,'Missing ammo item')
        require(isinstance(g.get('description'),str) and len(g['description'])>40,'Missing encyclopedia description')
        geometry=geometries['geometry.gh.'+g['id']]
        require(geometry['description']['texture_width']==256 and geometry['description']['texture_height']==128,'Wrong native model atlas dimensions')
        cubes=[cube for bone in geometry['bones'] for cube in bone.get('cubes',[])]
        require(1<=len(cubes)<=128,'Model cube budget exceeded')
        require(all(all(d>0 for d in c['size']) for c in cubes),'Flat/zero-depth weapon component')
        skeleton={b['name']:b for b in geometry['bones']}
        require(not any('binding' in b for b in geometry['bones']),'Do not mix bound-bone coordinates with player skeleton')
        require(skeleton['rightItem']['parent']=='rightArm' and skeleton['rightArm']['parent']=='body','Broken player hand hierarchy')
        require(skeleton['rightItem']['pivot']==[-6,15,1],'Hand must match vanilla player rightItem, not Y=24')
        require(skeleton['view_alignment']['parent']=='rightItem' and skeleton['view_alignment']['pivot']==[-6,15,1] and skeleton['weapon_body']['parent']=='view_alignment' and skeleton['weapon_body']['pivot']==[-6,15,1],'Weapon not registered at the hand')
        require(all(not b.get('cubes') for b in geometry['bones'] if b['name']!='weapon_body'),'Player skeleton must not duplicate skin cubes')
        require((RP/f'textures/entity/{g["id"]}.png').exists(),'Missing 3D texture')
        require('magazine' not in animation['bones'],'Unsegmented silhouette must not use detached-magazine animation')

    for item in items.values():
        c=item['components'];texture=c['minecraft:icon']['textures']['default'];require(texture in atlas,'Missing item atlas key')
    for entry in atlas.values():require((RP/(entry['textures']+'.png')).exists(),'Missing icon file')
    terrain=load(RP/'textures/terrain_texture.json')['texture_data']
    for entry in terrain.values():require((RP/(entry['textures']+'.png')).exists(),'Missing terrain texture')
    for id in ['weapon_table','ammo_table']:
        block=load(BP/f'blocks/{id}.json')['minecraft:block'];c=block['components'];require(c['minecraft:geometry'] in geometries,'Missing table model')
        for mat in c['minecraft:material_instances'].values():require(mat['texture'] in terrain,'Missing table material')
        require((BP/c['minecraft:loot']).exists(),'Missing block drop')
        require((BP/f'recipes/{id}.json').exists(),'Missing table recipe')
    sounds=load(RP/'sounds/sound_definitions.json')['sound_definitions']
    for key,event in sounds.items():
        for sound in event['sounds']:
            f=RP/(sound['name']+'.ogg');require(f.exists() and f.read_bytes().startswith(b'OggS'),f'Bad sound {key}')
    for p in RP.rglob('*.png'):
        b=p.read_bytes();require(b[:8]==b'\x89PNG\r\n\x1a\n',f'Bad PNG: {p}');w,h=struct.unpack('>II',b[16:24]);require(w>0 and h>0,'Empty image')
    for p in BP.rglob('*.js'):
        for dep in re.findall(r'from\s+[\'\"](\.[^\'\"]+)[\'\"]',p.read_text()):require((p.parent/dep).is_file(),f'Missing JS import {dep}')
    ui=load(RP/'ui/hud_screen.json')['hud_actionbar_text'];require(ui['size']==['100%','100%'],'HUD must cover full screen')
    require(len([c for c in ui['controls'] if next(iter(c)).startswith('gh_reticle_')])==3,'Expected three crosshairs')
    vm=load(ROOT/'data/viewmodel.json')
    require(vm['mode']=='extruded_png_3d' and vm['muzzle_axis']=='-Z','Expected native forward 3D viewmodel')
    hold=animations['animation.gh.hold']['bones']['weapon_body']
    require(hold==vm['hold'],'Hold transforms do not match metadata')
    require(hold['scale']==[.75]*3 and hold['position']==[0,0,0] and hold['rotation']==[0,0,0],'Native model must be visible in first person')
    alignment=animations['animation.gh.hold']['bones']['view_alignment']
    require(alignment==vm['first_person_transform'],'Camera pose metadata differs from exported animation')
    require(all(v.startswith('c.is_first_person ? ') and v.endswith(' : 0') for values in alignment.values() for v in values),'Camera correction must not change third-person pose')
    require(not any(next(iter(c)).startswith('gh_weapon_') for c in ui['controls']),'Heavy HUD weapon overlay remains')
    require(not list((RP/'textures/viewmodels').glob('*.png')),'Stale HUD textures inflate native 3D pack')
    release=ROOT/f'releases/Guns_and_Hunts_{".".join(map(str,data["version"]))}.mcaddon'
    with zipfile.ZipFile(release) as addon:
        require(addon.testzip() is None,'Corrupt mcaddon')
        require(set(addon.namelist())=={'GunsAndHunts_BP.mcpack','GunsAndHunts_RP.mcpack'},'Missing nested pack')
        for folder,name in [(BP,'GunsAndHunts_BP.mcpack'),(RP,'GunsAndHunts_RP.mcpack')]:
            with zipfile.ZipFile(io.BytesIO(addon.read(name))) as pack:
                require('manifest.json' in pack.namelist(),'Manifest must be at mcpack root')
                expected={p.relative_to(folder).as_posix() for p in folder.rglob('*') if p.is_file()}
                require(set(pack.namelist())==expected,'Archive file list is stale')
                for file in expected:require(pack.read(file)==(folder/file).read_bytes(),f'Archive stale: {file}')
                require(pack.testzip() is None,'Corrupt mcpack')
    sha=hashlib.sha256(release.read_bytes()).hexdigest()
    (release.parent/'SHA256SUMS.txt').write_text(f'{sha}  {release.name}\n')
    print(f'PASS: {len(all_json)} JSON files; 50 weapons; 8 ammo; 2 tables; assets, UUIDs, localization, animation timing and release archive.\nSHA-256: {sha}')
if __name__=='__main__':main()
