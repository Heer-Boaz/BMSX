#!/usr/bin/env python3
"""Capture the actual M18 native near-action/scorer chains and next boundaries.

Public inputs and read-only adapters only. This is native integration evidence,
not an original MAME capture. Named full-RAM checkpoints are small and finite;
per-interval traces contain fields/hashes, never per-frame memory dumps.
"""
from __future__ import annotations
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
from play_pilot import NativeDemo
from capture_native_m16_boundaries import bind_context,context_words,describe_context
from capture_native_m17_boundaries import trace_row as scorer_row,TRACE_COLUMNS as SCORER_COLUMNS

ROOT=Path(__file__).resolve().parents[1]
ACTOR=0x412ec8
OFFICIAL=0x413ac8
PREFIX={0:6827,8:11107}
TRACE_END={0:6835,8:11782}
TERMINALS={0:(6835,0xcdf0,4,0),8:(12570,0x1c7e6,3,0x412dc8)}
TARGETS={
    0:[(6827,'neutral-before-old-boundary'),(6828,'neutral-first-action'),
       (6830,'neutral-last-pose0'),(6831,'neutral-first-pose1'),
       (6834,'neutral-last-pose1'),(6835,'neutral-before-next-attempt')],
    8:[(11107,'held8-before-old-boundary'),(11108,'held8-approach'),
       (11321,'held8-braking'),(11352,'held8-program-begin'),
       (11450,'held8-program-middle'),(11519,'held8-program-last'),
       (11520,'held8-fallback-begin'),(11598,'held8-fallback-last'),
       (11599,'held8-formation'),(11626,'held8-return-slow'),
       (11782,'held8-arrived'),(11943,'held8-kickoff-release'),
       (11967,'held8-kickoff-complete'),(12570,'held8-before-next-attempt')]
}
NEAR_FIELDS=('actor','active','entry','continuation','sequence','counts','d6','d7',
    'd7_known_mask','inner_return_pc','outer_return_pc','finished','live_d6_word',
    'live_d6_known','registered_callback','native_phase')
TRACE_COLUMNS=SCORER_COLUMNS[:2]+['near_context16']+SCORER_COLUMNS[2:]
CONTEXT_SCOPE=(
    'Read-only native coroutine adapters, not unfiltered original CPU register/stack dumps. '
    'Near-action D7.high remains unknown (known mask0000ffff after original MOVE.W). '
    'AI3035e and concrete outer JSR return are retained. Inactive adapters are historical. '
    'Original17188 clippedD4/cache50 and4730 remain explicit native presentation boundaries. '
    'Goal FE08 sequence/table are A3/A4 adapters and D6 becomes the full program cursor afterFE3E.')

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def digest(data):return hashlib.sha256(data).hexdigest()
def bind_near(library):
    library.powergoal_demo_near_context.argtypes=[C.c_uint32,C.POINTER(C.c_uint32)]
    library.powergoal_demo_near_context.restype=C.c_int
def near_words(library,actor):
    out=(C.c_uint32*18)();out[16]=0xa1b2c3d4;out[17]=0x56789abc
    found=library.powergoal_demo_near_context(actor,out)
    if out[16]!=0xa1b2c3d4 or out[17]!=0x56789abc:
        raise AssertionError('Near context wrote beyond its16-word ABI')
    if not found and any(out[:16]):raise AssertionError('Invalid near query did not clear its output')
    return list(out[:16])
def describe_near(values):
    result=dict(zip(NEAR_FIELDS,values))
    result['d7_unknown_mask']=(~result['d7_known_mask'])&0xffffffff
    result['context_is_live_action']=bool(result['active'])
    return result
def trace_row(demo,state):
    row=scorer_row(demo,state)
    return row[:2]+[near_words(demo.library,ACTOR)]+row[2:]
