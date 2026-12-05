#!/usr/bin/env python3
"""Record current native boundaries using only the public input/snapshot API.

These are reproducible native fixtures, never original MAME execution evidence.
No guest RAM, private coroutine or requested branch is changed by this script.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from play_pilot import NativeDemo

ROOT = Path(__file__).resolve().parents[1]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=ROOT/'captures/native-m14-boundaries')
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    sources = sorted([*ROOT.glob('logic/*.[ch]'), *ROOT.glob('preview/*.inc'),
                      ROOT/'preview/native_demo.c', ROOT/'Makefile',
                      ROOT/'scripts/play_pilot.py', Path(__file__).resolve()])
    before_sources = {p.relative_to(ROOT).as_posix(): sha(p) for p in sources}
    demo = NativeDemo('team')
    files = []
    checkpoints = []

    def save(name):
        state = demo.snapshot()
        ram = out/(name+'-workram.bin')
        snapshot = out/(name+'-snapshot.json')
        ram.write_bytes(demo.ram())
        snapshot.write_text(json.dumps(state, indent=2)+'\n')
        files.extend((ram, snapshot))
        checkpoints.append({'name': name, 'completed_updates': state['tick'],
                            'external_entry': hex(state['external_entry']),
                            'external_actor': hex(state['team']['external_actor']),
                            'score': state['score'], 'kickoffs_completed': state['team']['kickoffs_completed']})
        return state

    demo.library.powergoal_demo_advance(0, 3498)
    state = save('automatic-goal-kickoff-return')
    assert state['team']['kickoffs_completed'] == 2 and state['score'] == [0, 1]
    assert state['goal']['arrivals'] == 21 and not state['flow']['skipped']
    demo.library.powergoal_demo_advance(0, 3775-3498)
    state = save('neutral-before-next-attempt')
    assert state['tick'] == 3775 and not state['external_entry']
    demo.library.powergoal_demo_advance(0, 1)
    state = save('neutral-at-boundary')
    assert (state['tick'], state['external_entry'], state['team']['external_actor']) == (3775, 0x1d85e, 0x412dc8)
    frozen = demo.ram()
    demo.library.powergoal_demo_advance(0, 8)
    assert demo.ram() == frozen and demo.snapshot()['tick'] == 3775

    demo.reset('team')
    demo.library.powergoal_demo_advance(8, 2754)
    state = save('held8-before-next-attempt')
    assert state['tick'] == 2754 and not state['external_entry']
    demo.library.powergoal_demo_advance(8, 1)
    state = save('held8-at-boundary')
    assert (state['tick'], state['external_entry'], state['team']['external_actor']) == (2754, 0x32722, 0x4130c8)
    assert before_sources == {p.relative_to(ROOT).as_posix(): sha(p) for p in sources}
    report = {'kind': 'native_M14_public_API_boundary_fixtures', 'complete': True,
              'program_sha256': sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
              'original_MAME_evidence': False,
              'scope': 'Native C scenarios and exact before/after-attempt Work RAM. The attempted unknown update can execute earlier slots before it stops; completed tick does not advance. No complete original scheduler-replay claim.',
              'reproduce': 'python3 scripts/capture_native_m14_boundaries.py',
              'source_sha256': before_sources, 'checkpoints': checkpoints,
              'sha256': {p.name: sha(p) for p in files}}
    (out/'run.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({'passed': True, 'native_fixtures': len(checkpoints), 'files': len(files),
                      'out': str(out), 'original_instruction_cases_added': 0}))


if __name__ == '__main__':
    main()
