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
            bones={b['name']:b for b in geometry['minecraft:geometry'][0]['bones']}
            self.assertTrue(all('binding' not in b for b in bones.values()))
            self.assertEqual(bones['rightItem']['pivot'],[-6,15,1])
            self.assertEqual(bones['rightItem']['parent'],'rightArm')
            self.assertEqual(bones['rightArm']['pivot'],[-5,22,0])
            body=bones['weapon_body']
            self.assertEqual(bones['view_alignment']['parent'],'rightItem');
            self.assertEqual(bones['view_alignment']['pivot'],[-6,15,1]);
            self.assertEqual(body['parent'],'view_alignment');self.assertEqual(body['pivot'],[-6,15,1])
            cubes=body['cubes'];self.assertTrue(1<=len(cubes)<=128)
            gx,gy=models.mesh_data(g['id'])['grip_uv']
            for cube in cubes:
                self.assertTrue(all(d>0 for d in cube['size']))
                self.assertEqual(cube['size'][0],models.mesh_data(g['id'])['thickness'])
                self.assertEqual(len(cube['uv']),6)
                # Recover the actual grip from exported vertices and UVs, not
                # the generator's grip_model metadata. Y=24 would fail here.
                u,v=cube['uv']['east']['uv'];uw,vh=cube['uv']['east']['uv_size']
                actual=[cube['origin'][0]+cube['size'][0]/2,
                        cube['origin'][1]+cube['size'][1]-(gy-v)*cube['size'][1]/vh,
                        cube['origin'][2]+(gx-u)*cube['size'][2]/uw]
                # Geometry rounds to five decimals; extrapolating from a 2px
                # edge rectangle amplifies that rounding, well below 0.001 unit.
                np.testing.assert_allclose(actual,[-6,15,1],atol=1e-3,rtol=0)

                for face in cube['uv'].values():
                    for i,limit in [(0,256),(1,128)]:
                        ends=[face['uv'][i],face['uv'][i]+face['uv_size'][i]]
                        self.assertTrue(0<=min(ends)<=max(ends)<=limit)
            gx,gy=models.mesh_data(g['id'])['grip_uv'];x0,y0,x1,y1=models.mesh_data(g['id'])['source_bounds']
            # The chosen source grip point maps to the SAME point as the bound hand pivot.
            u,v=anchors[g['id']]
            self.assertAlmostEqual(gx,x0+(x1-x0)*u);self.assertAlmostEqual(gy,y0+(y1-y0)*v)
            self.assertEqual(models.mesh_data(g['id'])['grip_model'],[-6,15,1])
            hashes.add(hashlib.sha256(json.dumps(cubes,sort_keys=True).encode()).hexdigest())
        self.assertEqual(len(hashes),50)

    def test_silhouette_grid_coverage_has_no_missing_or_duplicate_cells(self):
        for g in json.loads((ROOT/'data/catalog.json').read_text())['weapons']:
            alpha=np.asarray(models.texture(g))[:,:,3];n=models.GRID
            mask=(alpha.reshape(128//n,n,256//n,n)>160).mean(axis=(1,3))>=.25
            cover=np.zeros_like(mask,dtype=int)
            for x,y,w,h in models.rectangles(mask):cover[y//n:(y+h)//n,x//n:(x+w)//n]+=1
            self.assertTrue(np.array_equal(cover,mask.astype(int)))


    def test_rest_pose_is_at_the_hand_not_the_head(self):
        # Independent vanilla player coordinates: hand (-6,15,1), head lower Y=24.
        # This only checks model-space rest registration, not native engine poses.
        for g in json.loads((ROOT/'data/catalog.json').read_text())['weapons']:
            geo=models.geometry(g)['minecraft:geometry'][0]
            bones={b['name']:b for b in geo['bones']}
            chain=[];name='weapon_body'
            while name:
                chain.append(name);name=bones[name].get('parent')
            self.assertEqual(chain,['weapon_body','view_alignment','rightItem','rightArm','body','waist','root'])
            self.assertNotIn('head',chain)
            for cube in bones['weapon_body']['cubes']:
                max_y=15+(cube['origin'][1]+cube['size'][1]-15)*.75
                self.assertLess(max_y,24,'idle weapon mesh intersects the head height')
            self.assertFalse(bones['body'].get('cubes'))


    def test_camera_alignment_reverses_143_direction_and_preserves_lift(self):
        # Independent composition check, NOT an assertion about native FOV/rendering.
        spec=models.POSE_SPEC;numeric=models.FIRST_PERSON_NUMERIC
        arm=models.rotation_matrix([95,-45,115])
        correction=models.rotation_matrix(numeric['rotation'])
        muzzle=arm@correction@np.array([0,0,-1])
        # User observed the old calculated direction pointing toward the camera.
        old_muzzle=models.rotation_matrix([0,8,0])@np.array([0,0,-1])
        target=-old_muzzle
        np.testing.assert_allclose(muzzle,target,atol=1e-7)
        self.assertLess(float(muzzle@old_muzzle),-.999999)
        self.assertLess(abs(float(muzzle[0])),.15)
        lift=arm@np.asarray(numeric['position'])
        np.testing.assert_allclose(lift,[0,2,0],atol=1e-6)
        self.assertEqual(spec['camera_lift'],2)
        for key,values in models.FIRST_PERSON.items():
            for value in values:self.assertTrue(value.startswith('c.is_first_person ? ') and value.endswith(' : 0'))

    def test_provenance_and_no_stale_hud_frames(self):
        m=json.loads((ROOT/'art/manifest.json').read_text());i=json.loads((ROOT/'art/integration.json').read_text())
        self.assertTrue(m['integrated_into_addon']);self.assertEqual(m['integration'],i)
        self.assertEqual(i['mode'],'extruded_png_3d');self.assertEqual(i['frames_per_weapon'],0)
        self.assertEqual(i['sources'],{id:r['sha256'] for id,r in sprites.records().items()})
        self.assertEqual(i['artifact_sha256'],hashlib.sha256((ROOT/i['artifact']).read_bytes()).hexdigest())
        self.assertFalse(list((RP/'textures/viewmodels').glob('*.png')))
        self.assertEqual(i['grip_anchors'],json.loads((ROOT/'data/grip_anchors.json').read_text()))
        self.assertEqual(i['rig_mode'],'player_skeleton');self.assertEqual(i['hand_parent'],'rightItem')

if __name__=='__main__':unittest.main()
