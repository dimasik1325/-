#!/usr/bin/env python3
"""Check source-based PNG extrusion and hand registration, not native camera pose."""
import hashlib,json
from pathlib import Path
import unittest
import numpy as np
from PIL import Image
import ai_sprites as sprites
import extruded_models as models
ROOT=Path(__file__).resolve().parent.parent
RP=ROOT/'packs/GunsAndHunts_RP'

class ExtrudedWeaponTests(unittest.TestCase):
    def test_icons_and_model_textures_derive_from_all_50_pngs(self):
        hashes=set()
        for index,g in enumerate(json.loads((ROOT/'data/catalog.json').read_text())['weapons']):
            with Image.open(RP/f'textures/items/{g["id"]}.png') as packed:
                self.assertEqual(packed.tobytes(),sprites.icon(g).tobytes())
            with Image.open(RP/f'textures/entity/{g["id"]}.png') as packed:
                self.assertEqual(packed.size,(256,128));self.assertEqual(packed.mode,'RGBA')
                self.assertEqual(packed.tobytes(),models.texture(g).tobytes())
                hashes.add(hashlib.sha256(packed.tobytes()).hexdigest())
        self.assertEqual(len(hashes),50)

    def test_extruded_geometry_uvs_and_registration(self):
        hashes=set();anchors=json.loads((ROOT/'data/grip_anchors.json').read_text())
        for index,g in enumerate(json.loads((ROOT/'data/catalog.json').read_text())['weapons']):
            geometry=models.geometry(g,index)
            self.assertEqual(json.loads((RP/f'models/entity/{g["id"]}.geo.json').read_text()),geometry)
            bones=geometry['minecraft:geometry'][0]['bones'];anchor,body=bones
            self.assertEqual(anchor['binding'],"q.item_slot_to_bone_name('main_hand')")
            self.assertEqual(anchor['pivot'],[0,24,0]);self.assertEqual(body['parent'],'hand_anchor')
            cubes=body['cubes'];self.assertTrue(1<=len(cubes)<=128)
            for cube in cubes:
                self.assertTrue(all(d>0 for d in cube['size']))
                self.assertEqual(cube['size'][0],models.mesh_data(g['id'])['thickness'])
                self.assertEqual(len(cube['uv']),6)
                for face in cube['uv'].values():
                    for i,limit in [(0,256),(1,128)]:
                        ends=[face['uv'][i],face['uv'][i]+face['uv_size'][i]]
                        self.assertTrue(0<=min(ends)<=max(ends)<=limit)
            gx,gy=models.mesh_data(g['id'])['grip_uv'];x0,y0,x1,y1=models.mesh_data(g['id'])['source_bounds']
            # The chosen source grip point maps to the SAME point as the bound hand pivot.
            u,v=anchors[g['id']]
            self.assertAlmostEqual(gx,x0+(x1-x0)*u);self.assertAlmostEqual(gy,y0+(y1-y0)*v)
            self.assertEqual(models.mesh_data(g['id'])['grip_model'],[0,24,0])
            hashes.add(hashlib.sha256(json.dumps(cubes,sort_keys=True).encode()).hexdigest())
        self.assertEqual(len(hashes),50)

    def test_silhouette_grid_coverage_has_no_missing_or_duplicate_cells(self):
        for g in json.loads((ROOT/'data/catalog.json').read_text())['weapons']:
            alpha=np.asarray(models.texture(g))[:,:,3];n=models.GRID
            mask=(alpha.reshape(128//n,n,256//n,n)>160).mean(axis=(1,3))>=.25
            cover=np.zeros_like(mask,dtype=int)
            for x,y,w,h in models.rectangles(mask):cover[y//n:(y+h)//n,x//n:(x+w)//n]+=1
            self.assertTrue(np.array_equal(cover,mask.astype(int)))

    def test_provenance_and_no_stale_hud_frames(self):
        m=json.loads((ROOT/'art/manifest.json').read_text());i=json.loads((ROOT/'art/integration.json').read_text())
        self.assertTrue(m['integrated_into_addon']);self.assertEqual(m['integration'],i)
        self.assertEqual(i['mode'],'extruded_png_3d');self.assertEqual(i['frames_per_weapon'],0)
        self.assertEqual(i['sources'],{id:r['sha256'] for id,r in sprites.records().items()})
        self.assertEqual(i['artifact_sha256'],hashlib.sha256((ROOT/i['artifact']).read_bytes()).hexdigest())
        self.assertFalse(list((RP/'textures/viewmodels').glob('*.png')))
        self.assertEqual(i['grip_anchors'],json.loads((ROOT/'data/grip_anchors.json').read_text()))

if __name__=='__main__':unittest.main()
