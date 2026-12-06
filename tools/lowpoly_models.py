"""Small, genuine Bedrock cuboid meshes. Muzzle points along local -Z.

No zero-depth cards, image extrusion or HUD viewmodels. Profiles distinguish all
50 guns; 64x64 material atlases and <=64 solid cubes keep resource costs bounded.
"""
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from weapon_profiles import PROFILES, FINISH

TEXTURE_SIZE = 64
MAX_CUBES = 64
MATERIALS = ['metal', 'steel', 'furniture', 'rubber', 'dark', 'brass', 'glass', 'mark']
HOLD = dict(scale=['c.is_first_person ? 0.6 : 0.7'] * 3,
            position=['c.is_first_person ? 1.5 : 0', 'c.is_first_person ? -1.8 : 0', 'c.is_first_person ? -3 : 0'],
            rotation=['c.is_first_person ? -3 : -85', 'c.is_first_person ? -8 : 0', 0])


def palette(g):
    metal, furniture = FINISH[PROFILES[g['id']][3]]
    return dict(metal=metal, steel=tuple(min(255, n+38) for n in metal), furniture=furniture,
                rubber=(30,31,33), dark=(14,17,20), brass=(196,152,63), glass=(49,126,140), mark=(195,196,183))


def texture(g, index=0):
    image = Image.new('RGB', (TEXTURE_SIZE, TEXTURE_SIZE), (30,32,35))
    pixels = image.load(); rng = random.Random(500+index)
    for i, material in enumerate(MATERIALS):
        color = palette(g)[material]; u, v = i%4*16, i//4*16
        for y in range(16):
            for x in range(16):
                grain = math.sin(y*.9+x*.2)*5 if material == 'furniture' else 0
                delta = rng.randint(-3,3) + grain + (6 if y==0 else -4 if y==15 else 0)
                pixels[u+x,v+y] = tuple(max(0,min(255,round(c+delta))) for c in color)
    return image


class Model:
    def __init__(self):
        self.body=[]; self.magazine=[]

    def box(self, x,y,z,w,h,d,material='metal',part='body',rotation=None,pivot=None):
        i=MATERIALS.index(material); u,v=i%4*16+1,i//4*16+1
        dims={'north':(w,h),'south':(w,h),'east':(d,h),'west':(d,h),'up':(w,d),'down':(w,d)}
        cube=dict(origin=[round(n,4) for n in (x,y,z)],size=[round(n,4) for n in (w,h,d)],
                  uv={face:dict(uv=[u,v],uv_size=[min(14,max(1,a*2)),min(14,max(1,b*2))]) for face,(a,b) in dims.items()})
        if rotation:
            cube.update(rotation=rotation,pivot=pivot or [x+w/2,y+h/2,z+d/2])
        getattr(self,part).append(cube)

    def barrel(self,z,length,r=.35,y=1.4,material='steel',part='body'):
        # Two crossing solids approximate an octagonal barrel: all six faces exist.
        self.box(-r,y-r*.42,z,2*r,r*.84,length,material,part)
        self.box(-r*.42,y-r,z,r*.84,2*r,length,material,part)

    def grip(self,z=0):
        self.box(-.6,-3,z,1.2,3.2,1.5,'rubber',rotation=[-12,0,0])
        self.box(-.4,-1.6,z-2.2,.8,.2,2.4)
        self.box(-.4,-1.6,z-2.2,.8,1.6,.2)
        self.box(-.1,-1.1,z-1.5,.2,1,.2,'steel')

    def stock(self,kind):
        if kind in ('none','bullpup'): return
        if kind in ('wire','skeleton','thumbhole'):
            self.box(-.55,1,1,1.1,.5,5,'furniture')
            self.box(-.45,-.6,1,.9,.4,5,'furniture',rotation=[-10,0,0])
            self.box(-.65,-.7,5.5,1.3,2.4,.5,'rubber')
        else:
            self.box(-.7,.5,1,1.4,1.2,2,'steel')
            self.box(-.9,-.6,2,1.8,2.5,4,'furniture')
            self.box(-1,-.7,5.8,2,2.7,.4,'rubber')

    def optic(self,kind):
        if kind in ('iron','diopter','bead'): return
        if kind=='scope':
            for z in [-4.5,-1]: self.box(-.4,2.5,z,.8,.7,.4)
            self.barrel(-6,6,.45,3.7,'dark')
            self.box(-.75,3,-6.7,1.5,1.4,1,'metal')
            self.box(-.65,3.1,-.5,1.3,1.2,1,'rubber')
            self.box(-.55,3.2,.51,1.1,1,.08,'glass')
        elif kind=='carry':
            for z in [-5,-1]: self.box(-.4,2.5,z,.8,1.2,.5)
            self.box(-.5,3.5,-5,1,.35,4.5)
        else:
            self.box(-.7,2.4,-3,1.4,.3,1.5)
            for x in [-.7,.5]: self.box(x,2.7,-3,.2,1.1,.35)
            self.box(-.7,3.7,-3,1.4,.2,.35,'steel')


