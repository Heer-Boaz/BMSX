#!/usr/bin/env python3
"""Bind restart images to ROM tables, instruction proofs and a natural corner.

This is asset/proof integration. It adds no MC68020 case count and does not
replace original world projection with gallery pixels or host candidates.
"""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import struct
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from powergoal.ai_animations import corner_kick_metadata, restart_indicator_metadata


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def number(value) -> int:
    return int(value, 0) if isinstance(value, str) else value


def word(data: bytes, offset: int) -> int:
    return struct.unpack_from('>H', data, offset)[0]


def longword(data: bytes, offset: int) -> int:
    return struct.unpack_from('>I', data, offset)[0]


def current_sources(proof: dict) -> None:
    hashes = proof.get('sources_sha256', proof.get('source_sha256'))
    assert hashes, 'Proof must record its actual sources'
    for path, digest in hashes.items():
        assert sha(ROOT / path) == digest, ('stale source proof', path)


def table_and_example_checks(rom, manifest, examples, image_proof, lookup):
    """All ordinary exported directions, LODs, poses and word variants."""
    families = manifest['families']
    records = {}
    walk_ids = set()
    walk_frames = corner_frames = 0
    entries = {0x10d7c: 'restart_approach', 0x10d24: 'restart_adjust'}
    for entry, name in entries.items():
        family = families[name]
        table = 0x10d70 if entry == 0x10d7c else 0x10d18
        bases = list(struct.unpack_from('>6H', rom, table))
        assert family['entry'] == entry and family['base_table'] == table
        assert family['bases'] == bases and family['details'] == list(range(6))
        assert family['body_renderer'] == 0x10dd6
        assert family['example_speed'] == 20 and family['example_updates'] == 40
        for detail, base in enumerate(bases):
            for direction in range(8):
                frames = examples[f'{name}/{detail}/{direction}']
                assert len(frames) == 40
                phase = 0
                for layers in frames:
                    phase = (phase + (family['example_speed'] >> 3)) & 65535
                    if phase >= 80:
                        phase = 0
                    graphic = (base + (phase & 0xfff8) + direction) & 65535
                    assert layers == [{'graphic_id': graphic, 'pixel_dx': 0,
                                       'pixel_dy': 0, 'role': 'body'}]
                    for render_word in manifest['render_variants']:
                        lookup(graphic, int(render_word))
                    walk_ids.add(graphic)
                    walk_frames += 1
        records[name] = {'table': hex(table), 'bases': bases, 'detail_choices': 6,
                         'directions': 8, 'example_speed': 20, 'draws_per_example': 40}

    selector_rows = image_proof['restart_images']['original_selector_rows']
    assert len(selector_rows) == 12
    seen = set()
    for row in selector_rows:
        name = entries[number(row['entry'])]
        slot = row['LOD'] + (3 if row['actor_byte1_bit5'] else 0)
        base = families[name]['bases'][slot]
        direction = ((row['facing_word'] + 16) & 255) >> 5
        assert row['original_base_word'] == base
        assert row['original_graphic_id'] == (base + direction) & 65535
        seen.add((name, slot))
    assert len(seen) == 12
    assert image_proof['restart_images']['phase_and_speed_writes_before_clip']
    assert image_proof['restart_images']['facing_high_byte_ignored']

    corner_ids = set()
    for sequence in (0xe3be, 0xe3ec):
        name = f'corner_kick_{sequence:x}'
        family = families[name]
        original = corner_kick_metadata(rom, sequence)
        bases = list(struct.unpack_from('>3H', rom, 0xe3b8))
        assert family['base_table'] == 0xe3b8 and family['bases'] == bases
        for field in ('sequence_entries', 'pose_offsets', 'ticks', 'draw_updates',
                      'release_draw_update', 'terminator_address', 'body_renderer',
                      'projection_entry', 'scale_conversion_entry'):
            assert family[field] == original[field], (name, field)
        offsets = [pose for pose, duration in zip(original['pose_offsets'], original['ticks'])
                   for _ in range(duration)]
        for lod, base in enumerate(bases):
            for direction in range(8):
                frames = examples[f'{name}/{lod}/{direction}']
                assert len(frames) == len(offsets)
                for layers, pose in zip(frames, offsets):
                    graphic = base + pose + direction
                    assert layers == [{'graphic_id': graphic, 'pixel_dx': 0,
                                       'pixel_dy': 0, 'role': 'body'}]
                    for render_word in manifest['render_variants']:
                        lookup(graphic, int(render_word))
                    corner_ids.add(graphic)
                    corner_frames += 1
        records[name] = {'table': hex(sequence), 'bases': bases,
                         'pose_offsets': original['pose_offsets'], 'ticks': original['ticks'],
                         'draw_updates': len(offsets),
                         'release_draw_update': original['release_draw_update']}
    assert len(corner_ids) == 264
    assert walk_frames == 3840 and corner_frames == 2976

    # Idle15510 already uses the existing atlas support. Its fourth enlarged
    # base is retained; no redundant animation family is invented for it.
    idle_ids = set()
    idle_combinations = 0
    for table, poses in ((0x15500, (0,)), (0x15508, (0,)), (0x15564, (0, 8))):
        for base in struct.unpack_from('>4H', rom, table):
            for pose in poses:
                for direction in range(8):
                    graphic = base + pose + direction
                    idle_ids.add(graphic)
                    idle_combinations += 1
                    for render_word in manifest['render_variants']:
                        lookup(graphic, int(render_word))
    return {'families': records, 'original_six_word_selector_rows': len(selector_rows),
            'restart_walk_example_frames': walk_frames, 'corner_example_frames': corner_frames,
            'exported_frame_records_checked': walk_frames + corner_frames,
            'restart_walk_distinct_graphic_ids': len(walk_ids),
            'corner_distinct_graphic_ids': len(corner_ids),
            'existing_idle_table_combinations': idle_combinations,
            'existing_idle_distinct_graphic_ids': len(idle_ids)}


