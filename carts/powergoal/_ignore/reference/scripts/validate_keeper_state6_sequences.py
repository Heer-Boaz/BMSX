#!/usr/bin/env python3
"""Bind state6 original sequence choices and separate actor owners to assets.

This consumes the completed original-instruction/capture proof. It is an
independent ROM-table, image-index and retained-capture check, not additional
MC68020 test cases or a substitute for the original camera/sprite renderer.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import struct
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from powergoal.animations import read_sequence
from powergoal.keeper_animations import selector_pointers

SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def number(value):return int(value,0) if isinstance(value,str) else value
def word(data,offset):return struct.unpack_from('>H',data,offset)[0]

def current(proof):
    assert proof['passed'] and proof['program_sha256']==SHA
    for path,digest in proof['sources_sha256'].items():
        assert sha(ROOT/path)==digest,('stale proof',path)

def validate(args):
    rom=args.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    keeper=json.loads(args.keeper_atlas.read_text());ai=json.loads(args.ai_atlas.read_text())
    core=json.loads(args.core_proof.read_text());images=json.loads(args.image_proof.read_text())
    current(core);current(images)
    assert core['original_ROM_unchanged'] and core['independent_mame']
    assert keeper['program_sha256']==ai['program_sha256']==SHA
    inputs={args.keeper_atlas,args.ai_atlas,args.core_proof,args.image_proof}
    lookup_count=0;atlas_uses=Counter();resolved=set()
    def lookup(graphic,render_word):
        nonlocal lookup_count
        for name,manifest in (('keeper',keeper),('ai',ai)):
            record=manifest['render_variants'].get(str(render_word),{}).get('graphics',{}).get(str(graphic))
            if record is not None:
                assert record['graphic_id']==graphic and record['render_word']==render_word
                lookup_count+=1;atlas_uses[name]+=1;resolved.add((name,graphic,render_word));return record
        raise AssertionError(('missing original state6 sprite',hex(graphic),hex(render_word)))

    # Bounded ROM declarations, preserving duplicate LOD bases and complete
    # initialized timelines.23/49 table ticks are24/50 entry draws, because
    # index-1/count0 draws the first graphic before the first advance.
    contact=keeper['families']['state6_contact'];recovery=keeper['families']['state6_possession_recovery']
    table=read_sequence(rom,0x21f14)
    assert table['cycle_ticks']==23 and [v['sequence_address'] for v in contact['variants']]==[0x21f14]*3
    assert table['entries']==contact['variants'][0]['entries']
    initialized_contact=[table['entries'][0]['graphic_id']]+[e['graphic_id'] for e in table['entries'] for _ in range(e['ticks'])]
    assert len(initialized_contact)==24
    assert rom[0x21392:0x2139c]==bytes.fromhex('302b005eea480640146e')
    assert rom[0x2138a:0x2138e]==bytes.fromhex('27440054')
    selection_count=0;initialized_tables={}
    for selected in recovery['selections']:
        parsed=selector_pointers(rom,0x21098,selected['team_flag'],selected['direction'],selected['lod'])
        assert all(selected[key]==value for key,value in parsed.items())
        variant=recovery['variants'][selected['variant']]
        assert variant['sequence_address']==selected['sequence_address'] and variant['overlay_table']==selected['overlay_table']
        assert variant['cycle_ticks']==49 and len(variant['entries'])==6
        initialized=[variant['entries'][0]['graphic_id']]+[e['graphic_id'] for e in variant['entries'] for _ in range(e['ticks'])]
        assert len(initialized)==50
        initialized_tables[variant['sequence_address']]=initialized
        for item,ball in zip(variant['entries'],variant['overlay_entries']):
            for render_word in keeper['families']['state6_possession_recovery']['render_words']:
                lookup(item['graphic_id'],render_word)
            lookup(ball,0)
        selection_count+=1
    assert selection_count==48 and len(initialized_tables)==6

    # The core receipt compares the original full coroutine, including all
    # render arguments. Here every resulting table/direction/word resolves
    # to an original composed image, independently of the native host.
    scenarios=core['complete_action_scenarios'];synthetic_draws=0;raw_word_requests=Counter()
    for scenario in scenarios:
        assert scenario['opponent_draw_calls']==6
        for row in scenario['timeline']:
            for event in row['events']:
                if event[0]!=5:continue
                if event[2]==0x1234:
                    # The core deliberately seeds the affected actor's full
                    # renderword with an arbitrary bit pattern. Its unchanged
                    # propagation is an instruction test, not a captured
                    # palette. Keep this distinction explicit in this receipt.
                    assert event[1]==0x1472
                    assert str(event[1]) in ai['render_variants']['3']['graphics']
                    raw_word_requests[(event[1],event[2])]+=1
                else:lookup(event[1],event[2]);synthetic_draws+=1
    assert len(scenarios)==2*4*8*2
    assert sum(raw_word_requests.values())==len(scenarios)*6

    captures=[];inventory_count=natural_draws=opponent_draws=0
    for evidence in core['independent_mame']:
        assert evidence['passed'] and evidence['full_render_arguments_and_world_sources_equal'] and evidence['live_A3_equal']
        directory=ROOT/evidence['capture'];run_path=directory/'run.json';run=json.loads(run_path.read_text())
        assert run['complete'] and run['consecutive_original_frames'] and run['program_sha256']==SHA
        assert sha(run_path)==evidence['capture_run_sha256']
        for file,digest in run['sha256'].items():
            assert sha(directory/file)==digest,('capture bytes changed',directory/file);inventory_count+=1
        inputs.update((run_path,directory/'debug.log'))
        actor=number(run['actor']);contact_ids=[];recovery_ids=[];opponents=[];sequence_rows=[]
        count=0;per_return=Counter()
        assert len(run['intervals'])==evidence['intervals']
        for index,row in enumerate(run['intervals']):
            before=(directory/f'before{index:04d}-workram.bin').read_bytes()
            after=(directory/f'after{index:04d}-workram.bin').read_bytes()
            opponent=None;ordered=[]
            for event in row['events']:
                if event['kind']=='OPPONENT':opponent=event;continue
                if event['kind']!='BODY':continue
                ret=event['return'];frame_index=0 if event['index']&0x8000 else event['index']
                source=event['source'];source_offset=source-0x400000
                if ret==0x213a8:
                    assert opponent is not None and source==opponent['a3']==row['after_registers']['A3']
                    assert source!=actor and (event['x'],event['y'],event['z'])==(opponent['x'],opponent['y'],opponent['z'])
                    expected=(0x146e+(opponent['facing']>>5))&65535
                    expected_word=word(before,source_offset+0x20)
                    # This unusual original long write stores sign-extended
                    # world height, not projectionD0. It is a core contract.
                    height=event['z'] if event['z']<32768 else event['z']-65536
                    assert int.from_bytes(after[source_offset+0x54:source_offset+0x58],'big')==height&0xffffffff
                    opponents.append({'interval':index+1,'source_actor':hex(source),'graphic_id':expected,
                                      'render_word':expected_word,'world_XYZ':[event[k] for k in ('x','y','z')]})
                    opponent_draws+=1
                elif ret in (0x22948,0x229e0):
                    assert source==actor
                    expected=word(rom,(event['e6']&0xffffff)+frame_index*4+2)
                    expected_word=word(before,source_offset+0x20)
                    if ret==0x22948:
                        expected=(expected+event['ec'])&65535
                        height=event['z'] if event['z']<32768 else event['z']-65536
                        if height>=10:expected_word=0x32 if before[source_offset]&1 else 0x31
                    if event['e6']==0x21f14:contact_ids.append((expected-event['ec'])&65535)
                    if event['e6'] in initialized_tables:recovery_ids.append((event['e6'],expected))
                    assert ((event['px']+224)&65535)<448 and ((event['py']+112)&65535)<368
                elif ret in (0x22a5a,0x22a84):
                    assert source==actor
                    expected=word(rom,(event['f6']&0xffffff)+frame_index*2)
                    if ret==0x22a5a:expected=(expected+event['ec'])&65535
                    expected_word=0
                else:raise AssertionError(('unknown original return',hex(ret)))
                assert (event['id'],event['word'])==(expected,expected_word),(index,hex(ret),event,expected,expected_word)
                record=lookup(event['id'],event['word']);count+=1;per_return[hex(ret)]+=1
                ordered.append({'source_actor':hex(source),'queue_entry':hex(event['entry']),
                                'return_pc':hex(ret),'graphic_id':event['id'],'render_word':event['word'],
                                'world_XYZ':[event[k] for k in ('x','y','z')],
                                'raw_sprite_arguments':[event[k] for k in ('id','word','px','py','draw','sort')],
                                'native_rgba_sha256':record['native_rgba_sha256']})
            # The plain held ball precedes the recovery body, while the
            # affected actor has a separate source and projection.
            if any(e['return_pc']=='0x229e0' for e in ordered):
                assert [e['return_pc'] for e in ordered]==['0x22a84','0x229e0']
            sequence_rows.append({'interval':index+1,'ordered_sprite_requests':ordered})
        assert contact_ids==initialized_contact
        recovery_pointer=recovery_ids[0][0]
        assert [p for p,_ in recovery_ids]==[recovery_pointer]*50
        assert [graphic for _,graphic in recovery_ids]==initialized_tables[recovery_pointer]
        assert len(opponents)==6
        natural_draws+=count
        captures.append({'capture':evidence['capture'],'intervals':len(run['intervals']),
                         'sprite_requests_resolved':count,'requests_by_return_pc':dict(per_return),
                         'initialized_contact_draws':24,'initialized_recovery_draws':50,
                         'recovery_table':hex(recovery_pointer),'opponent_requests':opponents,'timeline':sequence_rows})
    state10_captures=[];state10_inventory=state10_draws=0
    for slot,opcode in enumerate((0x1e01e,0x1e030,0x1e03a)):
        assert rom[opcode:opcode+2]==bytes.fromhex('257c') and rom[opcode+6:opcode+8]==bytes.fromhex('00e6')
        assert int.from_bytes(rom[opcode+2:opcode+6],'big')==keeper['families']['release_recovery']['variants'][slot]['sequence_address']
    for evidence in core['independent_mame_state10']:
        assert evidence['passed'] and evidence['ordered_render_arguments_and_source_XYZ_equal']
        assert evidence['registered_callback']=='0x1bedc' and evidence['registration_consumed']
        directory=ROOT/evidence['capture'];run_path=directory/'run.json';run=json.loads(run_path.read_text())
        assert run['complete'] and run['program_sha256']==SHA and sha(run_path)==evidence['capture_run_sha256']
        assert len(run['intervals'])==evidence['intervals']
        for file,digest in run['sha256'].items():
            assert sha(directory/file)==digest;state10_inventory+=1
        inputs.update((run_path,directory/'debug.log'))
        count=0;visible=[]
        for index,row in enumerate(run['intervals']):
            for event in row['events']:
                if event['kind']!='BODY':continue
                assert event['return']==0x22948 and event['source']==number(run['actor'])
                assert event['e6'] in (0x21894,0x2189c,0x218a4)
                frame_index=0 if event['index']&0x8000 else event['index']
                assert event['id']==(word(rom,event['e6']+frame_index*4+2)+event['ec'])&65535
                assert ((event['px']+224)&65535)<448 and ((event['py']+112)&65535)<368
                record=lookup(event['id'],event['word']);count+=1
                visible.append({'interval':index+1,'graphic_id':event['id'],'render_word':event['word'],
                                'body_table':hex(event['e6']),'direction_word':event['ec'],
                                'world_XYZ':[event[k] for k in ('x','y','z')],
                                'raw_sprite_arguments':[event[k] for k in ('id','word','px','py','draw','sort')],
                                'native_rgba_sha256':record['native_rgba_sha256']})
        assert count==evidence['events']['BODY'];state10_draws+=count
        state10_captures.append({'capture':evidence['capture'],'intervals':len(run['intervals']),
                                'visible_sprite_requests_resolved':count,'registered_callback':evidence['registered_callback'],
                                'callback_frame':evidence['callback_frame'],'visible_requests':visible})
    state10={'existing_family':'release_recovery','original_selection_sites':['0x1e01e','0x1e030','0x1e03a'],
             'new_graphic_ids_required':False,'natural_intervals':sum(c['intervals'] for c in state10_captures),
             'natural_visible_requests':state10_draws,'capture_inventory_files_verified':state10_inventory,
             'captures':state10_captures,'scope':'The original1e006/1e018 loop uses existing228e2 tables. Only actual visible requests are counted; the long matchstate2 wait is ended by the captured registered1bedc callback, not a guessed animation timeout.'}
    report={'passed':True,'program_sha256':SHA,'selector_mappings_bound':selection_count,
            'initialized_contact_draws':24,'initialized_recovery_draws_per_table':50,
            'complete_original_scenarios_bound':len(scenarios),'synthetic_sprite_requests_resolved':synthetic_draws,
            'synthetic_raw_renderword_requests_not_claimed_as_palette_exports':[
                {'graphic_id':graphic,'render_word':render_word,'requests':count,
                 'scope':'Original raw-word propagation is compared by the core proof. This deliberate0x1234 test pattern is not a captured runtime palette; the graphic geometry exists in the atlas, but no matching RGBA variant is claimed.'}
                for (graphic,render_word),count in sorted(raw_word_requests.items())],
            'natural_intervals':sum(c['intervals'] for c in captures),'natural_sprite_requests_resolved':natural_draws,
            'natural_other_actor_requests':opponent_draws,'capture_inventory_files_verified':inventory_count,
            'state10_existing_family':state10,
            'atlas_lookups':lookup_count,'atlas_lookups_by_module':dict(atlas_uses),
            'distinct_resolved_graphic_renderword_pairs':len(resolved),'captures':captures,
            'input_sha256':{p.relative_to(ROOT).as_posix():sha(p) for p in sorted(inputs)},
            'sources_sha256':{p.relative_to(ROOT).as_posix():sha(p) for p in [Path(__file__).resolve(),ROOT/'powergoal/keeper_animations.py',ROOT/'powergoal/goal_animations.py',ROOT/'logic/recovered_keeper_animation.c',ROOT/'logic/recovered_keeper_animation.h']},
            'scope':'Original ROM literals, complete initialized timing, tested runtime renderwords and every natural source-actor/XYZ/ID/renderword request bind to exported native composite images. The768 deliberately seeded0x1234-word requests are classified separately as raw-word propagation evidence, not exported palette pixels. Six21380 calls belong to liveA3 and retain their own world anchor; they are not keeper-local offsets. Pure table galleries show the keeper layers only. Full camera/sprite priority and host full-field presentation remain separate contracts.'}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    return report

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--keeper-atlas',type=Path,default=ROOT/'build/pwrgoal/keeper-animations/atlases/atlases.json')
    parser.add_argument('--ai-atlas',type=Path,default=ROOT/'build/pwrgoal/ai-animations/atlases/atlases.json')
    parser.add_argument('--core-proof',type=Path,default=ROOT/'build/pwrgoal/keeper-state6/validation.json')
    parser.add_argument('--image-proof',type=Path,default=ROOT/'build/pwrgoal/keeper-animations/original-instruction-validation.json')
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper-animations/state6-sequence-validation.json')
    report=validate(parser.parse_args());print(json.dumps({k:v for k,v in report.items() if k not in ('captures','input_sha256','sources_sha256','state10_existing_family')},indent=2))
    print(json.dumps({k:v for k,v in report['state10_existing_family'].items() if k!='captures'},indent=2))
