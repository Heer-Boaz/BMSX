#!/usr/bin/env python3
"""Targeted M16 native integration: front-ball, two official reactions, true next boundaries.

Public inputs and read-only public RAM/video/snapshots only. Preserves exact
historical M15 prefixes, checks new action timing and caller handoff, the8-int
official-layer ABI and20-word goal-context ABI, batch1/8, terminal freezing
and four active-state resets. Adds zero original-instruction equivalence cases.
"""
from __future__ import annotations
import argparse
import ctypes as C
import hashlib,json
from pathlib import Path
from play_pilot import NativeDemo
from validation_provenance import source_snapshot,verify_source_snapshot
from capture_native_m16_boundaries import TARGETS,TERMINALS,FIELDER,OFFICIAL,bind_context,context_words,describe_context
ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def digest(data):return hashlib.sha256(data).hexdigest()
def r16(b,a):return int.from_bytes(b[a-RAM:a-RAM+2],'big')
def r32(b,a):return int.from_bytes(b[a-RAM:a-RAM+4],'big')
def signed(v):return v if v<32768 else v-65536

# These are the observed fixed-input native timing checkpoints, backed by the
# separately validated original action tables. They are not football heuristics.
FRONT_POSES=[(5089,5103,0,0x1813),(5104,5106,1,0x181b),
             (5107,5119,2,0x1823),(5120,5125,3,0x182b)]
