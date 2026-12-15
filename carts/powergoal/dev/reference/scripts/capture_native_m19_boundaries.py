#!/usr/bin/env python3
"""Bounded M19 native foul/ready-jump capture from ordinary public inputs.

Complete RAM only for named checkpoints. Per-interval hashes and compact
fields are native evidence, not original-machine register/scheduler proof.
"""
from __future__ import annotations
import argparse,ctypes as C,hashlib,json
from pathlib import Path
from play_pilot import NativeDemo
from capture_native_m16_boundaries import bind_context,context_words,describe_context
from capture_native_m18_boundaries import bind_near,near_words,describe_near
ROOT=Path(__file__).resolve().parents[1]
PREFIX={0:6835,8:12570}
ATTACKER=0x412ec8
KEEPER=0x412dc8
OFFICIAL=0x413ac8
CONTEXT_SCOPE=('Read-only native task/actor adapters; not original CPU registers or scheduler stacks. '
    'Foul keeps its own D/A known-bit masks and top-first relative stack bytes, never a fabricated A7. '
    'Near D7.high remains unknown. Inactive goal data is historical. Keeper draw-state metadata describes '
    'world coordinates at the real body request; original228e2 still consumes cached projection fields.')
TRACE_COLUMNS=['tick','ram_sha256','video_sha256','persistent_snapshot_sha256','match_state','sounds',
    'foul64','near16','keeper_actor_hex','keeper_context_hex','attacker_draw','keeper_draw','official']
def sha(data):return hashlib.sha256(data).hexdigest()
def file_sha(path):return sha(path.read_bytes())
def u16(data,p):return int.from_bytes(data[p:p+2],'big')
def bind_foul(library):
    library.powergoal_demo_foul_context.argtypes=[C.POINTER(C.c_uint32)]
    library.powergoal_demo_foul_context.restype=C.c_int

def foul_words(library):
    values=(C.c_uint32*66)();values[0]=0x1234abcd;values[65]=0x7654fedc
    found=library.powergoal_demo_foul_context(C.cast(C.byref(values,4),C.POINTER(C.c_uint32)))
    assert values[0]==0x1234abcd and values[65]==0x7654fedc,'foul API exceeds64 words'
    result=list(values[1:65]);assert found or not any(result),'invalid foul query must clear output'
    return result

def describe_foul(words):
    return {'available':bool(words[0]),'active':bool(words[1]),'entry':words[2],
        'host_wait':words[3],'original_wait':words[4],'stack_used':words[5],
        'selected_count':words[6],'finished':bool(words[7]),'external_call':bool(words[8]),
        'd':words[9:17],'a':words[17:24],'d_known':words[24:32],'a_known':words[32:39],
        'stack_hex':b''.join(v.to_bytes(4,'big') for v in words[39:55]).hex(),
        'native_starts':words[55],'physical_A7_measured':False}

def stable(state):return {k:v for k,v in state.items() if not k.startswith('native_') and k!='sound_events'}
def stable_sha(state):return sha(json.dumps(stable(state),sort_keys=True,separators=(',',':')).encode())
def draw(actor):
    return [actor['graphic_id'],actor['render_word'],actor['render']['x'],actor['render']['y'],actor['render']['height'],
        actor['height'],actor['overlay_id'],actor['overlay_word'],actor['shadow']['graphic_id'],
        actor['shadow']['render']['x'],actor['shadow']['render']['y'],actor['phase_id']]
def trace_row(demo,state):
    ram=demo.ram();actors={a['address']:a for a in state['roster']}
    return [state['tick'],sha(ram),sha(demo.video()),stable_sha(state),state['match_state'],state['sound_events'],
        foul_words(demo.library),near_words(demo.library,ATTACKER),
        ram[KEEPER-0x400000:KEEPER-0x400000+256].hex(),ram[0xa73c:0xa73c+58].hex(),
        draw(actors[ATTACKER]),draw(actors[KEEPER]),state['official']]
