#!/usr/bin/env python3
"""Rebuild frozen M12 and reproduce both actual boundary inputs independently.

Default: verify committed fixtures. --record creates them once at the supplied
directory. This adds zero original-instruction cases: it proves native input
provenance. Requires Python and a C11 compiler, no former ZIP or binary.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIXTURE = ROOT / 'captures/goal-keeper-native-m12-boundaries'
INPUTS = ['build/pwrgoal/regions/maincpu.bin',
    'captures/scenario-player-right-early-001/frame-002580-workram.bin',
    'captures/keeper-native-setup-001/before-workram.bin',
    'captures/keeper-kick-001/before-workram.bin',
    'captures/walk-controlled-001/frame-002580-palette.bin']
SNAPSHOTS = {'snapshot': 49, 'team_snapshot': 404, 'shadow_snapshot': 69,
             'restart_snapshot': 212, 'flow_snapshot': 24}
TASK_FIELDS = ['address', 'callback_entry', 'phase', 'receiving',
    'action_active', 'action_entry', 'aerial_active', 'ground_active',
    'reaction_active', 'contact_active', 'high_ball_active',
    'high_ball_continuation', 'corner_active', 'corner_entry',
    'restart_pending', 'dispatch']
SCENARIOS = [('neutral', 0, 2534, 0xca22, 0x412fc8),
             ('held8', 8, 2359, 0x1daac, 0x4138c8)]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return (json.dumps(value, indent=2) + '\n').encode()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--record', type=Path)
    p.add_argument('--cc', default='cc')
    args = p.parse_args()
    inventory = json.loads((HERE / 'source-inventory.json').read_text())
    for name, expected in inventory['files'].items():
        assert sha((HERE / name).read_bytes()) == expected, name
    raws = [(ROOT / name).read_bytes() for name in INPUTS]
    buffers = [(C.c_uint8 * len(raw)).from_buffer_copy(raw) for raw in raws]
    if args.record:
        assert not args.record.exists(), 'Refusing to overwrite an existing fixture'
        args.record.mkdir(parents=True)
    destination = args.record or FIXTURE
    results = []
    recorded_files = {}
    with tempfile.TemporaryDirectory(prefix='powergoal-M12-boundary-') as tmp:
        source = HERE / 'original-source'
        names = next(s.split(':=', 1)[1].split()
            for s in (source / 'Makefile').read_text().splitlines()
            if s.startswith('CORE_NAMES :='))
        libraries = []
        for variant in ('original', 'probe'):
            so = Path(tmp) / (variant + '.so')
            entry = source / 'preview/native_demo.c' if variant == 'original' else HERE / 'probe.c'
            subprocess.run([args.cc, '-std=c11', '-O2', '-Wall', '-Wextra',
                '-Werror', '-shared', '-fPIC', '-I' + str(source / 'logic'),
                str(entry), *[str(source / 'logic' / (n + '.c')) for n in names],
                '-o', str(so)], check=True)
            lib = C.CDLL(str(so))
            lib.powergoal_demo_ram.restype = C.POINTER(C.c_uint8)
            lib.powergoal_demo_video.restype = C.POINTER(C.c_uint8)
            lib.powergoal_demo_init(*buffers[:4])
            lib.powergoal_demo_init_palette(buffers[4])
            libraries.append(lib)

        def capture(lib):
            state = {}
            for suffix, size in SNAPSHOTS.items():
                words = (C.c_int32 * size)()
                getattr(lib, 'powergoal_demo_' + suffix)(words)
                state[suffix] = list(words)
            state['sound_events'] = [int(lib.powergoal_demo_sound_event(i))
                                    for i in range(state['snapshot'][16])]
            state['video_sha256'] = sha(C.string_at(lib.powergoal_demo_video(), 0x300000))
            raw = C.string_at(lib.powergoal_demo_ram(), 0x20000)
            state['workram_sha256'] = sha(raw)
            return raw, state

        for name, held, complete, entry, actor in SCENARIOS:
            all_states = []
            for lib in libraries:
                lib.powergoal_demo_reset(4)
                lib.powergoal_demo_advance(held, complete)
                before, before_state = capture(lib)
                assert before_state['snapshot'][0] == complete
                assert before_state['snapshot'][3] == 0
                lib.powergoal_demo_advance(held, 1)
                after, after_state = capture(lib)
                assert after_state['snapshot'][0] == complete
                assert after_state['snapshot'][3] == entry
                assert after_state['team_snapshot'][5] == actor
                lib.powergoal_demo_advance(held, 8)
                frozen, frozen_state = capture(lib)
                assert frozen == after and frozen_state == after_state
                all_states.append((before, before_state, after, after_state))
            assert all_states[0] == all_states[1], 'Probe changed execution'
            task_words = (C.c_uint32 * (22 * 16))()
            libraries[1].powergoal_m12_task_probe(task_words)
            task_state = [dict(zip(TASK_FIELDS, task_words[i*16:(i+1)*16]))
                          for i in range(22)]
            before, bs, after, ats = all_states[0]
            files = {f'{name}-last-complete-workram.bin': before,
                     f'{name}-last-complete-snapshot.json': encode(bs),
                     f'{name}-boundary-workram.bin': after,
                     f'{name}-boundary-snapshot.json': encode(ats),
                     f'{name}-boundary-native-tasks.json': encode(task_state)}
            for filename, raw in files.items():
                path = destination / filename
                if args.record:
                    path.write_bytes(raw)
                else:
                    assert path.read_bytes() == raw, filename
                recorded_files[filename] = sha(raw)
            results.append({'name': name, 'input_held_mask': held,
                'complete_updates': complete, 'requested_updates': complete + 1,
                'entry': hex(entry), 'actor': hex(actor),
                'last_complete_workram': f'{name}-last-complete-workram.bin',
                'boundary_workram': f'{name}-boundary-workram.bin',
                'last_complete_score': bs['snapshot'][26:28],
                'boundary_score': ats['snapshot'][26:28],
                'match_state': ats['snapshot'][25],
                'original_and_read_only_probe_equal': True,
                'eight_further_updates_freeze_all_observed_state': True})
    provenance = {'kind': 'native_M12_host_boundary_fixture_not_original_MAME',
        'program_sha256': sha(raws[0]),
        'source_archive_sha256': inventory['source_archive_sha256'],
        'source_inventory_sha256': sha((HERE / 'source-inventory.json').read_bytes()),
        'probe_sha256': sha((HERE / 'probe.c').read_bytes()),
        'inputs_sha256': {n: sha(b) for n, b in zip(INPUTS, raws)},
        'scenarios': results, 'sha256': recorded_files,
        'limits': 'Actual frozen M12 C-host output. Boundary attempt is partial: the completed tick counter does not advance. Original CPU registers/scheduler are not claimed. Replay the bundled source to recover all private native context.'}
    if args.record:
        (destination / 'provenance.json').write_bytes(encode(provenance))
    else:
        assert json.loads((destination / 'provenance.json').read_text()) == provenance
    report = {'passed': True, 'kind': 'historical_native_boundary_reproduction',
        'original_MC68020_cases_added': 0,
        'source_files_verified': len(inventory['files']),
        'source_inventory_sha256': provenance['source_inventory_sha256'],
        'validator_sha256': sha(Path(__file__).read_bytes()),
        'probe_sha256': provenance['probe_sha256'],
        'fixture_provenance_sha256': sha((destination / 'provenance.json').read_bytes()),
        'results': results, 'inputs_sha256': provenance['inputs_sha256']}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(encode(report))
    print(json.dumps({'passed': True, 'source_files': len(inventory['files']),
                      'scenarios': len(results), 'report': str(args.out)}))


if __name__ == '__main__':
    main()
