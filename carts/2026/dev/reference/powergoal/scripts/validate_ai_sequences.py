#!/usr/bin/env python3
"""Bind reaction/contact asset timing to ROM words and natural MAME actions.

This verifies exported data and its links to independently validated captures.
It adds no original-instruction case count and claims no full-screen pixels.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from powergoal.ai_animations import reaction_heights,contact_action_metadata


def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def validate(directory:Path,proof_path:Path,contact_proof_path:Path)->dict:
    rom_path=ROOT/'build/pwrgoal/regions/maincpu.bin';rom=rom_path.read_bytes()
    manifest_path=directory/'atlases/atlases.json';manifest=json.loads(manifest_path.read_text())
    examples_path=directory/'examples.json';example_data=json.loads(examples_path.read_text());examples=example_data['examples']
    assert example_data['C_source_sha256']==sha(ROOT/'logic/recovered_ai_animation.c')
    assert manifest['program_sha256']==hashlib.sha256(rom[:0x100000]).hexdigest()
    inputs={manifest_path,examples_path,proof_path,contact_proof_path}

    def proof_record(path):
        proof=json.loads(path.read_text())
        assert proof['passed'] and proof['program_sha256']==manifest['program_sha256']
        for source,digest in proof['sources_sha256'].items():assert sha(ROOT/source)==digest,('stale action proof',source)
        return proof

    proof=proof_record(proof_path);contact_proof=proof_record(contact_proof_path)
    recordings=[('backward_victim',proof['independent_mame'],proof_path)]
    recordings.extend((item['kind'],item,contact_proof_path) for item in contact_proof['independent_mame'])
    assert {kind for kind,_,_ in recordings}=={'backward_victim','victim','action'} and len(recordings)==3

    contracts={
        'reaction_airborne':(0x179c4,0x16b5e,0x16c6a,0x16c78,6),
        'reaction_forward_airborne':(0x179c4,0x16aaa,0x16b50,0x16c78,6),
        'reaction_prone':(0x17a3a,0x16c06,None,None,1),
        'reaction_getup':(0x17368,0x16c0e,0x16b48,None,3),
    }
    frames_checked=0;capture_lookups=0;family_counts={};expected={}
    for name,(helper,table,duration_table,pose_table,count) in contracts.items():
        family=manifest['families'][name]
        bases=list(struct.unpack_from('>4H',rom,table))
        poses=list(struct.unpack_from('>'+str(count)+'H',rom,pose_table)) if pose_table else list(range(count))
        if duration_table:
            words=list(struct.unpack_from('>'+str(count+1)+'H',rom,duration_table));assert words[-1]==0xffff
            ticks=[v+1 for v in words[:-1]]
        else:ticks=[1]
        assert family['body_renderer']==helper and family['base_table']==table
        assert family['bases']==bases and family['pose_values']==poses and family['ticks']==ticks
        offsets=[pose*8 for pose,t in zip(poses,ticks) for _ in range(t)]
        airborne=name.endswith('airborne')
        heights=reaction_heights(rom,ticks,family['entry']) if airborne else [0]*len(offsets)
        for lod,base in enumerate(bases):
            for direction in range(8):
                frames=examples[f'{name}/{lod}/{direction}'];assert len(frames)==len(offsets)
                for layers,offset,height in zip(frames,offsets,heights):
                    body=layers[-1]
                    assert body['graphic_id']==base+offset+direction
                    assert body['world_height']==height and body['pixel_dx']==body['pixel_dy']==0
                    assert len(layers)==(2 if airborne else 1)
                    if airborne:
                        assert layers[0]=={'graphic_id':0x3d5,'render_word':0,'pixel_dx':0,'pixel_dy':0,'role':'shadow','world_height':0}
                    frames_checked+=1
        expected[name]={'helper':helper,'table':table,'bases':bases,'offsets':offsets,'heights':heights,'airborne':airborne}
        family_counts[name]={'captured_draw_updates':0,'example_updates_per_direction':len(offsets),
                            'duration_words':family.get('duration_words'),'pose_values':poses}

    contact=manifest['families']['contact_action'];original=contact_action_metadata(rom)
    for field in ('bases','ticks','pose_words','world_height_words','phase_base_ids','body_renderer_by_phase','terminal_negative_height'):
        assert contact[field]==original[field],field
    assert contact['details']==[0] and contact['ticks']==[4,10,6]
    contact_bases=[base for base,ticks in zip(contact['phase_base_ids'],contact['ticks']) for _ in range(ticks)]
    contact_helpers=[helper for helper,ticks in zip(contact['body_renderer_by_phase'],contact['ticks']) for _ in range(ticks)]
    for direction in range(8):
        frames=examples[f'contact_action/0/{direction}'];assert len(frames)==20
        for index,(layers,base,height) in enumerate(zip(frames,contact_bases,contact['world_height_words'])):
            body=layers[-1];airborne=contact_helpers[index]==0x17960
            assert body=={'graphic_id':base+direction,'pixel_dx':0,'pixel_dy':0,'role':'body','world_height':height}
            assert len(layers)==(2 if airborne else 1)
            if airborne:
                assert layers[0]=={'graphic_id':0x3d5,'render_word':0,'pixel_dx':0,'pixel_dy':0,'role':'shadow','world_height':0}
            frames_checked+=1
    family_counts['contact_action']={'captured_draw_updates':0,'example_updates_per_direction':20,'phase_draw_updates':[4,10,6]}

    recording_reports=[]
    for kind,recorded,source_proof in recordings:
        argument_key='body_shadow_sound_arguments_equal' if kind=='backward_victim' else 'body_shadow_sound_callback_claim_arguments_equal'
        assert recorded['passed'] and recorded[argument_key]
        capture=ROOT/recorded['capture'];run_path=capture/'run.json';run=json.loads(run_path.read_text())
        assert sha(run_path)==recorded['capture_run_sha256'] and run['complete']
        for name,digest in run['sha256'].items():assert sha(capture/name)==digest,('capture input',name)
        initial_names=sorted((int(match.group(1)),name) for name in run['sha256'] if (match:=re.fullmatch(r'before(\d+)-workram\.bin',name)))
        assert initial_names
        initial=capture/initial_names[0][1];ram=initial.read_bytes();actor=int(recorded['actor'],16)-0x400000
        inputs.update((run_path,initial))
        draws=[item for item in recorded['timeline'] if int(item['render_helper'],16)]
        row={'kind':kind,'capture':recorded['capture'],'capture_run':run_path.relative_to(ROOT).as_posix(),
             'capture_proof':source_proof.relative_to(ROOT).as_posix(),'intervals':recorded['intervals'],
             'captured_draw_updates':len(draws),'initial_workram':initial.relative_to(ROOT).as_posix()}
        if kind=='action':
            assert len(draws)==20
            assert [int(item['render_base'],16) for item in draws]==contact_bases
            assert [int(item['render_helper'],16) for item in draws]==contact_helpers
            assert [item['render_height'] for item in draws]==contact['world_height_words']
            assert [item['shadow_requested'] for item in draws]==[helper==0x17960 for helper in contact_helpers]
            assert all(item['pose_offset']==0 and int(item['render_table'],16)==0 for item in draws)
            for item in draws:
                facing=item['render_facing'];direction=((facing&0xff00)|((facing+16)&255))>>5
                graphic=int(item['render_base'],16)+direction
                for variant in manifest['render_variants'].values():assert str(graphic) in variant['graphics'];capture_lookups+=1
            family_counts['contact_action']['captured_draw_updates']+=len(draws)
            row['phase_draw_updates']=[4,10,6];row['height_peak']=max(contact['world_height_words'])
        else:
            prone_ticks=121 if struct.unpack_from('>H',ram,0x10090)[0]==3 else ram[actor+0x46]+1
            airborne_name='reaction_airborne' if kind=='backward_victim' else 'reaction_forward_airborne'
            for name in (airborne_name,'reaction_prone','reaction_getup'):
                spec=expected[name]
                timeline=[item for item in draws if int(item['render_helper'],16)==spec['helper']]
                offsets=spec['offsets'] if name!='reaction_prone' else [0]*prone_ticks
                heights=spec['heights'] if name!='reaction_prone' else [0]*prone_ticks
                assert [item['pose_offset'] for item in timeline]==offsets
                assert [int(item['render_table'],16) for item in timeline]==[spec['table']]*len(timeline)
                assert [item['render_height'] for item in timeline]==heights
                assert all(item['shadow_requested']==spec['airborne'] for item in timeline)
                for item in timeline:
                    facing=item['render_facing'];direction=((facing&0xff00)|((facing+16)&255))>>5
                    for base in spec['bases']:
                        graphic=base+item['pose_offset']+direction
                        for variant in manifest['render_variants'].values():assert str(graphic) in variant['graphics'];capture_lookups+=1
                family_counts[name]['captured_draw_updates']+=len(timeline)
            fall=[item for item in draws if int(item['render_helper'],16)==0x179c4]
            if kind=='backward_victim':assert recorded['normal_fall_timeline']==fall
            assert [item['render_height'] for item in fall]==manifest['families'][airborne_name]['world_height_words']
            landing=[item['interval'] for item in fall if 0x6d in item['sound_commands']];assert landing==[21]
            row.update(phase_draw_updates=[33,prone_ticks,35],height_peak=145,landing_sound_intervals=landing)
        recording_reports.append(row)

    report={'passed':True,'program_sha256':manifest['program_sha256'],
            'reaction_families_checked':len(contracts),'contact_action_families_checked':1,
            'exported_frame_records_checked':frames_checked,
            'capture_sets_checked':len(recording_reports),'capture_draw_updates_checked':sum(item['captured_draw_updates'] for item in recording_reports),
            'capture_to_atlas_lookups_checked':capture_lookups,'captured_prone_updates':recording_reports[0]['phase_draw_updates'][1],
            'original_height_peak':145,'contact_action_height_peak':max(contact['world_height_words']),
            'landing_sound_intervals':[21],'families':family_counts,'recordings':recording_reports,
            'input_sha256':{path.relative_to(ROOT).as_posix():sha(path) for path in sorted(inputs)},
            'sources_sha256':{path.relative_to(ROOT).as_posix():sha(path) for path in (Path(__file__).resolve(),ROOT/'powergoal/ai_animations.py',ROOT/'logic/recovered_ai_animation.c',ROOT/'logic/recovered_ai_animation.h')},
            'scope':'Exported contact-action and both victim-reaction bases, durations, poses and height words equal ROM and three complete natural MAME actions. Original core proofs supply exact renderer/callback/sound comparisons. This is data/capture integration, not additional MC68020 test cases or a full-screen pixel comparison.',
            'limitations':['Gallery preserves native sprite pivots and records world height separately; body and ground shadow require separate runtime projections.',
                           'The recorded prone durations come from actual actor states; all possible durations retain the original byte+1 or special121 rule.',
                           'The contact action has no LOD table. Its direct image helper preserves word overflow and high facing bytes; atlas samples cover ordinary eight-direction actor inputs.']}
    output=directory/'sequence-validation.json';output.write_text(json.dumps(report,indent=2)+'\n')
    return report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory',type=Path,default=ROOT/'build/pwrgoal/ai-animations')
    parser.add_argument('--capture-proof',type=Path,default=ROOT/'build/pwrgoal/player-reaction/validation.json')
    parser.add_argument('--contact-proof',type=Path,default=ROOT/'build/pwrgoal/contact-action/validation.json')
    args=parser.parse_args();print(json.dumps(validate(args.directory.resolve(),args.capture_proof.resolve(),args.contact_proof.resolve()),indent=2))
