#!/usr/bin/env python3
"""Preserve M16 front-ball/official progress and exact next scorer boundaries.

Public native API only; no RAM writes or private state access. These fixtures
are not original MAME capture or a replay of the full original scheduler.
Original captures and previous native milestone fixtures remain unchanged.
"""
from __future__ import annotations
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
from play_pilot import NativeDemo
ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000
FIELDER=0x4132c8
OFFICIAL=0x413ac8
TARGETS={
 0:[(4277,'neutral-before-old-boundary'),(4278,'neutral-official-spin-begin'),
    (4318,'neutral-official-last-spin'),(4319,'neutral-official-airborne'),
    (4335,'neutral-official-landing'),(4515,'neutral-official-recovery'),
    (4546,'neutral-official-callback-rearmed'),(4552,'neutral-official-normal-return'),
    (5526,'neutral-before-next-attempt')],
 8:[(5088,'held8-before-old-boundary'),(5089,'held8-front-ball-begin'),
    (5103,'held8-front-ball-claim'),(5104,'held8-front-ball-held'),
    (5107,'held8-front-ball-extra-shot-pose'),(5108,'held8-front-ball-shot'),
    (5120,'held8-front-ball-recovery'),(5126,'held8-front-ball-normal-return'),
    (7548,'held8-before-official-contact'),(7549,'held8-official-airborne'),
    (7591,'held8-official-landing'),(7771,'held8-official-recovery'),
    (7802,'held8-official-callback-rearmed'),(7808,'held8-official-normal-return'),
    (8741,'held8-before-next-attempt')]
}
TERMINALS={0:(5526,0x10296,0x412ec8,[0,2],18,14,66),8:(8741,0x10118,0x412ec8,[0,1],34,33,200)}
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def digest(data):return hashlib.sha256(data).hexdigest()
def bind_context(library):
    library.powergoal_demo_goal_context.argtypes=[C.c_uint32,C.POINTER(C.c_uint32)]
    library.powergoal_demo_goal_context.restype=None

def context_words(library,actor):
    # Exact20-word public ABI, bounded by two canaries. This observes native
    # transported state, not the CPU register file of an emulator.
    raw=(C.c_uint32*22)(*[0xa5a5a5a5]*22);raw[0]=0x13572468;raw[21]=0x24681357
    library.powergoal_demo_goal_context(actor,C.cast(C.byref(raw,4),C.POINTER(C.c_uint32)))
    assert raw[0]==0x13572468 and raw[21]==0x24681357,'goal_context20-word ABI overrun'
    values=list(raw)[1:21]
    assert values[0] in (0,actor) and values[9]<=4,('goal_context identity/depth',hex(actor),values)
    return values

