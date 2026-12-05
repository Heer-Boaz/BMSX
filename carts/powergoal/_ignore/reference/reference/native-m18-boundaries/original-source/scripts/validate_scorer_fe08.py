#!/usr/bin/env python3
"""M18 scorerfe08: original MC68020 instructions versus portable C.

Uses the selected M17 held8 RAM/snapshot pair, the lossless compact natural
M18 MAME trace package and the supplied ROM. No bulk report/dump dependency.
Projection/renderer, scheduler and sound queues are explicit boundaries;
arithmetic, ROM programmes, callbacks, movement and shared tails run unchanged.
The report contains counts, hashes and compact transition records, not RAM dumps.
"""
import argparse
import ctypes as C
import hashlib
import gzip
import json
import random
import struct
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

from validate_goal_actor import State, Render, Result, r16, r32, w16, w32, buf
from validate_match import evs
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT = Path(__file__).resolve().parents[1]
RAM, SIZE, STACK, RETURN, ACTOR = 0x400000, 0x20000, 0x417000, 0xff000, 0x412ec8
ROM_SHA = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
NAMES = ('goal_actor', 'match', 'keeper', 'ai_animation', 'field', 'ball_control',
         'player', 'input', 'geometry', 'movement', 'animation',
         'keeper_animation', 'walk_animation', 'ball_launch', 'contact')
CALLBACKS = {0xfe9c, 0xfeb6, 0xfd40}
WATCH = CALLBACKS | {0xfe16, 0xfe5a, 0xfe4e, 0xfcd4, 0xfd14,
                    0xf5d8, 0xf5f0, 0xf630, 0xf670, 0x10608, 0x106b0}
RESUMES = {0x10b94: 0x10bd4, 0x10be2: 0x10bf8, 0xfe94: 0xfe94,
           0xfd10: 0xfd10}
PROGRAMS = (0xfd80, 0xfd9c, 0xfdba, 0xfdd6)
BODY_TABLES = (0xfd4e, 0xfc56)


def sha(b):
    return hashlib.sha256(b).hexdigest()


