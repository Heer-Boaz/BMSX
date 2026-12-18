#!/usr/bin/env python3
"""Targeted M18 host checks for16142/foul and FE08/formation/kickoff.

No private state injection, clean installation, old cross-mode matrix or
original-machine equivalence claim. Compare exact old prefixes, live adapters,
ROM-derived image requests, new complete/partial chains, batches and resets.
"""
from __future__ import annotations
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
from play_pilot import NativeDemo
from validation_provenance import source_snapshot,verify_source_snapshot
from capture_native_m16_boundaries import bind_context,context_words,describe_context
from capture_native_m18_boundaries import (ACTOR,OFFICIAL,PREFIX,TRACE_END,TERMINALS,TARGETS,
    TRACE_COLUMNS,trace_row,bind_near,near_words,describe_near)

ROOT=Path(__file__).resolve().parents[1]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def digest(data):return hashlib.sha256(data).hexdigest()
def u16(data,p):return int.from_bytes(data[p:p+2],'big')
def u32(data,p):return int.from_bytes(data[p:p+4],'big')
def stable(state):return {k:v for k,v in state.items() if not k.startswith('native_') and k!='sound_events'}

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/native-m18-boundaries')
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/m18-host/validation.json')
    args=ap.parse_args();fixture=args.capture.resolve()
    sources=source_snapshot(ROOT,list(ROOT.glob('logic/*.c')),Path(__file__),additional=[
        ROOT/'Makefile',ROOT/'preview/native_demo.c',*ROOT.glob('preview/*.inc'),
        *[ROOT/'scripts'/name for name in ('play_pilot.py','capture_native_m16_boundaries.py',
          'capture_native_m17_boundaries.py','capture_native_m18_boundaries.py')]])
    inputs=['build/pwrgoal/regions/maincpu.bin','reference/native-m17-boundaries/source-inventory.json',
        'captures/scenario-player-right-early-001/frame-002580-workram.bin',
        'captures/keeper-native-setup-001/before-workram.bin','captures/keeper-kick-001/before-workram.bin',
        'captures/walk-controlled-001/frame-002580-palette.bin','build/pwrgoal/audio/audio-assets.json',
        *['build/pwrgoal/'+s+'-animations/atlases/atlases.json' for s in ('walk','keeper','match','ai')]]
    input_hashes={p:sha(ROOT/p) for p in inputs};program=(ROOT/inputs[0]).read_bytes()
    receipt=json.loads((fixture/'run.json').read_text());checks=0
    def require(ok,label):
        nonlocal checks
        checks+=1
        if not ok:raise AssertionError(label)
    require(receipt['complete'] and receipt['kind']=='native_M18_public_API_boundary_fixtures','Capture provenance')
    require(not receipt['original_MAME_evidence'] and receipt['original_instruction_cases_added']==0,'Native/original evidence scope')
    for path,value in receipt['source_sha256'].items():require(sha(ROOT/path)==value,('Capture source changed',path))
    for path,value in receipt['sha256'].items():require(sha(fixture/path)==value,('Capture payload changed',path))
    historical=json.loads((ROOT/inputs[1]).read_text());historical_checks={}
    for section in ('sources','evidence','existing_checkpoint_inputs'):
        for item in historical[section]:
            path=item.get('archived_path',item.get('path'))
            require(sha(ROOT/path)==item['sha256'],('Immutable M17 source/evidence/checkpoint',path))
        historical_checks[section]=len(historical[section])
    demo=NativeDemo('team');bind_context(demo.library);bind_near(demo.library)
    calls=updates=goal_queries=near_queries=0
    def goal(actor):
        nonlocal goal_queries
        goal_queries+=1;return context_words(demo.library,actor)
    def near(actor):
        nonlocal near_queries
        near_queries+=1;return near_words(demo.library,actor)
    def persistent():
        state=demo.snapshot();raw=(C.c_int32*208)();layers=(C.c_int32*8)()
        demo.library.powergoal_demo_goal_snapshot(raw);demo.library.powergoal_demo_official_layers_snapshot(layers)
        return (stable(state),digest(demo.ram()),digest(demo.video()),list(raw),list(layers),
            [goal(0x4123c8+i*256) for i in range(22)]+[goal(OFFICIAL)],
            [near(0x4123c8+i*256) for i in range(22)])
    def advance(held,n,entry=0):
        nonlocal calls,updates
        before=demo.snapshot()['tick'];demo.library.powergoal_demo_advance(held,n);state=demo.snapshot()
        calls+=1;updates+=state['tick']-before
        require(state['external_entry']==entry,('Unexpected boundary',held,state['tick'],state['notice']))
        expected=(f'Deze actie bereikt oorspronkelijke routine 0x{entry:x}, die nog niet is aangesloten. Gebruik Opnieuw beginnen.' if entry else '')
        require(state['notice']==expected,('Missing image or wrong notice',held,state['tick'],state['notice']))
        return state
    def note(name,state):
        recorded=json.loads((fixture/(name+'-snapshot.json')).read_text())
        require(demo.ram()==(fixture/(name+'-workram.bin')).read_bytes(),('Checkpoint fullRAM',name))
        require(stable(state)==stable(recorded),('Checkpoint publicJSON',name))
        require([describe_near(near(0x4123c8+i*256)) for i in range(22)]==recorded['native_fixture_near_context'],('Checkpoint near adapters',name))
        require([describe_context(goal(0x4123c8+i*256)) for i in range(22)]==recorded['native_fixture_goal_context'],('Checkpoint goal adapters',name))
    initial=persistent();advance(0,40);initial40=persistent();demo.reset('team')
    before=(demo.ram(),demo.video());require(goal(0)==[0]*20 and near(0)==[0]*16,'Invalid API query clears exact output')
    require(before==(demo.ram(),demo.video()),'Read-only adapters mutated game memory')
    prefixes=[];boundaries=[];checkpoints={};terminal={};single_sounds={};actions={}
    for held in (0,8):
        prefix='neutral' if not held else 'held8';demo.reset('team');state=advance(held,PREFIX[held])
        old=ROOT/f'captures/native-m17-boundaries/{prefix}-before-next-attempt'
        require(demo.ram()==old.with_name(old.name+'-workram.bin').read_bytes(),('Exact M17 fullRAM prefix',held))
        legacy=json.loads(old.with_name(old.name+'-snapshot.json').read_text())
        require(stable(state)==stable(legacy),('Exact M17 publicJSON prefix',held))
        require([describe_context(goal(0x4123c8+i*256)) for i in range(22)]==legacy['native_fixture_goal_context'],('Exact M17 old context identity',held))
        prefixes.append({'held':held,'tick':PREFIX[held],'full_RAM_bytes_equal':131072,
            'legacy_public_JSON_equal':True,'goal_adapters_equal':True,'workram_sha256':digest(demo.ram())})
        t=json.loads((fixture/('neutral-near-trace.json' if not held else 'held8-scorer-trace.json')).read_text())
        require(t['kind']=='compact_native_M18_action_intervals' and not t['original_MAME_evidence'] and
            t['held']==held and t['actor']==hex(ACTOR) and t['columns']==TRACE_COLUMNS,'Trace schema/scope')
        require([r[0] for r in t['rows']]==list(range(PREFIX[held]+1,TRACE_END[held]+1)),'Complete ordered trace interval list')
        require(all(len(r)==len(TRACE_COLUMNS) for r in t['rows']),'Trace row widths')
        rows={r[0]:r for r in t['rows']};marks=dict(TARGETS[held]);end,entry,component,external_actor=TERMINALS[held]
        checkpoints[held]={};single_sounds[held]={};main=[];fallback=[];sounds=[]
        for tick in range(PREFIX[held]+1,end+1):
            state=advance(held,1);a=next(v for v in state['roster'] if v['address']==ACTOR);g=goal(ACTOR);n=near(ACTOR)
            require(state['tick']==tick,('Supported interval did not complete',tick))
            single_sounds[held][tick]=state['sound_events']
            if tick in rows:require(trace_row(demo,state)==rows[tick],('Exact compact interval repeat',held,tick))
            if tick in marks:note(marks[tick],state);checkpoints[held][tick]=persistent()
            if held==0:
                index=tick-PREFIX[held]-1;expected_pose=[0,0,0,1,1,1,1,2][index]
                require(n[1:4]==[1,0x16142,0x17858] and n[6]==3 and n[8]==0xffff,'Near real resume/D6/unknownD7.high')
                require(n[9:11]==[0x3035e,0x31644] and g[1]==0,'Near caller was confused with inactive old scorer')
                require(a['graphic_id']==0x1271+expected_pose and a['render_word']==3,'Near original pose/actor word')
                require(a['height']==1 and a['render']['height']==0 and a['overlay_id']==-1 and a['shadow']['graphic_id']==-1,'Near ground anchor without invented shadow')
                require(state['match_state']==0 and not state['sound_events'],'Foul occurred before original post-yield contact')
            elif 11352<=tick<=11598:
                is_main=tick<=11519;expected_entry=0xfe94 if is_main else 0xfd10
                require(g[1]==1 and g[2]==expected_entry and g[8]==0xfe08 and g[15]==1,'FE08 actual yield continuation')
                base=0xfd4e if is_main else 0xfc56
                require(a['graphic_id']==(u16(program,base)+u16(program,g[3])+(g[5]&65535))&65535,'FE08 original table/pose/body')
                require(a['render_word']==g[5]>>16 and a['render']['height']==0 and a['overlay_id']==-1 and a['shadow']['graphic_id']==-1,'FE08 word/ground anchor/layers')
                require(g[19]==1 and g[18]==(g[6]&65535) and 0xfdba<g[6]<=0xfdd6,'FE08 full known program cursor')
                (main if is_main else fallback).append(a['graphic_id'])
                if state['sound_events']:sounds.append({'tick':tick,'commands':state['sound_events']})
            if held==8 and tick==11108:
                require(g[2]==0x10b94 and g[3]==0xfe08 and g[9]==1,'FE08 approach retains exact selected action pointer')
            if held==8 and tick==11599:
                require(g[2]==0x10698 and a['phase_id']==12,'FE08 stack-drop/shared tail gained an extra wait')
            if held==8 and tick==11782:
                require(g[2]==0x14ba8 and g[14]==1 and g[1]==0 and a['phase_id']==0,'Scorer true reset/AI in same interval')
            if held==8 and tick==11967:
                require(not state['goal']['active'] and not state['team']['kickoff_active'] and state['team']['kickoffs_completed']==3,'Following kickoff completion')
        if held==8:
            require(len(main)==168 and len(fallback)==79,'Native FE08 draw counts differ from independently captured original FDBA program')
            expected86=[11362,11374,11386,11411,11423,11435,11460,11472,11484,11509]
            require([v['tick'] for v in sounds if 0x86 in v['commands']]==expected86,'FE9C sound86 timing')
            require([v['tick'] for v in sounds if 0x89 in v['commands']]==[11539],'FD40 sound89 timing')
            actions['0xfe08']={'actor':hex(ACTOR),'approach_first':11108,'braking_first':11321,
                'program':'0xfdba','main_first':11352,'main_last':11519,'main_draws':len(main),
                'fallback_first':11520,'fallback_last':11598,'fallback_draws':len(fallback),
                'sounds':sounds,'formation_first':11599,'true_return':11782,'next_kickoff_complete':11967}
        before=demo.ram();state=advance(held,1,entry);name=prefix+'-at-boundary';note(name,state)
        require((state['tick'],state['external_entry'],state['external_component'],state['team']['external_actor'])==TERMINALS[held],'Terminal identity')
        require(t['terminal_attempt']['requested_update']==end+1 and t['terminal_attempt']['completed_update']==end and
            trace_row(demo,state)==t['terminal_attempt']['row'],'Terminal attempt is distinct from a complete update')
        ram=demo.ram();require(ram!=before,'Unsupported attempt wrongly rolled back earlier task slots')
        if held==0:
            n=near(ACTOR)
            require(state['match_state']==3 and state['restart']['match_entry']==0xcdf0,'Accepted foul must dispatch real state3 handler')
            require(u32(ram,0x10144)==ACTOR and u32(ram,0x10148)==0x412cc8,'Actual fouler/victim pointers')
            require(u32(ram,ACTOR-0x400000+0xa6)==0x412cc8 and ram[ACTOR-0x400000+0x96]==255,'Actual action contact record')
            require(n[1]==1 and n[3]==0x17858 and n[7]&65535==9,'Partial contact interval must leave active near coroutine')
            require(state['sound_events']==[0x6c] and goal(0x412cc8)[17]==0,'Contact sound and deferred consumed callback')
            actions['0x16142']={'actor':hex(ACTOR),'first_action':6828,'supported_draws':8,
                'first_phase2_draw':6835,'contact_attempt':6836,'completed_update':6835,
                'contact_target':'0x412cc8','sound':'0x6c','match_state':3,'match_dispatch':'0xcdf0',
                'native_action_completed':False,'inner_return':'0x3035e','outer_return':'0x31644',
                'D7_known_mask':'0x0000ffff','original_full_action_oracles_are_separate':True}
        terminal[held]=persistent();advance(held,8,entry);require(persistent()==terminal[held],'Unknown boundary did not freeze persistent state')
        boundaries.append({'held':held,'last_complete_update':end,'attempted_update':end+1,
            'external_entry':hex(entry),'external_component':component,'actor':hex(external_actor),
            'score':state['score'],'shots':state['shots'],'contacts':state['contacts'],
            'selection_changes':state['team']['selection_changes'],'kickoffs_completed':state['team']['kickoffs_completed'],
            'attempt_changed_RAM_bytes':sum(x!=y for x,y in zip(before,ram)),'freeze8_updates':True})
    batches=[]
    for held in (0,8):
        demo.reset('team');advance(held,PREFIX[held]);tick=PREFIX[held];end,entry,*_=TERMINALS[held];count=0
        while tick<end:
            target=min(t for t in checkpoints[held] if t>tick);n=min(8,target-tick);start=tick
            state=advance(held,n);tick=state['tick'];count+=1
            require(state['sound_events']==[s for t in range(start+1,tick+1) for s in single_sounds[held][t]],'Batch ordered sounds')
            if tick in checkpoints[held]:require(persistent()==checkpoints[held][tick],('Batch persistent state',held,tick))
        advance(held,8,entry);require(persistent()==terminal[held],('Batch boundary differs',held))
        batches.append({'held':held,'batches':count,'named_states':len(checkpoints[held]),
            'fullRAM_video_JSON_goal_near_adapters_equal':True,'ordered_sounds_equal':True})
    resets=[]
    for name,held,tick in [('near_phase2',0,6835),('FE08_main',8,11450),('FE08_fallback',8,11520)]:
        demo.reset('team');advance(held,tick)
        require((near(ACTOR)[1]==1) if not held else (goal(ACTOR)[2]==(0xfe94 if tick==11450 else 0xfd10)),'Reset test source is not active')
        demo.reset('team');require(persistent()==initial,('Active reset leaked state',name))
        advance(0,40);require(persistent()==initial40,('Fresh40 updates after reset',name))
        resets.append({'source':name,'held':held,'tick':tick,'fresh_team_and_first40_updates_equal':True})
    verify_source_snapshot(ROOT,sources)
    require(input_hashes=={p:sha(ROOT/p) for p in inputs},'Host input changed during validation')
    report={'passed':True,'validation_kind':'targeted_M18_public_native_host_integration','original_instruction_cases_added':0,
        'source_hashes':sources,'input_sha256':input_hashes,'capture_manifest':{'path':str((fixture/'run.json').relative_to(ROOT)),
            'sha256':sha(fixture/'run.json')},'checks':checks,'advance_calls':calls,'advanced_ticks':updates,
        'historical_M17':{'inventory':inputs[1],'hashes_checked':historical_checks,'prefixes':prefixes,'historical_sources_rerun':False},
        'actions':actions,'compact_native_intervals_verified':sum(TRACE_END[h]-PREFIX[h] for h in (0,8)),
        'terminal_freeze':boundaries,'batch1_vs_8':batches,'targeted_resets':resets,
        'read_only_ABIs':{'goal_words':20,'near_words':16,'goal_canary_queries':goal_queries,
            'near_canary_queries':near_queries,'invalid_queries_zero_output':True},
        'scope':['Public inputs/read-only API only; no RAM/private coroutine injection.',
            'Exact M17 fullRAM, publicJSON and goal-adapter prefixes; immutable source/evidence identity.',
            '16142 actual caller/8 draws/contact/foul and explicit incomplete native action atCDF0.',
            'FE08 actual A3/A4/program cursor,168+79 draws, ordered sounds, same-update shared tail/AI and next kickoff.',
            '683 compact intervals plus two incomplete terminal attempts; batches1/8 and three active resets.'],
        'not_run':['toolinstaller','cleanenvironment','fulloldcrossmodematrix','originalMAMEschedulerreplay'],
        'limits':['Native integration is separate from original-instruction and natural-MAME routine comparisons.',
            'Neutral16142 remains active when its accepted foul reaches the next unknownCDF0 controller.',
            'Full-field fixedLOD2/4730 scale-word and clippedD4/cache50 are explicit presentation abstractions.',
            'D7.high is unknown in the near native adapter; inactive goal state is not current CPU context.',
            'The separate human14db8→16142 route needs its14c4c middle-of-player continuation and remains unconnected.']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ('passed','checks','advance_calls','advanced_ticks','compact_native_intervals_verified','original_instruction_cases_added')},indent=2))

if __name__=='__main__':main()
