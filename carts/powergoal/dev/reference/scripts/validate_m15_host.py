#!/usr/bin/env python3
"""Targeted M15 native integration: keeper, moving field action and true next boundaries.

Uses public NativeDemo/C snapshot/input functions and read-only public RAM/video.
No injected RAM, private coroutine access, installation, clean restore or broad
cross-mode matrix. Adds zero original-instruction equivalence cases.
"""
from __future__ import annotations
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
from play_pilot import NativeDemo
from validation_provenance import source_snapshot,verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000
KEEPER=0x412dc8
FIELDER=0x4130c8
PREFIX='b80a74885bcf38bef8a51364280ca01b221fe0002bd4fe385735da24719f7a1f'

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def digest(b):return hashlib.sha256(b).hexdigest()
def r16(b,a):return int.from_bytes(b[a-RAM:a-RAM+2],'big')
def r32(b,a):return int.from_bytes(b[a-RAM:a-RAM+4],'big')
def signed(v):return v if v<32768 else v-65536

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/m15-host/validation.json')
    args=parser.parse_args()
    sources=source_snapshot(ROOT,[*ROOT.glob('logic/*.c')],Path(__file__),
        additional=[ROOT/'Makefile',ROOT/'preview/native_demo.c',*ROOT.glob('preview/*.inc'),
                    ROOT/'scripts/play_pilot.py',ROOT/'scripts/capture_native_m15_boundaries.py'])
    input_paths=['build/pwrgoal/regions/maincpu.bin',
        'captures/scenario-player-right-early-001/frame-002580-workram.bin',
        'captures/keeper-native-setup-001/before-workram.bin','captures/keeper-kick-001/before-workram.bin',
        'captures/walk-controlled-001/frame-002580-palette.bin',
        'captures/native-m14-boundaries/neutral-before-next-attempt-workram.bin',
        'captures/native-m14-boundaries/held8-before-next-attempt-workram.bin',
        'build/pwrgoal/walk-animations/atlases/atlases.json','build/pwrgoal/keeper-animations/atlases/atlases.json',
        'build/pwrgoal/match-animations/atlases/atlases.json','build/pwrgoal/ai-animations/atlases/atlases.json',
        'build/pwrgoal/audio/audio-assets.json','captures/native-m15-boundaries/run.json']
    input_hashes={p:sha(ROOT/p) for p in input_paths}
    fixture=ROOT/'captures/native-m15-boundaries';receipt=json.loads((fixture/'run.json').read_text())
    assert receipt['complete'] and receipt['kind']=='native_M15_public_API_boundary_fixtures'
    assert not receipt['original_MAME_evidence']
    for rel,value in receipt['source_sha256'].items():assert sha(ROOT/rel)==value,('Fixture source',rel)
    for rel,value in receipt['sha256'].items():assert sha(fixture/rel)==value,('Fixture input',rel)
    demo=NativeDemo('team');checks=0;advance_calls=0;advanced_ticks=0
    checkpoints={};field_intervals=[];keeper_intervals=[];batches=[];resets=[]
    def require(ok,label):
        nonlocal checks
        checks+=1
        if not ok:raise AssertionError(label)
    def advance(held,n,external=0):
        nonlocal advance_calls,advanced_ticks
        before=demo.snapshot()['tick'];demo.library.powergoal_demo_advance(held,n);state=demo.snapshot()
        advance_calls+=1;advanced_ticks+=state['tick']-before
        expected_notice=(f"Deze actie bereikt oorspronkelijke routine 0x{external:x}, die nog niet is aangesloten. Gebruik Opnieuw beginnen." if external else '')
        require(state['external_entry']==external and state['notice']==expected_notice,
                ('Unexpected boundary or missing asset',state['tick'],state['notice'],hex(external)))
        return state
    def live_registers():
        g=(C.c_int32*208)();demo.library.powergoal_demo_goal_snapshot(g)
        return list(g)
    def full():
        s=demo.snapshot();s.pop('sound_events')
        return s,demo.ram(),demo.video(),live_registers()
    def note(name,state,actor=None):
        b=demo.ram()
        data={'tick':state['tick'],'external_entry':hex(state['external_entry']),
          'external_actor':hex(state['team']['external_actor']),'score':state['score'],
          'match_state':state['match_state'],'shots':state['shots'],'contacts':state['contacts'],
          'selection_changes':state['team']['selection_changes'],'kickoffs_completed':state['team']['kickoffs_completed'],
          'ball_owner':hex(state['ball']['owner_address']),'ball_task_stopped':state['ball_task_stopped'],
          'sound_events':state['sound_events'],'workram_sha256':digest(b),
          'official':state['official']}
        if actor is not None:
            row=next(x for x in state['roster'] if x['address']==actor)
            data['actor']={'address':hex(actor),'entry':hex(r32(b,actor+0xde)),
                'requested_state':r16(b,actor+0xe2),'executed_state':r16(b,actor+0xe4),
                'owns_ball':bool(b[actor-RAM+1]&0x40),'phase':row['phase_id'],
                'graphic':hex(row['graphic_id']),'render':row['render']}
        checkpoints[name]=data;return data
    def keeper_fields():
        b=demo.ram()
        return r32(b,KEEPER+0xde),r16(b,KEEPER+0xe2),r16(b,KEEPER+0xe4),bool(b[KEEPER-RAM+1]&0x40)
    def frozen(held,expected,actor):
        state=demo.snapshot();before=full();advance(held,8,expected);after=full()
        require(after==before,('Persistent terminal state changed',hex(expected)))
        require(state['team']['external_actor']==actor,'Terminal actor mismatch')
        return {'entry':hex(expected),'actor':hex(actor),'completed_updates':state['tick'],
            'extra_updates_requested':8,'full_RAM_video_JSON_goal_register_snapshot_unchanged':True}

    # Fresh team reset state and its real first aftrap, reused only by the four
    # targeted active-state reset probes below.
    baseline0=full();advance(0,40);baseline40=full();demo.reset('team')
    state=advance(0,2534)
    require(digest(demo.ram())==PREFIX,'Frozen M14 pre-goal full RAM changed')
    note('neutral_pre_goal_2534',state)
    state=advance(0,3498-state['tick']);note('automatic_second_kickoff_return',state)
    require(state['score']==[0,1] and state['team']['kickoffs_completed']==2 and
            not state['flow']['skipped'] and state['goal']['arrivals']==21 and state['goal']['result_word']==0,
            'Automatic goal/result/formation/second-kickoff prefix changed')
    state=advance(0,3775-state['tick']);note('keeper_original_state_request',state,KEEPER)
    require(demo.ram()==(ROOT/'captures/native-m14-boundaries/neutral-before-next-attempt-workram.bin').read_bytes(),
            'Complete pre-state5 M14 RAM changed')
    require(keeper_fields()==(0x1c29c,5,1,False),'Original deferred state5 request changed')
    keeper_marks={3776:(0x1d870,5,5,False),3792:(0x1d914,5,5,True),3793:(0x1da12,5,5,True),
        3842:(0x0d01e60a,5,5,True),3843:(0x1e93c,13,13,True),4105:(0x1ea2a,13,13,True),
        4130:(0x1ea2a,13,13,False),4145:(0x1eab0,13,13,False),4146:(0x1eac2,13,13,False),
        4207:(0x1eb16,12,13,False),4208:(0x1e296,1,12,False),4209:(0x1bfa8,1,1,False)}
    for tick in range(3776,4210):
        state=advance(0,1);fields=keeper_fields()
        keeper_intervals.append({'tick':tick,'entry':hex(fields[0]),'requested_state':fields[1],
            'executed_state':fields[2],'owns_ball':fields[3],'match_state':state['match_state'],
            'ball_task_stopped':state['ball_task_stopped'],'sound_events':state['sound_events']})
        if tick in keeper_marks:
            require(fields==keeper_marks[tick],('Keeper route checkpoint',tick,fields,keeper_marks[tick]))
            note('keeper_'+str(tick),state,KEEPER)
        if tick==3792:
            require(state['ball']['owner_address']==KEEPER and not state['ball_task_stopped'] and state['match_state']==0,
                    'Claim did not return before the next-interval task stop')
        if tick==3793:require(state['ball_task_stopped'] and state['match_state']==5,'Original next-interval recovery did not stop/publish')
        if tick==4130:
            require(state['sound_events']==[0x5b] and not state['ball_task_stopped'] and state['match_state']==0,
                    'Actual THROW release or sound5b timing changed')
        if tick==4145:require(not state['sound_events'],'Recovery transition falsely emitted a new release sound')
    keeper_step=full()
    state=advance(0,4277-state['tick']);note('neutral_before_unknown_attempt',state,KEEPER)
    before_attempt=demo.ram();callback_before=state['restart'];official_before=state['official']
    state=advance(0,1,0x738a);note('neutral_unknown_official_action',state)
    require((state['tick'],state['shots'],state['contacts'],state['team']['selection_changes'],state['team']['kickoffs_completed'])==(4277,12,9,42,2),
            'Neutral terminal checkpoint changed')
    require(official_before['callback_entry']==0x70e0 and state['official']['callback_entry']==0 and
            state['official']['pending_callback']==0 and state['official']['entry']==0x738a and
            state['official']['draws']==official_before['draws'],'Official callback was not consumed once before its actual action boundary')
    require(state['restart']['official_callbacks_requested']==callback_before['official_callbacks_requested']+1 and
            state['restart']['official_callbacks_accepted']==callback_before['official_callbacks_accepted']+1,
            'Original contact callback acceptance did not use the registered official task')
    require(demo.ram()!=before_attempt,'Unknown attempt was falsely rolled back instead of retaining earlier task slots')
    neutral_delta=sum(a!=b for a,b in zip(before_attempt,demo.ram()));neutral_end=full()
    freeze=[frozen(0,0x738a,0x413ac8)]
    demo.reset('team');advance(0,3775);advance(0,4209-3775)
    require(full()==keeper_step,'Keeper batch and single-update window disagree')
    batches.append({'scenario':'neutral_keeper','from_update':3775,'to_update':4209,'intervals':434,'passed':True})
    demo.reset('team');advance(0,4278,0x738a)
    require(full()==neutral_end,'Whole neutral batch and checkpoint/single path disagree')
    batches.append({'scenario':'neutral_to_official_boundary','requested_updates':4278,'completed_updates':4277,'passed':True})

    demo.reset('team');state=advance(8,2754);note('held8_before_new_field_action',state,FIELDER)
    require(demo.ram()==(ROOT/'captures/native-m14-boundaries/held8-before-next-attempt-workram.bin').read_bytes(),
            'Complete held8 prefix changed before the old field boundary')
    shots_before=state['shots'];contacts_before=state['contacts'];index=(FIELDER-0x4123c8)//256
    poses=[(2755,2758,0x100f,0x3d5),(2759,2774,0x1010,0x3d5),(2775,2782,0x1011,0x3d5),
           (2783,2802,0x1045,-1),(2803,2812,0x104d,-1),(2813,2818,0xf8d,-1),(2819,2828,0xf95,-1)]
    for tick in range(2755,2829):
        state=advance(8,1);b=demo.ram();g=live_registers()
        row=next(x for x in state['roster'] if x['address']==FIELDER)
        expected_speed=32 if tick<=2770 else (2802-tick if tick<=2774 else 28)
        # 2771..2774 retain D6=31,30,29,28 after original slow movement.
        expected_pose=next(x for x in poses if x[0]<=tick<=x[1])
        require(row['phase_id']==13 and (row['graphic_id'],row['shadow']['graphic_id'])==expected_pose[2:],
                ('Field action pose/shadow timing',tick,row['graphic_id'],row['shadow']['graphic_id']))
        require(g[35+index*8]==expected_speed and g[39+index*8]==1,('Live original D6 missing/wrong',tick))
        require(not (b[FIELDER-RAM+1]&0x40) and state['ball']['owner_address']!=FIELDER,
                ('No-contact route fabricated a ball claim',tick))
        require(not state['sound_events'],'Moving no-claim action unexpectedly emitted a sound in this scenario')
        require(row['render']=={'x':signed(r16(b,FIELDER+6)),'y':signed(r16(b,FIELDER+8)),'height':0},
                ('Field body anchor differs from original post-move actor RAM',tick))
        field_intervals.append({'tick':tick,'phase':row['phase_id'],'x':row['x'],'y':row['y'],
            'countdown':r16(b,FIELDER+0x58),'literal_pose':r16(b,FIELDER+0x5a),
            'graphic_id':hex(row['graphic_id']),'shadow_id':row['shadow']['graphic_id'],
            'D6_word':g[35+index*8],'D6_known':bool(g[39+index*8]),'ball_owner':hex(state['ball']['owner_address'])})
    require(len(field_intervals)==74,'Wrong number of original field draw/yield intervals')
    state=advance(8,1);note('field_real_return_same_update_caller',state,FIELDER)
    row=next(x for x in state['roster'] if x['address']==FIELDER);b=demo.ram()
    require(state['tick']==2829 and row['phase_id']==0 and row['graphic_id']==0x11ba and
            (row['x'],row['y'])==(-651,4347) and b[FIELDER-RAM]&0xa0==0,
            'Field action did not return to its actual caller in update2829')
    require((state['shots'],state['contacts'])==(shots_before,contacts_before),'No-claim action fabricated a shot or contact')
    field_step=full()
    state=advance(8,5088-state['tick']);note('held8_before_unknown_attempt',state)
    before_attempt=demo.ram();state=advance(8,1,0x31810);note('held8_unknown_field_action',state)
    require((state['tick'],state['shots'],state['contacts'],state['team']['selection_changes'],state['team']['kickoffs_completed'])==(5088,18,16,121,1),
            'Held8 terminal checkpoint changed')
    held_delta=sum(a!=b for a,b in zip(before_attempt,demo.ram()));held_end=full()
    freeze.append(frozen(8,0x31810,0x4132c8))
    demo.reset('team');advance(8,2754);advance(8,75)
    require(full()==field_step,'Field action batch and single updates disagree')
    batches.append({'scenario':'held8_field_action','from_update':2754,'to_update':2829,'intervals':75,'passed':True})
    demo.reset('team');advance(8,5089,0x31810)
    require(full()==held_end,'Whole held8 batch and single/checkpoint path disagree')
    batches.append({'scenario':'held8_to_field_boundary','requested_updates':5089,'completed_updates':5088,'passed':True})

    for name,held,tick,actor in [('field_movement',8,2772,FIELDER),('field_recovery',8,2805,FIELDER),
                                ('keeper_recovery',0,3798,KEEPER),('keeper_held_ball',0,3900,KEEPER)]:
        demo.reset('team');state=advance(held,tick)
        row=next(x for x in state['roster'] if x['address']==actor)
        require(row['phase_id']==(13 if actor==FIELDER else 4),'Reset source is not the intended active action')
        demo.reset('team');require(full()==baseline0,('Active state leaked across team reset',name))
        advance(0,40);require(full()==baseline40,('Fresh kickoff changed after active-state reset',name))
        resets.append({'source':name,'source_update':tick,'target':'team','fresh_reset_and_40_update_kickoff_equal':True})
    verify_source_snapshot(ROOT,sources)
    require(input_hashes=={p:sha(ROOT/p) for p in input_paths},'Input files changed during targeted run')
    report={'passed':True,'validation_kind':'targeted_M15_public_native_host_integration','original_instruction_cases_added':0,
      'source_hashes':sources,'input_sha256':input_hashes,'checks':checks,'advance_calls':advance_calls,'advanced_ticks':advanced_ticks,
      'checkpoints':checkpoints,'keeper_single_intervals':keeper_intervals,'field_action_single_intervals':field_intervals,
      'field_pose_runs':[{'first':x[0],'last':x[1],'graphic':hex(x[2]),'shadow':x[3]} for x in poses],
      'terminal_freeze':freeze,'batch_vs_single':batches,'targeted_resets':resets,
      'native_fixture':{'path':'captures/native-m15-boundaries/run.json','sha256':sha(fixture/'run.json'),
                        'files_checked':len(receipt['sha256']),'checkpoints':len(receipt['checkpoints'])},
      'partial_attempt_RAM_changed_bytes':{'neutral':neutral_delta,'held8':held_delta},
      'scope':['Public inputs/read-only snapshots only; no private coroutine or RAM injection',
               'Retained pre-goal2534 and both exact old M14 pre-boundary RAM inputs',
               'State5 entry, claim, genuine deferred recovery/held dispatch, original throw4130 and normal return',
               'All74 moving-action draw intervals, post-move RAM/body anchors, liveD6 and real same-update caller return',
               'Real official registration consumed once before explicit738a boundary',
               'Both terminal freezes and full persistent JSON/RAM/video/goal-register batch equivalence',
               'Four active-state resets to fresh team and its actual40-update kickoff'],
      'not_run':['tool installer','clean-environment test','archive restoration','full previous cross-mode/reset matrix'],
      'limits':['Native scenarios, not full original MAME scheduler replay','Transient per-API sound lists excluded only from batch/freeze persistent-state comparison; timing checked on single-update keeper/field runs',
                'Unknown attempted update retains earlier slots; no full rollback claim']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ('passed','checks','advance_calls','advanced_ticks','original_instruction_cases_added')},indent=2))

if __name__=='__main__':main()
