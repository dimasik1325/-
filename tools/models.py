"""Original Bedrock-native hard-surface models. No downloaded/relicensed meshes.
Coordinates: muzzle -Z; grip at the origin; one unit = 1/16 of a block.
Material tiles use per-face UVs so tiny details and long barrels do not stretch.
"""
import math, random
from PIL import Image, ImageDraw

# family, muzzle Z length, receiver length, finish, stock, magazine shape, optic
PROFILES = {
'glock17':('pistol',7.1,5.5,'black','none','straight','iron'),
'glock18':('pistol',7.7,5.8,'black','none','extended','iron'),
'm1911':('pistol',7.9,6.0,'blued','none','straight','iron'),
'usp45':('pistol',8.0,5.8,'black','none','straight','iron'),
'p226':('pistol',7.6,5.7,'two_tone','none','straight','iron'),
'beretta92':('pistol',8.5,6.0,'blued','none','straight','iron'),
'deagle':('pistol',9.5,6.6,'silver','none','straight','iron'),
'python':('revolver',9.0,5.0,'blued','none','cylinder','iron'),
'cz75':('pistol',7.8,5.8,'blued','none','straight','iron'),
'five7':('pistol',8.3,6.0,'tan','none','straight','iron'),
'mp5':('smg',13.8,7.4,'black','sliding','curved','diopter'),
'mp7':('pdw',10.6,6.4,'black','sliding','grip','reflex'),
'ump45':('smg',13.1,7.7,'black','skeleton','straight','reflex'),
'vector':('vector',11.2,6.2,'tan','skeleton','extended','reflex'),
'p90':('p90',12.2,9.0,'olive','bullpup','top','reflex'),
'uzi':('uzi',9.3,5.8,'blued','wire','grip','iron'),
'mac10':('uzi',8.4,5.6,'black','wire','extended','iron'),
'bizon':('ak',14.0,7.5,'black','skeleton','helical','diopter'),
'ak47':('ak',20.5,9.0,'wood','solid','curved','iron'),
'ak74':('ak',20.9,9.0,'redwood','solid','curved','iron'),
'm4a1':('ar',18.2,8.4,'black','telescopic','curved','reflex'),
'm16a4':('ar',22.4,9.0,'black','solid','curved','carry'),
'scarh':('scar',19.8,9.2,'tan','folding','straight','reflex'),
'g36c':('g36',16.8,9.4,'black','skeleton','straight','carry'),
'aug':('bullpup',20.0,10.0,'olive','bullpup','rear','scope'),
'famas':('bullpup',18.2,9.8,'black','bullpup','rear','carry'),
'f2000':('bullpup',17.4,10.2,'olive','bullpup','rear','scope'),
'hk416':('ar',18.8,8.6,'two_tone','telescopic','curved','reflex'),
'galil':('ak',20.1,9.0,'wood','skeleton','curved','iron'),
'tavor':('bullpup',17.6,9.5,'tan','bullpup','rear','reflex'),
'm870':('pump',23.0,8.0,'wood','solid','tube','bead'),
'mossberg':('pump',22.0,8.2,'black','solid','tube','bead'),
'benellim4':('shotgun',21.8,8.4,'black','telescopic','tube','diopter'),
'spas12':('pump',22.0,9.0,'black','folding','tube','diopter'),
'aa12':('auto_shotgun',17.8,9.4,'black','solid','drum','diopter'),
'doublebarrel':('double',21.0,6.2,'wood','solid','shells','bead'),
'awp':('bolt',25.0,10.0,'olive','thumbhole','straight','scope'),
'm24':('bolt',24.0,10.2,'olive','solid','straight','scope'),
'svd':('ak',25.2,10.0,'redwood','thumbhole','curved','scope'),
'barrett':('heavy_sniper',28.0,11.0,'black','skeleton','straight','scope'),
'scout':('bolt',22.0,9.2,'grey','solid','straight','scope'),
'mosin':('bolt',26.5,10.0,'wood','solid','internal','iron'),
'mk14':('dmr',23.0,10.0,'olive','skeleton','straight','scope'),
'vss':('ak',21.0,9.4,'wood','thumbhole','curved','scope'),
'm249':('lmg',23.0,10.8,'tan','skeleton','box','diopter'),
'pkm':('lmg',25.4,11.0,'wood','solid','box','iron'),
'rpk':('ak',24.0,9.6,'wood','solid','drum','iron'),
'mg42':('lmg',26.0,11.0,'blued','solid','belt','iron'),
'm60':('lmg',25.6,11.4,'black','solid','box','iron'),
'negev':('lmg',23.5,11.0,'olive','telescopic','box','reflex'),
}
FINISH = {
 'black':((38,43,47),(47,49,47)), 'blued':((42,49,55),(103,65,41)),
 'two_tone':((115,123,128),(38,43,44)), 'silver':((157,164,168),(43,43,40)),
 'wood':((49,54,57),(124,77,39)), 'redwood':((48,52,56),(123,59,34)),
 'tan':((112,100,79),(158,139,104)), 'olive':((51,58,57),(93,106,67)),
 'grey':((58,66,72),(107,115,116)),
}
MATERIALS=['metal','steel','furniture','rubber','dark','brass','glass','mark','red','wood','bolt','accent']
def shade(c,n):return tuple(max(0,min(255,round(v+n))) for v in c)
def tile(material):
    i=MATERIALS.index(material);return (i%4*64,i//4*64)
def material_colors(finish):
    metal,furniture=FINISH[finish]
    return dict(metal=metal,steel=shade(metal,33),furniture=furniture,rubber=(28,30,30),dark=(14,19,22),brass=(185,143,60),glass=(31,108,123),mark=(192,192,171),red=(174,47,35),wood=(125,72,36),bolt=(129,137,140),accent=shade(furniture,22))
def texture(g,index):
    finish=PROFILES[g['id']][3];colors=material_colors(finish);rnd=random.Random(700+index)
    im=Image.new('RGB',(256,256));px=im.load()
    for name in MATERIALS:
        u,v=tile(name);base=colors[name]
        for y in range(64):
            for x in range(64):
                grain=math.sin(y*.8+x*.03)*7 if name=='wood' or (name=='furniture' and finish in ('wood','redwood','blued')) else 0
                brushed=math.sin(y*1.7)*2 if name in ('steel','metal','bolt') else 0
                stipple=5*((x+y)%2) if name in ('rubber','furniture') else 0
                px[u+x,v+y]=shade(base,rnd.randint(-3,3)+grain+brushed-stipple)
        d=ImageDraw.Draw(im)
        if name in ('metal','steel','bolt'):
            d.line((u,v,u+63,v),fill=shade(base,22));d.line((u,v+63,u+63,v+63),fill=shade(base,-12))
            for _ in range(14):
                x,y=rnd.randrange(3,58),rnd.randrange(3,62)
                d.line((u+x,v+y,u+x+rnd.randrange(1,5),v+y),fill=shade(base,10))
        if name=='glass':
            for n in range(8):d.line((u+10+n,v+5,u+38+n,v+48),fill=(45+n*5,133+n*3,150+n*3))
    return im

class Model:
    def __init__(self):self.body=[];self.mag=[]
    def box(self,x,y,z,w,h,l,mat='metal',part='body',rotation=None,pivot=None):
        u,v=tile(mat)
        # Each face samples a bounded, correctly proportioned patch of its material.
        dims={'north':(w,h),'south':(w,h),'east':(l,h),'west':(l,h),'up':(w,l),'down':(w,l)}
        uv={k:dict(uv=[u+2,v+2],uv_size=[min(60,max(1,a*4)),min(60,max(1,b*4))]) for k,(a,b) in dims.items()}
        c=dict(origin=[round(n,4) for n in [x,y,z]],size=[round(n,4) for n in [w,h,l]],uv=uv)
        if rotation:c.update(rotation=rotation,pivot=pivot or [x+w/2,y+h/2,z+l/2])
        getattr(self,'mag' if part=='magazine' else 'body').append(c);return c
    def cylinder(self,x,y,z,r,length,axis='z',mat='steel',part='body'):
        # Four crossed, rotated slabs form an octagonal hard-surface cylinder.
        for angle in [0,45,90,135]:
            if axis=='z':self.box(x-r,y-r*.4142,z,2*r,2*r*.4142,length,mat,part,[0,0,angle],[x,y,z+length/2])
            elif axis=='x':self.box(x,y-r,z-r*.4142,length,2*r,2*r*.4142,mat,part,[angle,0,0],[x+length/2,y,z])
    def screw(self,x,y,z):
        self.box(x,y,z,.09,.28,.28,'bolt');self.box(x-.015,y+.12,z+.025,.12,.035,.23,'dark')
    def sights(self,front,rear,kind):
        if kind=='bead':self.box(-.08,2.72,-front,.16,.2,.2,'brass');return
        self.box(-.24,1.8,-front,.48,.8,.5,'metal')
        self.box(-.12,2.45,-front,.24,1.0,.3,'steel')
        for x in [-.65,.4]:self.box(x,2.4,-front,.25,1.0,.3,'metal')
        self.box(-.65,2.4,-rear,1.3,.28,.4,'metal')
        for x in [-.65,.4]:self.box(x,2.6,-rear,.25,.5,.4,'steel')
    def rail(self,z,length,y=2.8):
        self.box(-.65,y,z,1.3,.22,length,'steel')
        for i in range(max(1,int(length/.48))):self.box(-.8,y+.22,z+i*.48,1.6,.16,.23,'metal')
    def optic(self,kind,z=-5):
        if kind in ('iron','bead','diopter'):return
        if kind=='carry':
            for a in [z,z+4.5]:self.box(-.45,2.8,a,.9,1.3,.45,'metal')
            self.box(-.55,3.9,z,1.1,.4,5,'metal');self.box(-.15,4.3,z+.3,.3,.3,.4,'steel');return
        if kind=='scope':
            for a in [z-.5,z+3.5]:self.box(-.5,2.8,a,1,.8,.5,'metal')
            self.cylinder(0,4.1,z-2,.6,7,'z','dark')
            self.cylinder(0,4.1,z-2.8,.95,1.4,'z','metal');self.cylinder(0,4.1,z+3.8,.78,1.4,'z','metal')
            self.cylinder(0,4.1,z-2.83,.77,.025,'z','glass');self.cylinder(0,4.1,z+5.2,.62,.025,'z','glass')
            self.cylinder(-1.1,4.1,z+1,.36,1.2,'x','steel');self.box(-.35,4.5,z+.5,.7,.7,.8,'steel')
        else:
            self.box(-.65,2.8,z,1.3,.4,1.8,'metal')
            for x in [-.7,.48]:self.box(x,3.2,z,.22,1.3,.4,'metal')
            self.box(-.7,4.4,z,1.4,.2,.4,'metal');self.box(-.45,3.3,z+.12,.9,1.05,.04,'glass');self.box(-.07,3.75,z+.18,.14,.14,.05,'red')
    def grip(self,z=.0,mat='furniture',angle=-16):
        self.box(-.72,-3.6,z,1.44,3.7,1.8,mat,rotation=[angle,0,0],pivot=[0,0,z+.4])
        for i in range(5):self.box(-.76,-3.0+i*.47,z+.22,.04,.12,1.35,'rubber',rotation=[angle,0,0],pivot=[0,0,z+.4])
        # Open trigger guard, not a solid cube under the receiver.
        self.box(-.43,-1.8,z-2.6,.86,.2,3.0,'metal');self.box(-.43,-1.8,z-2.6,.86,1.8,.2,'metal');self.box(-.12,-1.2,z-1.8,.24,.95,.2,'steel',rotation=[-18,0,0])
    def stock(self,kind,length=7):
        if kind in ('none','bullpup'):return
        if kind in ('skeleton','wire','thumbhole'):
            width=.3 if kind=='wire' else .55
            for y in [-1.2,.8]:self.box(-.65,y,1,1.3,width,length,'furniture')
            self.box(-.7,-1.2,length+.5,1.4,2.7,.6,'rubber')
            if kind=='thumbhole':self.box(-.7,-1.2,4.5,1.4,2.7,length-3.5,'furniture')
        elif kind in ('sliding','telescopic'):
            for x in [-.8,.6]:self.box(x,.65,1,.2,.4,length,'steel')
            self.box(-.85,-.2,length-2,1.7,1.6,2.6,'furniture');self.box(-.9,-1,length+.4,1.8,2.8,.55,'rubber')
            if kind=='telescopic':self.box(-.55,.45,1.5,1.1,.9,length-2,'metal')
        else:
            self.box(-.9,-.4,1.2,1.8,1.8,2.0,'furniture',rotation=[-12,0,0])
            self.box(-1,-1.2,3,2,2.7,length-1.8,'furniture');self.box(-1.05,-1.25,length+1.1,2.1,2.8,.5,'rubber')
            if kind=='folding':self.box(-1.1,-.3,1.1,2.2,1.7,.6,'steel')
    def magazine(self,kind,z=-3,length=5):
        if kind=='internal':self.box(-.65,-.8,z,1.3,.8,2.3,'metal');return
        if kind in ('tube','shells'):
            # Visible cartridges/breech insert animate on reload, not a detached box mag.
            self.cylinder(-.65,1.55,-4.6,.23,1.8,'z','brass','magazine');return
        if kind=='cylinder':
            self.cylinder(0,1,-3.6,1.15,2.3,'z','steel','magazine')
            for a in range(0,360,60):
                x,y=math.cos(math.radians(a))*.9,1+math.sin(math.radians(a))*.9
                self.cylinder(x,y,-3.64,.20,.08,'z','dark','magazine')
            return
        if kind=='helical':self.cylinder(0,-1,-11,1.05,8,'z','furniture','magazine');return
        if kind=='top':self.box(-.95,2.7,-10,1.9,.65,8.5,'furniture','magazine');self.box(-.7,2.8,-9.7,1.4,.3,7.8,'brass','magazine');return
        if kind in ('drum','box','belt'):
            if kind=='drum':self.cylinder(-1.5,-2.3,z+1.2,2.3,3,'x','furniture','magazine')
            else:
                self.box(-2.6,-4,z,3.9,4.2,4,'furniture','magazine')
                for i in range(6):self.cylinder(-2.7-i*.45,1.45,-3,.17,2.0,'z','brass','magazine')
            return
        if kind=='rear':z=3.0
        if kind in ('grip','extended') and z==-3:z=.15
        segments=6 if kind=='curved' else 1
        top_y,top_z=0,z+1.15
        for i in range(segments):
            depth=length/segments;angle=i*7 if segments>1 else 0
            pivot=[0,top_y,top_z]
            self.box(-.7,top_y-depth-.04,top_z-1.15,1.4,depth+.12,2.3,'metal','magazine',[angle,0,0],pivot)
            for x in [-.73,.70]:
                for rib in [-.6,.5]:self.box(x,top_y-depth,top_z+rib,.03,depth+.04,.10,'steel','magazine',[angle,0,0],pivot)
            top_y-=depth*math.cos(math.radians(angle));top_z-=depth*math.sin(math.radians(angle))
        self.box(-.8,top_y-.18,top_z-1.2,1.6,.25,2.4,'rubber','magazine',[angle,0,0],[0,top_y,top_z])

def geometry(g,index=0):
    id=g['id'];family,L,R,finish,stock,mag,opt=PROFILES[id];m=Model();pistol=family in ('pistol','revolver')
    # Meaningfully different receiver architecture, not a rescaled category box.
    if pistol:
        heavy=id=='deagle';w=1.55 if not heavy else 1.95
        if family=='revolver':
            m.box(-.65,.0,-R,1.3,.4,R+.7,'metal');m.box(-.65,.1,-1.3,1.3,1.9,1.9,'metal')
        else:m.box(-w/2,.2,-R,w,1.55,R+.7,'metal')
        m.grip(.25,'wood' if id in ('m1911','python','cz75') else 'furniture',-11)
        if family=='revolver':
            m.box(-.65,1.6,-5.2,1.3,.4,5,'steel');m.cylinder(0,1.15,-L,.48,L-4,'z','steel');m.box(-.4,2.0,.3,.8,.7,.5,'metal',rotation=[18,0,0])
        else:
            m.box(-w*.53,1.35,-R-1,w*1.06,1.0,R+1.8,'steel');m.cylinder(0,1.65,-L,.30,L-R+1,'z','metal')
            if id=='beretta92':m.box(-.5,2.35,-5.8,1,.08,3.8,'dark');m.cylinder(0,2.1,-7,.25,4,'z','steel')
            m.box(w*.53,1.4,-3.8,.035,.65,1.8,'dark');m.box(w*.55,1.45,-3.7,.04,.25,.75,'brass')
            for i in range(6):m.box(-w*.55,1.4,-.8+i*.21,w*1.1,.88,.075,'dark')
        sight_y=1.6 if family=='revolver' else 2.35
        m.box(-.11,sight_y,-L+.4,.22,.36,.35,'steel')
        for x in [-.45,.25]:m.box(x,2.25,.2,.2,.32,.35,'metal')
        m.magazine(mag,z=.1,length=4.0 if mag!='extended' else 5.8)
    else:
        width=2.2 if family in ('lmg','heavy_sniper','auto_shotgun') else 1.9
        if family in ('bullpup','p90'):
            m.box(-width/2,.0,-R,width,2.6,R+6,'furniture');m.box(-1,-1.2,2,2,1.8,4,'furniture');m.box(-1.05,-1.2,5.7,2.1,3.9,.5,'rubber')
            m.grip(-2,'furniture',-10);m.box(-1,-1.8,-8,2,.3,5.6,'furniture');m.box(-1,-1.8,-8,2,2.7,.3,'furniture')
        elif family=='vector':
            m.box(-1,0,-R,2,2.7,R+1,'furniture');m.box(-1.1,-3.0,-3.3,2.2,3.3,2.4,'furniture');m.grip(.4);m.stock(stock,6)
        elif family=='uzi':
            m.box(-1,0,-R,2,2.4,R+1,'metal');m.grip(-1.1);m.stock(stock,5.5)
            m.box(-.25,2.4,-3.5,.5,.5,1.1,'steel')
        else:
            m.box(-width/2,0,-R,width,2.5,R+1,'metal');m.grip(.25);m.stock(stock,8 if family in ('bolt','dmr','double') else 6.5)
            if family=='ak':m.cylinder(0,2.0,-R,.8,R+1,'z','metal')
            if family=='bolt':m.box(-1.1,-.4,-R-4,2.2,.8,R+5,'furniture')
        # Long, slender barrel with an actual muzzle aperture, gas block and brake.
        barrel_y=1.8;radius=.34 if family not in ('heavy_sniper','double') else .50
        m.cylinder(0,barrel_y,-L,radius,L-R,'z','steel')
        m.cylinder(0,barrel_y,-L-.12,radius*1.25,.55,'z','metal');m.cylinder(0,barrel_y,-L-.135,radius*.65,.012,'z','dark')
        if id=='vss':m.cylinder(0,barrel_y,-L-1,.80,L-R+1.6,'z','metal');m.cylinder(0,barrel_y,-L-1.02,.35,.02,'z','dark')
        if family=='heavy_sniper':
            m.box(-1.2,1.0,-L-1.4,2.4,1.6,2,'steel')
            for x in [-1.21,1.19]:
                for z in [-L-1.1,-L-.5]:m.box(x,1.3,z,.03,.8,.35,'dark')
        handguard_end=R+max(2.0,(L-R)*.58)
        if family in ('pump','shotgun','double'):
            m.cylinder(0,.5,-L+1,.35,L-R-1,'z','metal')
            if family=='double':
                m.cylinder(.65,barrel_y,-L,.5,L-R,'z','steel');m.cylinder(-.65,barrel_y,-L,.5,L-R,'z','steel');m.box(-.25,2.2,-L,.5,.2,L-R,'steel')
            else:
                m.box(-1,-.1,-R-6,2,1.6,5,'furniture')
                for i in range(10):m.box(-1.04,-.12,-R-5.8+i*.47,2.08,1.65,.10,'rubber')
        elif family not in ('uzi','p90'):
            m.box(-1.05,.25,-handguard_end,2.1,2.1,handguard_end-R,'furniture')
            for i in range(int((handguard_end-R)/.6)):
                for x in [-1.065,1.035]:m.box(x,1.0,-handguard_end+.25+i*.6,.03,.55,.28,'dark')
            if family in ('ak','lmg'):m.cylinder(0,2.65,-handguard_end,.22,handguard_end-R,'z','metal')
        if family in ('ar','scar','g36','pdw','heavy_sniper','dmr','lmg'):m.rail(-R,R-1)
        m.sights(L-1,1,'bead' if opt=='bead' else 'iron');m.optic(opt,z=-R+3)
        m.magazine(mag,z=-3.3,length=5.0 if family!='pdw' else 4)
        # Ejection port, charging handle, safety selector, pins and open trigger.
        m.box(width/2+.015,1.1,-5.7,.025,.8,2.1,'dark');m.box(width/2+.04,1.2,-5.5,.035,.5,1.5,'bolt')
        m.box(width/2,1.1,-3.4,.85,.24,.45,'steel');m.box(-width/2-.03,.3,-.5,.04,.25,.9,'steel',rotation=[20,0,0])
        for z in [-1.1,-R+.6]:m.screw(width/2,.4,z)
        if family in ('lmg','heavy_sniper') or id=='rpk':
            for x,angle in [(-.9,-18),(.6,18)]:m.box(x,-4.0,-L+4,.3,5.8,.3,'steel',rotation=[0,0,angle],pivot=[x,1.7,-L+4])
        if family=='lmg':
            m.box(-1.2,2.5,-R+.7,2.4,.4,5,'steel')
            for z in [-R+.5,-R+4]:m.box(-.2,2.8,z,.4,1.2,.4,'metal')
            m.box(-.2,3.8,-R+.5,.4,.4,4.0,'rubber')
            if id=='mg42':
                for i in range(11):
                    for x in [-.65,.60]:m.box(x,1.25,-L+2+i*.75,.05,.8,.45,'dark')
    # Small receiver roll mark and contrasting serial plate, not random ornament.
    if not pistol:
        m.box(-1.001,.7,-R+.6,.025,.5,1.7,'dark')
        for i in range(5):m.box(-1.02,.85,-R+.8+i*.25,.025,.12,.13,'mark')
    bones=[dict(name='rightitem',binding='q.item_slot_to_bone_name(c.item_slot)',pivot=[0,0,0]),dict(name='body',parent='rightitem',pivot=[0,0,0],cubes=m.body),dict(name='magazine',parent='body',pivot=[0,-1,-2],cubes=m.mag)]
    return {'format_version':'1.16.0','minecraft:geometry':[dict(description=dict(identifier='geometry.gh.'+id,texture_width=256,texture_height=256,visible_bounds_width=5,visible_bounds_height=4,visible_bounds_offset=[0,0,0]),bones=bones)]}

# Orthographic renderer for matching inventory icons and model review images.
# Renders actual exported cubes, including their local rotations; no borrowed art.
def rotate(points,angles,pivot):
    import numpy as np
    p=points-np.array(pivot)
    for axis,angle in enumerate(angles):
        a=math.radians(angle);c,s=math.cos(a),math.sin(a)
        M=[[[1,0,0],[0,c,-s],[0,s,c]],[[c,0,s],[0,1,0],[-s,0,c]],[[c,-s,0],[s,c,0],[0,0,1]]][axis]
        p=p@np.array(M).T
    return p+np.array(pivot)
def render(g,geo,size=(512,256),transparent=True):
    import numpy as np
    colors=material_colors(PROFILES[g['id']][3]);allfaces=[]
    # View mostly from the receiver's left side, with visible top and muzzle.
    view=np.array([[.26,0,-.966],[-.23,.97,-.062],[.937,.242,.252]])
    for bone in geo['minecraft:geometry'][0]['bones']:
        for c in bone.get('cubes',[]):
            o=np.array(c['origin']);w,h,l=c['size']
            points=np.array([[x,y,z] for x in [0,w] for y in [0,h] for z in [0,l]],dtype=float)+o
            if 'rotation' in c:points=rotate(points,c['rotation'],c['pivot'])
            points=points@view.T
            uv=c['uv']['north']['uv'];idx=int(uv[1]//64)*4+int(uv[0]//64);base=colors[MATERIALS[idx]]
            for inds,mult in [([0,1,3,2],.64),([4,6,7,5],1.03),([0,4,5,1],.57),([2,3,7,6],1.30),([0,2,6,4],.80),([1,5,7,3],1.0)]:
                poly=points[inds];allfaces.append((float(poly[:,2].mean()),poly[:,:2],shade(base,(mult-1)*90)))
    pts=np.concatenate([p for _,p,_ in allfaces]);lo=pts.min(axis=0);hi=pts.max(axis=0)
    scale=min((size[0]-24)/(hi[0]-lo[0]),(size[1]-24)/(hi[1]-lo[1]));center=(lo+hi)/2
    im=Image.new('RGBA',size,(0,0,0,0) if transparent else (22,28,32,255));d=ImageDraw.Draw(im)
    for _,p,col in sorted(allfaces,key=lambda a:a[0]):
        p=(p-center)*np.array([scale,-scale])+np.array(size)/2
        d.polygon([tuple(x) for x in p],fill=col+(255,))
    return im