def native_snapshot(demo):
    state=demo.snapshot()
    state['native_fixture_goal_context']=[describe_context(context_words(demo.library,0x4123c8+i*256)) for i in range(22)]
    state['native_fixture_official_context']=describe_context(context_words(demo.library,OFFICIAL))
    state['native_fixture_near_context']=[describe_near(near_words(demo.library,0x4123c8+i*256)) for i in range(22)]
    state['native_fixture_foul_context']=describe_foul(foul_words(demo.library))
    state['native_context_scope']=CONTEXT_SCOPE
    return state

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'captures/native-m19-boundaries')
    ap.add_argument('--max-new-updates',type=int,default=5000)
    args=ap.parse_args();out=args.out.resolve()
    assert 1<=args.max_new_updates<=10000,'bounded capture only'
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty capture directory')
    out.mkdir(parents=True,exist_ok=True)
    sources=sorted([*ROOT.glob('logic/*.[ch]'),*ROOT.glob('preview/*.inc'),ROOT/'preview/native_demo.c',ROOT/'Makefile',
        *[ROOT/'scripts'/n for n in ('play_pilot.py','capture_native_m16_boundaries.py','capture_native_m18_boundaries.py')],Path(__file__).resolve()])
    hashes={p.relative_to(ROOT).as_posix():file_sha(p) for p in sources}
    demo=NativeDemo('team');bind_context(demo.library);bind_near(demo.library);bind_foul(demo.library)
    files=[];checkpoints=[];traces=[];prefixes=[];freezes=[];complete=True
    def save(name,held,state,ram,video_sha,requested):
        rp=out/(name+'-workram.bin');sp=out/(name+'-snapshot.json')
        rp.write_bytes(ram);sp.write_text(json.dumps(state,indent=2)+'\n');files.extend((rp,sp))
        checkpoints.append({'name':name,'input_held_mask':held,'requested_completed_update':requested,
            'completed_updates':state['tick'],'external_entry':hex(state['external_entry']),
            'external_component':state['external_component'],'external_actor':hex(state['team']['external_actor']),
            'score':state['score'],'shots':state['shots'],'contacts':state['contacts'],
            'selection_changes':state['team']['selection_changes'],'kickoffs_completed':state['team']['kickoffs_completed'],
            'video_sha256':video_sha})
    for held in (0,8):
        stem='neutral' if not held else 'held8';demo.reset('team');start=PREFIX[held]
        demo.library.powergoal_demo_advance(held,start);state=native_snapshot(demo)
        assert state['tick']==start and not state['notice'],state['notice']
        old=ROOT/f'captures/native-m18-boundaries/{stem}-before-next-attempt'
        prior=json.loads(old.with_name(old.name+'-snapshot.json').read_text())
        assert demo.ram()==old.with_name(old.name+'-workram.bin').read_bytes(),('M18 prefix fullRAM',held)
        assert stable(state)==stable(prior),('M18 prefix publicJSON',held)
        for key in ('native_fixture_goal_context','native_fixture_near_context','native_fixture_official_context'):
            assert state[key]==prior[key],('M18 prefix adapter',held,key)
        prefixes.append({'held':held,'tick':start,'full_RAM_bytes_equal':131072,'public_JSON_equal':True,
            'goal_near_official_adapters_equal':True,'ram_sha256':sha(demo.ram())})
        save(stem+'-before-old-boundary',held,state,demo.ram(),sha(demo.video()),start)
        rows=[];marks=set();terminal=None;previous_key=None
        for number in range(1,args.max_new_updates+1):
            before=native_snapshot(demo);before_ram=demo.ram();before_video=sha(demo.video())
            demo.library.powergoal_demo_advance(held,1);state=demo.snapshot();row=trace_row(demo,state)
            if state['external_entry']:
                assert state['tick']==before['tick'],'failed partial attempt cannot count as complete update'
                save(stem+'-before-next-attempt',held,before,before_ram,before_video,before['tick'])
                save(stem+'-at-boundary',held,native_snapshot(demo),demo.ram(),sha(demo.video()),before['tick']+1)
                terminal={'requested_update':before['tick']+1,'completed_update':state['tick'],'row':row}
                frozen=(demo.ram(),demo.video(),foul_words(demo.library),near_words(demo.library,ATTACKER))
                demo.library.powergoal_demo_advance(held,8)
                assert frozen==(demo.ram(),demo.video(),foul_words(demo.library),near_words(demo.library,ATTACKER))
                freezes.append({'input_held_mask':held,'completed_updates':state['tick'],
                    'external_entry':hex(state['external_entry']),'external_component':state['external_component'],
                    'external_actor':hex(state['team']['external_actor']),'extra_updates_requested':8,
                    'RAM_video_foul_near_contexts_unchanged':True})
                break
            assert not state['notice'],state['notice']
            assert state['tick']==start+number,'one complete native update per call'
            rows.append(row)
            if held==0:
                f=row[6];near=row[7];key=(f[2],near[1],near[3])
            else:
                ka=next(a for a in state['roster'] if a['address']==KEEPER)
                key=(ka['render']['height'],int(row[8][0xde*2:0xde*2+8],16))
            name=None
            if number==1:name=stem+'-first-new-interval'
            elif held==0 and key!=previous_key and len(marks)<7:name=stem+'-transition-'+str(state['tick'])
            elif held==8 and key[0] in (432,14,0) and key[0] not in marks and len(marks)<7:
                name=stem+'-height-'+str(key[0]);marks.add(key[0])
            if name:
                marks.add(name);save(name,held,native_snapshot(demo),demo.ram(),sha(demo.video()),state['tick'])
            previous_key=key
        if terminal is None:
            complete=False;save(stem+'-bounded-end',held,native_snapshot(demo),demo.ram(),sha(demo.video()),state['tick'])
        trace=out/(stem+'-trace.json')
        data=json.dumps({'kind':'compact_native_M19_intervals','original_MAME_evidence':False,'held':held,
            'columns':TRACE_COLUMNS,'rows':rows,'terminal_attempt':terminal},separators=(',',':'))+'\n'
        if len(data.encode())>16000000:raise ValueError('Trace exceeds16MB bound; no bulk export')
        trace.write_text(data);files.append(trace);traces.append({'path':trace.name,'rows':len(rows),'bytes':trace.stat().st_size})
    assert hashes=={p.relative_to(ROOT).as_posix():file_sha(p) for p in sources},'Sources changed during capture'
    report={'kind':'native_M19_public_API_boundary_fixtures','complete':complete,'original_MAME_evidence':False,
        'original_instruction_cases_added':0,'program_sha256':file_sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
        'scope':'Public API ordinary-input continuation of CDF0 and keeper1C7E6; current native behavior only. '
            'Preserved M18 prefixes; incomplete terminal attempts retained separately. No RAM/private-state injection.',
        'context_contract':{'foul_api':'powergoal_demo_foul_context(out[64])','goal_api':'powergoal_demo_goal_context(actor,out[20])',
            'near_api':'powergoal_demo_near_context(actor,out[16])','read_only':True,'canary_verified':True,
            'unknown_register_bits_retained':True,'physical_A7_not_invented':True},
        'reproduce':'python3 scripts/capture_native_m19_boundaries.py --out captures/native-m19-new',
        'source_sha256':hashes,'M18_prefixes':prefixes,'checkpoints':checkpoints,'terminal_freeze':freezes,
        'compact_traces':traces,'sha256':{p.name:file_sha(p) for p in files}}
    (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'complete':complete,'checkpoints':len(checkpoints),'compact_intervals':sum(t['rows'] for t in traces),
        'bytes':sum(p.stat().st_size for p in files),'boundaries':freezes,'out':str(out)},indent=2))
    if not complete:raise SystemExit(2)
if __name__=='__main__':main()