def routine_map(rom, report):
    """Deterministic links to the already selected original MAME listings."""
    listings = 'build/pwrgoal/m17-host/next-boundary-assembly/mame/'
    body = listings + '00fe08-00fed6.asm'
    shared = listings + '00fcd4-00fd4e.asm'

    def span(start, end, **extra):
        return {'start': hex(start), 'end_exclusive': hex(end),
                'sha256': sha(rom[start:end]), **extra}

    definitions = [
        (0xfe08, 0xfe16, [0xfe08, 0xfe12], 'B8 selector and genuine 10B7A/10BE2 calls', body),
        (0xfe16, 0xfe4e, [0xfe16], 'Wrapped CMPI.W/BPL; four random programmes; D6 cursor, A4 callback and imagebase initialization', body),
        (0xfe4e, 0xfe6a, [0xfe4e, 0xfe50, 0xfe5a, 0xfe64], 'WORD durations; EXG-backed signed relative cursor; zero subsequence switch; EXT.W and genuine callback JSR', body),
        (0xfe6a, 0xfe98, [0xfe6a, 0xfe94], 'Original ground body request, D5 render word and exact FE94 yield continuation', body),
        (0xfe98, 0xfe9c, [0xfe98], 'Explicit branch to F5F0; tested as direct block entry, not claimed reached by the four normal programmes', body),
        (0xfe9c, 0xfeb6, [0xfe9c], 'Sound86, signed repetition counter, A4 update through the same EXG programme cursor and RTS', body),
        (0xfeb6, 0xfed6, [0xfeb6], 'Discard callback return; reset A3/D7/basepointer, normalize D5.low and branch to shared FCD4', body),
        (0xfcd4, 0xfce4, [0xfcd4, 0xfcd6], 'Shared WORD duration loop with actual FD40 callback and zero terminator', shared),
        (0xfce4, 0xfd18, [0xfce4, 0xfd10, 0xfd14], 'Shared ground body request, FD10 yield and direct F5F0 tail', shared),
        (0xfd40, 0xfd4e, [0xfd40], 'Previously translated callback: EXT.W D7, sound89 and RTS', shared),
    ]
    blocks = [span(start, end, c_cases=[hex(x) for x in cases], meaning=meaning,
                   assembly_listing=listing, c_source='logic/recovered_goal_actor.c',
                   c_function='powergoal_goal_actor_tick')
              for start, end, cases, meaning, listing in definitions]
    anchors = [
        (0xfe08, 0xfe12, 'case 0xfe08:', None, 'Set sound selector B8 and call10B7A with FE12 return'),
        (0xfe12, 0xfe16, 'case 0xfe12:', None, 'Call real10BE2 deceleration with FE16 return'),
        (0xfe16, 0xfe2e, 'case 0xfe16:', 'uint32_t cursor=r32(p+0xfdf8u+', 'Wrapped sign test and WORD-only direction/pose writes'),
        (0xfe2e, 0xfe40, 'uint32_t cursor=r32(p+0xfdf8u+', None, 'RNG index, selected counter and full D6 cursor'),
        (0xfe40, 0xfe4e, 's->table=0xfe9c;w32(r+0x10782,0xfd4e);', None, 'A4 callback and initial basepointer'),
        (0xfe4e, 0xfe50, 'case 0xfe4e:', None, 'MOVE.W duration preserves D7.high and advances A3'),
        (0xfe50, 0xfe5a, 'case 0xfe94:case 0xfe50:', 'case 0xfe64:', 'Signed duration decrement and zero-subsequence control'),
        (0xfe5a, 0xfe64, 'case 0xfe5a:', None, 'EXG D6/A0 pair expressed as preserved full programme cursor; relative WORD based on its own address'),
        (0xfe64, 0xfe6a, 'case 0xfe64:', None, 'Negative marker EXT.W and actual indirect callback return FE6A'),
        (0xfe6a, 0xfe94, 'case 0xfe6a:', None, 'One ground body request and scheduler yield'),
        (0xfe94, 0xfe98, 'case 0xfe94:case 0xfe50:', None, 'Resume after wait argument cleanup and return to duration decrement'),
        (0xfe98, 0xfe9c, 'case 0xfe98:case 0xfd14:', None, 'Explicit branch into shared F5F0 tail'),
        (0xfe9c, 0xfeb6, 'case 0xfe9c:', 'case 0xfeb6:', 'Sound86, signed counter, callback-cursor EXG update and genuine RTS'),
        (0xfeb6, 0xfed6, 'case 0xfeb6:', None, 'Drop exactly one callback return, MOVEQ D7=0, fallback state and direct FCD4 jump'),
        (0xfcd4, 0xfcd6, 'case 0xfcd4:', None, 'Shared duration load before initial decrement'),
        (0xfcd6, 0xfce4, 'case 0xfd10:case 0xfcd6:', 'case 0xfce4:', 'Shared signed duration loop, zero branch and FD40 JSR'),
        (0xfce4, 0xfd10, 'case 0xfce4:', None, 'Fallback ground body and exact FD10 yield'),
        (0xfd10, 0xfd14, 'case 0xfd10:case 0xfcd6:', None, 'Shared resume after wait cleanup'),
        (0xfd14, 0xfd18, 'case 0xfe98:case 0xfd14:', None, 'Actual zero-terminator branch to F5F0'),
        (0xfd40, 0xfd4e, 'case 0xfd40:', None, 'Shared EXT.W, sound89 and RTS'),
        (0xf5f0, 0xf630, 'case 0xf5f0:', None, 'Previously translated shared sound-stop, camera and worker-allocation tail; reached by complete oracle chains'),
    ]
    asm_blocks = []
    for start, end, anchor, end_anchor, meaning in anchors:
        block = span(start, end, opcode_bytes_hex=rom[start:end].hex(),
                     c_function='powergoal_goal_actor_tick', c_anchor=anchor, meaning=meaning)
        if end_anchor:
            block['c_end_anchor'] = end_anchor
        asm_blocks.append(block)
    code_ranges = [span(0xfe08, 0xfed6), span(0xfcd4, 0xfd18),
                   span(0xfd40, 0xfd4e), span(0xf5f0, 0xf630)]
    for block in asm_blocks:
        start, end = int(block['start'], 0), int(block['end_exclusive'], 0)
        assert any(int(code['start'], 0) <= start < end <= int(code['end_exclusive'], 0)
                   for code in code_ranges), ('undeclared assembly block range', block)
        assert bytes.fromhex(block['opcode_bytes_hex']) == rom[start:end]
    tables = [span(0xfc56, 0xfc5c, width=2, meaning='Three fallback ground body bases 161C'),
              span(0xfc86, 0xfc98, width=2, meaning='Fallback durations/poses: 12:0,4:1,4:2,803C:3,zero; actual intervals11,4,4,60'),
              span(0xfd4e, 0xfd54, width=2, meaning='Three initial ground body bases 0FCC'),
              span(0xfd54, 0xfd80, width=2, meaning='Overlapping duration/pose words and FD7E control entry'),
              span(0xfdf8, 0xfe08, width=4, meaning='Four absolute programme pointers selected by RNG & 000C')]
    for start, end in zip(PROGRAMS, (*PROGRAMS[1:], 0xfdf8)):
        tables.append(span(start, end, width=2, meaning='Counter followed by context-dependent signed self-relative words',
                           initial_counter=int.from_bytes(rom[start:start + 2], 'big'),
                           cursor_records=[item for item in report['EXG_cursor_records']
                                           if start < int(item['word_address'], 0) < end]))
    return {'program_sha256': ROM_SHA, 'milestone': 'M18',
            'address_units': 'Original MC68020 byte addresses; all code/data endpoints exclusive.',
            'new_public_c_functions': 0,
            'validation': f"{report['cases']} current-source original-oracle comparisons; historical M17 receipts are not recounted.",
            'routines': [{'c_source': 'logic/recovered_goal_actor.c', 'header': 'logic/recovered_goal_actor.h',
                          'c_function': 'powergoal_goal_actor_tick', 'role': 'coroutine',
                          'title': 'Scorer FE08: EXG programme cursors, exact callbacks, shared WORD tail and real formation arrival',
                          'entries': ['0xfe08', '0xfe9c', '0xfeb6', '0xfcd4', '0xfd40'],
                          'code_ranges': code_ranges,
                          'validation_report': 'build/pwrgoal/scorer-fe08/validation.json',
                          'validation_groups': list(report['groups']), 'c_blocks': blocks,
                          'asm_c_blocks': asm_blocks, 'tables': tables,
                          'aliases': ['word', 'sw', 'sb', 'call', 'ret', 'random_word', 'draw_pose', 'sound'],
                          'notes': 'No ABI change. sequence is physical A3, table callback A4 and d6 the full programme cursor. M17 saved D6=50 remains unknown; four arbitrary assignments are fixture variants. FE98 is an isolated direct-entry proof; FD18-FD40 is adjacent unported context. Original opcode execution retains all arithmetic and table reads; external queues and projection have explicit boundary stubs.',
                          'shared_recovered_dependencies': [
                              {'entry': '0x10b7a', 'map': 'build/pwrgoal/goal-actor/routine-map.json', 'meaning': 'Approach with actual10BD4 yield and FE12 RTS continuation'},
                              {'entry': '0x10be2', 'map': 'build/pwrgoal/goal-actor/routine-map.json', 'meaning': 'Deceleration with actual10BF8 yield and FE16 RTS continuation'},
                              {'entry': '0xf5f0', 'map': 'build/pwrgoal/goal-actor/routine-map.json', 'meaning': 'Sound stops, camera, task requests and actual formation dispatch'},
                              {'entry': '0x10608', 'map': 'build/pwrgoal/goal-actor/routine-map.json', 'meaning': 'Real formation movement, arrival and kickoff owner behavior'}],
                          'external_boundaries': [{'entry': hex(pc), 'meaning': meaning} for pc, meaning in (
                              (0x974, 'Actual yield waitword, resume and remaining return stack compared'),
                              (0x31a0, 'One ordered ground body render request; no additional shadow or overlay'),
                              (0x4580, 'Ground projection'), (0x4730, 'Projection completion'),
                              (0x1886, 'Ordered sound request'), (0x1a4e, 'Ordered sound-stop request'),
                              (0x14ba8, 'Real post-formation reset'))]}],
            'untranslated_adjacent_code': [span(0xfd18, 0xfd40, meaning='Other scorer callback; not reached by FE08 and not added here')]}