def geometry(g, index=0):
    family,L,R,finish,stock,mag,opt = PROFILES[g['id']]
    m=Model(); pistol=family in ('pistol','revolver')
    if pistol:
        w=1.85 if g['id']=='deagle' else 1.5
        m.box(-w/2,.2,-R,w,1.25,R+1,'furniture')
        m.box(-w/2-.05,1.45,-R,w+.1,.95,R+1,'steel')
        m.barrel(-L,L-R+.25,.3,1.8)
        m.box(-.3,1.65,-L-.04,.6,.35,.08,'dark')
        m.grip()
        for z in [.2,-.3,-.8]: m.box(w/2,1.55,z,.06,.65,.12,'dark')
        if family=='revolver':
            m.box(-.8,.5,-3.8,1.6,1.6,2.5,'steel','magazine')
            m.box(-1,.8,-3.8,2,1,2.5,'metal','magazine')
        else:
            m.box(-.5,-4 if mag=='extended' else -3.1,.1,1,3.5 if mag=='extended' else 2.6,1.2,'metal','magazine')
        m.box(-.15,2.4,-R+.2,.3,.3,.3,'dark')
        m.box(-.5,2.4,.4,1,.3,.3,'dark')
    else:
        bullpup=family in ('bullpup','p90'); grip_z=-4 if bullpup else 0
        width=2.5 if family in ('lmg','heavy_sniper','auto_shotgun') else 2.1
        m.box(-width/2,0,-R*.55,width,2.5,R*.55+1,'metal')
        m.box(-width*.46,.1,-R,width*.92,2,R*.46,'furniture')
        m.barrel(-L,L-R+.25,.42 if family=='heavy_sniper' else .3)
        m.barrel(-L-.5,.7,.58 if family=='heavy_sniper' else .4,material='dark')
        m.grip(grip_z)
        # Ejection port, bolt handle and lower edge catch light in rear view.
        m.box(width/2,1,-3,.06,.65,1.5,'dark')
        m.box(width/2+.06,1.1,-2.5,.45,.18,.3,'steel')
        m.box(-width*.46,2.1,-R,width*.92,.25,R*.42,'steel')
        if family=='ak':m.barrel(-R,R*.45,.18,2.5,'metal')
        if bullpup:
            m.box(-1.2,-.4,.5,2.4,3,4,'furniture');m.box(-1.25,-.5,4.4,2.5,3.2,.5,'rubber')
        else: m.stock(stock)
        if family=='vector': m.box(-1.1,-2.7,-3.5,2.2,3.1,3,'furniture')
        if family=='uzi': m.box(-1,0,-R,2,2.6,R+1);m.box(-.5,2.6,-2,1,.3,1)
        if family=='double': m.barrel(-L,L-R+.2,.35,2.25)
        if family in ('pump','shotgun','double'):
            m.barrel(-L+.8,L-1,.32,.1)
            m.box(-.95,-.1,-R-2,1.9,1.3,4,'furniture')
        if g['id']=='vss': m.barrel(-L,L-R*.5,.7,1.4,'dark')
        # Open sights and top cover; not dozens of decorative rail cubes.
        m.box(-.15,1.7,-L+1,.3,1.2,.35)
        m.box(-.6,2.5,-R*.5,1.2,.3,R*.4,'steel')
        m.optic(opt)
        z=.8 if mag=='rear' else -3
        if mag in ('tube','shells','internal'):
            m.box(-.25,-1.1,-2,.5,.5,1.4,'brass','magazine')
        elif mag=='top':
            m.box(-.8,2.6,-R,1.6,.7,R-1,'furniture','magazine')
        elif mag=='helical':
            m.barrel(-R,R-2,.7,-.4,'metal','magazine')
        elif mag=='drum':
            m.box(-1.3,-4.3,z-1,2.6,3.7,3,'metal','magazine')
            m.box(-1.6,-3.7,z-.5,3.2,2.5,2,'steel','magazine')
        elif mag in ('box','belt'):
            m.box(-1.6,-4.5,-4,3.2,4.5,3.4,'furniture','magazine')
            m.box(-1.8,-.2,-3.5,.4,1.2,2,'brass','magazine')
        elif mag=='curved':
            m.box(-.6,-2.4,z,1.2,2.5,2.3,'metal','magazine',rotation=[-8,0,0])
            m.box(-.6,-4.7,z+.4,1.2,2.5,2.3,'metal','magazine',rotation=[-22,0,0])
        else:
            m.box(-.6,-4.3,z,1.2,4.5 if mag=='extended' else 4,2.2,'metal','magazine')
        if family in ('lmg','heavy_sniper') or g['id']=='rpk':
            for x in [-1,.7]: m.box(x,-.2,-L+2,.3,.4,5,'steel')
        if family=='lmg':
            m.box(-.3,2.6,-4,.6,1,.4);m.box(-.3,3.4,-4,.6,.3,2.5)
    cubes=m.body+m.magazine
    if not 8 <= len(cubes) <= MAX_CUBES: raise ValueError(f'Model cube budget: {g["id"]}/{len(cubes)}')
    return {'format_version':'1.16.0','minecraft:geometry':[dict(
        description=dict(identifier='geometry.gh.'+g['id'],texture_width=TEXTURE_SIZE,texture_height=TEXTURE_SIZE,
                         visible_bounds_width=5,visible_bounds_height=4,visible_bounds_offset=[0,0,0]),
        bones=[dict(name='rightitem',binding='q.item_slot_to_bone_name(c.item_slot)',pivot=[0,0,0]),
               dict(name='body',parent='rightitem',pivot=[0,0,0],cubes=m.body),
               dict(name='magazine',parent='body',pivot=[0,0,0],cubes=m.magazine)])]}


