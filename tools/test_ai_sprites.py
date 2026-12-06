#!/usr/bin/env python3
"""Regression checks for native 3D resources and unchanged generated AI icons."""
import hashlib
import json
from pathlib import Path
import unittest
from PIL import Image
import ai_sprites as sprites
import lowpoly_models as models

ROOT=Path(__file__).resolve().parent.parent
RP=ROOT/'packs/GunsAndHunts_RP'

class NativeWeaponTests(unittest.TestCase):
    def test_icons_still_match_all_50_generated_sources(self):
        catalog=json.loads((ROOT/'data/catalog.json').read_text()); hashes=set()
        for g in catalog['weapons']:
            image=sprites.icon(g)
            with Image.open(RP/f'textures/items/{g["id"]}.png') as packed:
                self.assertEqual(packed.size,(128,128));self.assertEqual(packed.tobytes(),image.tobytes())
            hashes.add(hashlib.sha256(image.tobytes()).hexdigest())
        self.assertEqual(len(hashes),50)

    def test_models_are_solid_unique_and_textures_match(self):
        hashes=set();count=0
        for index,g in enumerate(json.loads((ROOT/'data/catalog.json').read_text())['weapons']):
            geometry=models.geometry(g,index)
            self.assertEqual(json.loads((RP/f'models/entity/{g["id"]}.geo.json').read_text()),geometry)
            bones=geometry['minecraft:geometry'][0]['bones']
            cubes=[c for b in bones for c in b.get('cubes',[])];count+=len(cubes)
            self.assertTrue(8<=len(cubes)<=64)
            for cube in cubes:
                self.assertTrue(all(d>0 for d in cube['size']))
                self.assertEqual(len(cube['uv']),6)
                for face in cube['uv'].values():
                    for i in [0,1]:self.assertTrue(0<=face['uv'][i]<face['uv'][i]+face['uv_size'][i]<=64)
            self.assertTrue(min(c['origin'][2] for c in cubes)<-models.PROFILES[g['id']][1])
            hashes.add(hashlib.sha256(json.dumps(bones,sort_keys=True).encode()).hexdigest())
            with Image.open(RP/f'textures/entity/{g["id"]}.png') as image:
                self.assertEqual(image.size,(64,64));self.assertEqual(image.tobytes(),models.texture(g,index).tobytes())
        self.assertEqual(len(hashes),50);self.assertLessEqual(count,50*64)

    def test_provenance_and_no_stale_hud_frames(self):
        manifest=json.loads((ROOT/'art/manifest.json').read_text())
        integration=json.loads((ROOT/'art/integration.json').read_text())
        self.assertTrue(manifest['integrated_into_addon']);self.assertEqual(manifest['integration'],integration)
        self.assertEqual(integration['mode'],'native_3d');self.assertEqual(integration['frames_per_weapon'],0)
        self.assertEqual(integration['sources'],{id:r['sha256'] for id,r in sprites.records().items()})
        self.assertEqual(integration['artifact_sha256'],hashlib.sha256((ROOT/integration['artifact']).read_bytes()).hexdigest())
        self.assertFalse(list((RP/'textures/viewmodels').glob('*.png')))

if __name__=='__main__':unittest.main()