def natural_capture_check(directory, lib, step, rom):
    """Replay C continuously with measured external between-interval changes.

    No original RAM/register values replace C outputs before comparison.
    Only the declared renderer/audio/scheduler boundary state is accepted
    after each comparison, followed by observed AFTER->BEFORE deltas.
    """
    directory = directory.resolve()
    package = json.loads((directory / 'provenance.json').read_text())
    inputs = []
    for name in ('provenance.json', *package['files']):
        path = directory / name
        data = path.read_bytes()
        if name != 'provenance.json':
            assert sha(data) == package['files'][name]['sha256']
            assert len(data) == package['files'][name]['bytes']
        inputs.append({'path': str(path.relative_to(ROOT)), 'bytes': len(data), 'sha256': sha(data)})
    raw_trace = gzip.decompress((directory / 'trace.json.gz').read_bytes())
    assert sha(raw_trace) == package['capture_report_sha256']
    trace = json.loads(raw_trace)
    assert trace['complete'] and trace['requested_entry'] == 0xfe08 and trace['endpoint'] == 0xf5f0
    assert trace['program_sha256'] == ROM_SHA
    registers = trace['entry_registers']
    actor, base_sp = registers['A2'], registers['SP']
    addresses = {item['name']: actor if item['address'] == 'temp2' else int(item['address'], 16)
                 for item in trace['regions']}
    sizes = {item['name']: item['bytes'] for item in trace['regions']}
    previous, decoded, verified_samples = {}, [], 0
    for sample in trace['samples']:
        regions = {}
        for name, encoded in sample['regions'].items():
            current = bytearray.fromhex(encoded['hex']) if 'hex' in encoded else previous[name].copy()
            for offset, hexdata in encoded.get('patches', []):
                patch = bytes.fromhex(hexdata)
                assert 0 <= offset <= sizes[name] - len(patch)
                current[offset:offset + len(patch)] = patch
            assert len(current) == sizes[name] and sha(current) == encoded['sha256']
            previous[name] = current
            regions[name] = current
            verified_samples += 1
        decoded.append(regions)
    assert len(trace['samples']) == 2 * trace['recorded_intervals']
    entry_ram = (directory / 'action_entry-workram.bin').read_bytes()
    finish_ram = (directory / 'finished-workram.bin').read_bytes()
    for index, ram, shared_name in ((0, entry_ram, 'action_entry-shared.bin'),
                                     (-1, finish_ram, 'finished-shared.bin')):
        for name, data in decoded[index].items():
            address = addresses[name]
            expected = (directory / shared_name).read_bytes() if name == 'shared' else ram[address - RAM:address - RAM + len(data)]
            assert data == expected
    native = buf(entry_ram)
    state = State(entry=0xfe08, actor=actor, sequence=registers['A3'], table=registers['A4'],
                  d5=registers['D5'], d6=registers['D6'], d7=registers['D7'], variant=0xfe08)
    callback_trace = (State * 32).in_dll(lib, 'powergoal_fe08_probe_states')
    callback_trace_count = C.c_uint32.in_dll(lib, 'powergoal_fe08_probe_states_count')
    probe_count = C.c_uint32.in_dll(lib, 'powergoal_fe08_probe_count')
    probe_ram = (C.c_uint8 * SIZE).in_dll(lib, 'powergoal_fe08_probe_ram')
    external_counts, observed_counts, callback_counts, body_counts = Counter(), Counter(), Counter(), Counter()
    outcome_hash, external_hash = hashlib.sha256(), hashlib.sha256()
    live = (('A3', 'sequence'), ('A4', 'table'), ('D5', 'd5'), ('D6', 'd6'), ('D7', 'd7'))
    cache_offsets = {*range(0x4c, 0x50), *range(0x54, 0x58)}
    intervals = trace['recorded_intervals']
    for interval in range(intervals):
        before, after = trace['samples'][interval * 2:interval * 2 + 2]
        before_regions, after_regions = decoded[interval * 2:interval * 2 + 2]
        assert before['label'] == f'BEFORE{interval:04d}' and after['label'] == f'AFTER{interval:04d}'
        expected_before_pc = 0xfe08 if not interval else RESUMES[state.entry]
        assert before['registers']['PC'] == expected_before_pc
        for register, field in live:
            assert getattr(state, field) == before['registers'][register], ('natural before register', interval, register)
        assert before['registers']['SP'] == base_sp - state.depth * 4 - (2 if interval else 0)
        # These are observed external modifications during the scheduler gap,
        # not scorer outputs and not an invented fixed input movie.
        if interval:
            previous_regions = decoded[interval * 2 - 1]
            for name, data in before_regions.items():
                if name == 'shared':
                    continue
                address = addresses[name]
                for offset, (old, new) in enumerate(zip(previous_regions[name], data)):
                    if old != new:
                        native[address - RAM + offset] = new
                        external_counts[name] += 1
                        external_hash.update(struct.pack('>III', interval, address + offset, new))
        for name, data in before_regions.items():
            if name != 'shared':
                address = addresses[name]
                assert bytes(native[address - RAM:address - RAM + len(data)]) == data, ('natural before RAM', interval, name)
        previous_probe_count = probe_count.value
        out = step(native, state)
        final = after['registers']['PC'] == 0xf5f0
        observed_state, observed_ram, observed_out = state, native, out
        if final:
            assert interval == intervals - 1 and probe_count.value == previous_probe_count + 1
            observed_state = State.from_buffer_copy(State.in_dll(lib, 'powergoal_fe08_probe_state'))
            observed_out = Result.from_buffer_copy(Result.in_dll(lib, 'powergoal_fe08_probe_result'))
            observed_ram = probe_ram
            assert observed_state.entry == 0xf5f0 and observed_state.depth == 0
            assert after['registers'] == trace['finish_registers']
            assert after['registers']['SP'] == base_sp
        else:
            assert after['registers']['PC'] == 0x974 and observed_out.match.wait_ticks == 1
            assert after['registers']['SP'] == base_sp - observed_state.depth * 4 - 6
            following = trace['samples'][interval * 2 + 2]
            assert following['registers']['PC'] == RESUMES[observed_state.entry]
            assert following['context']['frame'] == (after['context']['frame'] + observed_out.match.wait_ticks) & 65535
        for register, field in live:
            assert getattr(observed_state, field) == after['registers'][register], ('natural after register', interval, register)
        for name in ('actor', 'scorer'):
            address, expected = addresses[name], after_regions[name]
            actual = bytes(observed_ram[address - RAM:address - RAM + len(expected)])
            assert all(actual[offset] == expected[offset] for offset in range(len(expected))
                       if not (name == 'actor' and offset in cache_offsets)), ('natural RAM', interval, name)
        rng_offset = 0x40e860 - addresses['sound']
        assert bytes(observed_ram[0xe860:0xe862]) == after_regions['sound'][rng_offset:rng_offset + 2]
        expected_events = [(e['kind'], e['id']) if e['kind'] == 'SOUND'
                           else (e['kind'], e['id'], e['word'])
                           for e in before['events'] if e['kind'] in ('SOUND', 'SPRITE')]
        actual_events = [('SOUND', e[1]) if e[0] == 1 else ('SPRITE', e[1], e[3])
                         for e in evs(observed_out.match) if e[0] in (1, 12)]
        assert len(actual_events) == observed_out.match.count
        assert actual_events == expected_events, ('natural ordered sound/render requests', interval)
        observed_counts.update(e[0] for e in actual_events)
        native_trace = callback_trace[:callback_trace_count.value]
        original_trace = [e for e in before['events'] if e['kind'] == 'TABLE_CALLBACK'
                          or e['kind'] == 'PROGRAM' and e['pc'] in (0xfe5a, 0xfe4e)]
        assert len(native_trace) == len(original_trace)
        for current, original in zip(native_trace, original_trace):
            assert current.entry == original['pc']
            for register, field in (('d6', 'd6'), ('d7', 'd7'), ('a3', 'sequence')):
                assert getattr(current, field) == original[register], ('natural internal register', interval, hex(current.entry), register)
            if 'a4' in original:
                assert current.table == original['a4']
            if original['kind'] == 'TABLE_CALLBACK':
                callback_counts[hex(original['pc'])] += 1
        bodies = [e for e in before['events'] if e['kind'] == 'DRAW' and e['pc'] in (0xfe6a, 0xfce4)]
        requests = [g for g in observed_out.renders[:observed_out.render_count] if g.helper == 0x31a0 and g.table in BODY_TABLES]
        assert len(bodies) == len(requests)
        for original, request in zip(bodies, requests):
            assert request.table == original['bases'] and request.pose == int.from_bytes(rom[original['a3']:][:2], 'big')
            assert request.render_word == original['d5'] >> 16
            assert (request.x, request.y, request.height, request.layer, request.contact_offset) == (original['x'], original['y'], 0, 0, 0)
            body_counts[hex(original['pc'])] += 1
        outcome_hash.update(bytes(observed_ram[actor - RAM:actor - RAM + 256]))
        outcome_hash.update(bytes(observed_ram[0x10770:0x10790]))
        outcome_hash.update(json.dumps([interval, [getattr(observed_state, field) for _, field in live], actual_events], separators=(',', ':')).encode())
        # Actual projection cache, audio queue and scheduler state belong to
        # those external boundaries. They are never presented as C outputs.
        if not final:
            for name, data in after_regions.items():
                address = addresses[name]
                if name == 'actor':
                    for offset in cache_offsets:
                        native[address - RAM + offset] = data[offset]
                elif name not in ('scorer', 'shared'):
                    native[address - RAM:address - RAM + len(data)] = data
    assert verified_samples == package['verified_region_samples']
    return {'status': 'pass', 'cases': intervals, 'source': 'Natural unforced MAME 0.276 execution',
            'input_package': str(directory.relative_to(ROOT)), 'inputs': inputs,
            'trace_json_sha256': sha(raw_trace), 'verified_region_samples': verified_samples,
            'actor': hex(actor), 'entry_frame': hex(trace['samples'][0]['context']['frame']),
            'finish_frame': hex(trace['samples'][-1]['context']['frame']), 'endpoint': '0xf5f0',
            'selected_program': hex(package['selected_program']), 'observed_incoming_D6': hex(registers['D6']),
            'observed_incoming_A4': hex(registers['A4']), 'M17_unknown_fixture_register_status_unchanged': True,
            'yield_intervals': intervals - 1, 'finish_intervals': 1,
            'ordered_event_counts': dict(observed_counts), 'body_draws': dict(body_counts),
            'callback_counts': dict(callback_counts), 'continuous_C_result_sha256': outcome_hash.hexdigest(),
            'observed_between_interval_external_changed_bytes': dict(external_counts),
            'observed_between_interval_external_changes_sha256': external_hash.hexdigest(),
            'compared': ['actor256 bytes except renderer caches +4C..+4F/+54..+57; entire scorer32 bytes; RNG WORD',
                         'continuous D5/D6/D7/A3/A4, genuine resume PCs and measured SP/depth at every before/after',
                         'every ordered sound request and visible sprite ID/renderword; all507 original draws were visible',
                         'internal FE5A/FE4E and all FE9C/FEB6/FD40 calls with recorded live cursor registers',
                         'all247 body requests with exact table/pose/ground coordinates',
                         'final pre-tail F5F0 state via test-only read-only C snapshot; production code unchanged'],
            'limits': ['Full128KiB RAM is captured only at entry and finish; interval RAM equality is limited to named compared bytes.',
                       'Real projection caches, sound/audio queues and scheduler regions are accepted as external boundary outputs, then measured AFTER->BEFORE deltas are applied.',
                       'Wait1 is confirmed by original next-frame resume and exact SP; stack waitword bytes were not included in this natural trace. The separate MC68020 oracle directly checks waitwords and stacked return addresses.',
                       'Capture finishes at F5F0 before the shared formation tail; formation equivalence comes from separate complete original-oracle chains.']}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--quick', action='store_true')
    ap.add_argument('--out', type=Path, default=ROOT / 'build/pwrgoal/scorer-fe08/validation.json')
    ap.add_argument('--natural-capture', type=Path, default=ROOT / 'captures/m18-fe08-compact')
    args = ap.parse_args()
    args.out = args.out.resolve()
    import unicorn as U
    from unicorn import m68k_const as K
    rom = (ROOT / 'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert sha(rom) == ROM_SHA
    program = (C.c_uint8 * len(rom)).from_buffer_copy(rom)
    q14 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x228a))
    q15 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x208a))
    fixture_dir = ROOT / 'captures/native-m17-boundaries'
    fixtures, inputs = {}, []
    for label in ('held8',):
        ramfile = fixture_dir / f'{label}-at-boundary-workram.bin'
        snapshot = fixture_dir / f'{label}-at-boundary-snapshot.json'
        raw, data = ramfile.read_bytes(), json.loads(snapshot.read_text())
        context = next(x for x in data['native_fixture_goal_context'] if int(x['actor'], 0) == ACTOR)
        fixtures[label] = (raw, context)
        for path in (ramfile, snapshot):
            inputs.append({'path': str(path.relative_to(ROOT)), 'bytes': path.stat().st_size, 'sha256': sha(path.read_bytes())})
    sources = [ROOT / f'logic/recovered_{name}.c' for name in NAMES]
    hashes = source_snapshot(ROOT, sources, __file__, additional=[
        ROOT / 'scripts/validate_goal_actor.py', ROOT / 'scripts/validate_match.py',
        ROOT / 'scripts/validate_sound_commands.py'])
    rng = random.Random(0x18fe08)
    counts, instruction_counts, callback_counts = Counter(), Counter(), Counter()
    event_counts, write_counts, case_digests = Counter(), Counter(), {}
    chains, cursor_records = [], []
    cursor_counts, stack_drop_counts = Counter(), Counter()
    pending_cursor, pending_drop = {}, {}
    u = U.Uc(U.UC_ARCH_M68K, U.UC_MODE_BIG_ENDIAN)
    u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0, 0x100000)
    u.mem_write(0, rom)
    u.mem_map(RAM, SIZE)
    boundaries = {0x1886: 1, 0x1a4e: 2, 0xa80: 3, 0xa8a: 5,
                  0xaf8: 4, 0xb8a: 6, 0xb7e: 7}
    for pc in boundaries:
        u.mem_write(pc, bytes.fromhex('4e75'))
    for pc in (0x31a0, 0x3220, 0x179d0):
        u.mem_write(pc, bytes.fromhex('4e75'))
    for pc in (0x4580, 0x45fa):
        u.mem_write(pc, bytes.fromhex('7000740076004e75'))
    u.mem_write(0x4730, bytes.fromhex('78004e75'))
    stops = {0x974, 0x14ba8, 0x1bdf8, 0x2d662, 0x52be, RETURN,
             0xf84e, 0xf9f2, 0xfc98, 0x10036}
    events, metadata, writes, visits = [], [], [], []
    helper, drawn, height, contact = 0, False, 0, False
    accepted = (1 << 64) - 1
    callback_actors = {}

    def reg(name):
        return u.reg_read(getattr(K, 'UC_M68K_REG_' + name))

    def gw(a):
        return int.from_bytes(u.mem_read(a, 2), 'big')

    def gl(a):
        return int.from_bytes(u.mem_read(a, 4), 'big')

    def render(pc, graphic, renderword, z=0):
        xy = (gw(ACTOR + 6) << 16) | gw(ACTOR + 8)
        events.append((12, graphic & 65535, pc, renderword & 65535, xy, z))
        metadata.append({'helper': pc, 'height': z, 'contact_offset': int(contact),
                         'layer': 2 if pc == 0x3220 else 1 if contact else 0})

    def hook(uc, pc, size, user):
        nonlocal helper, drawn, height, contact
        instruction_counts[pc] += 1
        if pc in stops and not (pc == 0x2d662 and (u.mem_read(ACTOR + 1, 1)[0] & 1)):
            uc.emu_stop()
            return
        if pc in WATCH:
            visits.append(pc)
            if pc in CALLBACKS:
                callback_counts[pc] += 1
        if pc in (0xfe5a, 0xfeac):
            pending_cursor.clear()
            pending_cursor.update(pc=pc, cursor=reg('D6'), a0=reg('A0'), sp=reg('A7'))
        if pc in (0xfe62, 0xfeb4) and pending_cursor:
            before = dict(pending_cursor)
            assert (pc == 0xfe62) == (before['pc'] == 0xfe5a)
            target = (before['cursor'] + struct.unpack_from('>h', rom, before['cursor'])[0]) & 0xffffffff
            target_register = 'A3' if pc == 0xfe62 else 'A4'
            assert reg(target_register) == target and reg('D6') == before['cursor'] + 2
            assert reg('A0') == before['a0'] and reg('A7') == before['sp']
            key = (before['pc'], before['cursor'], target)
            cursor_counts[key] += 1
            pending_cursor.clear()
        if pc == 0xfeb6:
            pending_drop.clear()
            pending_drop.update(sp=reg('A7'), return_pc=gl(reg('A7')))
        if pc == 0xfcd4 and pending_drop:
            assert reg('A7') == pending_drop['sp'] + 4
            assert reg('A3') == 0xfc86 and reg('A4') == 0xfd40 and reg('D7') == 0
            assert gl(0x410782) == 0xfc56
            stack_drop_counts[hex(pending_drop['return_pc'])] += 1
            pending_drop.clear()
        if pc in boundaries:
            sp, kind = reg('A7'), boundaries[pc]
            ident, a, b = 0 if pc == 0xb7e else gw(sp + 4), 0, 0
            if pc == 0xb7e:
                a = gl(sp + 4)
            elif pc in (0xa8a, 0xaf8):
                a = gl(sp + 6)
            elif pc == 0xb8a:
                a, b = callback_actors.get(ident, 0), int(bool(accepted & (1 << ident)))
                uc.reg_write(K.UC_M68K_REG_SR, (reg('SR') & ~1) | (1 - b))
            events.append((kind, ident, pc, a, b, 0))
        elif pc in (0x10d52, 0x10d7c):
            helper, drawn, contact = pc, False, False
        elif pc == 0xdad4:
            helper, drawn, contact = 0, False, True
        elif pc == 0x45fa:
            height = reg('D4') & 65535
        elif pc == 0x4580:
            height = 0
        elif pc == 0x10dd6:
            graphic = (reg('D0') + (((u.mem_read(ACTOR + 0x5f, 1)[0] + 16) & 255) >> 5)) & 65535
            render(helper or pc, graphic, gw(ACTOR + 0x20))
            drawn = True
        elif pc in (0x31a0, 0x3220):
            if not drawn:
                render(pc, reg('D0') & 65535, reg('D0') >> 16, height)
                if pc == 0x31a0 and gl(reg('A7')) in (0xfe8c, 0xfd08):
                    metadata[-1].update(table=gl(0x410782), pose=gw(reg('A3')),
                        base=reg('D0') & 65535, cache_projection=0,
                        x=gw(ACTOR + 6), y=gw(ACTOR + 8), facing=gw(ACTOR + 0x5e),
                        phase=gw(ACTOR + 0x58), render_word=reg('D5') >> 16)
            helper, drawn, contact = 0, False, False
        elif pc == 0x2b22a:
            events.append((13, 0, pc, reg('A2'), 0, 0))
        elif pc == 0x179d0:
            # The formation owner can draw its first kickoff idle on the same
            # interval as arrival. The table request is an explicit boundary.
            facing = gw(ACTOR + 0x5e)
            direction = ((facing & 0xff00) | ((facing + 16) & 255)) >> 5
            base = int.from_bytes(rom[reg('A3') + gw(0x40fc48) * 2:][:2], 'big')
            render(pc, base + (reg('D5') & 65535) + direction, gw(ACTOR + 0x20))

    def write_hook(uc, access, addr, size, value, user):
        assert RAM <= addr and addr + size <= RAM + SIZE, ('write outside WorkRAM', hex(reg('PC')), hex(addr), size)
        writes.append((addr, size))

    u.hook_add(U.UC_HOOK_CODE, hook)
    u.hook_add(U.UC_HOOK_MEM_WRITE, write_hook)

    def setup(raw, state):
        nonlocal helper, drawn, height, contact
        u.mem_write(RAM, bytes(raw))
        helper, drawn, height, contact = 0, False, 0, False
        pending_cursor.clear(); pending_drop.clear()
        for index in range(8):
            u.reg_write(getattr(K, 'UC_M68K_REG_D' + str(index)), 0x1234abcd)
        for index in range(7):
            u.reg_write(getattr(K, 'UC_M68K_REG_A' + str(index)), 0)
        sp = STACK
        u.mem_write(sp, RETURN.to_bytes(4, 'big'))
        for ret in state.return_pc[:state.depth]:
            sp -= 4
            u.mem_write(sp, int(ret).to_bytes(4, 'big'))
        for name, value in {'SR': 0x2000, 'A2': ACTOR, 'A3': state.sequence,
                            'A4': state.table, 'A5': 0x410000, 'A6': STACK,
                            'A7': sp, 'PC': state.entry, 'D5': state.d5,
                            'D6': state.d6, 'D7': state.d7}.items():
            u.reg_write(getattr(K, 'UC_M68K_REG_' + name), value)
        if state.entry == 0xfe64:
            # FE64 is BPL, consuming MOVE.W's N/Z flags from FE56; this
            # isolated block fixture must retain that exact entry contract.
            u.reg_write(K.UC_M68K_REG_SR, 0x2000 | (8 if state.d7 & 0x8000 else 0)
                        | (4 if not state.d7 & 65535 else 0))
        callback_actors.clear()
        for side in range(2):
            for index in range(11):
                addr = 0x4123c8 + side * 0xb00 + index * 256
                callback_actors[r16(raw, addr + 0x22)] = addr
        callback_actors[0x24] = 0x413ac8

    def run():
        events.clear(); metadata.clear(); writes.clear(); visits.clear()
        try:
            u.emu_start(reg('PC'), RETURN + 2, count=1000000)
        except Exception as exc:
            raise AssertionError(('original exception', hex(reg('PC')), str(exc))) from exc
        assert reg('PC') in stops, ('instruction limit', hex(reg('PC')))
        return reg('PC')

    def compare(group, native, state, out, endpoint):
        actual, wanted = bytearray(u.mem_read(RAM, SIZE)), bytearray(native)
        # The host owns projection caches; its world-coordinate requests are
        # compared below. The private oracle call stack is compared separately.
        for low, high in ((STACK - 512, STACK + 32), (ACTOR + 0x4c, ACTOR + 0x50),
                          (ACTOR + 0x54, ACTOR + 0x58)):
            wanted[low - RAM:high - RAM] = actual[low - RAM:high - RAM]
        assert wanted == actual, (group, counts[group], 'RAM',
            [(hex(i + RAM), wanted[i], actual[i]) for i in range(SIZE) if wanted[i] != actual[i]][:24])
        assert evs(out.match) == events, (group, counts[group], 'events', evs(out.match), events)
        assert bool(out.match.wait_ticks) == (endpoint == 0x974), (group, 'yield', hex(endpoint))
        if endpoint == 0x974:
            assert out.match.wait_ticks == gw(reg('A7') + 4)
        else:
            assert out.match.external_entry == endpoint, (group, hex(out.match.external_entry), hex(endpoint))
        assert state.d6 == reg('D6'), (group, 'D6', hex(state.d6), hex(reg('D6')))
        assert reg('A2') == ACTOR and reg('A5') == 0x410000
        # These registers remain live across the approach/scorer/shared walk
        # tail; formation later reuses A3/A4/D5 as ordinary scratch registers.
        if state.entry in RESUMES or endpoint == RETURN:
            for name, field in (('A3', 'sequence'), ('A4', 'table'), ('D5', 'd5'), ('D7', 'd7')):
                assert getattr(state, field) == reg(name), (group, counts[group], name, hex(getattr(state, field)), hex(reg(name)))
        if state.entry in RESUMES and endpoint == 0x974:
            assert gl(reg('A7')) == RESUMES[state.entry], (group, 'resume', hex(state.entry), hex(gl(reg('A7'))))
            oracle_returns = [gl(reg('A7') + 6 + 4 * index) for index in range(state.depth)]
            assert oracle_returns == list(reversed(state.return_pc[:state.depth])), (group, 'return stack', oracle_returns, list(state.return_pc[:state.depth]))
            assert reg('A7') == STACK - 4 * state.depth - 6, (group, 'exact stack pointer', hex(reg('A7')), state.depth)
            assert gl(reg('A7') + 6 + 4 * state.depth) == RETURN
        assert out.render_count == len(metadata)
        for got, expected in zip(out.renders[:out.render_count], metadata):
            for key, value in expected.items():
                assert getattr(got, key) == value, (group, 'render metadata', key, getattr(got, key), value)
            if got.helper == 0x31a0 and state.entry in (0xfe94, 0xfd10):
                assert got.table == gl(0x410782) and got.pose == gw(reg('A3'))
                assert got.base == got.graphic and got.height == got.contact_offset == got.cache_projection == 0
                assert got.render_word == reg('D5') >> 16
                assert got.event_index < out.match.count
        counts[group] += 1
        write_counts[group] += len(writes)
        event_counts[group] += len(events)
        digest = case_digests.setdefault(group, hashlib.sha256())
        digest.update(wanted)
        digest.update(json.dumps([state.entry, state.sequence, state.table, state.d5, state.d6, state.d7,
                                  state.depth, list(state.return_pc), events], separators=(',', ':')).encode())

    def initial():
        raw = bytearray(fixtures['held8'][0])
        w16(raw, ACTOR + 6, 0x1000); w16(raw, ACTOR + 8, 0x1000)
        w16(raw, ACTOR + 10, 0); w16(raw, ACTOR + 0x58, 0)
        w16(raw, ACTOR + 0x5c, 0); w16(raw, ACTOR + 0x5e, 0)
        w16(raw, ACTOR + 0x88, 16); w16(raw, ACTOR + 0x40, 24)
        w16(raw, 0x41077c, 32); w16(raw, 0x41077e, 16)
        w16(raw, 0x40fc48, 2)
        w32(raw, 0x410782, 0xfd4e)
        w16(raw, 0x410778, 2)
        w32(raw, 0x411b8a, 0x4123c8)
        return raw

    with tempfile.TemporaryDirectory() as temp:
        so = Path(temp) / 'scorer.so'
        # Read-only probes observe the exact production C case before F5F0
        # runs on, and internal calls that MAME recorded. No control flow,
        # game RAM, register state or return value is changed by these calls.
        probe_header = ('\nvoid powergoal_fe08_probe(uint32_t,const uint8_t*,const powergoal_goal_actor_state*,'
                        'const powergoal_goal_actor_result*);\n')
        source_text = sources[0].read_text()
        instrumented = source_text.replace('static uint16_t r16(', probe_header + 'static uint16_t r16(', 1)
        for pc in (0xfe5a, 0xfe4e, 0xfe9c, 0xfeb6, 0xfd40, 0xf5f0):
            needle = f'case {hex(pc)}:'
            assert source_text.count(needle) == 1
            instrumented = instrumented.replace(needle, needle + f'powergoal_fe08_probe({hex(pc)},r,s,&out);', 1)
        instrumented_path = Path(temp) / 'goal-actor-with-readonly-probes.c'
        instrumented_path.write_text(instrumented)
        probe_source = '''#include "recovered_goal_actor.h"
#include <string.h>
uint32_t powergoal_fe08_probe_count, powergoal_fe08_probe_states_count;
uint8_t powergoal_fe08_probe_ram[POWERGOAL_WORKRAM_BYTES];
powergoal_goal_actor_state powergoal_fe08_probe_state, powergoal_fe08_probe_states[32];
powergoal_goal_actor_result powergoal_fe08_probe_result;
void powergoal_fe08_probe(uint32_t pc,const uint8_t*r,const powergoal_goal_actor_state*s,const powergoal_goal_actor_result*out){
 if(pc==0xf5f0){powergoal_fe08_probe_count++;memcpy(powergoal_fe08_probe_ram,r,POWERGOAL_WORKRAM_BYTES);powergoal_fe08_probe_state=*s;powergoal_fe08_probe_result=*out;}
 else {if(powergoal_fe08_probe_states_count<32)powergoal_fe08_probe_states[powergoal_fe08_probe_states_count]=*s;powergoal_fe08_probe_states_count++;}
}
'''
        probe_path = Path(temp) / 'readonly-probes.c'
        probe_path.write_text(probe_source)
        probe_build = {'production_source_sha256': sha(source_text.encode()),
                       'instrumented_source_sha256': sha(instrumented.encode()),
                       'probe_harness_sha256': sha(probe_source.encode()),
                       'observed_entries': ['0xfe5a', '0xfe4e', '0xfe9c', '0xfeb6', '0xfd40', '0xf5f0'],
                       'contract': 'Only read-only snapshot calls are inserted at original C cases. They copy state to private test globals and neither modify game state nor change production control flow. Instrumentation is completely specified in this validator.'}
        subprocess.run(['cc', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-shared', '-fPIC',
                        '-I' + str(ROOT / 'logic'), str(instrumented_path), str(probe_path),
                        *map(str, sources[1:]), '-o', str(so)], check=True)
        lib = C.CDLL(str(so))
        lib.powergoal_goal_actor_tick.argtypes = [C.POINTER(C.c_uint8), C.POINTER(State),
            C.POINTER(C.c_uint8), C.POINTER(C.c_int16), C.POINTER(C.c_int16), C.c_uint16, C.c_uint64]
        lib.powergoal_goal_actor_tick.restype = Result

        def step(native, state):
            trace_count = C.c_uint32.in_dll(lib, 'powergoal_fe08_probe_states_count')
            trace_count.value = 0
            out = lib.powergoal_goal_actor_tick(native, C.byref(state), program, q14, q15, 0, accepted)
            assert trace_count.value <= 32
            return out

        def one(group, raw, state):
            native = buf(raw); setup(raw, state)
            out = step(native, state); endpoint = run()
            compare(group, native, state, out, endpoint)
            return native, state, out

        def chain(label, raw, state, limit=2400):
            native = buf(raw); setup(raw, state)
            body_runs, transitions, callback_order, heights, sound_order = [], [], [], [], []
            trace = hashlib.sha256(); initial_entry = state.entry
            first_d6 = state.d6
            for interval in range(1, limit + 1):
                out = step(native, state); endpoint = run()
                compare('complete_scorer_to_real_formation_arrival', native, state, out, endpoint)
                trace.update(json.dumps([state.entry, state.sequence, state.table, state.d5, state.d6, state.d7,
                                         evs(out.match), visits], separators=(',', ':')).encode())
                for visit in visits:
                    transitions.append({'interval': interval, 'pc': hex(visit)})
                    if visit in CALLBACKS:
                        callback_order.append(hex(visit))
                for draw in out.renders[:out.render_count]:
                    if draw.table in BODY_TABLES:
                        key = (draw.table, draw.pose, draw.render_word)
                        if body_runs and body_runs[-1]['key'] == list(key):
                            body_runs[-1]['intervals'] += 1
                        else:
                            body_runs.append({'key': list(key), 'first_interval': interval, 'intervals': 1})
                        heights.append(draw.height)
                sound_order.extend(hex(e[1]) for e in events if e[0] == 1)
                if endpoint != 0x974 or out.arrived:
                    break
                sp = reg('A7')
                u.reg_write(K.UC_M68K_REG_PC, gl(sp))
                u.reg_write(K.UC_M68K_REG_A7, sp + 4)
            else:
                raise AssertionError(('incomplete scorer chain', label, hex(state.entry), limit))
            assert out.arrived, ('did not reach genuine formation arrival', label, hex(state.entry))
            summary = {'scenario': label, 'entry': hex(initial_entry), 'intervals': interval,
                       'endpoint': hex(endpoint), 'native_continuation': hex(state.entry),
                       'arrived': True, 'incoming_d6_test_value': hex(first_d6),
                       'first_fixture_value_is_not_claimed_known': label.startswith('m17-'),
                       'callback_order': callback_order, 'transitions': transitions,
                       'sound_order': sound_order,
                       'body_pose_runs': body_runs, 'body_intervals': sum(x['intervals'] for x in body_runs),
                       'body_height_minmax': [min(heights), max(heights)] if heights else [],
                       'timeline_sha256': trace.hexdigest(), 'final_native_ram_sha256': sha(bytes(native))}
            chains.append(summary)
            return summary

        raw, context = fixtures['held8']
        assert context['live_d6_known'] is False
        assert int(context['entry'], 0) == int(context['sequence'], 0) == 0xfe08
        incoming_values = (0x50, 0x89abcdef) if args.quick else (0, 0x50, 0x89abcdef, 0xffffffff)
        for incoming in incoming_values:
            state = State(entry=0xfe08, actor=ACTOR, sequence=int(context['sequence'], 0),
                          table=int(context['table'], 0), d5=int(context['d5'], 0),
                          d6=incoming, d7=int(context['d7'], 0), variant=0xfe08)
            chain(f'm17-held8-unknown-D6-{incoming:08x}', raw, state)

        def rng_word(seed):
            value = ((seed ^ 0x9630) - 0x6553) & 65535
            return ((value << 2) | (value >> 14)) & 65535

        seeds = [next(seed for seed in range(65536) if rng_word(seed) & 12 == index * 4)
                 for index in range(4)]
        for index, seed in enumerate(seeds):
            for y in (0x0fff, 0x1000):
                raw = initial(); w16(raw, ACTOR + 8, y); w16(raw, ACTOR + 0x88, 0)
                w16(raw, 0x40e860, seed)
                summary = chain(f'program-{index}-body-Y-{y:04x}', raw,
                    State(entry=0xfe16, actor=ACTOR, sequence=0xfe08,
                          d5=0x80030000, d6=0x89abcdef, d7=0xabcd0000, variant=0xfe08))
                summary['selected_program'] = hex(PROGRAMS[index])
                summary['seed_before_program_choice'] = hex(seed)
                summary['counter_at_program_start'] = int.from_bytes(rom[PROGRAMS[index]:][:2], 'big')
                assert summary['callback_order'].count('0xfe9c') == summary['counter_at_program_start']
                assert summary['callback_order'][-2:] == ['0xfeb6', '0xfd40']
                assert summary['body_intervals'] > 79
                assert not any(x['pc'] == '0xf5d8' for x in summary['transitions'])

        # CMPI.W/BPL observes the sign of the wrapped subtraction, including
        # the 9000 discontinuity. Positive-Y paths preserve every D5.low bit.
        for y in (0, 0x0fff, 0x1000, 0x7fff, 0x8000, 0x8fff, 0x9000, 0xffff):
            for low in (0, 1, 3, 0x7fff, 0x8000, 0xffff):
                for index, seed in enumerate(seeds):
                    for lod in range(1 if args.quick else 3):
                        raw = initial(); w16(raw, ACTOR + 8, y); w16(raw, 0x40fc48, lod)
                        w16(raw, 0x40e860, seed); w16(raw, ACTOR + 10, 0x2a5)
                        one('program_choice_wrapped_BPL_direction_D5_WORD_and_LOD', raw,
                            State(entry=0xfe16, actor=ACTOR, sequence=0xfe08,
                                  d5=(rng.getrandbits(16) << 16) | low,
                                  d6=rng.getrandbits(32), d7=rng.getrandbits(32), variant=0xfe08))

        signed_counts = (0, 1, 2, 0x7fff, 0x8000, 0xffff)
        pose_addresses = (0xfd56, 0xfd5c, 0xfd60, 0xfd64, 0xfd68,
                          0xfd6e, 0xfd72, 0xfd76, 0xfd7a)
        for count in signed_counts:
            for sequence in pose_addresses:
                for lod in range(1 if args.quick else 3):
                    raw = initial(); w16(raw, 0x40fc48, lod)
                    one('WORD_duration_decrement_new_positive_count_zero_switch_negative_callback', raw,
                        State(entry=0xfe50, actor=ACTOR, sequence=sequence, table=0xfe9c,
                              d5=0x80030003, d6=0xfd84, d7=0xabcd0000 | count, variant=0xfe08))

        # Direct entry at the actual BPL/EXT.W block permits every original
        # low byte without replacing any ROM instruction or table word.
        for byte in range(32 if args.quick else 256):
            for negative in (False, True):
                raw = initial()
                one('callback_marker_EXT_W_all_low_bytes_high_D7_preserved', raw,
                    State(entry=0xfe64, actor=ACTOR, sequence=0xfd60, table=0xfe9c,
                          d5=0x80030003, d6=0xfd84,
                          d7=(rng.getrandbits(16) << 16) | (0x8000 if negative else 0) | byte,
                          variant=0xfe08))

        callback_words = []
        for start, end in zip(PROGRAMS, (*PROGRAMS[1:], 0xfdf8)):
            for cursor in range(start + 2, end, 2):
                target = cursor + struct.unpack_from('>h', rom, cursor)[0]
                if target == 0xfeb6:
                    callback_words.append(cursor)
                    continue
                raw = initial()
                one('EXG_D6_A0_self_relative_subsequence_cursor_and_tail', raw,
                    State(entry=0xfe5a, actor=ACTOR, sequence=0xfe08,
                          table=0xfeb6 if target == 0xfd7e else 0xfe9c,
                          d5=0x80030003, d6=cursor, d7=rng.getrandbits(32), variant=0xfe08))

        for count in signed_counts:
            for cursor in callback_words:
                raw = initial(); w16(raw, 0x410778, count)
                state = State(entry=0xfe9c, actor=ACTOR, sequence=0xfd60, table=0xfe9c,
                              d5=rng.getrandbits(32), d6=cursor, d7=rng.getrandbits(32),
                              variant=0xfe08, depth=1)
                state.return_pc[0] = RETURN
                one('FE9C_signed_counter_callback_cursor_EXG_sound86_and_RTS', raw, state)

        for depth in (1, 2, 3, 4):
            for low in (0, 1, 3, 4, 0x8000, 0xffff):
                raw = initial()
                state = State(entry=0xfeb6, actor=ACTOR, sequence=0xfd80, table=0xfeb6,
                              d5=(rng.getrandbits(16) << 16) | low, d6=0xfd9c,
                              d7=rng.getrandbits(32), variant=0xfe08, depth=depth)
                for index in range(depth):
                    state.return_pc[index] = (RETURN, 0xfe12, 0xfe16, 0xfe6a)[index]
                one('FEB6_drops_exactly_one_return_and_starts_shared_loop_in_same_interval', raw, state)

        for count in signed_counts:
            for sequence in (0xfc88, 0xfc8c, 0xfc90, 0xfc94):
                for low in (0, 4):
                    raw = initial(); w32(raw, 0x410782, 0xfc56)
                    one('shared_FCD4_signed_duration_FD40_callback_zero_to_F5F0', raw,
                        State(entry=0xfcd6, actor=ACTOR, sequence=sequence, table=0xfd40,
                              d5=0x80030000 | low, d6=0xfdfa,
                              d7=0xabcd0000 | count, variant=0xfe08))

        for speed in signed_counts:
            for incoming in incoming_values:
                raw = initial(); w16(raw, ACTOR + 0x88, speed)
                one('FE12_real_deceleration_call_signed_speed_and_return_stack', raw,
                    State(entry=0xfe12, actor=ACTOR, sequence=0xfe08,
                          d5=0x80030000, d6=incoming, d7=0x10001000, variant=0xfe08))

        for case in range(16 if args.quick else 128):
            raw = initial(); w16(raw, ACTOR + 6, rng.randrange(65536)); w16(raw, ACTOR + 8, rng.randrange(65536))
            w16(raw, ACTOR + 0x88, signed_counts[case % len(signed_counts)])
            target = rng.getrandbits(32) if case % 4 else (r16(raw, ACTOR + 8) << 16) | r16(raw, ACTOR + 6)
            one('FE08_real_10B7A_approach_packed_target_and_nested_deceleration', raw,
                State(entry=0xfe08, actor=ACTOR, sequence=0xfe08,
                      d5=0x80030000, d6=rng.getrandbits(32), d7=target, variant=0xfe08))

        one('explicit_FE98_shared_tail_branch_entry', initial(),
            State(entry=0xfe98, actor=ACTOR, sequence=0xfd80, table=0xfe9c,
                  d5=0x80030003, d6=0xfd9c, d7=0xabcd0000, variant=0xfe08))

        natural = natural_capture_check(args.natural_capture, lib, step, rom)
        inputs.extend(natural['inputs'])
        counts['natural_MAME_intervals_actor_scorer_rng_registers_events_yields'] = natural['cases']

    verify_source_snapshot(ROOT, hashes)
    for item in inputs:
        assert sha((ROOT / item['path']).read_bytes()) == item['sha256']
    for (pc, cursor, target), count in sorted(cursor_counts.items()):
        cursor_records.append({'EXG_pair_entry': hex(pc), 'word_address': hex(cursor),
                               'signed_relative_word': struct.unpack_from('>h', rom, cursor)[0],
                               'target': hex(target), 'cursor_after': hex(cursor + 2),
                               'target_register': 'A3' if pc == 0xfe5a else 'A4',
                               'A0_restored': True, 'stack_unchanged': True, 'executions': count})
    report = {'status': 'pass', 'passed': True, 'milestone': 'M18', 'program_sha256': ROM_SHA,
              'oracle': 'Unicorn MC68020 executing supplied original Power Goal 2.5O ROM',
              'quick': args.quick, 'cases': sum(counts.values()), 'groups': dict(counts),
              'original_instruction_oracle_cases': sum(counts.values()) - natural['cases'],
              'natural_MAME_cases': natural['cases'],
              'source_hashes': hashes, 'inputs': inputs,
              'read_only_test_instrumentation': probe_build, 'natural_capture': natural,
              'M17_context': {'actor': hex(ACTOR), 'entry_and_original_A3': '0xfe08',
                              'stored_D6': context['d6'], 'stored_D6_known': False,
                              'sequence_conversion': 'none: M17 already stores the physical selected A3',
                              'native_table_zero_is_not_a_measured_original_A4': True,
                              'incoming_D6_values_are_fixture_variants_not_measured_register_claims': True},
              'compared': ['all 128 KiB WorkRAM except explicit external projection caches and synthetic oracle stack',
                           'every ordered render, sound, scheduler and callback event',
                           'D5/D6/D7/A3/A4 at all live approach, deceleration and scorer yields',
                           'actual 974 wait word, exact original resume PC, stack address and every nested return',
                           'original EXG pairs: restored A0, cursor increment, signed target and unchanged SP',
                           'FEB6 exact four-byte stack discard followed by same-interval FCD4 body',
                           'ground body metadata: base table, pose, D5 render word, no overlay or extra shadow'],
              'boundary_patches': {'sound_scheduler': [hex(x) for x in boundaries],
                                   'renderers': ['0x31a0', '0x3220', '0x179d0'],
                                   'projection': ['0x4580', '0x45fa', '0x4730']},
              'excluded_ram_ranges': [[hex(STACK - 512), hex(STACK + 32)],
                                      [hex(ACTOR + 0x4c), hex(ACTOR + 0x50)],
                                      [hex(ACTOR + 0x54), hex(ACTOR + 0x58)]],
              'external_scope': 'Projection, sprite queue execution and sound queue execution remain separate contracts; this suite compares their original ordered requests. Natural MAME evidence is separate. Unknown incoming fixture D6 remains unknown; test assignments demonstrate overwrite independence. Other actors are frozen during these isolated scorer chains; actual formation arrival is required.',
              'chains': chains, 'EXG_cursor_records': cursor_records,
              'FEB6_discarded_return_execution_counts': dict(stack_drop_counts),
              'callback_execution_counts': {hex(k): v for k, v in sorted(callback_counts.items())},
              'case_result_sha256': {k: v.hexdigest() for k, v in case_digests.items()},
              'original_writes_by_group': dict(write_counts), 'original_events_by_group': dict(event_counts),
              'new_instruction_coverage': {hex(k): v for k, v in sorted(instruction_counts.items())
                                           if 0xfe08 <= k < 0xfed6 or 0xfcd4 <= k < 0xfd18 or 0xfd40 <= k < 0xfd4e}}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    if not args.quick:
        (args.out.parent / 'routine-map.json').write_text(json.dumps(routine_map(rom, report), indent=2) + '\n')
    print(json.dumps({'status': 'pass', 'cases': report['cases'], 'groups': report['groups'],
                      'chains': len(chains), 'report': str(args.out.relative_to(ROOT))}))


if __name__ == '__main__':
    main()

