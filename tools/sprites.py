"""Legacy 1.2 pixel-art generator, retained for history; NOT used by build.py.
Original, directly drawn 2D pixel sprites. No 3D rendering or external artwork.
All reload frames share a canvas: the HUD rectangle stays at the bottom right.
"""
import math, random
from PIL import Image, ImageDraw, ImageFilter
from weapon_profiles import PROFILES, FINISH

SIZE=(128,64)
FRAME_COUNT=9  # idle + eight server-synchronized reload poses
LAYOUT=dict(anchor_from='bottom_right',anchor_to='bottom_right',size=['40%','35%'],offset=[0,'-8%'])

def shade(c,n):return tuple(max(0,min(255,x+n)) for x in c)
def weapon_token(index):return '§r§0§r§0'+''.join('§'+c for c in f'{index:02x}')+'§r'
def frame_token(frame):return f'§r§1§r§1§{frame:x}§r'

class Art:
    def __init__(self,finish):
        self.body=Image.new('RGBA',SIZE);self.mag=Image.new('RGBA',SIZE)
        metal,wood=FINISH[finish];self.finish=finish
        self.palette=dict(metal=shade(metal,16),steel=shade(metal,48),furniture=wood,rubber=(28,30,33),dark=(12,16,21),brass=(213,172,78),glass=(64,177,189),mark=(200,199,174))
    def draw(self,part):return ImageDraw.Draw(self.mag if part=='mag' else self.body)
    def box(self,rect,mat='metal',part='body'):
        d=self.draw(part);c=self.palette[mat];x0,y0,x1,y1=map(round,rect)
        if x1<x0 or y1<y0:return
        d.rectangle((x0,y0,x1,y1),fill=c,outline=self.palette['dark'])
        if x1-x0>2 and y1-y0>2:
            d.line((x0+1,y0+1,x1-1,y0+1),fill=shade(c,32));d.line((x0+1,y1-1,x1-1,y1-1),fill=shade(c,-24))
    def poly(self,points,mat='metal',part='body'):
        d=self.draw(part);c=self.palette[mat];d.polygon(points,fill=c,outline=self.palette['dark'])
        if len(points)>2:d.line([points[0],points[1]],fill=shade(c,28))
    def line(self,points,mat='steel',part='body',width=1):self.draw(part).line(points,fill=self.palette[mat],width=width)
    def grip(self,x,y=32,wood=False):
        self.poly([(x,y),(x+9,y),(x+7,y+16),(x-2,y+16)],'furniture' if wood else 'rubber')
        for i in range(4):self.line([(x+1,y+4+i*3),(x+5,y+4+i*3)],'metal')
        # Open trigger guard; transparent pixels really remain transparent.
        self.line([(x+9,y+1),(x+17,y+1),(x+15,y+9),(x+8,y+9),(x+9,y+1)],'metal')
        self.line([(x+12,y+1),(x+11,y+5)],'steel')
    def stock(self,x,kind='solid'):
        if kind=='none':return
        if kind in ('wire','skeleton','thumbhole'):
            self.line([(x-25,26),(x-1,26)],'steel',width=2);self.line([(x-25,36),(x-1,30)],'metal',width=2)
            self.box((x-27,25,x-24,38),'rubber')
            if kind=='thumbhole':self.poly([(x-24,27),(x-10,28),(x-10,34),(x-24,37)],'furniture')
        elif kind in ('telescopic','sliding'):
            self.box((x-24,26,x,29),'steel');self.poly([(x-27,25),(x-10,25),(x-10,33),(x-26,39)],'furniture');self.box((x-29,25,x-27,39),'rubber')
        else:
            self.poly([(x-29,26),(x-16,26),(x-1,29),(x,33),(x-27,40)],'furniture');self.box((x-31,26,x-28,40),'rubber')
            self.line([(x-25,28),(x-17,28),(x-6,30)],'steel')
            if kind=='folding':self.box((x-3,27,x,34),'steel')
    def optic(self,x,kind='scope'):
        if kind=='scope':
            self.box((x+5,17,x+8,22),'metal');self.box((x+21,17,x+24,22),'metal')
            self.box((x,12,x+28,17),'metal');self.box((x-2,10,x+3,19),'rubber');self.box((x+25,9,x+32,19),'metal')
            self.line([(x+31,11),(x+31,17)],'glass');self.box((x+13,9,x+17,12),'steel')
        elif kind=='carry':
            self.line([(x,21),(x+2,14),(x+23,14),(x+25,21)],'metal',width=2);self.line([(x+3,16),(x+21,16)],'steel')
        elif kind=='reflex':
            self.line([(x,21),(x+1,15),(x+9,15),(x+11,21)],'metal',width=2);self.line([(x+3,17),(x+7,17)],'glass');self.draw('body').point((x+5,18),fill=(230,75,57))
    def magazine(self,x,kind,length=18):
        if kind in ('tube','shells','internal'):
            self.box((x,30,x+4,32),'brass','mag');return
        if kind=='cylinder':
            self.poly([(x,23),(x+3,20),(x+13,20),(x+15,23),(x+15,31),(x+12,34),(x+3,34),(x,31)],'steel','mag')
            for y in [23,27,31]:self.line([(x+2,y),(x+12,y)],'dark','mag')
            return
        if kind=='top':
            self.box((x-8,17,x+28,21),'furniture','mag')
            for i in range(8):self.line([(x-5+i*4,18),(x-4+i*4,20)],'brass','mag')
            return
        if kind=='helical':
            self.box((x,32,x+30,38),'furniture','mag')
            for i in range(9):self.line([(x+2+i*3,33),(x+2+i*3,36)],'steel','mag')
            return
        if kind in ('drum','box','belt'):
            if kind=='drum':
                d=self.draw('mag');d.ellipse((x-2,33,x+17,51),fill=self.palette['metal'],outline=self.palette['dark']);d.ellipse((x+3,37,x+12,46),outline=self.palette['steel'])
            else:
                self.box((x-3,32,x+13,50),'furniture','mag')
                for i in range(5):self.line([(x+i*3,33),(x+i*3,36)],'brass','mag')
                self.line([(x,39),(x+10,39),(x+10,47),(x,47),(x,39)],'metal','mag')
            return
        if kind=='curved':
            self.poly([(x,32),(x+8,32),(x+9,39),(x+14,48),(x+10,51),(x+4,46),(x+1,40)],'metal','mag')
            self.line([(x+3,35),(x+4,40),(x+9,47)],'steel','mag');self.line([(x+6,35),(x+7,40),(x+12,47)],'dark','mag')
        else:
            self.poly([(x,32),(x+9,32),(x+7,32+length),(x-1,32+length)],'metal','mag')
            for i in [2,5]:self.line([(x+i,35),(x+i-1,29+length)],'steel','mag')
        self.line([(x,32+length),(x+8,32+length)],'rubber','mag',width=2)

