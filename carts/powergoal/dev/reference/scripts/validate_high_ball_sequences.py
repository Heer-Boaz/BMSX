#!/usr/bin/env python3
"""Bind high-ball images to original tables, complete actions and real captures.

This integrates existing instruction evidence and native image data. It does
not add MC68020 cases or turn full-field display candidates into camera proof.
"""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from powergoal.high_ball_animations import high_ball_metadata, high_ball_graphic_ids
from powergoal.animations import render_graphic
from powergoal.frame_assets import _write_rgba_png
from tools.verify_sprite_captures import read_png_rgba


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def number(value):
    return int(value, 0) if isinstance(value, str) else value


def word(data, offset):
    return struct.unpack_from('>H', data, offset)[0]


def longword(data, offset):
    return struct.unpack_from('>I', data, offset)[0]


def current_sources(proof):
    for path, digest in proof['sources_sha256'].items():
        assert sha(ROOT / path) == digest, ('stale proof source', path)


def family_entry(entry):
    entry = number(entry)
    assert entry in (0x31c52, 0x31c5a, 0x31f16, 0x31f1e)
    return 0x31c52 if entry in (0x31c52, 0x31c5a) else 0x31f16


def rounded_direction(facing):
    return ((facing & 0xff00) | ((facing + 16) & 255)) >> 5


def body_id(rom, family, pose, facing, slot):
    offset = ((facing >> 4) & 12) if family['entry'] == 0x31c52 else word(rom, 0x32242 + (facing >> 5) * 2)
    return (family['bases'][slot] + offset + pose) & 65535


def table_examples(rom, manifest, examples, image_proof, lookup):
    details = {}
    frames_checked = helper_ids = 0
    for entry in (0x31c52, 0x31f16):
        name = f'high_ball_{entry:x}'
        family = manifest['families'][name]
        expected = high_ball_metadata(rom, entry)
        for field, value in expected.items():
            assert family[field] == value, (name, field)
        assert family['details'] == list(range(6))
        assert family['bases'] == list(struct.unpack_from('>6H', rom, family['base_table']))
        for graphic in high_ball_graphic_ids(family):
            for render_word in manifest['render_variants']:
                lookup(graphic, int(render_word))
            helper_ids += 1
        for slot in range(6):
            for direction in range(8):
                frames = examples[f'{name}/{slot}/{direction}']
                assert len(frames) == family['draw_updates']
                for layers, row in zip(frames, family['example_frames']):
                    facing = family['initial_facing_by_direction' if row['facing_stage'] == 'initial' else 'recovery_facing_by_direction'][direction]
                    body = layers[-1]
                    assert body['role'] == 'body' and body['world_height'] == row['world_height']
                    assert body['pixel_dx'] == body['pixel_dy'] == 0
                    if row['shadow_when_visible']:
                        assert layers[0] == {'graphic_id': 0x3d5, 'render_word': 0, 'pixel_dx': 0,
                                             'pixel_dy': 0, 'role': 'shadow', 'world_height': 0}
                        assert len(layers) == 2
                        graphic = body_id(rom, family, row['pose_word'], facing, slot)
                        lookup(0x3d5, 0)
                    else:
                        assert len(layers) == 1 and row['render_helper'] == 0x1796e
                        graphic = (row['render_base'] + rounded_direction(facing)) & 65535
                    assert body['graphic_id'] == graphic
                    for render_word in manifest['render_variants']:
                        lookup(graphic, int(render_word))
                    frames_checked += 1
        details[name] = {'entry': hex(entry), 'paired_entry': hex(family['paired_entry']),
                         'body_helper': hex(family['body_renderer']), 'body_table': hex(family['base_table']),
                         'six_original_bases': family['bases'], 'draw_updates': family['draw_updates'],
                         'terminal_interval': family['terminal_interval'], 'phase_draws': family['example_phase_draws'],
                         'world_height_peak': family['world_height_peak'], 'gallery_facing_maps_preserved': True}
    rows = image_proof['high_ball_images']['original_selector_rows']
    assert len(rows) == 12
    slots = set()
    for row in rows:
        entry = 0x31c52 if number(row['entry']) == 0x31e82 else 0x31f16
        family = manifest['families'][f'high_ball_{entry:x}']
        slot = row['LOD'] + (3 if row['source_scale'] < 0x20000 else 0)
        assert row['original_base_word'] == family['bases'][slot]
        assert row['scale_for_conversion'] == row['source_scale'] * (2 if slot >= 3 else 1)
        slots.add((entry, slot))
    assert len(slots) == 12
    assert image_proof['high_ball_images']['enlarged_branch_applies_at_LOD0']
    return {'families': details, 'example_frame_records_checked': frames_checked,
            'family_graphic_id_memberships_checked': helper_ids, 'original_selector_rows_checked': len(rows)}