def indicator_export_checks(rom, directory, manifest, lookup, inputs):
    original = restart_indicator_metadata(rom)
    exported = manifest['restart_indicators']
    for key, value in original.items():
        assert exported[key] == value, ('indicator metadata', key)
    graphic_ids = set()
    for row in original['controller_choices']:
        for field in ('segment_within_counter', 'segment_after_counter'):
            graphic = row[field]
            entry = lookup(graphic, 0)
            native = exported['graphics'][str(graphic)]
            assert native['graphic_id'] == graphic and native['render_word'] == 0
            assert native['anchor'] == entry['anchor']
            assert [native['width'], native['height']] == entry['rect'][2:]
            assert native['native_rgba_sha256'] == entry['native_rgba_sha256']
            path = directory / native['file']
            assert path.is_file()
            inputs.add(path)
            for key, variant in manifest['render_variants'].items():
                if key != '0':
                    assert str(graphic) not in variant['graphics']
            graphic_ids.add(graphic)
    assert graphic_ids == set(range(0x221, 0x22b))
    return {'controller_words': [v['controller_word'] for v in original['controller_choices']],
            'distinct_graphic_ids': len(graphic_ids), 'render_word': 0,
            'segments_per_worker_draw': 12, 'world_height': 0,
            'native_images_bound_to_atlas': len(graphic_ids)}


