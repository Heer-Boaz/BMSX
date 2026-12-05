#!/usr/bin/env python3
"""Bind original goal image tables, actor traces and captured queues to assets.

This is an image/data integration check. It adds no MC68020 cases and does not
replace original clipping, camera movement or result tasks with a gallery.
"""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import struct
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from powergoal.goal_animations import goal_metadata

SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def num(value):return int(value,0) if isinstance(value,str) else value
def signed(value):return value if value<32768 else value-65536
def word(data,offset):return struct.unpack_from('>H',data,offset)[0]
def current(proof):
    assert proof.get('passed',proof.get('status')=='passed')
    assert proof['program_sha256']==SHA
    for source,digest in proof.get('sources_sha256',proof.get('source_sha256',{})).items():
        assert sha(ROOT/source)==digest,('stale source',source)

def poses(program,length):
    result=[];entries=program['entries']
    while len(result)<length:
        start=0 if not result else program['relative_loop_pose_index']
        assert start is not None
        for index,item in enumerate(entries[start:]):
            count=(item['duration_word']&255) if item['duration_word']&0x8000 else item['duration_word']
            result.extend([item['pose_offset']]*(count-int(index==0)))
    return result[:length]

def slide_poses(program):
    assert program['sequence_kind']=='callback_counted_slide'
    entries=program['entries'];initial=program['initial_entry_count'];target=program['relative_loop_pose_index']
    def traversal(items):
        return [item['pose_offset'] for index,item in enumerate(items)
                for _ in range(item['duration_word']-int(index==0))]
    first=traversal(entries[:initial]);repeat=traversal(entries[target:initial])
    final=traversal(entries[program['final_entry_index']:])
    assert (len(first),len(repeat),len(final))==(111,7,7)
    result=first+repeat*program['repeat_traversals']+final
    assert len(result)==program['complete_image_updates']==321
    return result

