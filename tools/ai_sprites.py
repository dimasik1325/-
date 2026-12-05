"""Lite 2D viewmodels from the actual generated images.

Side artwork is projectively foreshortened toward an upper-left vanishing point,
not regenerated as a physically correct rear view. Icons keep their side view.
Two small poses replace nine large textures per gun to reduce HUD/texture cost.
"""
from functools import lru_cache
from pathlib import Path
import hashlib
import json

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FRAME_SIZE = (256, 192)
ICON_SIZE = (128, 128)
FRAME_COUNT = 2
LAYOUT = dict(anchor_from='bottom_right', anchor_to='bottom_right',
              size=['40%', '35%'], offset=[0, '-8%'])
# Project the source side image into a narrow forward-pointing side plane.
# Order: muzzle top/bottom, stock bottom/top. The far end is smaller and higher.
FORWARD_QUAD = ((88, 16), (73, 43), (211, 174), (239, 104))
RELOAD_QUAD = ((96, 32), (82, 58), (220, 184), (246, 118))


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
    image.thumbnail((112, 112), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', ICON_SIZE)
    canvas.alpha_composite(image, ((128 - image.width) // 2, (128 - image.height) // 2))
    return canvas


def project(image, quad):
    """Inverse homography: each destination corner maps to its source corner."""
    width, height = image.size
    source = [(0, 0), (0, height), (width, height), (width, 0)]
    matrix, values = [], []
    for (x, y), (u, v) in zip(quad, source):
        matrix.extend([[x, y, 1, 0, 0, 0, -u*x, -u*y],
                       [0, 0, 0, x, y, 1, -v*x, -v*y]])
        values.extend([u, v])
    coefficients = np.linalg.solve(np.asarray(matrix), np.asarray(values))
    return image.transform(FRAME_SIZE, Image.Transform.PERSPECTIVE, coefficients,
                           Image.Resampling.BICUBIC)


def frame(g, pose=0):
    if not 0 <= pose < FRAME_COUNT:
        raise ValueError(f'Invalid reload pose: {pose}')
    image = artwork(g['id']).copy()
    image.thumbnail((600, 400), Image.Resampling.LANCZOS)
    return project(image, FORWARD_QUAD if pose == 0 else RELOAD_QUAD)


def flat_geometry(g):
    # Only a zero-depth two-sided card for third person / other players.
    return {'format_version': '1.16.0', 'minecraft:geometry': [dict(
        description=dict(identifier='geometry.gh.' + g['id'], texture_width=128,
                         texture_height=128, visible_bounds_width=3,
                         visible_bounds_height=3, visible_bounds_offset=[0, 0, 0]),
        bones=[dict(name='rightitem', binding='q.item_slot_to_bone_name(c.item_slot)', pivot=[0, 0, 0]),
               dict(name='body', parent='rightitem', pivot=[0, 0, 0], cubes=[dict(
                   origin=[-8, -8, 0], size=[16, 16, 0], uv=dict(
                       north=dict(uv=[0, 0], uv_size=[128, 128]),
                       south=dict(uv=[128, 0], uv_size=[-128, 128])))])]) ]}