def natural_corner_checks(rom, proof, lookup, inputs):
    name = 'restart-corner-actor-002'
    evidence = proof['independent_mame'][name]
    directory = ROOT / 'captures' / name
    run_path = directory / 'run.json'
    run = json.loads(run_path.read_text())
    assert run['complete'] and run['program_sha256'] == proof['program_sha256']
    assert sha(run_path) == evidence['capture_run_sha256']
    for filename, digest in run['sha256'].items():
        assert sha(directory / filename) == digest, ('capture artifact changed', name, filename)
    assert len(run['sha256']) == evidence['capture_hashes_verified']
    log_path = directory / 'debug.log'
    segments = re.split(r'^BEFORE\d{4} PC=', log_path.read_text(), flags=re.M)[1:]
    timeline = evidence['timeline']
    assert len(segments) == len(run['intervals']) == len(timeline) == evidence['intervals'] == 301
    inputs.update((run_path, log_path))
    actor = number(evidence['actor']) - 0x400000
    helper_counts = Counter()
    selected_lod_counts = Counter()
    resolved = 0
    corner = []
    # Original179d0 stores its pre-enlargement scale at actor+54. This makes
    # the idle enlarged-base choice recoverable from the captured RAM itself.
    assert rom[0x179f2:0x179f6] == bytes.fromhex('25400054')
    assert rom[0x179fc:0x17a08] == bytes.fromhex('0c80000200006404d0807203')
    for index, (row, segment) in enumerate(zip(timeline, segments)):
        assert row['interval'] == index + 1
        finish = 'FINISHED PC=' if index == len(timeline) - 1 else f'AFTER{index:04d} PC='
        draw_part = segment.split(finish)[0]
        observed = [int(value, 16) for value in re.findall(r'^DRAW ID=([0-9A-F]+)', draw_part, re.M)]
        assert observed == row['visible_graphics']
        helper = number(row['render_helper'])
        if not helper:
            assert not observed and index == len(timeline) - 1
            continue
        after = (directory / f'after{index:04d}-workram.bin').read_bytes()
        lod = word(after, 0xfc48)
        facing = row['render_facing']
        direction = ((facing + 16) & 255) >> 5
        render_word = word(after, actor + 0x20)
        assert render_word == row['render_word'] and row['render_height'] == 0
        if helper in (0x10d7c, 0x10d24):
            table = 0x10d70 if helper == 0x10d7c else 0x10d18
            slot = lod + (3 if after[actor + 1] & 0x20 else 0)
            phase = word(after, actor + 0x58)
            graphic = (word(rom, table + slot * 2) + (phase & 0xfff8) + direction) & 65535
            assert row['graphic_id'] == graphic
        elif helper == 0x10dd6:
            assert number(row['render_table']) == 0xe3b8
            slot = lod
            graphic = (word(rom, 0xe3b8 + lod * 2) + row['pose_offset'] + direction) & 65535
            assert row['graphic_id'] == graphic
            corner.append(row)
        else:
            assert helper == 0x179d0
            table = number(row['render_table'])
            assert table in (0x15500, 0x15508, 0x15564)
            slot = 3 if lod and longword(after, actor + 0x54) < 0x20000 else lod
            direction = ((facing & 0xff00) | ((facing + 16) & 255)) >> 5
            graphic = (word(rom, table + slot * 2) + row['pose_offset'] + direction) & 65535
            assert row['graphic_id'] is None
        assert observed == [graphic], ('natural original image', index + 1, hex(helper))
        lookup(graphic, render_word)
        helper_counts[hex(helper)] += 1
        selected_lod_counts[f'{helper:x}/{lod}/{slot}'] += 1
        resolved += 1
    original = corner_kick_metadata(rom, 0xe3be)
    offsets = [pose for pose, duration in zip(original['pose_offsets'], original['ticks'])
               for _ in range(duration)]
    assert [row['interval'] for row in corner] == list(range(236, 301))
    assert [row['pose_offset'] for row in corner] == offsets
    assert [index + 1 for index, row in enumerate(corner) if row['released']] == [30]
    assert [row['interval'] for row in timeline if row['released']] == [265]
    terminal = timeline[-1]
    assert terminal['finished'] and not terminal['wait_ticks']
    assert number(terminal['after_pc']) == number(terminal['continuation']) == 0x14ba8
    assert resolved == 300
    return {'capture': str(directory.relative_to(ROOT)), 'intervals': len(timeline),
            'capture_inventory_files_verified': len(run['sha256']),
            'original_visible_sprite_ids_resolved': resolved,
            'helper_draw_counts': dict(helper_counts), 'original_LOD_base_choices': dict(selected_lod_counts),
            'corner_draw_interval_range': [236, 300], 'corner_draw_updates': len(corner),
            'release_interval': 265, 'release_draw_update': 30,
            'terminal_interval': 301, 'terminal_entry': '0x14ba8',
            'scope': 'Every logged visible image ID equals the ROM-table choice derived from its original saved phase, LOD, facing and cached scale. The full actor render word is read from the same original RAM and its source instruction is separately proved. Original capture does not log the complete six renderer arguments; this check does not claim that broader comparison.'}