OFFICIAL_POSES={
 0:[(4278,4282,0x73f6,0x25d9),(4283,4286,0x73f6,0x25da),(4287,4291,0x73f6,0x25db),
    (4292,4296,0x73f6,0x25dc),(4297,4302,0x73f6,0x25dd),(4303,4309,0x73f6,0x25de),
    (4310,4318,0x73f6,0x25df),(4319,4327,0x72c4,0x2631),(4328,4332,0x72c4,0x2632),
    (4333,4334,0x72c4,0x2633),(4335,4335,0x7304,0x2634),(4336,4337,0x7304,0x2635),
    (4338,4514,0x7304,0x2636),(4515,4521,0x7380,0x2619),(4522,4527,0x7380,0x261a),
    (4528,4533,0x7380,0x261b),(4534,4539,0x7380,0x261c),(4540,4545,0x7380,0x261d),
    (4546,4551,0x7380,0x261e)],
 8:[(7549,7570,0x72c4,0x2579),(7571,7583,0x72c4,0x257a),(7584,7590,0x72c4,0x257b),
    (7591,7591,0x7304,0x257c),(7592,7593,0x7304,0x257d),(7594,7770,0x7304,0x257e),
    (7771,7777,0x7380,0x2561),(7778,7783,0x7380,0x2562),(7784,7789,0x7380,0x2563),
    (7790,7795,0x7380,0x2564),(7796,7801,0x7380,0x2565),(7802,7807,0x7380,0x2566)]}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/m16-host/validation.json')
    args=parser.parse_args()
    sources=source_snapshot(ROOT,[*ROOT.glob('logic/*.c')],Path(__file__),additional=[
        ROOT/'Makefile',ROOT/'preview/native_demo.c',*ROOT.glob('preview/*.inc'),
        ROOT/'scripts/play_pilot.py',ROOT/'scripts/capture_native_m16_boundaries.py'])
    input_paths=['build/pwrgoal/regions/maincpu.bin',
        'captures/scenario-player-right-early-001/frame-002580-workram.bin',
        'captures/keeper-native-setup-001/before-workram.bin','captures/keeper-kick-001/before-workram.bin',
        'captures/walk-controlled-001/frame-002580-palette.bin',
        'build/pwrgoal/walk-animations/atlases/atlases.json','build/pwrgoal/keeper-animations/atlases/atlases.json',
        'build/pwrgoal/match-animations/atlases/atlases.json','build/pwrgoal/ai-animations/atlases/atlases.json',
        'build/pwrgoal/audio/audio-assets.json','captures/native-m16-boundaries/run.json',
        'reference/native-m15-boundaries/source-inventory.json','captures/native-m15-boundaries/run.json',
        'build/pwrgoal/front-ball/validation.json']
    input_hashes={p:sha(ROOT/p) for p in input_paths}
    fixture=ROOT/'captures/native-m16-boundaries';receipt=json.loads((fixture/'run.json').read_text())
    assert receipt['complete'] and receipt['kind']=='native_M16_public_API_boundary_fixtures'
    assert not receipt['original_MAME_evidence'] and receipt['original_instruction_cases_added']==0
    for rel,value in receipt['source_sha256'].items():assert sha(ROOT/rel)==value,('M16 fixture source',rel)
    for rel,value in receipt['sha256'].items():assert sha(fixture/rel)==value,('M16 fixture input',rel)
    history=ROOT/'reference/native-m15-boundaries';historical=json.loads((history/'source-inventory.json').read_text())
    historical_checked={}
    for kind,sub in (('sources','original-source'),('inputs','original-inputs'),('reports','original-reports')):
        for rel,value in historical[kind].items():assert sha(history/sub/rel)==value,('Archived M15 '+kind,rel)
        historical_checked[kind]=len(historical[kind])
    old=ROOT/'captures/native-m15-boundaries';old_receipt=json.loads((old/'run.json').read_text())
    assert sha(old/'run.json')==historical['record_sha256']
    for rel,value in old_receipt['sha256'].items():assert sha(old/rel)==value,('Original M15 fixture changed',rel)

    demo=NativeDemo('team');bind_context(demo.library)
    checks=0;advance_calls=0;advanced_ticks=0;layer_calls=0;context_calls=0
    checkpoints={};front_rows=[];official_rows={0:[],8:[]};batches=[];resets=[];freezes=[];prefixes=[];terminal_deltas={}
    def require(ok,label):
        nonlocal checks
        checks+=1
        if not ok:raise AssertionError(label)
    def goal_snapshot():
        values=(C.c_int32*208)();demo.library.powergoal_demo_goal_snapshot(values);return list(values)
    def context(actor):
        nonlocal context_calls
        context_calls+=1;return context_words(demo.library,actor)
    def layers(state=None):
        nonlocal layer_calls
        layer_calls+=1
        raw=(C.c_int32*10)(*[0x5a5a5a5a]*10);raw[0]=0x13572468;raw[9]=0x24681357
        demo.library.powergoal_demo_official_layers_snapshot(C.cast(C.byref(raw,4),C.POINTER(C.c_int32)))
        values=list(raw)[1:9]
        require(raw[0]==0x13572468 and raw[9]==0x24681357,'official_layers writes outside exact8-int buffer')
        require(values[7]==0,'official_layers reserved word was not initialized')
        if state is not None:
            o=state['official'];wanted=[o['overlay_id'],o['overlay_word'],o['overlay_dx'],o['overlay_dy'],
                o['shadow']['graphic_id'],o['shadow']['render']['x'],o['shadow']['render']['y'],0]
            require(values==wanted,('Python snapshot8-int mapping',values,wanted))
        return values
    def full():
        state=demo.snapshot();state.pop('sound_events')
        return state,demo.ram(),demo.video(),goal_snapshot(),layers(state),[context(0x4123c8+i*256) for i in range(22)]+[context(OFFICIAL)]
    def advance(held,n,external=0):
        nonlocal advance_calls,advanced_ticks
        before=demo.snapshot()['tick'];demo.library.powergoal_demo_advance(held,n);state=demo.snapshot()
        advance_calls+=1;advanced_ticks+=state['tick']-before
        wanted=(f'Deze actie bereikt oorspronkelijke routine 0x{external:x}, die nog niet is aangesloten. Gebruik Opnieuw beginnen.' if external else '')
        require(state['external_entry']==external and state['notice']==wanted,('Unexpected boundary/missing asset',held,state['tick'],state['notice'],hex(external)))
        layers(state);return state
    def note(name,state):
        data=demo.ram()
        checkpoints[name]={'tick':state['tick'],'entry':hex(state['external_entry']),
            'actor':hex(state['team']['external_actor']),'score':state['score'],
            'shots':state['shots'],'contacts':state['contacts'],'selections':state['team']['selection_changes'],
            'workram_sha256':digest(data),'video_sha256':digest(demo.video()),'official':state['official']}
        require(data==(fixture/(name+'-workram.bin')).read_bytes(),('M16 source-bound fixture RAM mismatch',name))
    def prefix(held):
        tick=4277 if held==0 else 5088;name='neutral-before-next-attempt' if held==0 else 'held8-before-next-attempt'
        state=advance(held,tick);ram=demo.ram();saved=json.loads((old/(name+'-snapshot.json')).read_text())
        require(ram==(old/(name+'-workram.bin')).read_bytes(),('Exact historical M15 prefix RAM changed',held))
        current=json.loads(json.dumps(state));current.pop('sound_events');saved.pop('sound_events');saved.pop('native_fixture_live_registers')
        for key in ('overlay_id','overlay_word','overlay_dx','overlay_dy','shadow'):current['official'].pop(key)
        require(current==saved,('Historical M15 public snapshot changed before new work',held))
        prefixes.append({'held':held,'tick':tick,'full_RAM_bytes_equal':len(ram),'legacy_public_snapshot_equal':True,
            'new_official_layer_fields_excluded_from_legacy_projection':True,'workram_sha256':digest(ram)})
        note('neutral-before-old-boundary' if held==0 else 'held8-before-old-boundary',state)
        return state

    baseline0=full();advance(0,40);baseline40=full();demo.reset('team')
    before=demo.ram();require(context(0)==[0]*20,'Invalid goal-context query was not all-zero')
    require(demo.ram()==before,'Read-only context query changed game RAM')
    terminal_states={};action_end_states={}
    for held in (0,8):
        demo.reset('team');state=prefix(held);start_tick=state['tick'];end,external,actor,score,shots,contacts,selections=TERMINALS[held]
        marks={tick:name for tick,name in TARGETS[held]}
        official_start=4278 if held==0 else 7549;official_end=4551 if held==0 else 7807
        rearm=4546 if held==0 else 7802;landing=4335 if held==0 else 7591
        official_draws=None;callback_before=None
        if held==0:official_draws=state['official']['draws'];callback_before=state['restart'].copy()
        for tick in range(start_tick+1,end+1):
            if tick==official_start:
                before_state=demo.snapshot();official_draws=before_state['official']['draws'];callback_before=before_state['restart'].copy()
            state=advance(held,1);require(state['tick']==tick,('One requested update did not complete',held,tick))
            if tick in marks:note(marks[tick],state)
            if official_start<=tick<=official_end:
                data=demo.ram();o=state['official'];expected=next(p for p in OFFICIAL_POSES[held] if p[0]<=tick<=p[1])
                require((o['entry'],o['graphic_id'])==expected[2:],('Official pose/entry timing',held,tick,o['entry'],o['graphic_id'],expected))
                require(o['draws']==official_draws+tick-official_start+1 and o['wait_ticks']==1 and o['pending_callback']==0,
                        ('Official draw/yield/callback accounting',held,tick))
                require(o['callback_entry']==(0 if tick<rearm else 0x70e0),('Official callback rearm timing',held,tick))
                require(data[0x10150]==(255 if tick<rearm else 0),('Original official busy flag timing',held,tick))
                require(o['render']=={'x':signed(r16(data,OFFICIAL+6)),'y':signed(r16(data,OFFICIAL+8)),'height':signed(r16(data,OFFICIAL+10))},
                        ('Official original post-move body anchor',held,tick))
                require(o['overlay_id']==-1 and o['render_word']==0,('Unexpected official paired-layer branch',held,tick))
                air=o['entry']==0x72c4
                require(o['shadow']['graphic_id']==(0x3d5 if air else -1),('Official independent ground shadow timing',held,tick))
                if air:require(o['render']['height']>0 and o['shadow']['render']=={'x':o['render']['x'],'y':o['render']['y'],'height':0},('Official airborne/ground separation',held,tick))
                if tick==official_start:
                    require(state['restart']['official_callbacks_requested']==callback_before['official_callbacks_requested']+1 and
                            state['restart']['official_callbacks_accepted']==callback_before['official_callbacks_accepted']+1,
                            ('Official callback was not accepted exactly once at its task slot',held))
                    if held==0:require(state['sound_events'].count(0x80)==1,'Spin entry sound80 missing or doubled')
                if tick==landing:require(state['sound_events'].count(0x8e)==1 and o['render']['height']==0,'Landing sound8e/height timing')
                official_rows[held].append({'tick':tick,'entry':hex(o['entry']),'graphic':hex(o['graphic_id']),
                    'render':o['render'],'shadow':o['shadow'],'callback_entry':hex(o['callback_entry']),
                    'busy_byte':data[0x10150],'draws':o['draws'],'speed_word':r16(data,OFFICIAL+0x30),
                    'vertical_word':r16(data,OFFICIAL+0x32),'phase_word':r16(data,OFFICIAL+0x38),'sounds':state['sound_events']})
            if tick==official_end+1:
                o=state['official'];require(o['entry']==0x6fd0 and o['callback_entry']==0x70e0 and o['wait_ticks']==1 and
                    o['draws']==official_draws+official_end-official_start+2 and o['shadow']['graphic_id']==-1 and o['overlay_id']==-1,
                    ('True6fa8 tail did not resume normal official in same update',held,tick))
                action_end_states[(held,'official')]=full()
            if held==8 and 5089<=tick<=5125:
                data=demo.ram();row=next(a for a in state['roster'] if a['address']==FIELDER);expected=next(p for p in FRONT_POSES if p[0]<=tick<=p[1]);g=goal_snapshot();index=(FIELDER-0x4123c8)//256
                require(row['phase_id']==14 and row['graphic_id']==expected[3] and r16(data,FIELDER+0x5a)==expected[2],('Front-ball pose timing',tick))
                require((r16(data,FIELDER+6),r16(data,FIELDER+8),r16(data,FIELDER+10),r16(data,FIELDER+4))==(5490,5120,0,0),'Standing front action invented movement/height')
                require(row['render']=={'x':5490,'y':5120,'height':0} and row['shadow']=={'graphic_id':0x3d5,'render_word':0,'render':{'x':5490,'y':5120,'height':0}},('Front body/shadow anchor',tick))
                require(g[35+index*8]==80 and g[39+index*8]==1,('Standing live D6 was reset/forgotten',tick))
                owns=bool(data[FIELDER-RAM+1]&0x40)
                require(owns==(5103<=tick<=5107),('Actual full-roster claim/release timing',tick,owns))
                require(bool(data[FIELDER-RAM]&0x20)==(tick<5120),('Front recovery bit5 timing',tick))
                require(state['shots']==(18 if tick<5108 else 19),('Front shot publication count',tick))
                if tick==5103:require(state['ball']['owner_address']==FIELDER,'Front claim did not publish actual owner')
                if tick==5108:require(state['sound_events']==[0x69] and data[0x13bca]==0,'Front direct release sound69/curve timing')
                front_rows.append({'tick':tick,'phase':row['phase_id'],'pose':r16(data,FIELDER+0x5a),'countdown':r16(data,FIELDER+0x58),
                    'graphic':hex(row['graphic_id']),'render':row['render'],'shadow':row['shadow'],'owns_ball':owns,
                    'D6_word':g[35+index*8],'D6_known':bool(g[39+index*8]),'shots':state['shots'],'sounds':state['sound_events']})
            if held==8 and tick==5126:
                row=next(a for a in state['roster'] if a['address']==FIELDER);data=demo.ram()
                require(row['phase_id']==0 and row['graphic_id']==0x11c8 and row['shadow']['graphic_id']==-1 and not(data[FIELDER-RAM]&0x20),
                    'True3198c/3125c caller did not resume AI in update5126')
                require(r32(data,FIELDER+0x28)==0xffffff00 and r16(data,FIELDER+0xc2)==0xffff,'Nested caller input/+c2 tail changed')
                action_end_states[(held,'front')]=full()
        before=demo.ram();state=advance(held,1,external)
        require((state['tick'],state['team']['external_actor'],state['score'],state['shots'],state['contacts'],state['team']['selection_changes'])==(end,actor,score,shots,contacts,selections),('New next boundary summary',held))
        name='neutral-at-boundary' if held==0 else 'held8-at-boundary';note(name,state)
        require(demo.ram()!=before,'Unknown attempted update was incorrectly rolled back')
        terminal_deltas[str(held)]=sum(x!=y for x,y in zip(before,demo.ram()))
        ctx=context(actor);require(ctx[1]==1 and ctx[2]==external and ctx[3]==(0xf474 if held==0 else 0xf470) and ctx[8]==external and ctx[9]==0,
            ('Next scorer context not preserved',held,ctx))
        terminal_states[held]=full();advance(held,8,external)
        require(full()==terminal_states[held],('Frozen next boundary changed',held))
        freezes.append({'held':held,'last_complete_update':end,'external_entry':hex(external),'actor':hex(actor),
            'extra_updates_requested':8,'full_RAM_video_JSON_goal_layers_contexts_unchanged':True,'goal_context':describe_context(ctx)})
    require(len(front_rows)==37 and len(official_rows[0])==274 and len(official_rows[8])==259,'Wrong complete new-action interval counts')

    # Same prefixes, then exact8-update public batches; all persistent state is
    # compared to the single-update route, including both new snapshot ABIs.
    for held in (0,8):
        demo.reset('team');start=4277 if held==0 else 5088;advance(held,start)
        end,external,*_=TERMINALS[held]
        boundaries=sorted([tick for tick,name in TARGETS[held] if tick>start])
        action_targets={4552:'official'} if held==0 else {5126:'front',7808:'official'}
        tick=start
        while tick<end:
            next_action=min([x for x in action_targets if x>tick]+[end]);n=min(8,end-tick,next_action-tick)
            state=advance(held,n);tick=state['tick']
            if tick in action_targets:require(full()==action_end_states[(held,action_targets[tick])],('Action caller state differs for batch8',held,tick))
        advance(held,8,external);require(full()==terminal_states[held],('Persistent final state differs for batch1/8',held))
        batches.append({'held':held,'from_update':start,'last_complete_update':end,'new_intervals':end-start,
            'batch_sizes':[1,8],'full_RAM_video_JSON_goal_layers_contexts_equal':True})
    for name,held,tick,expected_phase,expected_official in (
        ('front_held',8,5105,14,None),('front_recovery',8,5122,14,None),
        ('official_airborne',0,4325,None,0x72c4),('official_recovery',0,4525,None,0x7380)):
        demo.reset('team');state=advance(held,tick)
        if expected_phase is not None:require(next(a for a in state['roster'] if a['address']==FIELDER)['phase_id']==expected_phase,'Reset source not active front action')
        if expected_official is not None:require(state['official']['entry']==expected_official,'Reset source not active official reaction')
        demo.reset('team');require(full()==baseline0,('New state/layers/context leaked across reset',name))
        advance(0,40);require(full()==baseline40,('Fresh kickoff changed after active-state reset',name))
        resets.append({'source':name,'held':held,'tick':tick,'fresh_team_and_first40_updates_equal':True})
    verify_source_snapshot(ROOT,sources)
    require(input_hashes=={p:sha(ROOT/p) for p in input_paths},'Input files changed during targeted run')
    report={'passed':True,'validation_kind':'targeted_M16_public_native_host_integration','original_instruction_cases_added':0,
        'source_hashes':sources,'input_sha256':input_hashes,'checks':checks,'advance_calls':advance_calls,'advanced_ticks':advanced_ticks,
        'historical_M15':{'inventory':'reference/native-m15-boundaries/source-inventory.json','archived_hashes_checked':historical_checked,
            'original_fixture_files_checked':len(old_receipt['sha256']),'prefixes':prefixes,'historical_sources_rerun':False},
        'checkpoints':checkpoints,'front_ball_single_intervals':front_rows,'official_single_intervals':{str(k):v for k,v in official_rows.items()},
        'front_pose_runs':[{'first':a,'last':b,'literal_pose':c,'graphic':hex(d)} for a,b,c,d in FRONT_POSES],
        'official_pose_runs':{str(k):[{'first':a,'last':b,'entry':hex(c),'graphic':hex(d)} for a,b,c,d in v] for k,v in OFFICIAL_POSES.items()},
        'terminal_freeze':freezes,'batch1_vs_8':batches,'targeted_resets':resets,
        'snapshot_ABIs':{'official_layers':{'words':8,'canary_verified_calls':layer_calls,'Python_mapping_verified':True},
            'goal_context':{'words':20,'canary_verified_calls':context_calls,'read_only':True,'invalid_actor_zero':True,'sequence_is_native_pointer_not_unfiltered_A3':True}},
        'native_fixture':{'path':'captures/native-m16-boundaries/run.json','sha256':sha(fixture/'run.json'),'files_checked':len(receipt['sha256']),'checkpoints':len(receipt['checkpoints'])},
        'partial_attempt_RAM_changed_bytes':terminal_deltas,
        'scope':['Public inputs/read-only snapshots only; no private coroutine or RAM injection',
            'Exact historical M15 neutral4277/held85088 fullRAM and shared public JSON prefixes, with archived source/input/report hashes',
            'All37 front-action draws, actual claim5103, shot5108/sound69, preserved liveD6 and real same-update caller5126',
            'All274 neutral spin/jump/recovery and259 later held8 jump/recovery intervals, shadow/body anchors, callback rearm and same-update6fa8 normal return',
            'No missing-asset notices in either whole new scenario window',
            'Exact8-int official-layers and20-word goal-context buffer canaries, terminal freeze, batch1/8 and four active-state resets'],
        'not_run':['tool installer','clean-environment test','archive restoration','full previous cross-mode/reset matrix'],
        'limits':['Native scenarios, not a full original MAME scheduler replay','Transient per-API sound lists excluded only from persistent batch/freeze comparison; key single-update action sounds checked',
            'Unknown attempted update retains earlier slots; no full rollback claim','Public goal context contains transported native coroutine fields, not every original CPU register or physical stack']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ('passed','checks','advance_calls','advanced_ticks','original_instruction_cases_added')},indent=2))
if __name__=='__main__':main()
