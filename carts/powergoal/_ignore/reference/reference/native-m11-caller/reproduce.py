#!/usr/bin/env python3
"""Reproduce both historical native M11 caller observations from bundled source.

This is native-host provenance, adding zero original MC68020 comparisons.
It builds in a temporary directory, never replaces the current game library,
and requires only Python and a C11 compiler. The earlier ZIP is not needed.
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
FIXTURE = ROOT / 'captures/high-ball-native-m11-boundaries'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--cc', default='cc')
    args = parser.parse_args()
    inventory = json.loads((HERE / 'source-inventory.json').read_text())
    for name, expected in inventory['files'].items():
        assert digest((HERE / name).read_bytes()) == expected, name
    fixture = json.loads((FIXTURE / 'provenance.json').read_text())
    expected_callers = json.loads((FIXTURE / 'caller-probe.json').read_text())
    input_names = ['build/pwrgoal/regions/maincpu.bin',
        'captures/scenario-player-right-early-001/frame-002580-workram.bin',
        'captures/keeper-native-setup-001/before-workram.bin',
        'captures/keeper-kick-001/before-workram.bin']
    inputs = [(ROOT / name).read_bytes() for name in input_names]
    buffers = [(C.c_uint8 * len(raw)).from_buffer_copy(raw) for raw in inputs]
    results = []
    with tempfile.TemporaryDirectory(prefix='powergoal-M11-caller-') as temporary:
        libraries = []
        for label in ('original-source', 'probe-source'):
            source = HERE / label
            names = next(line.split(':=', 1)[1].split()
                for line in (source / 'Makefile').read_text().splitlines()
                if line.startswith('CORE_NAMES :='))
            output = Path(temporary) / (label + '.so')
            subprocess.run([args.cc, '-std=c11', '-O2', '-Wall', '-Wextra',
                '-Werror', '-shared', '-fPIC', '-I' + str(source / 'logic'),
                str(source / 'preview/native_demo.c'),
                *[str(source / 'logic' / (name + '.c')) for name in names],
                '-o', str(output)], check=True)
            library = C.CDLL(str(output))
            library.powergoal_demo_ram.restype = C.POINTER(C.c_uint8)
            library.powergoal_demo_init(*buffers)
            libraries.append(library)
        for scenario, observation in zip(fixture['scenarios'], expected_callers['results']):
            snapshots = []
            for library in libraries:
                library.powergoal_demo_reset(4)
                library.powergoal_demo_advance(scenario['input_held_mask'],
                                               scenario['requested_updates'])
                ram = C.string_at(library.powergoal_demo_ram(), 0x20000)
                assert ram == (FIXTURE / scenario['workram']).read_bytes()
                state = (C.c_int32 * 49)()
                library.powergoal_demo_snapshot(state)
                snapshots.append(list(state))
                assert state[0] == scenario['complete_updates']
                assert state[3] == int(scenario['entry'], 16)
            assert snapshots[0] == snapshots[1]
            probe = (C.c_uint32 * 8)()
            libraries[1].powergoal_m12_caller_probe(probe)
            expected = [observation['caller'], int(observation['actor'], 16),
                int(observation['entry'], 16), int(observation['d0'], 16),
                int(observation['d1'], 16), int(observation['d2'], 16)]
            assert list(probe[:6]) == expected
            results.append({'scenario': scenario['name'],
                'complete_updates': scenario['complete_updates'],
                'caller': probe[0], 'actor': hex(probe[1]), 'entry': hex(probe[2]),
                'd0': hex(probe[3]), 'd1': hex(probe[4]), 'd2': hex(probe[5]),
                'both_full_RAM_outputs_equal_saved_fixture': True,
                'both_49_int_snapshots_equal': True})
    report = {'passed': True, 'kind': 'historical_native_caller_reproduction',
        'original_MC68020_cases_added': 0,
        'historical_source_files_verified': len(inventory['files']),
        'inputs_sha256': {name: digest(raw) for name, raw in zip(input_names, inputs)},
        'source_inventory_sha256': digest((HERE / 'source-inventory.json').read_bytes()),
        'validator_sha256': digest(Path(__file__).read_bytes()), 'results': results,
        'limits': 'Native M11 caller observation; independent original action/caller execution is in the high-ball validator and MAME captures.'}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': True, 'source_files': len(inventory['files']),
                      'scenarios': len(results), 'report': str(args.out)}))


if __name__ == '__main__':
    main()