def complete_sequence_checks(rom, proof, manifest, lookup):
    sequences = proof['complete_corner_sequences']
    counts = Counter()
    draws = 0
    selections = []
    for sequence in sequences:
        address = number(sequence['sequence'])
        assert address in (0xe3be, 0xe3ec)
        original = corner_kick_metadata(rom, address)
        offsets = [pose for pose, duration in zip(original['pose_offsets'], original['ticks'])
                   for _ in range(duration)]
        rows = sequence['rows']
        assert sequence['draws'] == len(rows) == original['draw_updates']
        assert sequence['release_draw'] == original['release_draw_update']
        assert [row['interval'] for row in rows] == list(range(1, len(rows) + 1))
        assert [row['pose_offset'] for row in rows] == offsets
        assert [row['interval'] for row in rows if row['released']] == [sequence['release_draw']]
        for row in rows:
            assert number(row['helper']) == 0x10dd6 and number(row['table']) == 0xe3b8
            assert row['lod'] in (0, 1, 2)
            direction = ((row['facing'] + 16) & 255) >> 5
            graphic = (word(rom, 0xe3b8 + row['lod'] * 2) + row['pose_offset'] + direction) & 65535
            assert row['graphic_id'] == graphic
            lookup(graphic, row['render_word'])
        counts[hex(address)] += 1
        draws += len(rows)
        selections.append({'scenario': sequence['scenario'], 'sequence': hex(address),
                           'draws': len(rows), 'release_draw': sequence['release_draw'],
                           'original_actor_interval_range': [rows[0]['actor_interval'], rows[-1]['actor_interval']]})
    assert set(counts) == {'0xe3be', '0xe3ec'}
    return {'complete_sequences_checked': len(sequences), 'sequences_by_table': dict(counts),
            'original_draw_rows_resolved': draws, 'selections': selections,
            'scope': 'These complete action timelines are independently compared with original instructions by the restart proof. The asset check additionally binds each original table/countdown/pose/facing/LOD/renderword to its exported frame. They are not labeled natural MAME recordings.'}


def indicator_selection_checks(rom, proof, manifest, lookup):
    cases = proof['aim_selector_cases']
    # The point-counter comparison is signed. A negative cached controller
    # is reloaded into A2 for later points; D0 still uses its old word now.
    assert rom[0x10972:0x10978] == bytes.fromhex('b06d07986f02')
    assert rom[0x1097e:0x10988] == bytes.fromhex('6a08347501621b8a006e')
    ordinary = {row['controller_word'] for row in manifest['restart_indicators']['controller_choices']}
    tested = set()
    requests = resolved = raw_requests = reloads = drawing_cases = suppressed_cases = 0
    for row in cases:
        controller = number(row['controller_word'])
        owner = number(row['owner_controller_word'])
        tested.add(controller)
        assert row['render_word'] == 0
        assert row['count'] in (0, 12)
        assert len(row['graphic_ids']) == len(row['world_xy']) == row['count']
        if not row['count']:
            suppressed_cases += 1
            continue
        drawing_cases += 1
        remaining = row['remaining_points']
        signed_remaining = remaining if remaining < 32768 else remaining - 65536
        for index, (graphic, packed_xy) in enumerate(zip(row['graphic_ids'], row['world_xy']), start=1):
            original_controller = controller
            if controller & 0x8000:
                controller = owner
                reloads += 1
            doubled = (original_controller & 0xff00) | ((original_controller * 2) & 255)
            expected = (doubled + (0x223 if index <= signed_remaining else 0x224)) & 65535
            assert graphic == expected, ('indicator image', row['case'], index)
            assert 0 <= number(packed_xy) <= 0xffffffff
            if original_controller in ordinary:
                assert 0x221 <= graphic <= 0x22a
                lookup(graphic, 0)
                resolved += 1
            else:
                # Raw overflow-domain inputs are arithmetic proof, not extra
                # playable controllers or newly invented atlas families.
                raw_requests += 1
            requests += 1
    assert ordinary <= tested and requests == drawing_cases * 12
    return {'cases_checked': len(cases), 'controller_words_tested': sorted(tested),
            'original_draw_cases': drawing_cases, 'original_suppressed_draw_cases': suppressed_cases,
            'original_world_point_requests_bound': requests,
            'ordinary_controller_sprite_requests_resolved': resolved,
            'raw_controller_sprite_requests_checked_without_export': raw_requests,
            'negative_controller_reloads_preserving_current_request': reloads,
            'scope': 'All original core-proved IDs are checked with word overflow, signed point comparison and delayed negative-controller reload. Ordinary AI/four-controller requests resolve to word0 atlas entries. WorldXY values remain the exact packed points in the source proof; this asset validator does not independently reconstruct their vector arithmetic or claim original indicator screen pixels.'}


