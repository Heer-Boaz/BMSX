#!/usr/bin/env python3
"""Check every exported atlas rectangle against its pre-packing RGBA hash."""

import argparse
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools.verify_sprite_captures import read_png_rgba


def validate(directory: Path) -> dict:
    manifest = json.loads((directory / 'atlases.json').read_text())
    pages = {page['file']: read_png_rgba(directory / page['file']) for page in manifest['atlases']}
    for graphic in manifest['graphics'].values():
        width, height, rgba = pages[graphic['atlas']]
        x, y, crop_width, crop_height = graphic['rect']
        if min(x, y) < 0 or x + crop_width > width or y + crop_height > height:
            raise AssertionError(f'Graphic {graphic["graphic_id"]} exceeds its atlas')
        cropped = b''.join(rgba[((y + row) * width + x) * 4:
                               ((y + row) * width + x + crop_width) * 4]
                           for row in range(crop_height))
        if hashlib.sha256(cropped).hexdigest() != graphic['native_rgba_sha256']:
            raise AssertionError(f'Atlas pixels differ for graphic {graphic["graphic_id"]}')
    ball = manifest['ball']
    width, height, rgba = read_png_rgba(directory / ball['atlas'])
    if ball['rect'] != [0, 0, width, height] or hashlib.sha256(rgba).hexdigest() != ball['native_rgba_sha256']:
        raise AssertionError('Standalone ball image differs from its manifest')
    report = {'atlas_crops_checked': len(manifest['graphics']), 'ball_images_checked': 1,
              'all_passed': True,
              'scope': 'Every atlas lookup exactly matches its original composed RGBA hash; aliases use their final lookup location'}
    (directory / 'packing-validation.json').write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--atlases', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(validate(args.atlases), indent=2))
