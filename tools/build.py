#!/usr/bin/env python3
"""Deterministically build the two Bedrock packs and the installable .mcaddon."""
from pathlib import Path
import json, math, random, uuid, zipfile, io, struct, zlib, hashlib
import numpy as np
import soundfile as sf
from PIL import Image, ImageDraw, ImageFont
from catalog import catalog
import ai_sprites as sprites

ROOT=Path(__file__).resolve().parent.parent
BP=ROOT/'packs/GunsAndHunts_BP'; RP=ROOT/'packs/GunsAndHunts_RP'
DATA=catalog(); VERSION=DATA["version"]
PACK_LABEL='Guns and Hunts '+'.'.join(map(str,VERSION))+' Lite'
NAMESPACE=uuid.UUID('cc98d46e-e24a-47d5-b788-396a923ed109')
def uid(name): return str(uuid.uuid5(NAMESPACE,name))
def dump(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def save(im,path):
    path.parent.mkdir(parents=True,exist_ok=True); im.save(path)
def manifest():
    dump(BP/'manifest.json',dict(format_version=2,header=dict(name=PACK_LABEL+' | Поведение',description='50 guns • ammo • reloads • iron shops / Оружие, патроны, перезарядка, магазины',uuid=uid('bp'),version=VERSION,min_engine_version=[1,26,0]),modules=[dict(type='data',uuid=uid('data'),version=VERSION),dict(type='script',language='javascript',entry='scripts/main.js',uuid=uid('script'),version=VERSION)],dependencies=[dict(uuid=uid('rp'),version=VERSION),dict(module_name='@minecraft/server',version='2.0.0'),dict(module_name='@minecraft/server-ui',version='2.0.0')],metadata=dict(authors=['Guns and Hunts'],license='MIT')))
    dump(RP/'manifest.json',dict(format_version=2,header=dict(name=PACK_LABEL+' | Ресурсы',description='50 AI-illustrated guns, bottom-right viewmodels, reloads & HUD / AI-оружие справа внизу',uuid=uid('rp'),version=VERSION,min_engine_version=[1,26,0]),modules=[dict(type='resources',uuid=uid('resources'),version=VERSION)],metadata=dict(authors=['Guns and Hunts'],license='MIT')))

def gun_assets(g,index):
    id=g['id'];save(sprites.icon(g,index),RP/f'textures/items/{id}.png')
    for old in (RP/'textures/viewmodels').glob(f'{id}_*.png'):
        old.unlink()
    for frame in range(sprites.FRAME_COUNT):
        save(sprites.frame(g,frame),RP/f'textures/viewmodels/{id}_{frame}.png')
    dump(RP/f'models/entity/{id}.geo.json',sprites.flat_geometry(g))
    # Remove only the old generated volumetric weapon skin, not unrelated assets.
    old=RP/f'textures/entity/{id}.png'
    if old.exists():old.unlink()

def items_and_sprites():
    atlas={};ru=[];en=[]
    for index,g in enumerate(DATA['weapons']):
        id=g['id']; sec=g['reloadTicks']/20
        for reloading in [False,True]:
            item_id=id+('_reloading' if reloading else '')
            description=dict(identifier='gh:'+item_id)
            if not reloading:description['menu_category']=dict(category='equipment')
            components={'minecraft:display_name':dict(value='item.gh:'+id+'.name'),'minecraft:icon':dict(textures=dict(default='gh_'+id)),'minecraft:max_stack_size':1,'minecraft:hand_equipped':True,'minecraft:allow_off_hand':False}
            if not reloading:
                # A long charge keeps the use button active on mouse, controller and touch.
                # Never consumed in normal play; shots and ammunition are entirely scripted.
                components.update({'minecraft:food':dict(nutrition=0,saturation_modifier=0,can_always_eat=True),'minecraft:use_modifiers':dict(use_duration=72000,movement_modifier=1.0),'minecraft:use_animation':'none','minecraft:interact_button':'action.interact.gh.fire'})
            dump(BP/f'items/{item_id}.json',{'format_version':'1.21.90','minecraft:item':dict(description=description,components=components)})
            animations=dict(hold='animation.gh.hold',reload='animation.gh.'+id+'.reload',reload_controller='controller.animation.gh.'+id+'.reload')
            dump(RP/f'attachables/{item_id}.json',{'format_version':'1.10.0','minecraft:attachable':dict(description=dict(identifier='gh:'+item_id,materials=dict(default='entity_alphatest'),textures=dict(default='textures/items/'+id),geometry=dict(default='geometry.gh.'+id),animations=animations,scripts=dict(animate=['hold']+(['reload_controller'] if reloading else [])),render_controllers=['controller.render.gh.weapon'] ))})
        gun_assets(g,index)
        atlas['gh_'+id]=dict(textures='textures/items/'+id)
        ru.append(f'item.gh:{id}.name={g["name"]}');en.append(ru[-1])
    for a in DATA['ammo']:
        id=a['id'];dump(BP/f'items/{id}.json',{'format_version':'1.21.90','minecraft:item':dict(description=dict(identifier='gh:'+id,menu_category=dict(category='equipment')),components={'minecraft:display_name':dict(value='item.gh:'+id+'.name'),'minecraft:icon':dict(textures=dict(default='gh_'+id)),'minecraft:max_stack_size':64})})
        im=Image.new('RGBA',(32,32));d=ImageDraw.Draw(im)
        for x,y in [(5,8),(13,4),(21,8)]:
            d.rectangle((x,y+5,x+5,y+19),fill=a['color'],outline='#59482f');d.polygon([(x,y+5),(x+2,y),(x+5,y+5)],fill='#c5c9cf');d.rectangle((x-1,y+17,x+6,y+19),fill='#f3d08a')
        save(im,RP/f'textures/items/{id}.png');atlas['gh_'+id]=dict(textures='textures/items/'+id)
        ru.append(f'item.gh:{id}.name=Патроны: {a["name"]}');en.append(f'item.gh:{id}.name={a["en"]}')
    dump(BP/'items/field_guide.json',{'format_version':'1.21.90','minecraft:item':dict(description=dict(identifier='gh:field_guide',menu_category=dict(category='items')),components={'minecraft:display_name':dict(value='item.gh:field_guide.name'),'minecraft:icon':dict(textures=dict(default='gh_guide')),'minecraft:max_stack_size':1,'minecraft:interact_button':'action.interact.gh.guide'})})
    # Guide uses an immediate, non-consuming custom onUse component.
    guide_path=BP/'items/field_guide.json'; guide=json.loads(guide_path.read_text());guide['minecraft:item']['components'].update({
        'gh:guide':{},
        'minecraft:food':dict(nutrition=0,saturation_modifier=0,can_always_eat=True),
        'minecraft:use_modifiers':dict(use_duration=72000,movement_modifier=1.0),
        'minecraft:use_animation':'none',
    });dump(guide_path,guide)
    im=Image.new('RGBA',(32,32));d=ImageDraw.Draw(im);d.rounded_rectangle((4,2,27,29),radius=2,fill='#263b36',outline='#dfb970',width=2);d.line((9,4,9,27),fill='#dfb970');d.ellipse((13,9,24,20),outline='#e7d1a4',width=2);d.line((18,7,18,23),fill='#dfb970');save(im,RP/'textures/items/field_guide.png');atlas['gh_guide']=dict(textures='textures/items/field_guide')
    ru += ['item.gh:field_guide.name=Guns and Hunts — руководство','action.interact.gh.fire=Стрелять / перезарядить','action.interact.gh.guide=Открыть руководство']
    en += ['item.gh:field_guide.name=Guns and Hunts — field guide','action.interact.gh.fire=Fire / reload','action.interact.gh.guide=Open field guide']
    dump(RP/'textures/item_texture.json',dict(resource_pack_name='Guns and Hunts',texture_name='atlas.items',texture_data=atlas))
    return ru,en

def animations():
    # First person uses the bottom-right HUD sprite, never a centered hand model.
    anim={'animation.gh.hold':dict(loop=True,bones={'rightitem':dict(
        scale=['c.is_first_person ? 0 : 0.75']*3,
        position=[0,1,-2],rotation=[0,90,0])})}
    controllers={}
    for g in DATA['weapons']:
        id=g['id'];s=g['reloadTicks']/20
        def frames(values):return {str(round(s*f,4)):v for f,v in values}
        anim['animation.gh.'+id+'.reload']=dict(loop=False,animation_length=s,bones={
            'body':dict(rotation=frames([(0,[0,0,0]),(.16,[12,0,-28]),(.75,[12,0,-28]),(1,[0,0,0])]),position=frames([(0,[0,0,0]),(.2,[0,-1,1]),(.8,[0,-1,1]),(1,[0,0,0])])),
        })
        anim['animation.gh.'+id+'.arms_reload']=dict(loop=False,animation_length=s,bones={'rightarm':dict(rotation=frames([(0,[0,0,0]),(.15,[-35,-15,20]),(.8,[-35,-15,20]),(1,[0,0,0])])),'leftarm':dict(rotation=frames([(0,[0,0,0]),(.25,[-60,15,-25]),(.6,[-20,10,-10]),(.8,[-60,15,-25]),(1,[0,0,0])]))})
        controllers['controller.animation.gh.'+id+'.reload']=dict(initial_state='reload',states=dict(reload=dict(animations=['reload'],transitions=[dict(done='q.all_animations_finished')]),done={}))
    dump(RP/'animations/weapons.animation.json',dict(format_version='1.8.0',animations=anim))
    dump(RP/'animation_controllers/reload.json',dict(format_version='1.10.0',animation_controllers=controllers))
    dump(RP/'render_controllers/weapons.json',dict(format_version='1.8.0',render_controllers={'controller.render.gh.weapon':dict(geometry='Geometry.default',materials=[{'*':'Material.default'}],textures=['Texture.default'])}))

def tables(ru,en):
    terrain={};blocks={}
    for id,title,title_en,color in [('weapon_table','Стол оружия','Weapon table','#638f83'),('ammo_table','Стол патронов','Ammo table','#d2aa60')]:
        dump(BP/f'blocks/{id}.json',{'format_version':'1.21.80','minecraft:block':dict(description=dict(identifier='gh:'+id,menu_category=dict(category='construction')),components={'minecraft:display_name':'tile.gh:'+id+'.name','minecraft:destructible_by_mining':dict(seconds_to_destroy=2.0),'minecraft:destructible_by_explosion':dict(explosion_resistance=10),'minecraft:geometry':'geometry.gh.table','minecraft:material_instances':{'*':dict(texture='gh_'+id+'_side',render_method='opaque'),'top':dict(texture='gh_'+id+'_top',render_method='opaque')},'minecraft:collision_box':dict(origin=[-8,0,-8],size=[16,16,16]),'minecraft:selection_box':dict(origin=[-8,0,-8],size=[16,16,16]),'minecraft:loot':'loot_tables/blocks/'+id+'.json','minecraft:map_color':color,'minecraft:light_dampening':0})})
        dump(BP/f'loot_tables/blocks/{id}.json',dict(pools=[dict(rolls=1,entries=[dict(type='item',name='gh:'+id,weight=1)])]))
        if id=='weapon_table':pattern=['III','ICI','P P'];key={'I':dict(item='minecraft:iron_ingot'),'C':dict(item='minecraft:crafting_table'),'P':dict(tag='minecraft:planks')}
        else:pattern=['ICI','SCS','III'];key={'I':dict(item='minecraft:iron_ingot'),'C':dict(item='minecraft:cobblestone'),'S':dict(item='minecraft:stick')}
        dump(BP/f'recipes/{id}.json',{'format_version':'1.20.10','minecraft:recipe_shaped':dict(description=dict(identifier='gh:'+id),tags=['crafting_table'],pattern=pattern,key=key,result=dict(item='gh:'+id,count=1))})
        for side in ['side','top']:
            im=Image.new('RGB',(32,32),'#4c3c30');d=ImageDraw.Draw(im)
            if side=='top':
                d.rectangle((0,0,31,31),fill='#2a3737',outline=color,width=3);d.line((4,8,27,8),fill='#61716b');d.line((8,4,8,27),fill='#61716b')
                if id=='weapon_table':d.rectangle((7,12,25,16),fill='#becac2');d.rectangle((12,16,15,23),fill=color);d.rectangle((23,13,28,14),fill='#dfba70')
                else:
                    for x in [10,17,24]:d.rectangle((x,10,x+3,23),fill='#dfba70');d.polygon([(x,10),(x+1,6),(x+3,10)],fill='#c2c8c3')
            else:
                for y in [3,12,21,30]:d.line((0,y,31,y),fill='#2b2725')
                for x in [2,27]:d.rectangle((x,0,x+3,31),fill=color);d.rectangle((x+1,5,x+2,6),fill='#d6d4bb')
            save(im,RP/f'textures/blocks/{id}_{side}.png');terrain['gh_'+id+'_'+side]=dict(textures=f'textures/blocks/{id}_{side}')
        blocks['gh:'+id]=dict(sound='wood',textures=dict(up='gh_'+id+'_top',down='gh_'+id+'_side',side='gh_'+id+'_side'))
        ru.append('tile.gh:'+id+'.name='+title);en.append('tile.gh:'+id+'.name='+title_en)
    def faces(top=False):
        return {face:dict(uv=[0,0],uv_size=[16,16],material_instance='top' if face=='up' and top else '*') for face in ['north','south','east','west','up','down']}
    table_cubes=[dict(origin=[-8,12,-8],size=[16,4,16],uv=faces(True))]+[dict(origin=[x,0,z],size=[3,12,3],uv=faces()) for x in [-7,4] for z in [-7,4]]
    dump(RP/'models/blocks/table.geo.json',{'format_version':'1.12.0','minecraft:geometry':[dict(description=dict(identifier='geometry.gh.table',texture_width=32,texture_height=32,visible_bounds_width=2,visible_bounds_height=2,visible_bounds_offset=[0,.5,0]),bones=[dict(name='table',pivot=[0,0,0],cubes=table_cubes)])]})
    dump(RP/'textures/terrain_texture.json',dict(resource_pack_name='Guns and Hunts',texture_name='atlas.terrain',padding=8,num_mip_levels=4,texture_data=terrain))
    dump(RP/'blocks.json',dict(format_version=[1,1,0],**blocks))
    dump(BP/'recipes/field_guide.json',{'format_version':'1.20.10','minecraft:recipe_shapeless':dict(description=dict(identifier='gh:field_guide'),tags=['crafting_table'],ingredients=[dict(item='minecraft:paper'),dict(item='minecraft:iron_nugget')],result=dict(item='gh:field_guide',count=1))})

def hud():
    for kind in ['rifle','shotgun','sniper']:
        im=Image.new('RGBA',(64,64));d=ImageDraw.Draw(im);col='#d4f7e7'
        if kind=='shotgun':d.ellipse((14,14,49,49),outline=(204,247,225,210),width=2)
        if kind=='sniper':
            d.ellipse((4,4,59,59),outline=(195,234,216,230),width=1)
            for coords in [(32,5,32,26),(32,38,32,59),(5,32,26,32),(38,32,59,32)]:d.line(coords,fill=col,width=1)
        else:
            for coords in [(32,16,32,24),(32,40,32,48),(16,32,24,32),(40,32,48,32)]:d.line(coords,fill='#142a26',width=4);d.line(coords,fill=col,width=2)
        d.rectangle((31,31,33,33),fill='#edb75d');save(im,RP/f'textures/ui/gh_{kind}.png')
    # Bind inside the action-bar factory, where $actionbar_text is actually defined.
    # This avoids brittle global bindings and leaves title/subtitle channels untouched.
    controls=[{'gh_state':dict(type='panel',size=[0,0],property_bag={'#gh_text':'$actionbar_text'})}]
    clean="(#gh_text - '§0GH_R§r' - '§0GH_S§r' - '§0GH_N§r')"
    controls.append({'actionbar_message':dict(type='label',anchor_from='bottom_middle',anchor_to='bottom_middle',offset=[0,-65],size=['100%',12],text='#text',shadow=True,localize=False,text_alignment='center',layer=31,bindings=[dict(binding_type='view',source_control_name='gh_state',source_property_name=clean,target_property_name='#text')])})
    for kind,marker in [('rifle','R'),('shotgun','S'),('sniper','N')]:
        controls.append({'gh_reticle_'+kind:dict(type='image',texture='textures/ui/gh_'+kind,size=[40,40] if kind=='sniper' else [28,28],anchor_from='center',anchor_to='center',layer=40,bindings=[dict(binding_type='view',source_control_name='gh_state',source_property_name=f"(not ((#gh_text - '§0GH_{marker}§r') = #gh_text))",target_property_name='#visible')])})
    # Colour-format-only tokens carry state without displaying weapon IDs.
    # The sprite is always bounded by the rightmost 40% and lower 35% of the HUD.
    for index,g in enumerate(DATA['weapons']):
        token=sprites.weapon_token(index)
        for frame in range(sprites.FRAME_COUNT):
            condition=f"((not ((#gh_text - '{token}') = #gh_text)) and (not ((#gh_text - '{sprites.frame_token(frame)}') = #gh_text)))"
            controls.append({f'gh_weapon_{g["id"]}_{frame}':dict(
                type='image',texture=f'textures/viewmodels/{g["id"]}_{frame}',
                **sprites.LAYOUT,keep_ratio=True,layer=20,
                bindings=[dict(binding_type='view',source_control_name='gh_state',source_property_name=condition,target_property_name='#visible')])})
    dump(RP/'ui/hud_screen.json',dict(namespace='hud',hud_actionbar_text=dict(type='panel',size=['100%','100%'],offset=[0,0],alpha='@hud.anim_actionbar_text_alpha_out',controls=controls)))

def normalize_ogg(path, name):
    # libsndfile chooses a random stream serial. Set a stable serial and repair
    # each Ogg page CRC so repeated builds produce byte-identical archives.
    data=bytearray(path.read_bytes());offset=0;serial=zlib.crc32(name.encode())
    table=[]
    for i in range(256):
        value=i<<24
        for _ in range(8):value=((value<<1)^0x04c11db7 if value&0x80000000 else value<<1)&0xffffffff
        table.append(value)
    while offset<len(data):
        assert data[offset:offset+4]==b'OggS'
        segments=data[offset+26];end=offset+27+segments+sum(data[offset+27:offset+27+segments])
        data[offset+14:offset+18]=struct.pack('<I',serial)
        data[offset+22:offset+26]=b'\0'*4
        crc=0
        for value in data[offset:end]:crc=((crc<<8)&0xffffffff)^table[((crc>>24)&255)^value]
        data[offset+22:offset+26]=struct.pack('<I',crc);offset=end
    path.write_bytes(data)

def audio():
    sr=22050; rng=np.random.default_rng(7716);defs={}
    for name,duration,freq in [('pistol',.22,110),('smg',.15,140),('rifle',.26,85),('shotgun',.42,55),('sniper',.55,42),('lmg',.28,70),('mag_out',.23,520),('mag_in',.25,750),('bolt',.25,1200),('dry',.10,1700),('buy',.25,880),('hit',.08,1500)]:
        t=np.arange(int(sr*duration))/sr;noise=rng.uniform(-1,1,len(t));env=np.exp(-t*(20 if duration<.3 else 12))
        if name in ('buy','hit'):y=np.sin(2*np.pi*freq*t)*env*.35
        elif name in ('mag_out','mag_in','bolt','dry'):y=(noise*.55+np.sin(2*np.pi*freq*t)*.25)*env*.6
        else:
            low=np.convolve(noise,np.ones(6)/6,mode='same');y=(low*.8+noise*.3+np.sin(2*np.pi*(freq*t+18*np.log1p(t)))*.3)*env
            y+=noise*.35*np.exp(-t*180)
        y=np.tanh(y*1.7)*.8
        p=RP/f'sounds/gh/{name}.ogg';p.parent.mkdir(parents=True,exist_ok=True);sf.write(str(p),y,sr,format='OGG',subtype='VORBIS');normalize_ogg(p,name)
        defs['gh.'+name]=dict(category='player' if name in ('buy','hit') else 'neutral',sounds=[dict(name='sounds/gh/'+name,stream=False,volume=.75 if name in ('buy','hit') else 1)])
    dump(RP/'sounds/sound_definitions.json',dict(format_version='1.14.0',sound_definitions=defs))

def particles():
    im=Image.new('RGBA',(8,8),(255,255,255,255));save(im,RP/'textures/particle/gh_square.png')
    for name,size,color,life in [('tracer',.025,[1,.75,.3,1],.065),('muzzle',.11,[1,.85,.5,1],.045)]:
        dump(RP/f'particles/{name}.json',dict(format_version='1.10.0',particle_effect=dict(description=dict(identifier='gh:'+name,basic_render_parameters=dict(material='particles_alpha',texture='textures/particle/gh_square')),components={
            'minecraft:emitter_rate_instant':dict(num_particles=1),
            'minecraft:emitter_lifetime_once':dict(active_time=.01),
            'minecraft:emitter_shape_point':{},
            'minecraft:particle_lifetime_expression':dict(max_lifetime=life),
            'minecraft:particle_initial_speed':0,
            'minecraft:particle_appearance_billboard':dict(size=[size,size],facing_camera_mode='lookat_xyz',uv=dict(texture_width=8,texture_height=8,uv=[0,0],uv_size=[8,8])),
            'minecraft:particle_appearance_tinting':dict(color=color)
        })))

def icon():
    im=Image.new('RGB',(256,256),'#101d21');d=ImageDraw.Draw(im)
    for y in range(256):d.line((0,y,256,y),fill=(16+y//24,29+y//20,33+y//18))
    d.rectangle((12,12,243,243),outline='#d3ae69',width=3);d.ellipse((43,32,213,202),outline='#466b64',width=3)
    for line in [(128,21,128,58),(128,178,128,215),(30,118,70,118),(185,118,225,118)]:d.line(line,fill='#d3ae69',width=4)
    try:font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',66);small=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',15)
    except OSError:font=small=ImageFont.load_default()
    d.text((128,105),'G&H',anchor='mm',font=font,fill='#e8ddbd');d.text((128,155),'GUNS AND HUNTS',anchor='mm',font=small,fill='#d3ae69');d.text((128,227),'v'+'.'.join(map(str,VERSION))+' LITE / 50',anchor='mm',font=small,fill='#9bb4a9')
    save(im,BP/'pack_icon.png');save(im,RP/'pack_icon.png')

def catalog_docs():
    lines=['# Guns and Hunts — каталог', '', 'Все цены — в железных слитках. Урон в HP (2 HP = 1 сердце), до брони и снижения на дистанции. Для дробовика указан урон одной дробины × число дробин. Оружие продаётся без патронов.', '', '## Патроны', '', '| Калибр | Патронов в пачке | Цена пачки |', '|---|---:|---:|']
    ammo_by_id={a['id']:a for a in DATA['ammo']}
    for a in DATA['ammo']:lines.append(f"| {a['name']} | {a['bundle']} | {a['price']} |")
    for category in DATA['categories']:
        lines += ['', '## '+category['name'], '', '| Оружие | Калибр | Урон | Магазин | Перезарядка, с | Выстрелов/мин¹ | Дальность² | Режим | Цена |', '|---|---|---:|---:|---:|---:|---:|---|---:|']
        for g in DATA['weapons']:
            damage=str(g['damage'])+(f" × {g['pellets']}" if g['pellets']>1 else '')
            lines.append(f"| {g['name']} | {ammo_by_id[g['ammo']]['name']} | {damage} | {g['magazine']} | {g['reloadTicks']/20:g} | {1200/g['interval']:.0f} | {g['range']} | {'Авто' if g['automatic'] else 'Одиночный'} | {g['price']} |")
    lines += ['', '¹ Теоретический верхний предел при 20 тиках/с; для одиночного режима нужно повторное нажатие. Реальный урон/с также зависит от механики неуязвимости Minecraft.', '', '² Блоки; это максимальная дистанция луча, а не гарантированное попадание. Разброс и снижение урона учитываются. Повышение урона в голову ×1.4 применяется к одиночной пуле, не к дроби.', '', 'Калибры и характеристики — игровой баланс. Например, Five-Seven использует здесь 5.56, а VSS — 9×19: это намеренное упрощение восьми типов боеприпасов, а не справочник реального оружия.', '']
    path=ROOT/'docs/CATALOG.md';path.parent.mkdir(exist_ok=True);path.write_text('\n'.join(lines),encoding='utf-8')

def layout_preview():
    w,h=960,540;im=Image.new('RGB',(w,h),'#19252d');d=ImageDraw.Draw(im)
    for x in range(0,w,60):d.line((x,0,x,h),fill='#23333e')
    for y in range(0,h,60):d.line((0,y,w,y),fill='#23333e')
    d.line((w//2-12,h//2,w//2+12,h//2),fill='#d6f3df',width=2)
    d.line((w//2,h//2-12,w//2,h//2+12),fill='#d6f3df',width=2)
    x,y,sw,sh=int(w*.6),int(h*.57),int(w*.4),int(h*.35)
    d.rectangle((x,y,x+sw-1,y+sh-1),outline='#607f70',width=2)
    g=next(g for g in DATA['weapons'] if g['id']=='ak47');index=DATA['weapons'].index(g)
    frame=sprites.frame(g);fw,fh=frame.size;scale=min(sw/fw,sh/fh)
    frame=frame.resize((int(fw*scale),int(fh*scale)),Image.Resampling.LANCZOS)
    im.paste(frame,(x+(sw-frame.width)//2,y+(sh-frame.height)//2),frame)
    d.text((20,20),'LAYOUT SCHEMATIC - NOT A MINECRAFT SCREENSHOT',fill='#d8decf')
    d.text((w//2-55,h//2-30),'CENTER: CLEAR',fill='#d8decf')
    d.text((x+8,y-18),'2D WEAPON: BOTTOM RIGHT',fill='#d8decf')
    save(im,ROOT/'docs/models/layout.png')

def zip_bytes(folder):
    stream=io.BytesIO()
    with zipfile.ZipFile(stream,'w',zipfile.ZIP_DEFLATED) as z:
        for p in sorted(folder.rglob('*')):
            if p.is_file():
                zi=zipfile.ZipInfo(p.relative_to(folder).as_posix(),(2026,1,1,0,0,0));zi.compress_type=zipfile.ZIP_DEFLATED;z.writestr(zi,p.read_bytes())
    return stream.getvalue()
def release():
    dest=ROOT/f'releases/Guns_and_Hunts_{".".join(map(str,VERSION))}.mcaddon';dest.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED) as z:
        for name,folder in [('GunsAndHunts_BP.mcpack',BP),('GunsAndHunts_RP.mcpack',RP)]:
            zi=zipfile.ZipInfo(name,(2026,1,1,0,0,0));zi.compress_type=zipfile.ZIP_DEFLATED;z.writestr(zi,zip_bytes(folder))
    dump(ROOT/'art/integration.json',dict(
        version=VERSION,artifact=dest.relative_to(ROOT).as_posix(),
        artifact_sha256=hashlib.sha256(dest.read_bytes()).hexdigest(),
        sources={id:r['sha256'] for id,r in sprites.records().items()},
        icon_dimensions=list(sprites.ICON_SIZE),frame_dimensions=list(sprites.FRAME_SIZE),
        frames_per_weapon=sprites.FRAME_COUNT,layout=sprites.LAYOUT,
        projection='projective foreshortening of side artwork; approximate, not a regenerated rear view',
        reload_method='one lowered reload pose while the real reload timer runs; no detached magazine'))
    print(f'Built {dest.relative_to(ROOT)} ({dest.stat().st_size:,} bytes)')

def main():
    dump(ROOT/'data/catalog.json',DATA)
    (BP/'scripts').mkdir(parents=True,exist_ok=True)
    (BP/'scripts/catalog.js').write_text('// Generated by tools/build.py. Edit tools/catalog.py instead.\nexport const CATALOG = '+json.dumps(DATA,ensure_ascii=False,indent=2)+';\n',encoding='utf-8')
    tokens={g['id']:sprites.weapon_token(i) for i,g in enumerate(DATA['weapons'])}
    viewmodel=dict(layout=sprites.LAYOUT,frames=sprites.FRAME_COUNT,projection='forward_2d_approximation',weaponTokens=tokens,frameTokens=[sprites.frame_token(f) for f in range(sprites.FRAME_COUNT)])
    dump(ROOT/'data/viewmodel.json',viewmodel)
    (BP/'scripts/viewmodel.js').write_text('// Generated by tools/build.py. Bottom-right 2D sprites.\nexport const VIEWMODEL = '+json.dumps(viewmodel,ensure_ascii=False,indent=2)+';\nexport function viewmodelFrame(progress) {\n  if (progress === undefined) return 0;\n  return 1;\n}\nexport function spriteState(gunId, progress) {\n  return (VIEWMODEL.weaponTokens[gunId] ?? "") + VIEWMODEL.frameTokens[viewmodelFrame(progress)];\n}\n',encoding='utf-8')
    manifest();ru,en=items_and_sprites();animations();tables(ru,en);hud();audio();particles();icon()
    dump(RP/'texts/languages.json',['en_US','ru_RU'])
    for lang,lines in [('ru_RU',ru),('en_US',en)]:
        p=RP/f'texts/{lang}.lang';p.parent.mkdir(parents=True,exist_ok=True);p.write_text('\n'.join(lines)+'\n',encoding='utf-8')
    catalog_docs()
    for id in ['ak47','python','p90','awp','m4a1','m870']:
        index=next(i for i,g in enumerate(DATA['weapons']) if g['id']==id)
        g=DATA['weapons'][index]
        preview=Image.new('RGBA',sprites.FRAME_SIZE,(24,31,37,255));preview.alpha_composite(sprites.frame(g))
        save(preview.convert('RGB').resize((768,576),Image.Resampling.LANCZOS),ROOT/f'docs/models/{id}.png')
    layout_preview();release()
    # Refresh the art gallery/ZIP and integration provenance only after successful packaging.
    from import_ai_art import main as refresh_art
    refresh_art()
if __name__=='__main__':main()
