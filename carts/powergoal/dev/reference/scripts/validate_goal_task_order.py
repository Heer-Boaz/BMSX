#!/usr/bin/env python3
"""Verify immutable natural goal recordings and expose actual task order.

This verifies original MAME capture evidence. It adds no synthetic MC68020
comparison cases and does not claim that the native fixture is a MAME frame.
"""
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def word(raw, offset):
    return int.from_bytes(raw[offset:offset+2], 'big')


def main():
    records = []
    inputs = {}
    for name in ('goal-order-001', 'goal-order-002', 'goal-order-003'):
        directory = ROOT/'captures'/name
        report = json.loads((directory/'run.json').read_text())
        assert report['complete']
        assert report['program_sha256'] == sha(ROOT/'build/pwrgoal/regions/maincpu.bin')
        for filename, digest in report['sha256'].items():
            path = directory/filename
            assert sha(path) == digest, path
            inputs[str(path.relative_to(ROOT))] = digest
        inputs[str((directory/'run.json').relative_to(ROOT))] = sha(directory/'run.json')
        assert sha(directory/'capture-source.py') == report['runner_sha256']
        log = (directory/'debug.log').read_text()
        parsed = []
        for line in log.splitlines():
            if line.startswith(('ORDER ', 'ACTOR_ENTRY ', 'CALLBACK ', 'REGISTER ', 'WAIT ')):
                parsed.append({'kind': line.split()[0], **{k: int(v, 16)
                    for k, v in re.findall(r'([A-Z][A-Z0-9]*)=([0-9A-F]+)', line)}})
        assert parsed == report['events']
        snapshots = {}
        for label, pc in (('GOAL_ORIGIN', 0xca22), ('KICKOFF_BEGIN', 0x10748),
                          ('FINISHED', 0x14ba8)):
            line = re.search(r'^'+label+r' (.*)$', log, re.M).group(1)
            regs = {k: int(v, 16) for k, v in re.findall(r'(\w+)=(\w+)', line)}
            assert regs['PC'] == pc
            raw = (directory/(label.lower()+'-workram.bin')).read_bytes()
            assert len(raw) == 0x20000
            snapshots[label] = {'frame_word': word(raw, 0x8114),
                'actor': hex(regs['A2']), 'pc': hex(pc),
                'score': [word(raw, 0x139ca), word(raw, 0x13a4a)],
                'match_state': word(raw, 0x10090),
                'arrivals': word(raw, 0x106de), 'required_arrivals': word(raw, 0x106d2),
                'result_word': word(raw, 0x106c4), 'registers': regs}
        assert snapshots['GOAL_ORIGIN']['match_state'] == 2
        assert snapshots['KICKOFF_BEGIN']['match_state'] == 2
        assert snapshots['FINISHED']['match_state'] == 0
        assert snapshots['GOAL_ORIGIN']['score'] == snapshots['FINISHED']['score']
        assert snapshots['KICKOFF_BEGIN']['actor'] == snapshots['FINISHED']['actor']
        assert snapshots['KICKOFF_BEGIN']['arrivals'] == snapshots['KICKOFF_BEGIN']['required_arrivals'] == 21
        assert snapshots['KICKOFF_BEGIN']['result_word'] == 0
        frames = {}
        for event in parsed:
            frames.setdefault(event['FRAME'], []).append(event)
        ordered = 0
        post_ball = []
        for frame, events in frames.items():
            found = {}
            for index, event in enumerate(events):
                if event['kind'] == 'ORDER' and event['PC'] == 0x2bef6:
                    found[event['ACTOR']] = index
                if event['kind'] == 'ORDER' and event['PC'] == 0x2a410:
                    found['ball'] = index
            if all(key in found for key in (0x4139c8, 0x413a48, 'ball')):
                assert found[0x4139c8] < found[0x413a48] < found['ball']
                ordered += 1
                waits = [e for e in events[found['ball']+1:]
                         if e['kind'] == 'WAIT' and e['TASK'] in (0x24, 0x25, 7, 0x21, 0x2b, 0x2c)]
                slots = [e['SLOT'] for e in waits]
                assert slots == sorted(slots), (name, frame, waits)
                if waits:
                    post_ball.append({'frame_word': frame, 'slots': [
                        {'slot': hex(e['SLOT']), 'task': hex(e['TASK']),
                         'return': hex(e['RETURN']), 'wait': e['COUNT']} for e in waits]})
        actors = [e for e in parsed if e['kind'] == 'ACTOR_ENTRY' and
                  e['PC'] in (0xf550, 0x10344, 0x1044e, 0x10584, 0x10608)]
        assert sum(e['PC'] == 0xf550 for e in actors) == 1
        assert sum(e['PC'] == 0x10344 for e in actors) == 9
        assert sum(e['PC'] == 0x10584 for e in actors) == 10
        assert sum(e['PC'] == 0x10608 for e in actors) == 20
        controller_ready = next(e for e in parsed if e['kind'] == 'ORDER' and e['PC'] == 0xc92c)
        assert controller_ready['ARRIVED'] == 21 and controller_ready['RESULT'] == 0
        registrations = [e for e in parsed if e['kind'] == 'REGISTER' and 'ENTRY' in e]
        if name == 'goal-order-003':
            for entry in (0xc636, 0x168d6, 0x1bedc, 0x70e0, 0x9ef6, 0x4326c, 0x10748):
                assert any(e['ENTRY'] == entry for e in registrations), hex(entry)
        records.append({'capture': 'captures/'+name, 'passed': True,
            'events': len(parsed), 'ordered_complete_frames': ordered,
            'snapshots': snapshots, 'actor_entries': actors,
            'controller_ready': controller_ready, 'registered_entries': registrations,
            'post_ball_task_frames': post_ball,
            'scope': 'Natural original scheduler/callback observations. Recorded A0 in older captures is not the callback argument; only capture003 records the real stack ENTRY argument.'})
    output = {'passed': True, 'kind': 'original_MAME_goal_task_order',
        'original_instruction_comparison_cases_added': 0,
        'recordings': records, 'capture_files_sha256': inputs,
        'validator_sha256': sha(Path(__file__)),
        'limits': 'These traces prove the observed original task slots, callbacks, readiness and real kickoff. They are separate from translated C equivalence and native full-roster integration. Original result/presentation tasks2b/2c are not translated by this validator.'}
    target = ROOT/'build/pwrgoal/goal-order/validation.json'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(output, indent=2)+'\n')
    print(json.dumps({'passed': True, 'captures': len(records),
        'events': sum(r['events'] for r in records),
        'ordered_complete_frames': sum(r['ordered_complete_frames'] for r in records)}))


if __name__ == '__main__':
    main()