def native_snapshot(demo):
    state=demo.snapshot()
    state['native_fixture_goal_context']=[describe_context(context_words(demo.library,0x4123c8+i*256)) for i in range(22)]
    state['native_fixture_official_context']=describe_context(context_words(demo.library,OFFICIAL))
    state['native_fixture_near_context']=[describe_near(near_words(demo.library,0x4123c8+i*256)) for i in range(22)]
    state['native_context_scope']=CONTEXT_SCOPE
    return state

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'captures/native-m18-boundaries')
    args=ap.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty capture directory')
    out.mkdir(parents=True,exist_ok=True)
    sources=sorted([*ROOT.glob('logic/*.[ch]'),*ROOT.glob('preview/*.inc'),
        ROOT/'preview/native_demo.c',ROOT/'Makefile',ROOT/'scripts/play_pilot.py',
        ROOT/'scripts/capture_native_m16_boundaries.py',ROOT/'scripts/capture_native_m17_boundaries.py',Path(__file__).resolve()])
    hashes={p.relative_to(ROOT).as_posix():sha(p) for p in sources}
    demo=NativeDemo('team');bind_context(demo.library);bind_near(demo.library)
    files=[];checkpoints=[];freezes=[];traces=[]
    def save(name,held,requested):
        state=native_snapshot(demo);ram=out/(name+'-workram.bin');snap=out/(name+'-snapshot.json')
        ram.write_bytes(demo.ram());snap.write_text(json.dumps(state,indent=2)+'\n');files.extend((ram,snap))
        checkpoints.append({'name':name,'input_held_mask':held,'requested_completed_update':requested,
            'completed_updates':state['tick'],'external_entry':hex(state['external_entry']),
            'external_component':state['external_component'],'external_actor':hex(state['team']['external_actor']),
            'score':state['score'],'shots':state['shots'],'contacts':state['contacts'],
            'selection_changes':state['team']['selection_changes'],'kickoffs_completed':state['team']['kickoffs_completed'],
            'video_sha256':digest(demo.video())})
        return state
    for held in (0,8):
        demo.reset('team');marks=dict(TARGETS[held]);start=PREFIX[held];end,entry,component,actor=TERMINALS[held]
        demo.library.powergoal_demo_advance(held,start);state=save(marks[start],held,start)
        assert state['tick']==start and not state['notice'],state['notice']
        rows=[]
        for tick in range(start+1,end+1):
            demo.library.powergoal_demo_advance(held,1);state=demo.snapshot()
            assert state['tick']==tick and not state['notice'],(held,tick,state['notice'])
            if tick<=TRACE_END[held]:rows.append(trace_row(demo,state))
            if tick in marks:save(marks[tick],held,tick)
        demo.library.powergoal_demo_advance(held,1)
        state=save('neutral-at-boundary' if held==0 else 'held8-at-boundary',held,end+1)
        assert (state['tick'],state['external_entry'],state['external_component'],state['team']['external_actor'])==TERMINALS[held]
        terminal_row=trace_row(demo,state)
        frozen=(demo.ram(),demo.video(),context_words(demo.library,ACTOR),near_words(demo.library,ACTOR))
        demo.library.powergoal_demo_advance(held,8)
        assert (demo.ram(),demo.video(),context_words(demo.library,ACTOR),near_words(demo.library,ACTOR))==frozen
        freezes.append({'input_held_mask':held,'completed_updates':end,'external_entry':hex(entry),
            'external_actor':hex(actor),'extra_updates_requested':8,'RAM_video_action_contexts_unchanged':True})
        trace=out/('neutral-near-trace.json' if held==0 else 'held8-scorer-trace.json')
        trace.write_text(json.dumps({'kind':'compact_native_M18_action_intervals','original_MAME_evidence':False,
            'held':held,'actor':hex(ACTOR),'columns':TRACE_COLUMNS,'rows':rows,
            'terminal_attempt':{'requested_update':end+1,'completed_update':end,'row':terminal_row}},separators=(',',':'))+'\n')
        files.append(trace);traces.append({'path':trace.name,'rows':len(rows),'bytes':trace.stat().st_size})
    assert hashes=={p.relative_to(ROOT).as_posix():sha(p) for p in sources},'Sources changed during capture'
    report={'kind':'native_M18_public_API_boundary_fixtures','complete':True,
        'original_MAME_evidence':False,'original_instruction_cases_added':0,
        'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
        'scope':'Public API native input-only near action/contact/foul and FE08 scorer/formation/kickoff. '
            'Neutral reaches the realCDF0 rule boundary after8 complete action draws; its action is not claimed complete. '
            'No RAM injection, per-frame RAM dumps or full original scheduler claim.',
        'context_contract':{'goal_api':'powergoal_demo_goal_context(actor,out[20])','near_api':'powergoal_demo_near_context(actor,out[16])',
            'read_only':True,'canary_verified':True,'D7_high_native_unknown':True,'inactive_contexts_are_historical':True},
        'reproduce':'python3 scripts/capture_native_m18_boundaries.py --out captures/native-m18-boundaries-new',
        'source_sha256':hashes,'checkpoints':checkpoints,'terminal_freeze':freezes,'compact_traces':traces,
        'sha256':{p.name:sha(p) for p in files}}
    (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'native_fixtures':len(checkpoints),'files':len(files),
        'trace_intervals':sum(t['rows'] for t in traces),'bytes':sum(p.stat().st_size for p in files),
        'terminal_checkpoints':[c for c in checkpoints if c['name'].endswith('-at-boundary')],
        'out':str(out),'original_instruction_cases_added':0},indent=2))

if __name__=='__main__':main()
