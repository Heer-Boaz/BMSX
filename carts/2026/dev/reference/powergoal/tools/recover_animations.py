#!/usr/bin/env python3
"""Export the recovered ROM graphics catalog and one eight-direction run family."""

import argparse
import html
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from powergoal.animations import export_fielder_run, export_sequence, graphic_catalog, read_sequence


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rom', type=Path, required=True)
    parser.add_argument('--sprite-indices', type=Path, required=True)
    parser.add_argument('--palette', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    rom, indices, palette = args.rom.read_bytes(), args.sprite_indices.read_bytes(), args.palette.read_bytes()
    args.out.mkdir(parents=True, exist_ok=True)
    catalog = graphic_catalog(rom)
    (args.out / 'graphic-records.json').write_text(json.dumps(catalog, indent=2) + '\n')
    directions = []
    for direction in range(8):
        directory = f'fielder-run-01660c-facing{direction}'
        clip = export_fielder_run(rom, indices, palette, args.out / directory,
                                  direction=direction, render_word=0)
        record = {'direction': direction, 'directory': directory,
                  'frames': len(clip['frames']), 'cycle_ticks': clip['cycle_ticks'],
                  'status': 'ROM-derived; no dedicated full runtime cycle checked for this direction'}
        validation = args.out / 'fielder-run-validation/validation.json'
        if direction == 7 and validation.exists():
            verified = json.loads(validation.read_text())
            observed_hashes = {(pose['graphic_id'], pose['native_rgba_sha256'])
                               for pose in verified.get('poses', [])}
            images_match = all((frame['graphic']['graphic_id'], frame['source_graphic_rgba_sha256'])
                                in observed_hashes for frame in clip['frames'])
            if (verified.get('all_checks_passed') and verified.get('routine_address') == 0x1660c
                    and images_match):
                record['status'] = 'Complete cycle verified against original RAM, native sprite blocks and screenshots'
                record['validation'] = '../fielder-run-validation/validation.json'
                clip['status'] = record['status']
                clip['runtime_validation'] = record['validation']
                (args.out / directory / 'animation.json').write_text(json.dumps(clip, indent=2) + '\n')
        directions.append(record)
    keeper = export_sequence(rom, indices, palette, 0x21914,
                             args.out / 'keeper-run-021914-facing3', frame_offset=3, render_word=2,
                             label='Keeper running sequence 0x021914 · facing offset 3')
    keeper_sequences = []
    keeper_cards = []
    for address in (0x218ac, 0x218bc, 0x218cc, 0x218dc, 0x218f8, 0x21914):
        sequence = read_sequence(rom, address)
        clips = []
        for direction in range(8):
            directory = f'keeper-sequences/sequence-{address:06x}-facing{direction}'
            export_sequence(rom, indices, palette, address, args.out / directory,
                            frame_offset=direction, render_word=2,
                            label=f'Keeper sequence {address:#x} · facing offset {direction}')
            clips.append({'direction': direction, 'directory': directory,
                          'status': 'ROM-derived; no dedicated visible runtime cycle checked'})
        keeper_sequences.append({**sequence, 'directions': clips})
        keeper_cards.append(f'<section><h2>Sequence {address:#x}</h2><p>{len(sequence["entries"])} poses · '
                            f'{sequence["cycle_ticks"]} ticks per loop</p>'
                            + ''.join(f'<a href="sequence-{address:06x}-facing{d}/index.html">'
                                      f'<img src="sequence-{address:06x}-facing{d}/animation.png" '
                                      f'height="192" alt="Facing offset {d}"></a>' for d in range(8))
                            + '</section>')
    keeper_summary = {'status': 'Original sequence tables referenced by keeper-state code; visible runtime validation remains pending',
                      'palette_variant': 2, 'sequences': keeper_sequences,
                      'original_poses': sum(len(s['entries']) * 8 for s in keeper_sequences)}
    (args.out / 'keeper-sequences.json').write_text(json.dumps(keeper_summary, indent=2) + '\n')
    (args.out / 'keeper-sequences/index.html').write_text('''<!doctype html><meta charset="utf-8"><title>Power Goal keeper sequences</title>
<style>body{background:#121822;color:#e8edf5;font:17px/1.6 system-ui;margin:32px}img{image-rendering:pixelated;background:#243140;margin:8px;max-width:100%}a{color:#8ac8ff}</style>
<h1>Original keeper sequences</h1><p>Six original sequences, eight facing offsets each: 216 original poses.
Frame IDs and timing come from the ROM; palette variant 2 comes from the capture.
These are source-derived assets. Dedicated visible runtime checks for these clips remain pending.</p>'''
                    + ''.join(keeper_cards), encoding='utf-8')
    summary = {'graphic_table_records': catalog['record_count'],
               'fielder_running': {'routine_address': 0x1660c, 'directions': directions,
                                    'total_original_poses': sum(d['frames'] for d in directions),
                                    'state_implementation': '../../../logic/recovered_animation.c'},
               'keeper_sequences': {'sequence_count': 6, 'directions_per_sequence': 8,
                                     'original_poses': keeper_summary['original_poses'],
                                     'index': 'keeper-sequences/index.html', 'status': keeper_summary['status']},
               'keeper_running': {'sequence_address': 0x21914, 'frames': len(keeper['frames']),
                                   'cycle_ticks': keeper['cycle_ticks'],
                                   'status': 'ROM-derived; actor counter timing observed while offscreen'},
               'remaining': 'Other animation paths, event timing, poses and palettes remain to be mapped'}
    (args.out / 'recovery.json').write_text(json.dumps(summary, indent=2) + '\n')
    verified_cycle = any('validation' in direction for direction in directions)
    runtime_description = (
        'One complete visible cycle has been checked against the original game: direction 7, '
        'frames 1504–1523. The other directions are exported from the same original selection '
        'logic; dedicated runtime checks for those directions are still pending.'
        if verified_cycle else
        'These clips are derived from original ROM instructions and tile lists. No matching '
        'complete-cycle runtime report is available for this export.')
    instruction_link = (
        '<a href="original-instruction-validation.json">Original instruction comparisons</a> · '
        if (args.out / 'original-instruction-validation.json').exists() else '')
    cards = ''.join(f'<section><h2>Direction {d["direction"]}</h2><a href="{d["directory"]}/index.html">'
                    f'<img src="{d["directory"]}/animation.png" width="256" alt="Running direction {d["direction"]}"></a>'
                    f'<p>{html.escape(d["status"])}</p></section>' for d in directions)
    page = '''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Power Goal · original animations</title><style>body{background:#121822;color:#e8edf5;font:17px/1.6 system-ui;margin:32px}
main{max-width:1180px;margin:auto}a{color:#8ac8ff}img{image-rendering:pixelated;background:#243140;max-width:100%;height:auto}
.clips{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px}section{border:1px solid #485363;border-radius:8px;padding:12px}section p{font-size:13px}</style>
<main><h1>Power Goal · original animation recovery</h1><p>The running family below comes from the game's original frame-selection code and ROM tile lists.
Each direction has ten original poses, each held for two game ticks. The animation player is reconstructed in readable C and Python.</p>
<p>__RUNTIME_DESCRIPTION__</p>
<p><a href="recovery.json">Recovery status</a> · <a href="graphic-records.json">9,987 composite graphic records</a> ·
<a href="fielder-run-validation/validation.json">Full cycle runtime validation</a> ·
__INSTRUCTION_LINK__
<a href="keeper-sequences/index.html">Six recovered keeper sequences</a></p>
<div class="clips">''' + cards + '</div></main></html>'
    page = page.replace('__RUNTIME_DESCRIPTION__', html.escape(runtime_description))
    page = page.replace('__INSTRUCTION_LINK__', instruction_link)
    (args.out / 'index.html').write_text(page, encoding='utf-8')
    print(f"Exported {catalog['record_count']} graphic records, 80 fielder poses and 216 keeper poses")


if __name__ == '__main__':
    main()
