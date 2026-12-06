#!/usr/bin/env python3
"""Regression checks: packed textures actually derive from the generated sources."""
import hashlib
import json
from pathlib import Path
import unittest
from PIL import Image
import ai_sprites as sprites

ROOT = Path(__file__).resolve().parent.parent
RP = ROOT / 'packs/GunsAndHunts_RP'


class GeneratedSpriteTests(unittest.TestCase):
    def test_all_packed_icons_and_frames_match_generated_sources(self):
        catalog = json.loads((ROOT / 'data/catalog.json').read_text())
        idle_hashes = set()
        for gun in catalog['weapons']:
            with self.subTest(weapon=gun['id']):
                icon = sprites.icon(gun)
                with Image.open(RP / f'textures/items/{gun["id"]}.png') as packed:
                    self.assertEqual(packed.size, sprites.ICON_SIZE)
                    self.assertEqual(packed.tobytes(), icon.tobytes())
                poses = set()
                for pose in range(sprites.FRAME_COUNT):
                    image = sprites.frame(gun, pose)
                    with Image.open(RP / f'textures/viewmodels/{gun["id"]}_{pose}.png') as packed:
                        self.assertEqual(packed.size, sprites.FRAME_SIZE)
                        self.assertEqual(packed.tobytes(), image.tobytes())
                    bbox = image.getbbox()
                    self.assertIsNotNone(bbox)
                    self.assertTrue(0 < bbox[0] < bbox[2] < 256)
                    self.assertTrue(0 < bbox[1] < bbox[3] < 192)
                    self.assertEqual(image.getchannel('A').getextrema(), (0, 255))
                    checksum = hashlib.sha256(image.tobytes()).hexdigest()
                    poses.add(checksum)
                    if pose == 0:
                        idle_hashes.add(checksum)
                self.assertEqual(len(poses), 2, 'Reload poses must be distinct')
        self.assertEqual(len(idle_hashes), 50)

    def test_integration_provenance(self):
        manifest = json.loads((ROOT / 'art/manifest.json').read_text())
        integration = json.loads((ROOT / 'art/integration.json').read_text())
        self.assertTrue(manifest['integrated_into_addon'])
        self.assertEqual(manifest['integration'], integration)
        self.assertEqual(integration['sources'], {id: r['sha256'] for id, r in sprites.records().items()})
        self.assertEqual(integration['artifact_sha256'], hashlib.sha256((ROOT / integration['artifact']).read_bytes()).hexdigest())
        self.assertEqual(integration['version'], json.loads((ROOT / 'data/catalog.json').read_text())['version'])
        self.assertEqual(integration['layout'], sprites.LAYOUT)

    def test_forward_projection_constraints(self):
        for quad in [sprites.FORWARD_QUAD, sprites.RELOAD_QUAD]:
            far_top, far_bottom, near_bottom, near_top = quad
            far_center = [(far_top[i] + far_bottom[i]) / 2 for i in [0, 1]]
            near_center = [(near_top[i] + near_bottom[i]) / 2 for i in [0, 1]]
            self.assertLess(far_center[0], near_center[0])
            self.assertLess(far_center[1], near_center[1])
            far_size = sum((far_top[i] - far_bottom[i])**2 for i in [0, 1])
            near_size = sum((near_top[i] - near_bottom[i])**2 for i in [0, 1])
            self.assertLess(far_size, near_size)

    def test_invalid_pose_rejected(self):
        for pose in [-1, 2]:
            with self.assertRaises(ValueError):
                sprites.frame({'id': 'ak47'}, pose)


if __name__ == '__main__':
    unittest.main()
