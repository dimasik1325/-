"""Extrude the alpha silhouettes of the actual AI PNGs into solid textured meshes.

Sides retain the source illustration; edge faces have sampled opaque colours.
This is shallow 3D extrusion, not reconstruction of unseen top/rear surfaces.
Grip anchors register each silhouette in the standard player rightItem skeleton,
not the bound-bone coordinate system used in 1.4.1.
"""
from functools import lru_cache
from copy import deepcopy
from pathlib import Path
import json
import math
import numpy as np
from PIL import Image, ImageDraw
import ai_sprites
from weapon_profiles import PROFILES

ROOT=Path(__file__).resolve().parent.parent
TEXTURE_SIZE=(256,128)
MAX_CUBES=128
GRID=2
# Player skeleton coordinates, not bound-bone coordinates. Vanilla rightItem
# is at (-6,15,1); Y=24 is the head/body pivot, NOT the grip/hand pivot.
HAND_PIVOT=[-6,15,1]
HAND_PARENT='rightItem'
RIG_MODE='player_skeleton'
RIG_BONES=[
    dict(name='root',pivot=[0,0,0]),
    dict(name='waist',parent='root',pivot=[0,12,0]),
    dict(name='body',parent='waist',pivot=[0,24,0]),
    dict(name='rightArm',parent='body',pivot=[-5,22,0]),
    dict(name='rightItem',parent='rightArm',pivot=[-6,15,1]),
]
# Model-space hand registration, not an experimentally verified camera position.
HOLD=dict(scale=[0.75,0.75,0.75],position=[0,0,0],rotation=[0,0,0])


def rotation_matrix(angles):
    """XYZ Euler in model space (Rz @ Ry @ Rx)."""
    result=np.eye(3)
    for axis,angle in enumerate(angles):
        a=math.radians(angle);c,s=math.cos(a),math.sin(a)
        matrix=np.eye(3);j,k=(axis+1)%3,(axis+2)%3
        matrix[j,j]=matrix[k,k]=c;matrix[j,k]=-s;matrix[k,j]=s
        result=matrix@result
    return result


def first_person_alignment():
    spec=json.loads((ROOT/'data/first_person_pose.json').read_text())
    arm=rotation_matrix(spec['guide_arm_rotation'])
    target=rotation_matrix(spec['camera_aim_rotation'])
    correction=arm.T@target
    angles=[math.degrees(math.atan2(correction[2,1],correction[2,2])),
            math.degrees(math.asin(-float(np.clip(correction[2,0],-1,1)))),
            math.degrees(math.atan2(correction[1,0],correction[0,0]))]
    lift=arm.T@np.array([0,spec['camera_lift'],0])
    numeric=dict(rotation=[round(a,6) for a in angles],position=[round(float(v),6) for v in lift])
    animation={key:[f'c.is_first_person ? {v:.6f} : 0' for v in values] for key,values in numeric.items()}
    return spec,numeric,animation


POSE_SPEC,FIRST_PERSON_NUMERIC,FIRST_PERSON=first_person_alignment()