def describe_context(values):
    return {'actor':hex(values[0]),'active':bool(values[1]),'entry':hex(values[2]),
        'sequence':hex(values[3]),'table':hex(values[4]),'d5':hex(values[5]),
        'd6':hex(values[6]),'d7':hex(values[7]),'variant':hex(values[8]),
        'return_depth':values[9],'return_pc':[hex(v) for v in values[10:14]],
        'finished':bool(values[14]),'wait_ticks':values[15],
        'pending_callback':hex(values[16]),'callback_entry':hex(values[17]),
        'live_d6_word':values[18],'live_d6_known':bool(values[19])}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'captures/native-m16-boundaries')
    args=parser.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty capture directory')
    out.mkdir(parents=True,exist_ok=True)
    sources=sorted([*ROOT.glob('logic/*.[ch]'),*ROOT.glob('preview/*.inc'),ROOT/'preview/native_demo.c',
        ROOT/'Makefile',ROOT/'scripts/play_pilot.py',Path(__file__).resolve()])
    source_hashes={p.relative_to(ROOT).as_posix():sha(p) for p in sources}
    demo=NativeDemo('team');bind_context(demo.library);files=[];checkpoints=[];freezes=[]
    def save(name,held,requested_target):
        state=demo.snapshot();data=demo.ram()
        ram=out/(name+'-workram.bin');snap=out/(name+'-snapshot.json')
        raw=(C.c_int32*208)();demo.library.powergoal_demo_goal_snapshot(raw)
        state['native_fixture_live_registers']=[{'actor':hex(raw[32+i*8]),'d6_word':raw[35+i*8],
            'd6_known':bool(raw[39+i*8])} for i in range(22)]
        state['native_fixture_goal_context']=[describe_context(context_words(demo.library,0x4123c8+i*256)) for i in range(22)]
        state['native_fixture_official_context']=describe_context(context_words(demo.library,OFFICIAL))
        state['native_context_scope']='Public20-word read-only native goal coroutine state. sequence/table are native retained pointers, not an unrestricted original CPU register dump. At the f570 selected-action boundary, sequence remains the table displacement word(f470/f474); original ADDA.W would move A3 to the selected entry10118/10296. No emulated original SP or full task stack is claimed.'
        ram.write_bytes(data);snap.write_text(json.dumps(state,indent=2)+'\n');files.extend((ram,snap))
        checkpoints.append({'name':name,'input_held_mask':held,'requested_completed_update':requested_target,
            'completed_updates':state['tick'],'external_entry':hex(state['external_entry']),
            'external_actor':hex(state['team']['external_actor']),'score':state['score'],
            'shots':state['shots'],'contacts':state['contacts'],'selection_changes':state['team']['selection_changes'],
            'kickoffs_completed':state['team']['kickoffs_completed'],'video_sha256':digest(demo.video())})
        return state
    for held in (0,8):
        demo.reset('team')
        for tick,name in TARGETS[held]:
            demo.library.powergoal_demo_advance(held,tick-demo.snapshot()['tick']);state=save(name,held,tick)
            assert state['tick']==tick and not state['external_entry'] and not state['notice'],(name,state['notice'])
        last,entry,actor,score,shots,contacts,selections=TERMINALS[held]
        demo.library.powergoal_demo_advance(held,1);state=save('neutral-at-boundary' if held==0 else 'held8-at-boundary',held,last+1)
        assert (state['tick'],state['external_entry'],state['team']['external_actor'],state['score'],state['shots'],state['contacts'],state['team']['selection_changes'])==(last,entry,actor,score,shots,contacts,selections)
        frozen=(demo.ram(),demo.video(),context_words(demo.library,actor));demo.library.powergoal_demo_advance(held,8)
        assert (demo.ram(),demo.video(),context_words(demo.library,actor))==frozen
        freezes.append({'input_held_mask':held,'completed_updates':last,'external_entry':hex(entry),'extra_updates_requested':8,'RAM_video_external_actor_goal_context_unchanged':True})
    assert source_hashes=={p.relative_to(ROOT).as_posix():sha(p) for p in sources},'Sources changed during capture'
    report={'kind':'native_M16_public_API_boundary_fixtures','complete':True,
        'original_MAME_evidence':False,'original_instruction_cases_added':0,
        'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
        'scope':'Public API native scenario inputs and exact full128KiB RAM before/after actual unknown attempts. Earlier task slots can execute during an attempt that stops; completed update counter then stays unchanged. Native20-word coroutine context is preserved explicitly; no private state writes, unrestricted original CPU register dump or full original scheduler replay claim.',
        'context_contract':{'api':'powergoal_demo_goal_context(actor,out[20])','words':20,'read_only':True,'canary_verified':True,'sequence_is_native_pointer_not_unfiltered_A3':True},
        'reproduce':'python3 scripts/capture_native_m16_boundaries.py --out captures/native-m16-boundaries-new',
        'source_sha256':source_hashes,'checkpoints':checkpoints,'terminal_freeze':freezes,'sha256':{p.name:sha(p) for p in files}}
    (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'native_fixtures':len(checkpoints),'files':len(files),
        'out':str(out),'original_instruction_cases_added':0},indent=2))
if __name__=='__main__':main()