def validate(args):
    rom=args.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    metadata=goal_metadata(rom)
    atlas_paths={name:ROOT/f'build/pwrgoal/{name}-animations/atlases/atlases.json' for name in ('ai','keeper','match')}
    atlases={name:json.loads(path.read_text()) for name,path in atlas_paths.items()}
    core=json.loads(args.core_proof.read_text());image=json.loads(args.image_proof.read_text());team=json.loads(args.team_proof.read_text())
    for proof in (core,image,team):current(proof)
    assert not core['quick_development_run']
    assert metadata==atlases['ai']['goal_programs']
    index_path=ROOT/'build/pwrgoal/ai-animations/goal-image-index.json'
    assert json.loads(index_path.read_text())['programs']==metadata
    inputs={args.core_proof,args.image_proof,args.team_proof,index_path,*atlas_paths.values()}
    lookups=Counter();unique=set()
    def lookup(graphic,render_word):
        for name,atlas in atlases.items():
            record=atlas['render_variants'].get(str(render_word),{}).get('graphics',{}).get(str(graphic))
            if record is not None:
                assert record['graphic_id']==graphic and record['render_word']==render_word
                lookups[name]+=1;unique.add((graphic,render_word));return name,record
        raise AssertionError(('missing original goal image',hex(graphic),hex(render_word)))

    table_memberships=0;programs={}
    for name,program in metadata['programs'].items():
        for base in program['bases']:
            for entry in program['entries']:
                for direction in range(program['directions']):
                    for offset in program.get('graphic_additive_offsets',[0]):
                        for render_word in program['render_words']:
                            lookup((base+entry['pose_offset']+direction+offset)&65535,render_word);table_memberships+=1
        programs[name]={'entry':hex(program['entry']),'base_table':hex(program['base_table']),
                        'pose_table':hex(program['pose_table']),'original_bases':program['bases'],
                        'first_table_traversal_draws':program['first_traversal_draw_updates'],
                        'relative_repeat_draws':program['repeat_traversal_draw_updates'],
                        'complete_image_updates':program.get('complete_image_updates'),
                        'graphic_additive_offsets':program.get('graphic_additive_offsets',[0])}
    for direct in metadata['direct_graphics']:
        assert word(rom,direct['literal_address'])==direct['graphic_id']==0x11b8
        for render_word in direct['render_words']:lookup(direct['graphic_id'],render_word)

    helpers=Counter();candidate_count=0;layered_count=0;sequence_reports=[];slide_examples=[]
    table_programs={program['base_table']:program for program in metadata['programs'].values()}
    for scenario in core['complete_sequences']:
        rows=scenario['timeline'];assert len(rows)==scenario['intervals']
        overlay_poses=[];body_poses=[];draws=0
        for row in rows:
            rendered=row['renders']
            for g in rendered:
                lookup(g['graphic'],g['render_word']);draws+=1;candidate_count+=1;helpers[hex(g['helper'])]+=1
                assert g['height']==0
                if g['helper'] in (0x10d52,0x10d7c):
                    assert g['table']==(0x10d4c if g['helper']==0x10d52 else 0x10d70)
                    count=3 if g['helper']==0x10d52 else 6
                    bases=struct.unpack_from('>'+str(count)+'H',rom,g['table'])
                    phase=(g['phase']&0xff00)|(g['phase']&0xf8)
                    direction=((g['facing']+16)&255)>>5
                    assert g['graphic'] in {((base+phase+direction)&65535) for base in bases}
                elif g['table'] in table_programs:
                    program=table_programs[g['table']]
                    assert g['pose'] in {e['pose_offset'] for e in program['entries']}
                    assert g['base'] in ({base for base in program['bases']} if program.get('official') else
                                        {(base+g['pose']+offset)&65535 for base in program['bases']
                                         for offset in program.get('graphic_additive_offsets',[0])})
                    direction=(((g['facing']+16)&255)>>5) if program['directions']==8 else 0
                    assert g['graphic']==(g['base']+direction+(g['pose'] if program.get('official') else 0))&65535
                if g['layer']:
                    assert g['contact_offset'] and not g['cache_projection']
                    assert rendered[0]['helper']==0x10d52 and rendered.index(g)==1
                    assert (g['x'],g['y'],g['phase'])==tuple(rendered[0][k] for k in ('x','y','phase'))
                    overlay_poses.append(g['pose']);layered_count+=1
                if num(scenario['entry'])==0x10584:body_poses.append(g['pose'])
        entry=num(scenario['entry']);slide_report={}
        if entry in (0xf7a0,0xf6f2):
            name=f'scorer_{entry:x}';expected=240 if entry==0xf7a0 else 228
            assert len(overlay_poses)==expected and overlay_poses==poses(metadata['programs'][name],expected)
            assert rows[-1]['continuation']=='0x14ba8' and rows[-1]['arrived']==1
        if entry==0x10584:
            assert body_poses==poses(metadata['programs']['other_player_10584_1'],96)
        if entry==0x7a64:
            signal=[g['pose'] for row in rows for g in row['renders'] if g['helper']==0x7bd6]
            assert signal==poses(metadata['programs']['official_7a64'],79)
            assert rows[-1]['continuation']=='0x6fd0'
        if entry==0xff04:
            slide=[(row,g) for row in rows for g in row['renders'] if g['table']==0xfed6]
            recovery=[(row,g) for row in rows for g in row['renders'] if g['table']==0xff96]
            assert [g['pose'] for _,g in slide]==slide_poses(metadata['programs']['scorer_ff04'])
            assert [g['pose'] for _,g in recovery]==poses(metadata['programs']['scorer_ffbc'],15)
            first=slide[0][0]['interval'];last=recovery[-1][0]['interval']
            assert [row['interval'] for row,_ in slide+recovery]==list(range(first,first+336))
            direction=((slide[0][1]['facing']+16)&255)>>5
            offset=6 if direction==2 else 0;actor_word=recovery[0][1]['render_word']
            slide_word=actor_word if direction==2 else actor_word&0x7fff if direction<2 else actor_word|0x8000
            phase=slide[0][1]['phase'];facing=slide[0][1]['facing']
            frames=[]
            for row,g in slide+recovery:
                assert len(row['renders'])==1 and not any(g[k] for k in ('layer','contact_offset','cache_projection'))
                assert g['phase']==phase and g['facing']==facing
                if g['table']==0xfed6:
                    assert g['helper']==0x31a0 and g['graphic']==0x1375+g['pose']+offset
                    assert g['render_word']==slide_word
                else:
                    assert g['helper']==0x10dd6 and g['render_word']==actor_word
                    assert (g['x'],g['y'])==(slide[-1][1]['x'],slide[-1][1]['y'])
                module,image_record=lookup(g['graphic'],g['render_word'])
                frames.append({'original_interval':row['interval'],'graphic_id':g['graphic'],
                               'render_word':g['render_word'],'helper':g['helper'],'table':g['table'],
                               'pose':g['pose'],'world_x':g['x'],'world_y':g['y'],'module':module,
                               'image':{key:image_record[key] for key in ('atlas','rect','anchor','native_rgba_sha256')}})
            assert rows[last]['continuation']=='0x10698'
            assert [event[1] for event in rows[last]['events'] if event[0]==2]==[0x9e,0x89,0xb8,0xbe,0xba]
            assert all(row['continuation'] not in ('0xf5da','0xf5ec') for row in rows)
            assert rows[-1]['continuation']=='0x14ba8' and rows[-1]['arrived']==1
            slide_report={'slide_draw_updates':321,'recovery_draw_updates':15,
                          'slide_interval_range':[first,first+320],'recovery_interval_range':[first+321,last],
                          'formation_first_interval':last+1,'f5d8_moving_tail_updates':0,
                          'rounded_facing_bucket':direction,'slide_D5_lowword':offset,
                          'slide_render_word':slide_word,'recovery_actor_render_word':actor_word}
            slide_examples.append({'scenario':scenario['scenario'],'facing':facing,
                                   'complete_actor_intervals':len(rows),**slide_report,'frames':frames})
        sequence_reports.append({'entry':scenario['entry'],'scenario':scenario['scenario'],
                                 'intervals':len(rows),'candidate_requests_resolved':draws,
                                 'overlay_updates':len(overlay_poses),'last_continuation':rows[-1]['continuation'],
                                 'complete_action_return':rows[-1]['continuation']=='0x14ba8',**slide_report,
                                 'scope':'Original trace endpoint retained; looping96-update samples are bounded observations, not invented action completion.'})

    captured=[];gallery_frames=[];inventory=visible_count=captured_candidates=0
    for evidence in core['natural_captures']:
        run_path=ROOT/evidence['capture'];run=json.loads(run_path.read_text());directory=run_path.parent
        assert sha(run_path)==evidence['capture_run_sha256']
        assert run['complete'] and run['consecutive_original_frames'] and run['program_sha256']==SHA
        assert len(run['intervals'])==evidence['intervals']==len(evidence['timeline'])
        for file,digest in run['sha256'].items():
            assert sha(directory/file)==digest,('changed capture file',directory/file);inventory+=1
        inputs.update((run_path,directory/'debug.log'))
        count=0;overlay_updates=[];reports=[]
        for raw,row in zip(run['intervals'],evidence['timeline']):
            assert raw['update']==row['interval']
            queue=[e for e in raw['events'] if e['kind']=='SPRITE']
            assert len(queue)==len(row['visible_graphics'])
            candidates=[(g['graphic'],g['render_word']) for g in row['renders']]
            for g in row['renders']:lookup(g['graphic'],g['render_word']);captured_candidates+=1
            if any(g['layer'] for g in row['renders']):overlay_updates.append(row['interval'])
            resolved=[];next_candidate=0;anchor=None
            for q,verified in zip(queue,row['visible_graphics']):
                raw_args=[q[k] for k in ('id','word','px','py','draw','sort')]
                assert raw_args==[verified[k] for k in ('graphic_id','render_word','projected_x','projected_y','conversion','sort_word')]
                while next_candidate<len(candidates) and candidates[next_candidate]!=(q['id'],q['word']):next_candidate+=1
                assert next_candidate<len(candidates),('queue not a clipped ordered candidate subsequence',row['interval'],q)
                next_candidate+=1
                module,image_record=lookup(q['id'],q['word']);count+=1
                if anchor is None:anchor=(q['px'],q['py'])
                resolved.append({'graphic_id':q['id'],'render_word':q['word'],'module':module,
                                 'raw_sprite_arguments':raw_args,
                                 'pixel_dx':signed((q['px']-anchor[0])&65535),
                                 'pixel_dy':signed((q['py']-anchor[1])&65535),
                                 'image':{key:image_record[key] for key in ('atlas','rect','anchor','native_rgba_sha256')}})
            reports.append({'interval':row['interval'],'frame':row['frame'],'ordered_visible_requests':resolved})
            gallery_frames.append({'interval':row['interval'],'frame':row['frame'],'layers':resolved})
        assert overlay_updates==list(range(139,379))
        assert count==evidence['visible_sprite_calls']==712
        assert sum(len(r['renders']) for r in evidence['timeline'])==evidence['candidate_images']==832
        assert all(len(evidence['timeline'][i-1]['renders'])==1 and evidence['timeline'][i-1]['renders'][0]['helper']==0x10d7c for i in range(379,419))
        visible_count+=count
        captured.append({'capture':evidence['capture'],'intervals':evidence['intervals'],
                         'original_candidate_requests':832,'actual_visible_queue_requests':count,
                         'layered_updates':240,'layered_interval_range':[139,378],
                         'moving_tail_updates':40,'moving_tail_interval_range':[379,418],
                         'formation_arrival_interval':593,'timeline':reports})

    native=[]
    for timeline in team['integration_timelines']:
        for event in timeline['goal_timeline']:
            state=event['state'];native.append({'scenario':timeline['name'],'goal_number':state[1],
                                                'tick':event['tick'],'active_actors':state[4],
                                                'pending_callbacks':state[5],'result_word':state[8],
                                                'arrived':state[6],'expected_arrivals':state[7],
                                                'camera_wait':bool(state[24])})
    assert native and any(row['result_word']==0x304 for row in native)
    # M16 continues to later, still-external scorer variants. Keep the
    # completed first-goal proof at its exact old prefix instead of assuming
    # the last event across both input scenarios is another completed goal.
    neutral=next(t for t in team['integration_timelines'] if t['name']=='autonomous_kickoff')
    prefix=neutral['M15_prefix'];completed=prefix['goal']
    assert prefix['matches_M15_complete_RAM'] and prefix['tick']==4277
    assert (completed[1],completed[6],completed[7],completed[8])==(1,21,21,0)
    assert neutral['kickoffs_completed']==2
    assert len(slide_examples)==8 and {e['rounded_facing_bucket'] for e in slide_examples}==set(range(8))
    directory=args.out.parent
    slide_path=directory/'goal-slide-images.json'
    slide_data={'examples':slide_examples,'program_sha256':SHA,'screen_flip':True,
                'clock_hz':atlases['ai']['clock_hz'],
                'source_proof':args.core_proof.relative_to(ROOT).as_posix(),'source_proof_sha256':sha(args.core_proof),
                'scope':'The336 consecutive image requests of the ff04/ffbc stage from each of eight complete original-instruction action traces. Approach and subsequent genuine formation remain in the linked complete traces; these are original-instruction fixtures, not natural MAME captures. Fixed native sprite pivots do not reproduce camera, world displacement or F3 scaling.'}
    slide_path.write_text(json.dumps(slide_data,indent=2)+'\n')
    slide_template=ROOT/'powergoal/goal_slide_gallery.html'
    (directory/'goal-slide-gallery.html').write_text(slide_template.read_text().replace('__SLIDE_DATA__',json.dumps(slide_data,separators=(',',':')).replace('<','\\u003c')))
    gallery_path=directory/'goal-capture-images.json'
    gallery_data={'frames':gallery_frames,
        'capture':captured[0]['capture'],'screen_flip':True,
        'scope':'Captured actual sprite request order and relative projected pixel deltas. Native unscaled atlas crops are centered at their pivots; this is not an original camera, scaler, priority queue or full-screen reconstruction.'}
    gallery_path.write_text(json.dumps(gallery_data,indent=2)+'\n')
    template=ROOT/'powergoal/goal_gallery.html'
    (directory/'goal-capture-gallery.html').write_text(template.read_text().replace('__GOAL_DATA__',json.dumps(gallery_data,separators=(',',':')).replace('<','\\u003c')))
    report={'passed':True,'program_sha256':SHA,'programs':programs,
            'direct_action14_graphic':metadata['direct_graphics'][0],
            'table_LOD_direction_renderword_memberships_checked':table_memberships,
            'original_core_cases_bound':core['total_cases_passed'],
            'original_image_cases_bound':image['cases_passed'],
            'original_trace_scenarios_bound':len(sequence_reports),'candidate_requests_resolved':candidate_count,
            'candidate_requests_by_helper':dict(helpers),'layered_candidate_updates':layered_count,
            'trace_scenarios':sequence_reports,'natural_intervals':sum(c['intervals'] for c in captured),
            'natural_candidate_requests_resolved':captured_candidates,'natural_visible_requests_resolved':visible_count,
            'capture_inventory_files_verified':inventory,'captures':captured,'native_goal_timeline':native,
            'native_completed_goal_reference':{'scenario':neutral['name'],'prefix_tick':prefix['tick'],
                'goal_number':1,'actual_arrivals':21,'expected_arrivals':21,'result_word':0,
                'complete_workram_sha256':prefix['workram_sha256'],'M15_prefix_preserved':True},
            'native_later_scorer_boundaries':[{'scenario':t['name'],'completed_updates':t['updates'],
                'entry':hex(t['last_external']),'actor':hex(t['external_actor'])} for t in team['integration_timelines']],
            'slide_examples_bound':len(slide_examples),'slide_image_updates_bound':sum(len(e['frames']) for e in slide_examples),
            'slide_gallery_file':slide_path.relative_to(ROOT).as_posix(),'slide_gallery_sha256':sha(slide_path),
            'atlas_lookups_by_module':dict(lookups),'unique_graphic_renderword_pairs':len(unique),
            'capture_gallery_file':gallery_path.relative_to(ROOT).as_posix(),'capture_gallery_sha256':sha(gallery_path),
            'input_sha256':{p.relative_to(ROOT).as_posix():sha(p) for p in sorted(inputs)},
            'sources_sha256':{p.relative_to(ROOT).as_posix():sha(p) for p in (Path(__file__).resolve(),ROOT/'powergoal/goal_animations.py',template,slide_template,ROOT/'logic/recovered_ai_animation.c',ROOT/'logic/recovered_ai_animation.h')},
            'scope':'Original count/pose data, the callback-controlled ff04/ffbc slide, live-register image choices, ordered layered requests and every actual natural queue ID/fullword resolve to original native crops. The96-update action12/action14 traces remain bounded; table repetition is not action completion. Native automatic goal/result/formation/kickoff is integration evidence, separate from the593-interval natural f7a0 scorer capture and the eight complete ff04 original-instruction fixtures. No additional original-instruction cases are counted.'}
    args.out.write_text(json.dumps(report,indent=2)+'\n');return report

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--core-proof',type=Path,default=ROOT/'build/pwrgoal/goal-actor/validation.json')
    parser.add_argument('--image-proof',type=Path,default=ROOT/'build/pwrgoal/ai-animations/original-instruction-validation.json')
    parser.add_argument('--team-proof',type=Path,default=ROOT/'build/pwrgoal/team-host/validation.json')
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/ai-animations/goal-sequence-validation.json')
    result=validate(parser.parse_args());print(json.dumps({k:v for k,v in result.items() if k not in ('captures','programs','trace_scenarios','input_sha256','sources_sha256','native_goal_timeline')},indent=2))
