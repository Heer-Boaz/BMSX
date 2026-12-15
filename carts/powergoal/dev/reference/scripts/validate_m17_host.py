#!/usr/bin/env python3
"""Targeted M17 native integration for10296/10118 and their actual callers.

No RAM/private-state injection, original-instruction counts or clean rebuild.
Checks old exact prefixes, ROM-timed poses, layers, sounds, shared tails,
new boundaries, batch equivalence and resets during the new actions.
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
from capture_native_m17_boundaries import ACTOR,OFFICIAL,PREFIX,ARRIVAL,TERMINALS,TARGETS,TRACE_COLUMNS,trace_row

ROOT=Path(__file__).resolve().parents[1]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def digest(data):return hashlib.sha256(data).hexdigest()
def readword(data,at):return int.from_bytes(data[at:at+2],'big')
def stable_json(state):return {k:v for k,v in state.items() if not k.startswith('native_') and k!='sound_events'}

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/native-m17-boundaries')
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/m17-host/validation.json')
    args=ap.parse_args();fixture=args.capture.resolve()
    sources=source_snapshot(ROOT,list(ROOT.glob('logic/*.c')),Path(__file__),additional=[
        ROOT/'Makefile',ROOT/'preview/native_demo.c',*ROOT.glob('preview/*.inc'),
        ROOT/'scripts/play_pilot.py',ROOT/'scripts/capture_native_m16_boundaries.py',ROOT/'scripts/capture_native_m17_boundaries.py'])
    inputs=['build/pwrgoal/regions/maincpu.bin','reference/native-m16-boundaries/source-inventory.json',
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
    require(receipt['complete'] and receipt['kind']=='native_M17_public_API_boundary_fixtures','Wrong capture provenance')
    require(not receipt['original_MAME_evidence'] and receipt['original_instruction_cases_added']==0,'Native/original evidence mixed')
    for path,value in receipt['source_sha256'].items():require(sha(ROOT/path)==value,('Capture source changed',path))
    for path,value in receipt['sha256'].items():require(sha(fixture/path)==value,('Capture payload changed',path))
    historical=json.loads((ROOT/inputs[1]).read_text());historical_checks={}
    for section in ('sources','evidence','existing_checkpoint_inputs'):
        for item in historical[section]:
            path=item.get('archived_path',item.get('path'))
            require(sha(ROOT/path)==item['sha256'],('Historical M16 byte identity',path))
        historical_checks[section]=len(historical[section])
    demo=NativeDemo('team');bind_context(demo.library)
    advance_calls=0;advanced_ticks=0;context_calls=0
    def context(actor):
        nonlocal context_calls
        context_calls+=1;return context_words(demo.library,actor)
    def persistent():
        state=demo.snapshot();goal=(C.c_int32*208)();layers=(C.c_int32*8)()
        demo.library.powergoal_demo_goal_snapshot(goal);demo.library.powergoal_demo_official_layers_snapshot(layers)
        return (stable_json(state),digest(demo.ram()),digest(demo.video()),list(goal),list(layers),
                [context(0x4123c8+i*256) for i in range(22)]+[context(OFFICIAL)])
    def advance(held,n,external=0):
        nonlocal advance_calls,advanced_ticks
        before=demo.snapshot()['tick'];demo.library.powergoal_demo_advance(held,n);state=demo.snapshot()
        advance_calls+=1;advanced_ticks+=state['tick']-before
        require(state['external_entry']==external,('Unexpected boundary',held,state['tick'],state['notice']))
        wanted=(f'Deze actie bereikt oorspronkelijke routine 0x{external:x}, die nog niet is aangesloten. Gebruik Opnieuw beginnen.' if external else '')
        require(state['notice']==wanted,('Missing image or wrong boundary notice',held,state['tick'],state['notice']))
        return state
    def actor(state):return next(x for x in state['roster'] if x['address']==ACTOR)
    def note(name,state):
        require(demo.ram()==(fixture/(name+'-workram.bin')).read_bytes(),('Named fullRAM checkpoint',name))
        require(stable_json(state)==stable_json(json.loads((fixture/(name+'-snapshot.json')).read_text())),('Named public snapshot',name))
    initial=persistent();advance(0,40);initial40=persistent();demo.reset('team')
    before=demo.ram();require(context(0)==[0]*20,'Invalid context query must clear exactly20words')
    require(demo.ram()==before,'Read-only context query alteredRAM')
    checkpoints={};prefixes=[];actions={};boundaries=[];batch_checks=[];reset_checks=[];terminal_states={};single_sounds={}
    for held in (0,8):
        demo.reset('team');state=advance(held,PREFIX[held]);prefix='neutral' if held==0 else 'held8'
        old=ROOT/f'captures/native-m16-boundaries/{prefix}-before-next-attempt'
        require(demo.ram()==old.with_name(old.name+'-workram.bin').read_bytes(),('Exact M16 prefix RAM',held))
        require(stable_json(state)==stable_json(json.loads(old.with_name(old.name+'-snapshot.json').read_text())),('Exact M16 legacy public JSON',held))
        prefixes.append({'held':held,'tick':PREFIX[held],'full_RAM_bytes_equal':131072,'legacy_public_JSON_equal':True,
                         'workram_sha256':digest(demo.ram()),'native_context_A3_adapter_not_used_as_legacy_CPU_state':True})
        traces=json.loads((fixture/(prefix+'-scorer-trace.json')).read_text())
        require(traces['kind']=='compact_native_scorer_intervals' and not traces['original_MAME_evidence']
            and traces['held']==held and traces['actor']==hex(ACTOR) and traces['columns']==TRACE_COLUMNS,
            ('Wrong compact trace schema/scope',held))
        require([r[0] for r in traces['rows']]==list(range(PREFIX[held]+1,ARRIVAL[held]+1)),
            ('Missing, duplicate or out-of-order compact trace interval',held))
        require(all(len(r)==len(TRACE_COLUMNS) for r in traces['rows']),('Wrong compact trace row width',held))
        rows={r[0]:r for r in traces['rows']};marks=dict(TARGETS[held]);end,external,component,*_=TERMINALS[held]
        checkpoints[held]={};single_sounds[held]={};poses=[];peaks=[];tail_ticks=[];phase_words=[];noted_sounds=[]
        for tick in range(PREFIX[held]+1,end+1):
            state=advance(held,1);a=actor(state);ctx=context(ACTOR)
            require(state['tick']==tick,('Incomplete supported native update',held,tick))
            single_sounds[held][tick]=state['sound_events']
            if tick in rows:require(trace_row(demo,state)==rows[tick],('Compact exact interval differs',held,tick))
            if tick in marks:
                note(marks[tick],state);checkpoints[held][tick]=persistent()
            if tick==PREFIX[held]+1:
                require(ctx[2]==0x10b94 and ctx[3]==(0x10296 if held==0 else 0x10118),('Original ADDA action pointer not transported through approach',held))
                require(ctx[9]==(2 if held==0 else 1) and ctx[19]==1,('Approach nesting/liveD6',held))
            if held==0 and 5607<=tick<=5891:
                require(ctx[2]==0x102ba and ctx[8]==0x10296 and ctx[9]==0 and ctx[15]==1,('10296 actual coroutine state',tick))
                require(0x1277<=a['overlay_id']<=0x1280 and a['overlay_word']==0x8003 and a['graphic_id']>=0,('10296 separate overlay/body',tick))
                require(a['shadow']['graphic_id']==-1 and a['render']['height']==0 and a['overlay_render']==a['render'],('10296 ground anchors',tick))
                require(ctx[18]==(ctx[6]&65535) and ctx[19]==1,('10296 liveD6 publication',tick))
                ram=demo.ram();require(readword(ram,ACTOR-0x400000+0x88)==24,'10296 speed24')
                poses.append(a['overlay_id']-0x1277);phase_words.append(readword(ram,0x1077a))
            if held==0 and 5892<=tick<=5931:
                require(ctx[2]==0xf5ec and a['overlay_id']==-1 and a['shadow']['graphic_id']==-1,('10296 shared40drawtail',tick))
                ram=demo.ram();require(readword(ram,ACTOR-0x400000+0x88)==32 and readword(ram,ACTOR-0x400000+0x5c)==0x80,'10296 facing restored/speed32')
                tail_ticks.append(tick)
            if held==8 and 8942<=tick<=9103:
                require(ctx[2]==0x1017a and ctx[8]==0x10118 and ctx[9]==0 and ctx[15]==1,('10118 actual coroutine state',tick))
                require(0x1002<=a['graphic_id']<=0x100b and a['render_word']==0x8003 and a['overlay_id']==-1,'10118 original body image/word')
                require(a['shadow']['graphic_id']==0x3d5 and a['shadow']['render']=={'x':a['render']['x'],'y':a['render']['y'],'height':0},('10118 independent ground shadow',tick))
                require(ctx[19]==1 and ctx[18]==(4 if 9042<=tick<=9073 else 0),'10118 initializedD6 phase-step transport')
                poses.append(a['graphic_id']-0x1002);peaks.append((a['render']['height'],tick))
                if tick in (9058,9074):
                    sound=0x89 if tick==9058 else 0x74
                    require(state['sound_events'].count(sound)==1,('10118 tagged callback same-interval sound',tick))
                    noted_sounds.append({'tick':tick,'sound':hex(sound),'pose':a['graphic_id']-0x1002})
                if tick==9074:require(a['height']==0 and a['render']['height']==0,'10118 original landing clear')
            if tick==(5932 if held==0 else 9104):
                require(ctx[2]==0x10698 and a['overlay_id']==-1 and a['shadow']['graphic_id']==-1,'Actual sharedformation continuation without extra yield')
            if tick==ARRIVAL[held]:
                require(ctx[2]==0x14ba8 and ctx[14]==1 and ctx[1]==0 and a['phase_id']==0,'True scorer return resumes AI in same update')
            if tick==(6279 if held==0 else 9469):
                require(not state['goal']['active'] and not state['team']['kickoff_active'] and state['team']['kickoffs_completed']==(3 if held==0 else 2),'Following kickoff did not complete')
        if held==0:
            table=[]
            for pc in range(0x10262,0x1028a,4):table.append((readword(program,pc),readword(program,pc+2)))
            expected=[pose for repeat in range(3) for index,(duration,pose) in enumerate(table) for _ in range(duration-(index==0))]
            require(poses==expected,'10296 three exact ROM-timed WORD cycles')
            require(phase_words==[((i+1)*0x2aa)&65535 for i in range(285)],'10296 high-byte phaseword wrapping')
            require(len(tail_ticks)==40,'10296 sharedtail has precisely40draws')
            actions['0x10296']={'approach_first':5527,'alignment_first':5604,'animation_first':5607,'animation_last':5891,
                'draw_intervals':len(poses),'repeat_cycles':3,'ROM_duration_pose_words':table,'shared_walk_first':5892,
                'shared_walk_last':5931,'shared_walk_intervals':len(tail_ticks),'formation_first':5932,'true_return':6055,'next_kickoff_complete':6279}
        else:
            expected=[];callbacks=[]
            for pc in range(0x100b4,0x10118,4):
                value=int.from_bytes(program[pc:pc+4],'big')
                if value==0:break
                if value&0x80000000:callbacks.append(hex(value&0x7fffffff))
                else:expected.extend([value&65535]*(value>>16))
            require(poses==expected,'10118 exact LONG-table pose timing, callbacks add no yields')
            require(max(peaks)==(255,9057),'10118 original height peak255 at9057')
            actions['0x10118']={'approach_first':8742,'animation_first':8942,'animation_last':9103,
                'draw_intervals':len(poses),'tagged_ROM_callbacks':callbacks,'height_peak':255,'height_peak_tick':9057,
                'sounds':noted_sounds,'formation_first':9104,'true_return':9285,'next_kickoff_complete':9469,
                'phase_zero_height_diff_is_oracle_edge_case_not_observed_in_this_natural_native_route':True}
        before=demo.ram();state=advance(held,1,external);name=prefix+'-at-boundary';note(name,state)
        require((state['tick'],state['external_entry'],state['external_component'],state['team']['external_actor'],state['score'],state['shots'],state['contacts'],state['team']['selection_changes'],state['team']['kickoffs_completed'])==TERMINALS[held],'Next boundary summary')
        require(demo.ram()!=before,'First unsupported attempt incorrectly rolled back all earlier slots')
        ctx=context(ACTOR)
        if held==8:require(ctx[1]==1 and ctx[2]==0xfe08 and ctx[3]==0xfe08 and ctx[8]==0xfe08 and ctx[19]==0,'Next scorer context/unknownD6 not preserved')
        else:require(ctx[1]==0,'Inactive old goal state mislabeled current16142 context')
        terminal_states[held]=persistent();advance(held,8,external)
        require(persistent()==terminal_states[held],'Terminal persistentRAM/video/JSON/contexts changed')
        boundaries.append({'held':held,'last_complete_update':end,'external_entry':hex(external),'external_component':component,
            'actor':hex(ACTOR),'score':state['score'],'shots':state['shots'],'contacts':state['contacts'],
            'selection_changes':state['team']['selection_changes'],'kickoffs_completed':state['team']['kickoffs_completed'],
            'attempt_changed_RAM_bytes':sum(a!=b for a,b in zip(before,demo.ram())),'freeze8_updates':True,
            'goal_context':describe_context(ctx),'goal_context_is_current_action':held==8})

    # Same natural input history, public requests of at most8 updates. Compare
    # complete persistent state at all named points and ordered transient sound
    # lists within each request against concatenated single-update events.
    for held in (0,8):
        demo.reset('team');state=advance(held,PREFIX[held]);end,external,*_=TERMINALS[held]
        targets=sorted(checkpoints[held]);tick=PREFIX[held];batches=0
        while tick<end:
            target=next(t for t in targets if t>tick);n=min(8,target-tick);start=tick
            state=advance(held,n);tick=state['tick'];batches+=1
            require(state['sound_events']==[x for t in range(start+1,tick+1) for x in single_sounds[held][t]],('Ordered batch sound events',held,tick))
            if tick in checkpoints[held]:require(persistent()==checkpoints[held][tick],('Full persistent batch1/8 state',held,tick))
        advance(held,8,external);require(persistent()==terminal_states[held],('Batch terminal differs',held))
        batch_checks.append({'held':held,'batches':batches,'named_persistent_states':len(checkpoints[held]),
            'fullRAM_video_hashes_JSON_goal208_official8_all_contexts_equal':True,'ordered_sounds_equal':True})
    for name,held,tick,entry in [('overlay',0,5702,0x102ba),('sharedwalk',0,5900,0xf5ec),
        ('airborne',8,9057,0x1017a),('landed',8,9080,0x1017a)]:
        demo.reset('team');advance(held,tick);require(context(ACTOR)[2]==entry,('Reset source not active expectedaction',name))
        demo.reset('team');require(persistent()==initial,('State leaked across reset',name))
        advance(0,40);require(persistent()==initial40,('Fresh kickoff changed after reset',name))
        reset_checks.append({'source':name,'held':held,'tick':tick,'fresh_team_and_first40_updates_equal':True})
    verify_source_snapshot(ROOT,sources)
    require(input_hashes=={p:sha(ROOT/p) for p in inputs},'Inputs changed during hostvalidation')
    report={'passed':True,'validation_kind':'targeted_M17_public_native_host_integration','original_instruction_cases_added':0,
        'source_hashes':sources,'input_sha256':input_hashes,'capture_manifest':{'path':str((fixture/'run.json').relative_to(ROOT)),
            'sha256':sha(fixture/'run.json')},'checks':checks,'advance_calls':advance_calls,'advanced_ticks':advanced_ticks,
        'historical_M16':{'inventory':inputs[1],'hashes_checked':historical_checks,'prefixes':prefixes,'historical_sources_rerun':False},
        'actions':actions,'compact_native_intervals_verified':sum(ARRIVAL[h]-PREFIX[h] for h in (0,8)),
        'terminal_freeze':boundaries,'batch1_vs_8':batch_checks,'targeted_resets':reset_checks,
        'goal_context_ABI':{'words':20,'canary_verified_queries':context_calls,'read_only_invalid_query':True},
        'scope':['Public inputs/read-only API only; no RAM or private coroutine injection.',
            'M16 exact fullRAM and shared publicJSON prefix identity, with archived source/evidence identity.',
            'All285WORD-program and162LONG-program poses, callbacksounds and liveD6 known-state.',
            'Separate overlay/body and independent groundshadow; true same-update sharedtails and nextkickoff.',
            'Compact interval exact repeatability, no missingassets, batch1/8 allstate and sounds, four active resets.'],
        'not_run':['toolinstaller','cleanenvironment','fulloldcrossmodematrix','originalMAMEschedulerreplay'],
        'limits':['Native integration is separate from original-instruction routine equivalence.',
            'The fullfield fixedLOD2 preview is not the complete F3renderer.',
            'Inactive native goal context does not imply originalCPU register state for16142.']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ('passed','checks','advance_calls','advanced_ticks','compact_native_intervals_verified','original_instruction_cases_added')},indent=2))

if __name__=='__main__':main()