@lru_cache(maxsize=50)
def texture_for_id(id):
    image=ai_sprites.artwork(id).copy()
    image.thumbnail((248,120),Image.Resampling.LANCZOS)
    canvas=Image.new('RGBA',TEXTURE_SIZE)
    canvas.alpha_composite(image,((256-image.width)//2,(128-image.height)//2))
    return canvas


def texture(g,index=0):return texture_for_id(g['id']).copy()


def rectangles(mask):
    """Greedy cover of occupied grid cells; preserve all covered holes/alpha faces."""
    remaining=mask.copy();result=[]
    height,width=remaining.shape
    for y in range(height):
        for x in range(width):
            if not remaining[y,x]:continue
            w=1
            while x+w<width and remaining[y,x+w]:w+=1
            h=1
            while y+h<height and remaining[y+h,x:x+w].all():h+=1
            remaining[y:y+h,x:x+w]=False
            result.append((x*GRID,y*GRID,w*GRID,h*GRID))
    return result


@lru_cache(maxsize=50)
def mesh_data(id):
    image=texture_for_id(id);pixels=np.asarray(image)
    alpha=pixels[:,:,3]
    mask=(alpha.reshape(128//GRID,GRID,256//GRID,GRID)>160).mean(axis=(1,3))>=.25
    boxes=rectangles(mask)
    if not 1<=len(boxes)<=MAX_CUBES:raise ValueError(f'Extrusion budget: {id}/{len(boxes)}')
    bounds=image.getbbox();x0,y0,x1,y1=bounds
    anchors=json.loads((ROOT/'data/grip_anchors.json').read_text())
    u,v=anchors[id]
    gx=x0+(x1-x0)*u;gy=y0+(y1-y0)*v
    # Source muzzle is LEFT: smaller texture U becomes more negative local Z.
    length=14 if PROFILES[id][0] in ('pistol','revolver') else min(29,PROFILES[id][1]+4)
    scale=length/(x1-x0)
    thickness=1.25 if PROFILES[id][0] in ('pistol','revolver') else 1.55
    cubes=[]
    for x,y,w,h in boxes:
        region=alpha[y:y+h,x:x+w]
        points=np.argwhere(region>200)
        if not len(points):points=np.argwhere(region>0)
        nearest=min(points,key=lambda p:(p[0]-h/2)**2+(p[1]-w/2)**2)
        sample=[int(x+nearest[1]),int(y+nearest[0])]
        uv={face:dict(uv=sample,uv_size=[1,1]) for face in ['north','south','up','down']}
        uv['east']=dict(uv=[x,y],uv_size=[w,h])
        uv['west']=dict(uv=[x+w,y],uv_size=[-w,h])
        cubes.append(dict(origin=[HAND_PIVOT[0]-thickness/2,round(HAND_PIVOT[1]+(gy-y-h)*scale,5),round(HAND_PIVOT[2]+(x-gx)*scale,5)],
                          size=[thickness,round(h*scale,5),round(w*scale,5)],uv=uv))
    return dict(cubes=cubes,grip_uv=[gx,gy],grip_model=HAND_PIVOT.copy(),thickness=thickness,
                source_bounds=list(bounds),grid=GRID)


def muzzle_offset(id):
    """Estimate the rendered barrel from the source-left PNG tip + standard rig.

    Output is camera right/up/forward in blocks, not native bone telemetry.
    """
    data=mesh_data(id)
    front=min(c['origin'][2] for c in data['cubes'])
    tips=[c for c in data['cubes'] if abs(c['origin'][2]-front)<1e-4]
    # Area-weighted centre across the foremost opaque slice, not a stock corner.
    y=sum((c['origin'][1]+c['size'][1]/2)*c['size'][1] for c in tips)/sum(c['size'][1] for c in tips)
    tip=np.array([HAND_PIVOT[0],y,front]);grip=np.array(HAND_PIVOT)
    arm=np.array([-5,22,0]);rotation=rotation_matrix(POSE_SPEC['guide_arm_rotation'])
    aligned=grip+rotation_matrix(FIRST_PERSON_NUMERIC['rotation'])@((tip-grip)*HOLD['scale'])+FIRST_PERSON_NUMERIC['position']
    # Vanilla rightItem z adjustment and arm translation in first-person.empty_hand.
    rendered=arm+rotation@(aligned+[0,0,-1]-arm)+[13.5,-10,12]
    return [round(float(rendered[0]/16),6),round(float((rendered[1]-26)/16),6),round(float(rendered[2]/16),6)]


def geometry(g,index=0):
    data=mesh_data(g['id'])
    return {'format_version':'1.16.0','minecraft:geometry':[dict(
        description=dict(identifier='geometry.gh.'+g['id'],texture_width=256,texture_height=128,
                         visible_bounds_width=5,visible_bounds_height=5,visible_bounds_offset=[0,1.5,0]),
        bones=deepcopy(RIG_BONES)+[
            dict(name='view_alignment',parent=HAND_PARENT,pivot=HAND_PIVOT.copy()),
            dict(name='weapon_body',parent='view_alignment',pivot=HAND_PIVOT.copy(),cubes=data['cubes'])])]}


def preview(g,index=0,angles=(-12,145,0),size=(768,480)):
    """Textured orthographic mesh review with z-buffer (not a game screenshot)."""
    from lowpoly_models import rotate
    image=texture_for_id(g['id']);tex=np.asarray(image)
    faces=[]
    for c in mesh_data(g['id'])['cubes']:
        o=np.asarray(c['origin']);w,h,d=c['size']
        vertices=np.asarray([[x,y,z] for x in [0,w] for y in [0,h] for z in [0,d]])+o
        vertices=rotate(vertices,angles,HAND_PIVOT)
        # east/west faces map source U to Z and source V down along -Y.
        for name,inds,shade in [('west',[3,2,0,1],.82),('east',[6,7,5,4],1),
                                ('north',[6,2,0,4],.7),('south',[3,7,5,1],.8),
                                ('up',[2,6,7,3],1.12),('down',[0,1,5,4],.6)]:
            faces.append((vertices[inds],c['uv'][name],shade))
    all_points=np.vstack([f[0][:,:2] for f in faces]);lo=all_points.min(axis=0);hi=all_points.max(axis=0)
    scale=min((size[0]-70)/(hi[0]-lo[0]),(size[1]-90)/(hi[1]-lo[1]));center=(hi+lo)/2
    output=np.zeros((size[1],size[0],3),dtype=np.uint8);output[:]=[25,37,45]
    depth=np.full((size[1],size[0]),-np.inf)
    for vertices,uv,shade in faces:
        screen=vertices.copy();screen[:,0]=(screen[:,0]-center[0])*scale+size[0]/2
        screen[:,1]=-(screen[:,1]-center[1])*scale+size[1]/2
        u,v=uv['uv'];uw,vh=uv['uv_size'];coords=np.array([[u,v],[u+uw,v],[u+uw,v+vh],[u,v+vh]],float)
        for tri in [[0,1,2],[0,2,3]]:
            p=screen[tri];tc=coords[tri]
            xmin=max(0,int(p[:,0].min()));xmax=min(size[0]-1,int(math.ceil(p[:,0].max())))
            ymin=max(0,int(p[:,1].min()));ymax=min(size[1]-1,int(math.ceil(p[:,1].max())))
            if xmin>xmax or ymin>ymax:continue
            xx,yy=np.meshgrid(np.arange(xmin,xmax+1)+.5,np.arange(ymin,ymax+1)+.5)
            den=(p[1,1]-p[2,1])*(p[0,0]-p[2,0])+(p[2,0]-p[1,0])*(p[0,1]-p[2,1])
            if abs(den)<1e-8:continue
            a=((p[1,1]-p[2,1])*(xx-p[2,0])+(p[2,0]-p[1,0])*(yy-p[2,1]))/den
            b=((p[2,1]-p[0,1])*(xx-p[2,0])+(p[0,0]-p[2,0])*(yy-p[2,1]))/den
            cc=1-a-b;z=a*p[0,2]+b*p[1,2]+cc*p[2,2]
            tu=np.clip((a*tc[0,0]+b*tc[1,0]+cc*tc[2,0]).astype(int),0,255)
            tv=np.clip((a*tc[0,1]+b*tc[1,1]+cc*tc[2,1]).astype(int),0,127)
            samples=tex[tv,tu];sub=depth[ymin:ymax+1,xmin:xmax+1]
            visible=(a>=0)&(b>=0)&(cc>=0)&(z>sub)&(samples[:,:,3]>128)
            sub[visible]=z[visible]
            out=output[ymin:ymax+1,xmin:xmax+1];out[visible]=np.clip(samples[:,:,:3][visible]*shade,0,255).astype(np.uint8)
    result=Image.fromarray(output);ImageDraw.Draw(result).text((14,14),'EXTRUDED PNG MESH - NOT A MINECRAFT SCREENSHOT',fill='#d8decf')
    return result