def rotate(points, angles, pivot=(0,0,0)):
    p=points-np.asarray(pivot)
    for axis,angle in enumerate(angles):
        a=math.radians(angle); c,s=math.cos(a),math.sin(a)
        matrix=np.eye(3); j,k=(axis+1)%3,(axis+2)%3
        matrix[j,j]=matrix[k,k]=c;matrix[j,k]=-s;matrix[k,j]=s
        p=p@matrix.T
    return p+np.asarray(pivot)


def preview(g, index=0, angles=(-18,145,0), size=(768,480)):
    """Offline shaded mesh review, not a screenshot or native-engine validation."""
    geo=geometry(g,index); faces=[]
    for bone in geo['minecraft:geometry'][0]['bones']:
        for cube in bone.get('cubes',[]):
            o=np.asarray(cube['origin']); w,h,d=cube['size']
            vertices=np.asarray([[x,y,z] for x in [0,w] for y in [0,h] for z in [0,d]])+o
            if 'rotation' in cube:vertices=rotate(vertices,cube['rotation'],cube['pivot'])
            vertices=rotate(vertices,angles)
            u,v=cube['uv']['north']['uv']; mat=MATERIALS[int(v//16)*4+int(u//16)]; base=palette(g)[mat]
            for indices,shade in [([0,1,3,2],.65),([4,6,7,5],.95),([0,4,5,1],.6),([2,3,7,6],1.25),([0,2,6,4],.8),([1,5,7,3],1)]:
                points=vertices[indices]; faces.append((float(points[:,2].mean()),points[:,:2],tuple(min(255,round(c*shade)) for c in base)))
    all_points=np.vstack([f[1] for f in faces]);lo=all_points.min(axis=0);hi=all_points.max(axis=0)
    scale=min((size[0]-100)/(hi[0]-lo[0]),(size[1]-100)/(hi[1]-lo[1]));center=(lo+hi)/2
    image=Image.new('RGB',size,'#19252d');draw=ImageDraw.Draw(image)
    for depth,points,color in sorted(faces,key=lambda f:f[0]):
        p=(points-center)*scale;coords=[(round(x+size[0]/2),round(size[1]/2-y)) for x,y in p]
        draw.polygon(coords,fill=color,outline=tuple(round(c*.8) for c in color))
    draw.text((16,16),'3D MESH PREVIEW - NOT A MINECRAFT SCREENSHOT',fill='#d8decf')
    return image
