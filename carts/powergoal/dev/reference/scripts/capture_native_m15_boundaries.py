#!/usr/bin/env python3
"""Preserve M15 native keeper/field progress and exact terminal attempts.

Uses the public native API only. These fixtures are NOT original MAME capture
or a full original scheduler replay. All original M14 fixtures remain intact.
"""
from __future__ import annotations
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
from play_pilot import NativeDemo

ROOT=Path(__file__).resolve().parents[1]

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'captures/native-m15-boundaries')
    args=parser.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty capture directory')
    out.mkdir(parents=True,exist_ok=True)
    sources=sorted([*ROOT.glob('logic/*.[ch]'),*ROOT.glob('preview/*.inc'),ROOT/'preview/native_demo.c',
        ROOT/'Makefile',ROOT/'scripts/play_pilot.py',Path(__file__).resolve()])
    source_hashes={p.relative_to(ROOT).as_posix():sha(p) for p in sources}
    demo=NativeDemo('team');files=[];checkpoints=[]
    def save(name,held,requested_target):
        state=demo.snapshot();data=demo.ram()
        ram=out/(name+'-workram.bin');snap=out/(name+'-snapshot.json')
        raw=(C.c_int32*208)();demo.library.powergoal_demo_goal_snapshot(raw)
        state['native_fixture_live_registers']=[{'actor':hex(raw[32+i*8]),'d6_word':raw[35+i*8],
            'd6_known':bool(raw[39+i*8])} for i in range(22)]
        ram.write_bytes(data);snap.write_text(json.dumps(state,indent=2)+'\n');files.extend((ram,snap))
        checkpoints.append({'name':name,'input_held_mask':held,'requested_completed_update':requested_target,
            'completed_updates':state['tick'],'external_entry':hex(state['external_entry']),
            'external_actor':hex(state['team']['external_actor']),'score':state['score'],
            'shots':state['shots'],'contacts':state['contacts'],'selection_changes':state['team']['selection_changes'],
            'kickoffs_completed':state['team']['kickoffs_completed']})
        return state
    targets=[(3498,'automatic-goal-kickoff-return'),(3775,'neutral-before-state5-dispatch'),
        (3776,'neutral-state5-first-interval'),(3792,'neutral-state5-ball-claim'),
        (3793,'neutral-state5-shared-recovery'),(3842,'neutral-packed-held-request'),
        (3843,'neutral-held-state13'),(4130,'neutral-throw-ball-release'),
        (4209,'neutral-keeper-normal-return'),(4277,'neutral-before-next-attempt')]
    for tick,name in targets:
        demo.library.powergoal_demo_advance(0,tick-demo.snapshot()['tick']);state=save(name,0,tick)
        assert state['tick']==tick and not state['external_entry'],(name,state['notice'])
    demo.library.powergoal_demo_advance(0,1);state=save('neutral-at-boundary',0,4278)
    assert (state['tick'],state['external_entry'],state['team']['external_actor'])==(4277,0x738a,0x413ac8)
    assert (state['shots'],state['contacts'],state['team']['selection_changes'],state['team']['kickoffs_completed'])==(12,9,42,2)
    frozen=demo.ram();demo.library.powergoal_demo_advance(0,8);assert demo.ram()==frozen
    demo.reset('team')
    for tick,name in [(2754,'held8-before-field-action'),(2755,'held8-field-action-begin'),
                     (2771,'held8-field-action-deceleration'),(2783,'held8-field-action-recovery'),
                     (2829,'held8-field-action-return'),(5088,'held8-before-next-attempt')]:
        demo.library.powergoal_demo_advance(8,tick-demo.snapshot()['tick']);state=save(name,8,tick)
        assert state['tick']==tick and not state['external_entry'],(name,state['notice'])
    demo.library.powergoal_demo_advance(8,1);state=save('held8-at-boundary',8,5089)
    assert (state['tick'],state['external_entry'],state['team']['external_actor'])==(5088,0x31810,0x4132c8)
    assert (state['shots'],state['contacts'],state['team']['selection_changes'])==(18,16,121)
    frozen=demo.ram();demo.library.powergoal_demo_advance(8,8);assert demo.ram()==frozen
    assert source_hashes=={p.relative_to(ROOT).as_posix():sha(p) for p in sources},'Sources changed during capture'
    report={'kind':'native_M15_public_API_boundary_fixtures','complete':True,
        'original_MAME_evidence':False,'original_instruction_cases_added':0,
        'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
        'scope':'Public API native scenario inputs and exact full128KiB RAM before/after actual unknown attempts. Earlier task slots can execute during an attempt that stops; completed update counter then stays unchanged. No private state writes or full scheduler replay claim.',
        'reproduce':'python3 scripts/capture_native_m15_boundaries.py --out captures/native-m15-boundaries-new',
        'source_sha256':source_hashes,'checkpoints':checkpoints,'sha256':{p.name:sha(p) for p in files}}
    (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'native_fixtures':len(checkpoints),'files':len(files),
        'out':str(out),'original_instruction_cases_added':0},indent=2))

if __name__=='__main__':main()