def validate(directory: Path, restart_proof_path: Path, image_proof_path: Path) -> dict:
    rom_path = ROOT / 'build/pwrgoal/regions/maincpu.bin'
    rom = rom_path.read_bytes()
    manifest_path = directory / 'atlases/atlases.json'
    examples_path = directory / 'examples.json'
    manifest = json.loads(manifest_path.read_text())
    example_data = json.loads(examples_path.read_text())
    assert manifest['program_sha256'] == hashlib.sha256(rom[:0x100000]).hexdigest()
    assert example_data['C_source_sha256'] == sha(ROOT / 'logic/recovered_ai_animation.c')
    proof = json.loads(restart_proof_path.read_text())
    image_proof = json.loads(image_proof_path.read_text())
    assert proof['program_sha256'] == image_proof['program_sha256'] == manifest['program_sha256']
    assert image_proof['passed'] and proof['total_cases'] > 0
    assert proof['quick_development_run'] is False, 'Final original-instruction receipt required'
    current_sources(proof)
    current_sources(image_proof)
    inputs = {manifest_path, examples_path, restart_proof_path, image_proof_path}
    lookups = 0

    def lookup(graphic, render_word):
        nonlocal lookups
        entry = manifest['render_variants'][str(render_word)]['graphics'][str(graphic)]
        assert entry['graphic_id'] == graphic and entry['render_word'] == render_word
        lookups += 1
        return entry

    tables = table_and_example_checks(rom, manifest, example_data['examples'], image_proof, lookup)
    indicators = indicator_export_checks(rom, directory, manifest, lookup, inputs)
    natural = natural_corner_checks(rom, proof, lookup, inputs)
    complete = complete_sequence_checks(rom, proof, manifest, lookup)
    indicator_cases = indicator_selection_checks(rom, proof, manifest, lookup)
    report = {'passed': True, 'program_sha256': manifest['program_sha256'],
              **tables, 'restart_indicators': indicators,
              'original_complete_corner_sequences': complete,
              'original_indicator_selector_cases': indicator_cases,
              'independent_mame': natural, 'atlas_lookups_checked': lookups,
              'input_sha256': {str(p.relative_to(ROOT)): sha(p) for p in sorted(inputs)},
              'sources_sha256': {str(p.relative_to(ROOT)): sha(p) for p in (
                  Path(__file__).resolve(), ROOT / 'powergoal/ai_animations.py',
                  ROOT / 'logic/recovered_ai_animation.c', ROOT / 'logic/recovered_ai_animation.h')},
              'scope': 'Original six-word image choices, all exported walk and corner frames, original indicator arithmetic, both complete corner timings and the complete natural corner are linked to the atlas. This is asset/data/proof integration, not additional MC68020 cases.',
              'limitations': [
                  'Gallery samples preserve native pivots at a presentation anchor; they do not implement camera projection, F3 sprite priority or live palette changes.',
                  'Native display candidates obtained with projected(0,0) are not claimed to be visible original camera requests. Separate instruction tests execute the original clipping and before-clip phase writes.',
                  'The natural capture proves the long65-draw corner. The short59-draw sequence is proved through the original instructions; it is not mislabeled as a second natural playthrough.',
                  'The natural scheduler-order capture records worker timing, not all twelve indicator pixels. Indicator IDs and original world points are compared by the core instruction proof; the atlas covers the ordinary AI/four-controller domain.']}
    output = directory / 'restart-sequence-validation.json'
    output.write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=ROOT / 'build/pwrgoal/ai-animations')
    parser.add_argument('--restart-proof', type=Path, default=ROOT / 'build/pwrgoal/restart/validation.json')
    parser.add_argument('--image-proof', type=Path, default=ROOT / 'build/pwrgoal/ai-animations/original-instruction-validation.json')
    args = parser.parse_args()
    result = validate(args.directory.resolve(), args.restart_proof.resolve(), args.image_proof.resolve())
    print(json.dumps(result, indent=2))
