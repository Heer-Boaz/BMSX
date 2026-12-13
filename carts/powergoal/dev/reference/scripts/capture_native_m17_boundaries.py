#!/usr/bin/env python3
"""Capture the two M17 scorer chains and next exact native boundaries.

Public inputs/read-only API only. Whole RAM is retained at named checkpoints;
the new scorer intervals use a compact numeric trace, not per-frame dumps.
This is native evidence, not original MAME scheduler execution.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
from play_pilot import NativeDemo
from capture_native_m16_boundaries import bind_context, context_words, describe_context

ROOT=Path(__file__).resolve().parents[1]
ACTOR=0x412ec8
OFFICIAL=0x413ac8
PREFIX={0:5526,8:8741}
ARRIVAL={0:6055,8:9285}
TERMINALS={0:(6827,0x16142,6,ACTOR,[0,2],22,19,80,3),
           8:(11107,0xfe08,4,ACTOR,[0,2],42,41,248,2)}
TARGETS={
    0:[(5526,'neutral-before-old-boundary'),(5527,'neutral-approach'),
       (5604,'neutral-align'),(5607,'neutral-overlay-begin'),
       (5702,'neutral-second-cycle'),(5797,'neutral-third-cycle'),
       (5891,'neutral-last-overlay'),(5892,'neutral-shared-walk'),
       (5931,'neutral-last-shared-walk'),(5932,'neutral-formation'),
       (6055,'neutral-arrived'),(6255,'neutral-kickoff-release'),
       (6279,'neutral-kickoff-complete'),(6827,'neutral-before-next-attempt')],
    8:[(8741,'held8-before-old-boundary'),(8742,'held8-approach'),
       (8942,'held8-body-begin'),(9042,'held8-airborne'),
       (9057,'held8-height-peak'),(9058,'held8-sound89'),
       (9074,'held8-landing-sound74'),(9103,'held8-last-body'),
       (9104,'held8-formation'),(9285,'held8-arrived'),
       (9445,'held8-kickoff-release'),(9469,'held8-kickoff-complete'),
       (11077,'held8-later-goal'),(11107,'held8-before-next-attempt')]
}
CONTEXT_SCOPE=(
    'Public20-word native coroutine adapter, not an unrestricted original CPU register/stack dump. '
    'M17 f570 retains the selected action entry after f5c8 ADDA.W. Old M16 checkpoints remain unchanged. '
    'Known/unknown liveD6 is explicit; inactive goal context is historical transported state, '
    'not the register context of a later AI/human action such as16142.')
TRACE_COLUMNS=['tick','goal_context20','world_x','world_y','actor_height',
    'graphic','render_word','render_x','render_y','render_height',
    'overlay','overlay_word','overlay_dx','overlay_dy','shadow','shadow_x','shadow_y',
    'phase_word_41077a','repeat_word_410778','speed_word_actor88','facing_word_actor5c',
    'match_state','kickoffs_completed','sounds','workram_sha256']

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def digest(data):return hashlib.sha256(data).hexdigest()
def word(data,address):return int.from_bytes(data[address-0x400000:address-0x400000+2],'big')
def trace_row(demo,state):
    a=next(x for x in state['roster'] if x['address']==ACTOR);ram=demo.ram()
    return [state['tick'],context_words(demo.library,ACTOR),a['x'],a['y'],a['height'],
        a['graphic_id'],a['render_word'],a['render']['x'],a['render']['y'],a['render']['height'],
        a['overlay_id'],a['overlay_word'],a['overlay_dx'],a['overlay_dy'],
        a['shadow']['graphic_id'],a['shadow']['render']['x'],a['shadow']['render']['y'],
        word(ram,0x41077a),word(ram,0x410778),word(ram,ACTOR+0x88),word(ram,ACTOR+0x5c),
        state['match_state'],state['team']['kickoffs_completed'],state['sound_events'],digest(ram)]

def native_snapshot(demo):
    state=demo.snapshot()
    state['native_fixture_goal_context']=[describe_context(context_words(demo.library,0x4123c8+i*256)) for i in range(22)]
    state['native_fixture_official_context']=describe_context(context_words(demo.library,OFFICIAL))
    state['native_context_scope']=CONTEXT_SCOPE
    return state

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'captures/native-m17-boundaries')
    args=ap.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty capture directory')
    out.mkdir(parents=True,exist_ok=True)
    sources=sorted([*ROOT.glob('logic/*.[ch]'),*ROOT.glob('preview/*.inc'),
        ROOT/'preview/native_demo.c',ROOT/'Makefile',ROOT/'scripts/play_pilot.py',
        ROOT/'scripts/capture_native_m16_boundaries.py',Path(__file__).resolve()])
    source_hashes={p.relative_to(ROOT).as_posix():sha(p) for p in sources}
    demo=NativeDemo('team');bind_context(demo.library)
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
        demo.reset('team');marks=dict(TARGETS[held]);start=PREFIX[held];end,*_=TERMINALS[held]
        demo.library.powergoal_demo_advance(held,start);state=save(marks[start],held,start)
        assert state['tick']==start and not state['notice'],state['notice']
        rows=[]
        for tick in range(start+1,end+1):
            demo.library.powergoal_demo_advance(held,1);state=demo.snapshot()
            assert state['tick']==tick and not state['notice'],(held,tick,state['notice'])
            if tick<=ARRIVAL[held]:rows.append(trace_row(demo,state))
            if tick in marks:save(marks[tick],held,tick)
        demo.library.powergoal_demo_advance(held,1)
        state=save('neutral-at-boundary' if held==0 else 'held8-at-boundary',held,end+1)
        observed=(state['tick'],state['external_entry'],state['external_component'],state['team']['external_actor'],
            state['score'],state['shots'],state['contacts'],state['team']['selection_changes'],state['team']['kickoffs_completed'])
        assert observed==TERMINALS[held],observed
        frozen=(demo.ram(),demo.video(),context_words(demo.library,ACTOR))
        demo.library.powergoal_demo_advance(held,8)
        assert (demo.ram(),demo.video(),context_words(demo.library,ACTOR))==frozen
        freezes.append({'input_held_mask':held,'completed_updates':end,'external_entry':hex(state['external_entry']),
            'extra_updates_requested':8,'RAM_video_external_actor_goal_context_unchanged':True})
        trace=out/('neutral-scorer-trace.json' if held==0 else 'held8-scorer-trace.json')
        trace.write_text(json.dumps({'kind':'compact_native_scorer_intervals','original_MAME_evidence':False,
            'held':held,'actor':hex(ACTOR),'columns':TRACE_COLUMNS,'rows':rows},separators=(',',':'))+'\n')
        files.append(trace);traces.append({'path':trace.name,'rows':len(rows),'bytes':trace.stat().st_size})
    assert source_hashes=={p.relative_to(ROOT).as_posix():sha(p) for p in sources},'Sources changed during capture'
    report={'kind':'native_M17_public_API_boundary_fixtures','complete':True,
        'original_MAME_evidence':False,'original_instruction_cases_added':0,
        'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
        'scope':'Public API native input-only scorer approaches, timed animation, shared formation/kickoff tails and exact next unknown attempts. No RAM injection or full original scheduler claim. Compact per-interval fields and hashes replace per-frame wholeRAM dumps.',
        'context_contract':{'api':'powergoal_demo_goal_context(actor,out[20])','words':20,'read_only':True,
            'canary_verified':True,'sequence_is_native_pointer_not_unfiltered_A3':True,
            'M17_f570_sequence_has_selected_action_ADDA_result':True},
        'reproduce':'python3 scripts/capture_native_m17_boundaries.py --out captures/native-m17-boundaries-new',
        'source_sha256':source_hashes,'checkpoints':checkpoints,'terminal_freeze':freezes,'compact_traces':traces,
        'sha256':{p.name:sha(p) for p in files}}
    (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'native_fixtures':len(checkpoints),'files':len(files),
        'trace_intervals':sum(t['rows'] for t in traces),'bytes':sum(p.stat().st_size for p in files),
        'out':str(out),'original_instruction_cases_added':0},indent=2))

if __name__=='__main__':main()