def complete_actions(rom, manifest, proof, lookup):
    scenarios = proof['complete_action_scenarios']
    assert len(scenarios) == 128
    counts, phases = Counter(), Counter()
    draws = reference_frames = 0
    for scenario in scenarios:
        entry = family_entry(scenario['entry'])
        family = manifest['families'][f'high_ball_{entry:x}']
        rows = scenario['timeline']
        assert len(rows) == family['terminal_interval'] == scenario['intervals']
        assert rows[-1]['finished'] and not number(rows[-1]['render_helper'])
        assert number(scenario['finish_pc']) == family['terminal_return']
        drawn = rows[:-1]
        assert len(drawn) == family['draw_updates']
        assert [r['render_height'] for r in drawn] == [r['world_height'] for r in family['example_frames']]
        assert len({(r['render_x'], r['render_y']) for r in drawn}) == 1
        custom = 42 if entry == 0x31c52 else 39
        for index, row in enumerate(drawn):
            helper, pose, facing = number(row['render_helper']), row['pose'], row['render_facing']
            assert row['interval'] == index + 1
            if index < custom:
                assert helper == family['body_renderer'] and row['shadow_candidate']
                assert number(row['render_table']) == family['base_table']
                assert pose in family['body_pose_words']
                for slot in range(6):
                    graphic = body_id(rom, family, pose, facing, slot)
                    for render_word in manifest['render_variants']:
                        lookup(graphic, int(render_word))
                lookup(0x3d5, 0)
            else:
                reference = family['example_frames'][index]
                assert helper == 0x1796e and not row['shadow_candidate'] and row['render_height'] == 0
                assert row['render_base'] == reference['render_base'] and pose == reference['pose_word']
                graphic = (row['render_base'] + rounded_direction(facing)) & 65535
                for render_word in manifest['render_variants']:
                    lookup(graphic, int(render_word))
            if scenario['scenario'] == 0:
                reference = family['example_frames'][index]
                assert helper == reference['render_helper'] and pose == reference['pose_word']
                assert row['render_base'] == (reference['render_base'] or 0)
                reference_frames += 1
            phases[hex(helper)] += 1
            draws += 1
        if scenario['scenario'] == 0:
            assert not scenario['claimed_intervals'] and not scenario['release_intervals']
        counts[scenario['entry']] += 1
    assert set(counts.values()) == {32} and len(counts) == 4
    return {'complete_original_actions_checked': len(scenarios), 'actions_by_entry': dict(counts),
            'original_draw_rows_bound': draws, 'helper_draw_counts': dict(phases),
            'no_early_contact_reference_frames_compared': reference_frames,
            'scope': 'All128 complete actions already compared with original instructions are bound to body tables, literal poses, world heights and shared recovery. The four explicit miss scenarios independently confirm the exported maximum-window reference timing. These are instruction-oracle scenarios, not natural MAME recordings.'}


