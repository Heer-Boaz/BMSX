#!/usr/bin/env python3
"""Targeted M19 integration proof: original M18 prefixes, new native paths,
body-request height, independent task registers/stack, batches and reset.
No original-machine equivalence or complete-game claim is made by this test.
"""
from __future__ import annotations
import argparse,json
from pathlib import Path
from capture_native_m19_boundaries import *
from validation_provenance import source_snapshot,verify_source_snapshot
TERMINALS={0:(6836,0x16cfe,2,0x412cc8),8:(13131,0x14c26,1,0x4125c8)}

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/native-m19-boundaries')
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/m19-host/validation.json')
    args=ap.parse_args();fixture=args.capture.resolve();run=json.loads((fixture/'run.json').read_text())
    sources=source_snapshot(ROOT,list(ROOT.glob('logic/*.c')),Path(__file__),additional=[
        ROOT/'Makefile',ROOT/'preview/native_demo.c',*ROOT.glob('preview/*.inc'),
        *[ROOT/'scripts'/n for n in ('play_pilot.py','capture_native_m16_boundaries.py',
            'capture_native_m18_boundaries.py','capture_native_m19_boundaries.py')]])
    checks=calls=updates=0
    def require(ok,label):
        nonlocal checks
        checks+=1
        if not ok:raise AssertionError(label)
    require(run['complete'] and run['kind']=='native_M19_public_API_boundary_fixtures','Actual complete native M19 capture')
    require(not run['original_MAME_evidence'] and run['original_instruction_cases_added']==0,'Native evidence scope')
    for name,value in run['source_sha256'].items():require(file_sha(ROOT/name)==value,('Capture source changed',name))
    for name,value in run['sha256'].items():require(file_sha(fixture/name)==value,('Capture input changed',name))
    inventory=ROOT/'reference/native-m18-boundaries/source-inventory.json';archive=json.loads(inventory.read_text())
    historical_counts={}
    for section in ('sources','evidence','existing_checkpoint_inputs'):
        for item in archive[section]:
            name=item.get('archived_path',item.get('path'));require(file_sha(ROOT/name)==item['sha256'],('Immutable M18 bytes',name))
        historical_counts[section]=len(archive[section])
    demo=NativeDemo('team');bind_context(demo.library);bind_near(demo.library);bind_foul(demo.library)
    program=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()
    def advance(held,n,entry=0):
        nonlocal calls,updates
        before=demo.snapshot()['tick'];demo.library.powergoal_demo_advance(held,n);state=demo.snapshot()
        calls+=1;updates+=state['tick']-before
        require(state['external_entry']==entry,('Unexpected external entry',held,state['tick'],state['notice']))
        expected=f'Deze actie bereikt oorspronkelijke routine 0x{entry:x}, die nog niet is aangesloten. Gebruik Opnieuw beginnen.' if entry else ''
        require(state['notice']==expected,('Missing sprite or wrong boundary notice',state['tick'],state['notice']))
        return state
    def persistent():
        state=demo.snapshot()
        return (stable_sha(state),sha(demo.ram()),sha(demo.video()),foul_words(demo.library),
            [context_words(demo.library,0x4123c8+i*256) for i in range(22)],
            [near_words(demo.library,0x4123c8+i*256) for i in range(22)])
    def note(name):
        expected=json.loads((fixture/(name+'-snapshot.json')).read_text());state=native_snapshot(demo)
        require(demo.ram()==(fixture/(name+'-workram.bin')).read_bytes(),('Checkpoint complete RAM',name))
        require(stable(state)==stable(expected),('Checkpoint public state',name))
        for key in ('native_fixture_goal_context','native_fixture_near_context','native_fixture_official_context','native_fixture_foul_context'):
            require(state[key]==expected[key],('Checkpoint native adapter',name,key))
    initial=persistent();advance(0,40);initial40=persistent();demo.reset('team')
    before=(demo.ram(),demo.video());foul_words(demo.library)
    require(before==(demo.ram(),demo.video()),'Read-only foul API mutated state')
    demo.reset('practice');require(foul_words(demo.library)==[0]*64,'Foul context outside roster mode clears exactly64 words');demo.reset('team')
    traces={};prefixes=[];boundaries=[];checkpoints_by_input={};keeper_heights=[]
    for held in (0,8):
        stem='neutral' if not held else 'held8';demo.reset('team');advance(held,PREFIX[held])
        old=ROOT/f'captures/native-m18-boundaries/{stem}-before-next-attempt'
        expected=json.loads(old.with_name(old.name+'-snapshot.json').read_text());state=native_snapshot(demo)
        require(demo.ram()==old.with_name(old.name+'-workram.bin').read_bytes(),('Exact M18 fullRAM prefix',held))
        require(stable(state)==stable(expected),('Exact M18 public JSON prefix',held))
        for key in ('native_fixture_goal_context','native_fixture_near_context','native_fixture_official_context'):
            require(state[key]==expected[key],('Exact M18 old adapters',held,key))
        prefixes.append({'held':held,'tick':PREFIX[held],'full_RAM_bytes_equal':131072,
            'legacy_public_JSON_equal':True,'goal_near_official_adapters_equal':True,'ram_sha256':sha(demo.ram())})
        t=json.loads((fixture/(stem+'-trace.json')).read_text());traces[held]=t
        require(t['columns']==TRACE_COLUMNS and not t['original_MAME_evidence'],'Compact trace schema/scope')
        end,entry,component,actor=TERMINALS[held]
        require([r[0] for r in t['rows']]==list(range(PREFIX[held]+1,end+1)),'Complete contiguous new intervals')
        marks={v['completed_updates']:v['name'] for v in run['checkpoints']
            if v['input_held_mask']==held and not int(v['external_entry'],16)}
        checkpoints_by_input[held]=marks
        for recorded in t['rows']:
            state=advance(held,1);tick=state['tick'];row=trace_row(demo,state)
            require(row==recorded,('Exact native RAM/video/public state/contexts/draw/events repeat',held,tick))
            if tick in marks:note(marks[tick])
            if held==0:
                f=row[6];near=row[7]
                require(f[1:9]==[1,0xd3fe,1,1,10,0,0,0],'CDF0 true974 wait and ten-byte caller stack')
                require(f[9]==3 and f[24]==0xffff and f[31]==0,'557c defines D0.low; match-task D7 remains unknown')
                require(f[17]==ATTACKER and f[19]==ATTACKER and f[20]==0xffffffff and f[22]==0x410000,'CDF0 real A0/A2/A3/A5')
                require(bytes.fromhex(describe_foul(f)['stack_hex'])[:10]==bytes.fromhex('0000d3fe00010000ce32'),'CDF0 exact resume/duration/caller return bytes')
                require(near[1]==1 and near[7]&65535==9 and near[8]==65535,'Attacker remains active with its own separate D7')
                require(state['sound_events']==[0x6c,3,0x87] and state['match_state']==3,'Actual ordered contact and CDF0 sound requests')
            if held==8 and 12571<=tick<=12595:
                k=next(a for a in state['roster'] if a['address']==KEEPER);counter=tick-12571
                height=u16(program,0x227e6+counter*2)
                require(k['render']['height']==height,('Original ready height WORD at draw-time',tick,counter))
                require(k['shadow']['graphic_id']==0x3d5 and k['shadow']['render']['height']==0,'Independent ground shadow')
                require(k['shadow']['render']['x']==6806 and k['shadow']['render']['y']==4627,'Original ground-shadow world anchor')
                keeper_heights.append(height)
                if tick==12571:require(state['sound_events']==[0x6e] and k['height']==69,'First ready-body height and claim sound')
                if tick==12595:
                    require(height==14 and k['height']==0 and state['sound_events']==[0x74],'Counter24 adjacent header; render14 versus post-update0')
                    require(k['render']['x']==6806 and k['render']['y']==4627 and (k['x'],k['y'])==(6809,4625),'Last draw precedes later catch movement')
            if held==8 and tick==12596:
                k=next(a for a in state['roster'] if a['address']==KEEPER)
                require(k['render']['height']==0,'Following catch body uses current zero height')
        state=advance(held,1,entry);note(stem+'-at-boundary')
        require((state['tick'],state['external_entry'],state['external_component'],state['team']['external_actor'])==TERMINALS[held],'Actual new terminal identity')
        require(trace_row(demo,state)==t['terminal_attempt']['row'],'Incomplete terminal attempt retained exactly')
        frozen=persistent();advance(held,8,entry);require(persistent()==frozen,'Terminal freezes RAM/video/contexts and persistent state')
        boundaries.append({'held':held,'completed_updates':end,'attempted_update':end+1,'entry':hex(entry),'component':component,'actor':hex(actor)})
    require(len(keeper_heights)==25 and max(keeper_heights)==432,'Twenty-four heights plus actual adjacent header read')
    batches=[]
    for held in (0,8):
        demo.reset('team');advance(held,PREFIX[held]);rows=traces[held]['rows'];pos=0
        while pos<len(rows):
            chunk=rows[pos:pos+8];state=advance(held,len(chunk));row=trace_row(demo,state);expected=chunk[-1]
            for i in (0,1,2,3,4,6,7,8,9,10,11,12):require(row[i]==expected[i],('Batch1/8 persistent field',held,row[0],TRACE_COLUMNS[i]))
            require(row[5]==[s for item in chunk for s in item[5]],('Batch ordered transient sounds',held,row[0]))
            pos+=len(chunk)
        batches.append({'held':held,'intervals':len(rows),'max_batch':8,'persistent_state_and_ordered_sounds_equal':True})
    resets=[]
    for held,target in ((0,6836),(8,12582),(8,12595)):
        demo.reset('team');advance(held,target);demo.reset('team');require(persistent()==initial,('Active reset initial state',held,target))
        advance(0,40);require(persistent()==initial40,('Active reset deterministic continuation',held,target));resets.append({'held':held,'active_update':target})
    verify_source_snapshot(ROOT,sources)
    report={'passed':True,'validation_kind':'targeted_M19_public_native_host_integration','original_instruction_cases_added':0,
        'checks':checks,'advance_calls':calls,'advanced_ticks':updates,'compact_native_intervals_verified':sum(len(t['rows']) for t in traces.values()),
        'M18_prefixes':prefixes,'terminal_boundaries':boundaries,'batch1_vs_8':batches,'targeted_resets':resets,
        'keeper_height_words_at_draw':keeper_heights,'immutable_M18_archive_verified':historical_counts,
        'scope':['Public native API only; no RAM/private coroutine injection.','Exact historical M18 fullRAM/publicJSON/old adapter prefixes.',
            'CDF0 first real wait, separate task registers and exact relative stack; attacker remains active.',
            'Twenty-five ready-jump draws through actual capture/catch transition, including adjacent header14 and post-RAM0.',
            'Original cached projected body inputs remain separate from full-field world-coordinate metadata.',
            'Complete compact interval repetition, batch1/8, reset and read-only bounded APIs.'],
        'limits':['Neutral native progression stops on victim16cfe before the CDF0 wait can finish.',
            'No original scheduler/full-match equivalence claim; original routine suites have separate reports.',
            'Full-field fixedLOD2/4730 display remains a presentation abstraction.'],
        'not_run':['toolinstaller','cleanenvironment','fulloldcrossmodematrix'],
        'source_sha256':sources,'input_sha256':{'build/pwrgoal/regions/maincpu.bin':file_sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
            inventory.relative_to(ROOT).as_posix():file_sha(inventory),(fixture/'run.json').relative_to(ROOT).as_posix():file_sha(fixture/'run.json')}}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ('passed','checks','advance_calls','advanced_ticks','compact_native_intervals_verified','terminal_boundaries')},indent=2))
if __name__=='__main__':main()