def layers(g,index=0):
    id=g['id'];family,L,R,finish,stock,mag,opt=PROFILES[id];a=Art(finish);d=a.draw('body')
    if family in ('pistol','revolver'):
        x0=27;x1=103 if id=='deagle' else 95 if id in ('beretta92','python') else 88
        a.grip(45,31,wood=finish in ('wood','blued'));a.poly([(30,28),(77,28),(79,34),(49,35),(38,32)],'furniture')
        if family=='revolver':
            a.line([(40,22),(75,22)],'steel',width=3);a.box((37,23,44,32),'metal');a.box((68,24,102,28),'steel')
            a.box((71,29,99,31),'metal');a.poly([(39,22),(36,17),(41,16),(44,23)],'steel');a.magazine(49,'cylinder')
            a.box((97,21,100,24),'metal')
        else:
            a.box((x0,21,x1,29),'steel');a.box((x1,24,x1+4,28),'metal');a.box((x0+3,19,x0+6,21),'dark');a.box((x1-6,19,x1-3,21),'dark')
            a.box((65,23,77,26),'dark');a.line([(66,24),(72,24)],'brass')
            for i in range(6):a.line([(31+i*2,23),(31+i*2,27)],'dark')
            if id=='beretta92':a.line([(56,21),(88,21)],'dark',width=2);a.line([(57,22),(88,22)],'metal')
            if id=='glock18':a.box((36,28,39,30),'metal')
            a.magazine(47,'straight',length=21 if mag=='extended' else 16)
    else:
        rear=43;front=79;muzzle=120 if L>23 else 116 if L>18 else 108 if L>13 else 97
        if family in ('bullpup','p90'):
            a.poly([(13,24),(28,21),(75,21),(87,25),(84,34),(15,36)],'furniture');a.box((12,25,16,39),'rubber')
            a.grip(61,33);a.line([(71,33),(82,33),(78,43),(68,43)],'furniture',width=2);a.magazine(35 if mag=='rear' else 42,mag)
            front=86
        elif family=='uzi':
            a.stock(46,stock);a.box((42,21,79,32),'metal');a.grip(53,32);a.box((60,18,66,21),'steel');a.magazine(56,'straight',length=23 if id=='mac10' else 18)
        elif family=='vector':
            a.stock(43,stock);a.poly([(42,22),(76,22),(80,32),(63,36),(59,44),(48,43)],'furniture');a.grip(42,33);a.magazine(66,'straight',length=23)
        else:
            a.stock(rear,stock);a.box((rear,23,front,33),'metal');a.grip(46,33)
            a.magazine(65,mag,length=18 if g['category']!='pistol' else 15)
        # Receiver pins, dust cover, selector and ejection port.
        a.line([(46,25),(73,25)],'steel');a.box((62,27,71,30),'dark');a.line([(64,28),(69,28)],'steel');a.line([(53,31),(57,29)],'steel')
        a.line([(front,27),(muzzle,27)],'dark',width=4);a.line([(front,26),(muzzle-1,26)],'steel')
        a.box((muzzle-2,24,muzzle+2,29),'metal');a.line([(muzzle+2,25),(muzzle+2,28)],'dark')
        end=max(front+3,muzzle-12)
        if family in ('pump','shotgun','double'):
            a.line([(77,31),(muzzle-4,31)],'steel',width=3)
            if family=='double':a.line([(75,23),(muzzle,23)],'steel',width=3)
            else:
                a.box((82,28,102,35),'furniture')
                for i in range(8):a.line([(84+i*2,29),(84+i*2,34)],'rubber')
        elif family not in ('uzi','p90'):
            a.box((front-2,24,end,31),'furniture')
            for i in range(max(1,(end-front)//4)):a.box((front+i*4,26,front+i*4+1,28),'dark')
            if family in ('ak','lmg'):a.line([(75,22),(end,22),(end+2,25)],'steel',width=2)
        a.box((muzzle-8,21,muzzle-6,26),'metal');a.box((46,20,48,23),'metal');a.optic(52,opt)
        if id=='vss':a.box((83,23,116,31),'metal');a.line([(86,24),(112,24)],'steel')
        if family=='heavy_sniper':
            a.box((115,22,125,29),'metal');a.line([(118,24),(119,27)],'dark');a.line([(122,24),(123,27)],'dark')
        if family in ('lmg','heavy_sniper') or id=='rpk':
            a.line([(101,29),(95,49),(101,49)],'steel',width=2);a.line([(102,29),(111,46),(115,46)],'dark',width=2)
        if family=='lmg':
            a.box((49,21,78,23),'steel');a.line([(57,21),(57,17),(69,17),(69,21)],'metal',width=2)
            if id=='mg42':
                for i in range(7):a.box((84+i*3,25,85+i*3,28),'dark')
    # Subtle original pixel wear, confined to opaque painted pixels.
    rng=random.Random(3000+index)
    for im in [a.body,a.mag]:
        px=im.load()
        for y in range(SIZE[1]):
            for x in range(SIZE[0]):
                color=px[x,y]
                if color[3] and rng.random()<.08:px[x,y]=shade(color[:3],rng.choice([-5,6]))+(255,)
    return a.body,a.mag

def compose(body,mag,frame=0):
    canvas=Image.new('RGBA',(128,80))
    if frame==0:angle=0;dip=0;mx=my=0
    else:
        t=(frame-1)/7
        lift=math.sin(math.pi*t)
        angle=-12*lift;dip=round(6*lift)
        away=math.sin(math.pi*min(1,max(0,(t-.10)/.75)))
        mx=round(-3*away);my=round(16*away)
    temp=Image.new('RGBA',(128,80));temp.alpha_composite(body,(0,6));temp.alpha_composite(mag,(mx,6+my))
    temp=temp.rotate(angle,Image.Resampling.NEAREST,center=(48,42),expand=False)
    canvas.alpha_composite(temp,(0,dip));return canvas.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

def icon(g,index=0):
    body,mag=layers(g,index);im=Image.new('RGBA',(128,128));im.alpha_composite(body,(0,28));im.alpha_composite(mag,(0,28));return im

def flat_geometry(g):
    # Only a zero-depth, two-sided card for third person / other players.
    return {'format_version':'1.16.0','minecraft:geometry':[dict(description=dict(identifier='geometry.gh.'+g['id'],texture_width=128,texture_height=128,visible_bounds_width=3,visible_bounds_height=3,visible_bounds_offset=[0,0,0]),bones=[dict(name='rightitem',binding='q.item_slot_to_bone_name(c.item_slot)',pivot=[0,0,0]),dict(name='body',parent='rightitem',pivot=[0,0,0],cubes=[dict(origin=[-8,-8,0],size=[16,16,0],uv=dict(north=dict(uv=[0,0],uv_size=[128,128]),south=dict(uv=[128,0],uv_size=[-128,128])))]),dict(name='magazine',parent='body',pivot=[0,0,0])])]}
