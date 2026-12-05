#!/usr/bin/env python3
"""Validate prepared generated artwork without requiring ignored raw outputs.

This checks files/provenance/archive integrity, not in-game rendering or fidelity
of generated illustrations to real-world weapon designs.
"""
from pathlib import Path
import hashlib
import json
import zipfile

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def check(condition, message):
    if not condition:
        raise ValueError(message)


def main():
    manifest = json.loads((ROOT / 'art/manifest.json').read_text())
    catalog = json.loads((ROOT / 'data/catalog.json').read_text())
    records = manifest['weapons']
    ids = [r['id'] for r in records]
    check(ids == [w['id'] for w in catalog['weapons']], 'Catalog order/IDs differ')
    check(len(ids) == len(set(ids)) == manifest['target_count'] == 50, 'Expected 50 unique IDs')
    available = [r for r in records if r['status'] in ('ready', 'needs_revision')]
    ready = [r for r in records if r['status'] == 'ready']
    check(len(available) == manifest['generated_count'], 'Generated count mismatch')
    check(len(ready) == manifest['ready_count'], 'Ready count mismatch')
    check(len({r['sha256'] for r in available}) == len(available), 'Duplicate artwork')

    for record in available:
        path = ROOT / record['path']
        check(path == ROOT / 'art/weapons' / (record['id'] + '.png'), 'Unexpected PNG path')
        check(hashlib.sha256(path.read_bytes()).hexdigest() == record['sha256'], f'Checksum: {path}')
        with Image.open(path) as image:
            check(image.mode == 'RGBA' and image.size == (768, 512), f'Format/size: {path}')
            check(image.getchannel('A').getextrema() == (0, 255), f'Transparency: {path}')
            bbox = image.getbbox()
            check(bbox and bbox[0] > 0 and bbox[1] > 0 and bbox[2] < 768 and bbox[3] < 512,
                  f'Missing transparent padding: {path}')
        check(record['source_type'] == 'generated_image' and record.get('prompt'), f'Provenance: {path}')
        check(record['orientation'] == 'muzzle_left', f'Orientation metadata: {path}')

    # Batch archives are historical snapshots: compare them to their own embedded
    # checksums, not current artwork (a later batch may replace a rejected draft).
    for batch in manifest['batches']:
        archive = ROOT / batch['archive']
        with zipfile.ZipFile(archive) as z:
            check(z.testzip() is None, f'Corrupt archive: {archive}')
            embedded = json.loads(z.read('manifest.json'))
            items = [r for r in embedded['weapons'] if r['status'] in ('ready', 'needs_revision')]
            check(len(items) == batch['generated'], f'Batch count: {archive}')
            expected = {'manifest.json'} | {'weapons/' + r['id'] + '.png' for r in items}
            check(len(z.namelist()) == len(expected) and set(z.namelist()) == expected,
                  f'Unexpected archive entries: {archive}')
            for record in items:
                check(hashlib.sha256(z.read('weapons/' + record['id'] + '.png')).hexdigest()
                      == record['sha256'], f'Batch checksum: {archive}/{record["id"]}')

    archive = ROOT / 'art/Guns_and_Hunts_AI_art_progress.zip'
    with zipfile.ZipFile(archive) as z:
        check(z.testzip() is None, 'Corrupt cumulative archive')
        check(json.loads(z.read('manifest.json')) == manifest, 'Cumulative manifest mismatch')
        expected = {'manifest.json'} | {'weapons/' + r['id'] + '.png' for r in available}
        check(len(z.namelist()) == len(expected) and set(z.namelist()) == expected,
              'Cumulative archive entries mismatch')
        for record in available:
            check(z.read('weapons/' + record['id'] + '.png') == (ROOT / record['path']).read_bytes(),
                  f'Cumulative PNG mismatch: {record["id"]}')
    print(f'PASS: {len(ready)}/50 ready; {len(available)} unique transparent PNGs; '
          f'{len(manifest["batches"])} historical batches and cumulative archive verified.')


if __name__ == '__main__':
    main()
