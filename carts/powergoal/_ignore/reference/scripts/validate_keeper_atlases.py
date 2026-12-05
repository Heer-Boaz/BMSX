#!/usr/bin/env python3
"""Validate every keeper atlas crop and every family/direction/LOD lookup."""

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
    crop_count = lookup_count = 0
    for word, variant in manifest['render_variants'].items():
        for graphic in variant['graphics'].values():
            width, height, rgba = pages[graphic['atlas']]
            x, y, crop_width, crop_height = graphic['rect']
            if min(x, y) < 0 or x + crop_width > width or y + crop_height > height:
                raise AssertionError(f'Graphic {graphic["graphic_id"]} exceeds its atlas')
            cropped = b''.join(rgba[((y + row) * width + x) * 4:((y + row) * width + x + crop_width) * 4]
                               for row in range(crop_height))
            if hashlib.sha256(cropped).hexdigest() != graphic['native_rgba_sha256']:
                raise AssertionError(f'Atlas pixels differ for graphic {graphic["graphic_id"]}, word {word}')
            if graphic['render_word'] != int(word):
                raise AssertionError('Render-word lookup differs from its atlas record')
            crop_count += 1
    for family in manifest['families'].values():
        if 'shadow' in family:
            shadow=family['shadow']
            if str(shadow['graphic_id']) not in manifest['render_variants'][str(shadow['render_word'])]['graphics']:
                raise AssertionError('Family refers to a missing ground shadow')
            lookup_count += 1
        for variant in family['variants']:
            for entry in variant['entries']:
                for direction in range(family['directions']):
                    for word in family['render_words']:
                        if str(entry['graphic_id'] + direction) not in manifest['render_variants'][str(word)]['graphics']:
                            raise AssertionError('Family refers to a missing pose')
                        lookup_count += 1
            for graphic in variant.get('overlay_entries', []):
                for direction in range(family['directions']):
                    if str(graphic + direction) not in manifest['render_variants']['0']['graphics']:
                        raise AssertionError('Family refers to a missing held-ball overlay')
                    lookup_count += 1
    goal_lookups=0
    for program in manifest.get('goal_keeper_support',{}).get('programs',{}).values():
        for base in program['bases']:
            for entry in program['entries']:
                for direction in range(program['directions']):
                    for word in program['render_words']:
                        graphic=(base+entry['pose_offset']+direction)&65535
                        assert str(graphic) in manifest['render_variants'][str(word)]['graphics']
                        goal_lookups+=1
    if manifest['graphics'] != manifest['render_variants']['5']['graphics']:
        raise AssertionError('Default graphic lookup differs from render word 5')
    report = {'all_passed': True, 'atlas_crops_checked': crop_count, 'family_lookups_checked': lookup_count,
              'goal_keeper_support_lookups_checked':goal_lookups,
              'atlas_files_checked': len(pages),
              'scope': 'Every packed crop equals its original composed RGBA hash; every family/direction/LOD/render-word lookup exists. Runtime palette changes are separate.'}
    (directory / 'packing-validation.json').write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--atlases', type=Path, default=ROOT / 'build/pwrgoal/keeper-animations/atlases')
    args = parser.parse_args()
    print(json.dumps(validate(args.atlases), indent=2))