def natural_captures(rom, manifest, proof, lookup, inputs):
    result = []
    for captured in proof['independent_mame']:
        assert captured['passed']
        directory = ROOT / captured['capture']
        run_path = directory / 'run.json'
        run = json.loads(run_path.read_text())
        assert run['complete'] and sha(run_path) == captured['capture_run_sha256']
        assert run['program_sha256'] == manifest['program_sha256']
        for path, digest in run['sha256'].items():
            assert sha(directory / path) == digest, (directory.name, path)
        inputs.add(run_path)
        family = manifest['families'][f'high_ball_{family_entry(run["entry"]):x}']
        actor = number(run['actor']) - 0x400000
        timeline = captured['timeline']
        assert len(timeline) == len(run['intervals']) == family['terminal_interval']
        counts, slots, words = Counter(), Counter(), Counter()
        visible_bodies = visible_shadows = clipped_candidates = 0
        for index, (row, original) in enumerate(zip(timeline, run['intervals'])):
            assert row['interval'] == original['update'] == index + 1
            events = original['events']
            sprites = [e for e in events if e['kind'] == 'SPRITE']
            assert [(e['id'], e['word'], hex(e['entry'])) for e in sprites] == [
                (e['id'], e['render_word'], e['queue_entry']) for e in row['visible_graphics']]
            if row['finished']:
                assert not events and not number(row['render_helper'])
                continue
            draws = [e for e in events if e['kind'] in ('BODY', 'DIRECT')]
            assert len(draws) == 1
            draw = draws[0]
            helper = draw['entry']
            assert helper == number(row['render_helper'])
            assert (draw['x'], draw['y'], draw['z'], draw['facing']) == (
                row['render_x'], row['render_y'], row['render_height'], row['render_facing'])
            before = (directory / f'before{index:04d}-workram.bin').read_bytes()
            after = (directory / f'after{index:04d}-workram.bin').read_bytes()
            bodies = [e for e in sprites if e['entry'] == 0x31a0]
            shadows = [e for e in sprites if e['entry'] == 0x3220]
            shadow_requests = [e for e in events if e['kind'] == 'SHADOW']
            assert len(bodies) <= 1 and len(shadows) <= 1
            if helper == family['body_renderer']:
                assert draw['pose'] == row['pose'] and row['shadow_candidate']
                px, py = word(after, actor + 0x4c), word(after, actor + 0x4e)
                visible = ((px + 224) & 65535) < 448 and ((py + 128) & 65535) < 384
                assert bool(bodies) == bool(shadow_requests) == visible
                assert after[actor + 0x50:actor + 0x54] == before[actor + 0x50:actor + 0x54]
                project = [e for e in events if e['kind'] == 'PROJECT']
                assert len(project) == 1
                assert tuple(project[0][f'd{i}'] & 65535 for i in (2, 3, 4)) == (draw['x'], draw['y'], draw['z'])
                if visible:
                    scale = longword(after, actor + 0x54)
                    slot = draw['lod'] + (3 if scale < 0x20000 else 0)
                    graphic = body_id(rom, family, draw['pose'], draw['facing'], slot)
                    assert bodies[0]['id'] == graphic
                    assert (bodies[0]['px'], bodies[0]['py']) == (px, py)
                    slots[str(slot)] += 1
                    assert shadow_requests[0]['x'] == draw['x'] and shadow_requests[0]['y'] == draw['y']
                    assert shadow_requests[0]['offset'] == 0
                else:
                    assert after[actor + 0x54:actor + 0x58] == before[actor + 0x54:actor + 0x58]
                    assert not shadows
                    clipped_candidates += 1
            else:
                assert helper == 0x1796e and not row['shadow_candidate'] and not shadow_requests and not shadows
                assert draw['base'] == row['render_base']
                # DIRECT.POSE is stale actor+5a, not the live D5 recovery pose.
                graphic = (draw['base'] + rounded_direction(draw['facing'])) & 65535
                if bodies:
                    assert bodies[0]['id'] == graphic
                else:
                    clipped_candidates += 1
            if bodies:
                assert bodies[0]['word'] == row['render_word'] == word(after, actor + 0x20)
                visible_bodies += 1
            for sprite in shadows:
                assert sprite['id'] == 0x3d5 and sprite['word'] == 0
                visible_shadows += 1
            for sprite in sprites:
                lookup(sprite['id'], sprite['word'], allow_capture_variant=True)
                words[hex(sprite['word'])] += 1
            counts[hex(helper)] += 1
        assert visible_bodies + visible_shadows == run['event_counts']['SPRITE']
        result.append({'capture': captured['capture'], 'entry': run['entry'],
                       'intervals': len(timeline), 'capture_inventory_files_verified': len(run['sha256']),
                       'body_candidates': sum(counts.values()), 'helper_candidate_counts': dict(counts),
                       'actual_visible_body_calls': visible_bodies, 'actual_visible_shadow_calls': visible_shadows,
                       'actual_sprite_calls_bound': visible_bodies + visible_shadows,
                       'clipped_body_candidates': clipped_candidates, 'visible_custom_table_slots': dict(slots),
                       'actual_render_word_calls': dict(words), 'terminal_return': hex(family['terminal_return']),
                       'claimed_intervals': [r['interval'] for r in timeline if r['claimed']],
                       'release_intervals': [r['interval'] for r in timeline if r['released']],
                       'scope': 'Raw six-argument queue events remain in the original capture and are compared by the core proof. This asset binding independently verifies every visible ID/full render word, custom clipping/cache choice, direct recovery base and ground-shadow identity. Candidate helper calls are counted separately from visible sprites.'})
    assert len(result) == 3 and sum(r['intervals'] for r in result) == 259
    return result


