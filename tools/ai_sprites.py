"""Build Bedrock textures from the 50 actual generated PNGs, never redrawing guns.

Reload poses transform the entire illustration. No fabricated detached magazine
or hands: the generated images are not layered rigs. The timer/gameplay remain
server-synchronized. Every pose fits the same bottom-right HUD rectangle.
"""
from functools import lru_cache
from pathlib import Path
import hashlib
import json

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FRAME_SIZE = (512, 320)
ICON_SIZE = (256, 256)
FRAME_COUNT = 9
LAYOUT = dict(anchor_from='bottom_right', anchor_to='bottom_right',
              size=['40%', '35%'], offset=[0, '-8%'])
# angle (degrees), downward motion, rightward motion; frame 0 is idle.
POSES = [(0, 0, 0), (-3, 4, 0), (-8, 12, 2), (-12, 20, 4),
         (-10, 24, 6), (-11, 19, 5), (-7, 13, 3), (-4, 7, 1), (-1, 1, 0)]


def weapon_token(index):
    return '§r§0§r§0' + ''.join('§' + c for c in f'{index:02x}') + '§r'


def frame_token(frame):
    return f'§r§1§r§1§{frame:x}§r'


@lru_cache(maxsize=1)
def records():
    manifest = json.loads((ROOT / 'art/manifest.json').read_text())
    if manifest['ready_count'] != 50 or any(r['status'] != 'ready' for r in manifest['weapons']):
        raise ValueError('Build requires all 50 generated images to pass artwork review')
    return {r['id']: r for r in manifest['weapons']}


@lru_cache(maxsize=50)
def artwork(id):
    record = records()[id]
    path = ROOT / record['path']
    if hashlib.sha256(path.read_bytes()).hexdigest() != record['sha256']:
        raise ValueError(f'Generated source checksum mismatch: {id}')
    with Image.open(path) as source:
        image = source.convert('RGBA')
    if image.size != (768, 512):
        raise ValueError(f'Unexpected artwork size: {id}')
    return image.crop(image.getbbox())


def icon(g, index=0):
    image = artwork(g['id']).copy()
    image.thumbnail((232, 232), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', ICON_SIZE)
    canvas.alpha_composite(image, ((256 - image.width) // 2, (256 - image.height) // 2))
    return canvas


def frame(g, pose=0):
    if not 0 <= pose < FRAME_COUNT:
        raise ValueError(f'Invalid reload pose: {pose}')
    image = artwork(g['id']).copy()
    image.thumbnail((420, 180), Image.Resampling.LANCZOS)
    angle, dip, shift = POSES[pose]
    if angle:
        image = image.rotate(angle, Image.Resampling.BICUBIC, expand=True)
    x = (FRAME_SIZE[0] - image.width) // 2 + shift
    y = (FRAME_SIZE[1] - image.height) // 2 + dip
    if x < 0 or y < 0 or x + image.width > 512 or y + image.height > 320:
        raise ValueError(f'Clipped pose: {g["id"]}/{pose}')
    canvas = Image.new('RGBA', FRAME_SIZE)
    canvas.alpha_composite(image, (x, y))
    return canvas


def flat_geometry(g):
    # Only a zero-depth two-sided card for third person / other players.
    return {'format_version': '1.16.0', 'minecraft:geometry': [dict(
        description=dict(identifier='geometry.gh.' + g['id'], texture_width=256,
                         texture_height=256, visible_bounds_width=3,
                         visible_bounds_height=3, visible_bounds_offset=[0, 0, 0]),
        bones=[dict(name='rightitem', binding='q.item_slot_to_bone_name(c.item_slot)', pivot=[0, 0, 0]),
               dict(name='body', parent='rightitem', pivot=[0, 0, 0], cubes=[dict(
                   origin=[-8, -8, 0], size=[16, 16, 0], uv=dict(
                       north=dict(uv=[0, 0], uv_size=[256, 256]),
                       south=dict(uv=[256, 0], uv_size=[-256, 256])))])]) ]}