def native_sequences(rom, manifest, team, lookup):
    assert team['status'] == 'passed'
    current_sources(team)
    result = []
    # These are the two original named integration references. A longer
    # native run may contain more complete actions, including another action
    # by the same actor at the same entry. Keep the references and check every
    # additional action against its own begin/actual-RTS boundary.
    required_references = {
        ('autonomous_kickoff', 0x4132c8, 0x31f16, 2412): 85,
        ('human_running', 0x412fc8, 0x31c52, 1702): 86,
    }
    reference_draws = total_frames = 0
    for scenario in team['integration_timelines']:
        all_frames = scenario['high_ball_frames']
        total_frames += len(all_frames)
        pending, consumed = {}, set()
        action_index = 0
        previous_event_tick = -1
        for event in scenario['high_ball_events']:
            assert event['tick'] >= previous_event_tick, ('native event order', scenario['name'])
            previous_event_tick = event['tick']
            actor = number(event['actor'])
            if event['kind'] == 'begin':
                assert actor not in pending, ('native action restarted before return', scenario['name'], event)
                pending[actor] = event
                continue
            if event['kind'] != 'complete':
                continue
            assert actor in pending, ('native return without begin', scenario['name'], event)
            begin = pending.pop(actor)
            entry = number(begin['entry'])
            family = manifest['families'][f'high_ball_{family_entry(entry):x}']
            indexed_frames = [(index, frame) for index, frame in enumerate(all_frames)
                              if number(frame['actor']) == actor
                              and begin['tick'] <= frame['tick'] < event['tick']]
            frames = [frame for _, frame in indexed_frames]
            indices = {index for index, _ in indexed_frames}
            assert not indices & consumed, ('native frame assigned twice', scenario['name'], begin)
            consumed.update(indices)
            assert len(frames) == family['draw_updates'], ('native action draws', scenario['name'], begin, event, len(frames))
            assert [frame['tick'] for frame in frames] == list(range(begin['tick'], event['tick'])), ('native action gap', scenario['name'], begin)
            assert all(number(frame['entry']) == entry for frame in frames), ('native entry changed inside action', scenario['name'], begin)
            assert event['tick'] - begin['tick'] + 1 == family['terminal_interval']
            assert number(event['rts']) == family['terminal_return'] and event['next_phase'] == 0
            assert event['caller'] == begin['caller']
            reference = (scenario['name'], actor, entry, begin['tick'])
            is_reference = reference in required_references
            if is_reference:
                assert len(frames) == required_references.pop(reference)
                reference_draws += len(frames)
            slots = Counter()
            source_changes = []
            previous_slot = None
            for frame in frames:
                facing = frame['facing_word']
                scale = frame['projected_scale']
                if scale is not None:
                    slot = 2 + (3 if scale < 0x20000 else 0)
                    graphic = body_id(rom, family, frame['body_pose_word'], facing, slot)
                    assert frame['ground_shadow'] == 0x3d5
                    slots[str(slot)] += 1
                    if slot != previous_slot:
                        source_changes.append({'tick': frame['tick'], 'slot': slot, 'full_source_scale': scale,
                                               'cached_scale': frame['cached_scale'],
                                               'original_projection_visible': frame['original_projection_visible']})
                        previous_slot = slot
                    lookup(0x3d5, 0)
                else:
                    pose = frame['pose']
                    base = (0x1044 if family['entry'] == 0x31f16 and pose < 2 else 0xf7c) + (pose << 3)
                    graphic = (base + rounded_direction(facing)) & 65535
                    assert frame['ground_shadow'] == -1 and frame['height'] == 0
                assert frame['graphic_id'] == graphic, ('native graphic', scenario['name'], frame['tick'])
                lookup(graphic, frame['render_word'])
            action_index += 1
            result.append({'scenario': scenario['name'], 'action_index': action_index,
                           'actor': hex(actor), 'entry': hex(entry), 'draws_bound': len(frames),
                           'first_tick': frames[0]['tick'], 'last_tick': frames[-1]['tick'],
                           'return_tick': event['tick'], 'terminal_return': event['rts'],
                           'caller': begin['caller'], 'original_named_reference': is_reference,
                           'custom_body_slots': dict(slots), 'body_slot_changes': source_changes,
                           'original_projection_clipped_candidates': sum(f['original_projection_visible'] is False for f in frames)})
        assert not pending, ('native actions have no observed complete event', scenario['name'], pending)
        assert consumed == set(range(len(all_frames))), ('native frames outside a complete action', scenario['name'], len(all_frames) - len(consumed))
    assert not required_references, ('original native references missing', required_references)
    assert reference_draws == 171
    assert sum(r['draws_bound'] for r in result) == total_frames
    return {'scenarios': result, 'complete_actions_checked': len(result),
            'all_native_frames_bound': total_frames, 'original_named_reference_frames_bound': reference_draws,
            'all_begin_events_have_matching_actual_RTS': True,
            'all_native_frames_assigned_exactly_once': True,
            'scope': 'Each row is one complete native action bounded by its own actor/entry/begin event and matching actual RTS, including later repeated actions in the same scenario. The two original named85/86-frame references remain required; every additional frame is checked exactly once. Native host presentation, not original MAME evidence. Custom image choices use the actual full source scale and LOD2 with an explicit (0,0) display-candidate clip input. The cached scale may remain older when the actual original projection is clipped. World height and ground shadow remain separate. Only begin/complete events define these boundaries; global shot/sound observations during an action do not establish which actor released the ball.'}


def validate(args):
    directory = args.directory.resolve()
    manifest_path, examples_path = directory / 'atlases/atlases.json', directory / 'examples.json'
    rom_path = ROOT / 'build/pwrgoal/regions/maincpu.bin'
    manifest, examples = json.loads(manifest_path.read_text()), json.loads(examples_path.read_text())
    rom = rom_path.read_bytes()
    image_proof = json.loads(args.image_proof.read_text())
    core = json.loads(args.core_proof.read_text())
    team = json.loads(args.team_proof.read_text())
    assert image_proof['passed'] and core['passed'] and not core['quick_development_run']
    for proof in (image_proof, core):
        assert proof['program_sha256'] == manifest['program_sha256'] == hashlib.sha256(rom[:0x100000]).hexdigest()
        current_sources(proof)
    assert examples['C_source_sha256'] == sha(ROOT / 'logic/recovered_ai_animation.c')
    inputs = {manifest_path, examples_path, args.image_proof, args.core_proof, args.team_proof,
              directory / 'atlases/packing-validation.json'}
    lookups = 0
    supplemental = {}
    indices = palette = None

    def lookup(graphic, render_word, allow_capture_variant=False):
        nonlocal lookups, indices, palette
        if str(render_word) in manifest['render_variants']:
            item = manifest['render_variants'][str(render_word)]['graphics'][str(graphic)]
            assert item['graphic_id'] == graphic and item['render_word'] == render_word
        else:
            assert allow_capture_variant, ('not an ordinary exported render word', render_word)
            key = f'{render_word:04x}/{graphic:04x}'
            if key not in supplemental:
                if indices is None:
                    indices_path = ROOT / 'build/pwrgoal/assets/sprites/tiles.indices.bin'
                    palette_path = ROOT / manifest['palette_source']
                    indices, palette = indices_path.read_bytes(), palette_path.read_bytes()
                    assert sha(palette_path) == manifest['palette_sha256']
                    inputs.update((indices_path, palette_path))
                meta, rgba = render_graphic(rom, indices, palette, graphic, render_word=render_word)
                relative = f'high-ball-capture-images/word-{render_word:04x}-graphic-{graphic:04x}.png'
                path = directory / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                _write_rgba_png(path, meta['width'], meta['height'], rgba)
                width, height, reread = read_png_rgba(path)
                assert (width, height, reread) == (meta['width'], meta['height'], rgba)
                supplemental[key] = {'graphic_id': graphic, 'render_word': render_word, 'file': relative,
                                     'width': width, 'height': height,
                                     'anchor': [-meta['anchor_left'], -meta['anchor_top']],
                                     'native_rgba_sha256': hashlib.sha256(rgba).hexdigest(), 'png_sha256': sha(path)}
            item = supplemental[key]
        lookups += 1
        return item

    tables = table_examples(rom, manifest, examples['examples'], image_proof, lookup)
    complete = complete_actions(rom, manifest, core, lookup)
    natural = natural_captures(rom, manifest, core, lookup, inputs)
    native = native_sequences(rom, manifest, team, lookup)
    supplement = {'palette_source': manifest['palette_source'], 'palette_sha256': manifest['palette_sha256'],
                  'graphics': supplemental,
                  'scope': 'Additional full render words actually seen in the natural captures. Files are relative to the ai-animations export directory, not its atlases subdirectory. These exact native composites use the same fixed exported palette; their colors are not claimed to reproduce the original live capture palette. The six complete runtime atlas variants remain unchanged.'}
    supplement_path = directory / 'high-ball-capture-images.json'
    supplement_path.write_text(json.dumps(supplement, indent=2) + '\n')
    inputs.add(supplement_path)
    cells = ''.join(f'<figure><img src="{item["file"]}" width="{item["width"] * 4}" height="{item["height"] * 4}" alt="Graphic {item["graphic_id"]:04x}, renderwoord {item["render_word"]:04x}"><figcaption>0x{item["graphic_id"]:04x} · woord 0x{item["render_word"]:04x}<br>anker {item["anchor"]}</figcaption></figure>' for item in supplemental.values())
    (directory / 'high-ball-capture-images.html').write_text('<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Power Goal · vastgelegde extra renderwoorden</title><style>body{background:#111b23;color:#eef6fa;font:17px/1.6 system-ui;max-width:1100px;margin:32px auto;padding:0 24px}a{color:#a7d7ff}section{display:flex;flex-wrap:wrap;gap:20px}figure{margin:0;padding:20px;background:#183c2b}img{image-rendering:pixelated;max-width:100%;height:auto}figcaption{font:14px/1.6 monospace}</style></head><body><p><a href="index.html">Animatiegalerij</a> · <a href="../../../docs/high-ball-animation.md">Beeldlogica en bewijs</a></p><h1>Extra renderwoord uit de oorspronkelijke opname</h1><p>Deze zeven oorspronkelijke composieten zijn daadwerkelijk met renderwoord 4 opgevraagd in de natuurlijke 0x31f1e-opname. Zij behouden dat volledige renderwoord en hun originele beeldanker. De pixels zijn opnieuw gedecodeerd met het vaste exportpalet; dit bewijst geen gelijke kleuren met het toenmalige live palet. Deze losse voorbeelden zijn geen nieuwe runtimeatlas of animatiereeks.</p><section>' + cells + '</section></body></html>')
    report = {'passed': True, 'program_sha256': manifest['program_sha256'], **tables,
              'original_complete_actions': complete, 'independent_mame': natural,
              'native_host_display_candidates': native, 'atlas_and_capture_variant_lookups_checked': lookups,
              'additional_capture_render_variants': {'images': len(supplemental),
                                                    'render_words': sorted({v['render_word'] for v in supplemental.values()}),
                                                    'metadata_file': str(supplement_path.relative_to(ROOT))},
              'input_sha256': {str(p.relative_to(ROOT)): sha(p) for p in sorted(inputs)},
              'sources_sha256': {str(p.relative_to(ROOT)): sha(p) for p in (
                  Path(__file__).resolve(), ROOT / 'powergoal/high_ball_animations.py',
                  ROOT / 'powergoal/ai_animations.py', ROOT / 'powergoal/animations.py',
                  ROOT / 'powergoal/frame_assets.py', ROOT / 'logic/recovered_ai_animation.c',
                  ROOT / 'logic/recovered_ai_animation.h')},
              'scope': 'Complete high-ball image/timing/asset integration, not additional MC68020 instruction cases.',
              'limitations': [
                  'The gallery uses native image pivots and a fixed captured palette. Its world-height metadata is never a pixel offset; it does not implement the original camera or F3 sprite priority.',
                  'The complete gallery references have no early ball claim. Real contacts can shorten contact windows and change release timing; all128 original scenarios and three natural recordings remain separate evidence.',
                  'Only three complete natural recordings are claimed. The incomplete31c52-001 attempt is historical; the exact31c52 entry is covered by original-instruction scenarios and the native chain, not relabeled as a natural capture.',
                  'DIRECT.POSE is the saved actor pose and may be stale during shared recovery. Recovery image selection is tied to the original direct base/live D5, not that stale actor word.',
                  'Natural queue renderword4 is exported explicitly as an additional native composite with the fixed export palette; it is not silently substituted with a runtime word3 image.']}
    output = args.out or directory / 'high-ball-sequence-validation.json'
    output.write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=ROOT / 'build/pwrgoal/ai-animations')
    parser.add_argument('--image-proof', type=Path, default=ROOT / 'build/pwrgoal/ai-animations/original-instruction-validation.json')
    parser.add_argument('--core-proof', type=Path, default=ROOT / 'build/pwrgoal/high-ball/validation.json')
    parser.add_argument('--team-proof', type=Path, default=ROOT / 'build/pwrgoal/team-host/validation.json')
    parser.add_argument('--out', type=Path)
    result = validate(parser.parse_args())
    print(json.dumps({k: result[k] for k in ('passed', 'example_frame_records_checked',
          'original_selector_rows_checked', 'atlas_and_capture_variant_lookups_checked',
          'additional_capture_render_variants')}, indent=2))
