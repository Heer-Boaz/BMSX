#!/usr/bin/env python3
"""Bind exported keeper tables and selectors to the tested native helpers."""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT));sys.path.insert(0,str(ROOT/'scripts'))
from powergoal.animations import read_sequence
from powergoal.keeper_animations import selector_pointers,jumping_deflection_selector
from validate_keeper_animation import Event,PROGRAM_SHA256


def approach_assets(rom,manifest,proof_path):
    """Bind the new1e364 route to already exported families, without new art."""
    proof=json.loads(proof_path.read_text())
    assert proof['passed'] and proof['program_sha256']==PROGRAM_SHA256
    for path,digest in proof['sources_sha256'].items():
        assert hashlib.sha256((ROOT/path).read_bytes()).hexdigest()==digest,('stale keeper approach proof',path)
    inputs={proof_path};selections=draws=0
    for row in proof['animation_sequences']:
        lod=row['LOD'];slot=0 if lod==0 else 1 if lod==1 else 2
        if row['phase']=='approach':
            family='release_recovery' if row['context2'] else 'ready'
            opcode=((0x1e390,0x1e3a2,0x1e3ac) if row['context2'] else (0x1e3bc,0x1e3ce,0x1e3d8))[slot]
        else:
            assert row['phase']=='settlement';family='held_ball';opcode=(0x1e544,0x1e556,0x1e560)[slot]
            ball_opcode=(0x1e56e,0x1e580,0x1e58a)[slot]
            assert rom[ball_opcode:ball_opcode+2]==bytes.fromhex('257c')
            assert struct.unpack_from('>I',rom,ball_opcode+2)[0]==int(row['F6'],16)==0x226f0
            assert [v[1] for v in row['ordered_render_calls']]==[0,5]
        assert rom[opcode:opcode+2]==bytes.fromhex('257c') and rom[opcode+6:opcode+8]==bytes.fromhex('00e6')
        pointer=struct.unpack_from('>I',rom,opcode+2)[0]
        assert pointer==int(row['E6'],16)==manifest['families'][family]['variants'][slot]['sequence_address']
        for graphic,word in row['ordered_render_calls']:
            assert str(graphic) in manifest['render_variants'][str(word)]['graphics'];draws+=1
        selections+=1
    # The matchstate-conflict path has an extra standingbody. Its original
    # literal pointers are preserved even when the natural captures do not
    # take that branch; the core receipt provides its instruction proof.
    for slot,opcode in enumerate((0x1e448,0x1e45a,0x1e464)):
        assert rom[opcode:opcode+2]==bytes.fromhex('257c')
        assert struct.unpack_from('>I',rom,opcode+2)[0]==manifest['families']['standing']['variants'][slot]['sequence_address']
    assert struct.unpack_from('>H',rom,0x1e530)[0]==30
    recordings=[];inventory_files=0;captured_draws=0;captured_intervals=0
    for evidence in proof['independent_mame']:
        assert evidence['passed'] and evidence['ordered_render_sound_effect_events_equal']
        directory=ROOT/evidence['capture'];run_path=directory/'run.json';run=json.loads(run_path.read_text())
        assert run['complete'] and hashlib.sha256(run_path.read_bytes()).hexdigest()==evidence['capture_run_sha256']
        for name,digest in run['sha256'].items():
            assert hashlib.sha256((directory/name).read_bytes()).hexdigest()==digest,('capture hash',directory/name)
            inventory_files+=1
        log_path=directory/'debug.log';segments=re.split(r'^BEFORE\d{4} PC=',log_path.read_text(),flags=re.M)[1:]
        assert len(segments)==len(run['intervals'])==evidence['intervals']
        inputs.update((run_path,log_path));settlement=[];terminal=[];count=0
        for index,(segment,record) in enumerate(zip(segments,run['intervals'])):
            calls=[tuple(int(v,16) for v in match) for match in re.findall(
                r'^BODY ID=([0-9A-F]+) WORD=([0-9A-F]+) X=([0-9A-F]+) Y=([0-9A-F]+) Z=([0-9A-F]+) PX=([0-9A-F]+) PY=([0-9A-F]+) DRAW=([0-9A-F]+) SORT=([0-9A-F]+)',segment,re.M)]
            for graphic,word,*_ in calls:
                assert str(graphic) in manifest['render_variants'][str(word)]['graphics'];count+=1
            after_path=directory/f'after{index:04d}-workram.bin';after=after_path.read_bytes()
            actor=record['before_registers']['A2']-0x400000;context=record['before_registers']['A6']-0x400000
            continuation=struct.unpack_from('>I',after,actor+0xde)[0]
            if continuation==0x1e5ac:
                counter=struct.unpack_from('>H',after,context+0x12)[0];assert 0<counter<30
                table=struct.unpack_from('>I',after,actor+0xe6)[0]&0xffffff
                overlay=struct.unpack_from('>I',after,actor+0xf6)[0]&0xffffff
                direction=struct.unpack_from('>H',after,actor+0xec)[0]
                assert table in (0x21f24,0x21f2c) and overlay==0x226f0
                body=(read_sequence(rom,table)['entries'][0]['graphic_id']+direction)&65535
                ball=(struct.unpack_from('>H',rom,overlay)[0]+direction)&65535
                height=struct.unpack_from('>h',after,actor+10)[0]
                word=(0x32 if after[actor]&1 else 0x31) if height>=10 else struct.unpack_from('>H',after,actor+0x20)[0]
                assert [(v[0],v[1]) for v in calls]==[(ball,0),(body,word)]
                settlement.append({'interval':index+1,'counter':counter,'body_graphic_id':body,'ball_graphic_id':ball})
            elif continuation==0x1e60a:
                assert not calls and struct.unpack_from('>H',after,context+0x12)[0]==0
                terminal.append(index+1)
        assert [row['counter'] for row in settlement]==list(range(29,0,-1))
        assert len(terminal)==1 and count==evidence['sprite_queue_calls']
        assert evidence['ground_shadow_calls']==0
        recordings.append({'capture':evidence['capture'],'intervals':len(segments),'sprite_events_resolved':count,
                           'settlement_overlay_body_intervals':settlement,'drawing_free_handoff_intervals':terminal})
        captured_draws+=count;captured_intervals+=len(segments)
    return {'proof_report':proof_path.relative_to(ROOT).as_posix(),'existing_families':['ready','release_recovery','standing','held_ball'],
            'new_graphic_families_required':False,'original_sequence_selections_bound':selections,
            'selection_render_calls_resolved':draws,'natural_intervals':captured_intervals,
            'natural_sprite_events_resolved':captured_draws,'capture_inventory_files_verified':inventory_files,
            'captures':recordings,'scope':'Original literal selection sites and tested core mappings resolve to existing exported tables. All natural original sprite ID/renderword requests resolve to the atlas; the29 settlement overlay-before-body intervals and drawing-free handoff are tied to saved RAM. Original raw projection arguments are compared by the core proof, not reinterpreted as host pixels here.'},inputs


def validate(program:Path,directory:Path,jump_proof_path:Path,approach_proof_path:Path)->dict:
    rom=program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==PROGRAM_SHA256
    manifest=json.loads((directory/'atlases.json').read_text())
    jump_proof=json.loads(jump_proof_path.read_text())
    assert jump_proof['passed'] and jump_proof['program_sha256']==PROGRAM_SHA256
    for path,digest in jump_proof['sources_sha256'].items():
        assert hashlib.sha256((ROOT/path).read_bytes()).hexdigest()==digest,('stale keeper jump proof',path)
    original_rows=jump_proof['selector_21514']['mappings'];input_keys=set()
    for row in original_rows:
        inputs=(row['team'],row['ball_direction'],row['seed_low3'],row['LOD'])
        assert inputs not in input_keys;input_keys.add(inputs)
        parsed=jumping_deflection_selector(rom,*inputs)
        assert parsed['sequence_address']==int(row['E6'],16) and parsed['written_context_byte_32']==row['context32']
    assert len(input_keys)==2*256*8*3==jump_proof['selector_21514']['cases_passed']
    tables={};overlays=set();selectors=0;jump_selections=0;updates=0;jump_entry_updates=0
    with tempfile.TemporaryDirectory(prefix='keeper-sequence-data-') as tmp:
        library=Path(tmp)/'keeper.so'
        subprocess.run(['cc','-shared','-fPIC','-O2','-std=c11','-Wall','-Wextra','-Werror',str(ROOT/'logic/recovered_keeper_animation.c'),'-o',str(library)],check=True)
        native=C.CDLL(str(library));image=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        select=native.powergoal_keeper_select_animation;select.argtypes=[C.POINTER(C.c_uint8),C.c_uint32,C.c_uint16];select.restype=C.c_int
        tick=native.powergoal_keeper_animation_plain_tick;tick.argtypes=[C.POINTER(C.c_uint8),C.POINTER(C.c_uint8)];tick.restype=Event
        for family in manifest['families'].values():
            if family['kind']!='keeper':continue
            for variant in family['variants']:
                pointer=variant['sequence_address'];table=read_sequence(rom,pointer)
                assert variant['entries']==table['entries'] and variant['cycle_ticks']==table['cycle_ticks'] and variant['termination']==table['termination']
                tables[pointer]=table
                if 'overlay_table' in variant:
                    address=variant['overlay_table'];values=list(struct.unpack_from('>'+'H'*len(table['entries']),rom,address))
                    assert values==variant['overlay_entries'];overlays.add((address,len(values)))
            for selection in family.get('selections',[]):
                if family['selector_address']==0x21514:
                    parsed=jumping_deflection_selector(rom,selection['team_flag'],selection['ball_direction'],selection['seed_low3'],selection['lod'])
                    assert all(selection[k]==v for k,v in parsed.items())
                    assert selection['sequence_address']==family['variants'][selection['variant']]['sequence_address']
                    jump_selections+=1
                    continue
                parsed=selector_pointers(rom,family['selector_address'],selection['team_flag'],selection['direction'],selection['lod'],
                                         facing=selection.get('facing'),shot_direction=selection.get('shot_direction',0))
                assert all(selection[k]==v for k,v in parsed.items())
                variant=family['variants'][selection['variant']]
                assert selection['sequence_address']==variant['sequence_address'] and selection.get('overlay_table')==variant.get('overlay_table')
                actor=bytearray([0xa5]*256);actor[0]=(actor[0]&254)|selection['team_flag']
                struct.pack_into('>H',actor,0xec,selection['direction'])
                if 'facing' in selection:struct.pack_into('>H',actor,0x5e,selection['facing'])
                if 'shot_direction' in selection:struct.pack_into('>H',actor,0xf0,selection['shot_direction'])
                before=bytes(actor)
                actual=(C.c_uint8*256).from_buffer_copy(actor);assert select(actual,family['selector_address'],selection['lod'])==1
                expected=bytearray(before);struct.pack_into('>I',expected,0xe6,variant['sequence_address'])
                if 'overlay_table' in variant:struct.pack_into('>I',expected,0xf6,variant['overlay_table'])
                if 'written_direction_word' in selection:struct.pack_into('>H',expected,0xec,selection['written_direction_word'])
                assert bytes(actual)==expected;selectors+=1
        for pointer,table in tables.items():
            actor=bytearray(256);struct.pack_into('>I',actor,0xe6,pointer);struct.pack_into('>H',actor,0x20,5)
            struct.pack_into('>H',actor,0x5a,table['entries'][0]['countdown'])
            actual=(C.c_uint8*256).from_buffer_copy(actor)
            for entry in table['entries']:
                for _ in range(entry['ticks']):
                    event=tick(actual,image);assert event.requested and event.graphic_id==entry['graphic_id'];updates+=1
            ending=struct.unpack_from('>2H',bytes(actual),0x58)
            assert ending==((0xffff,0) if table['termination']=='terminal_flag' else (0,table['entries'][0]['countdown']))
        family=manifest['families']['jumping_deflection']
        assert family['actor_height_words']==list(struct.unpack_from('>24H',rom,0x227e6))
        assert family['last_height_probe']['word']==struct.unpack_from('>H',rom,0x22816)[0]==14
        assert family['last_height_probe']['counter']==24
        for variant in family['variants']:
            actor=bytearray(256);struct.pack_into('>I',actor,0xe6,variant['sequence_address'])
            struct.pack_into('>H',actor,0x58,0xffff);struct.pack_into('>H',actor,0x20,5)
            actual=(C.c_uint8*256).from_buffer_copy(actor)
            expanded=[variant['entries'][0]['graphic_id']]+[item['graphic_id'] for item in variant['entries'] for _ in range(item['ticks'])]
            for expected in expanded[:24]:
                event=tick(actual,image);assert event.requested and event.graphic_id==expected;jump_entry_updates+=1
    approach,approach_inputs=approach_assets(rom,manifest,approach_proof_path)
    report={'passed':True,'program_sha256':PROGRAM_SHA256,'sequence_tables_checked':len(tables),
            'overlay_tables_checked':len(overlays),'selector_mappings_checked':selectors,
            'jumping_selector_export_examples_checked':jump_selections,
            'jumping_selector_original_C_mappings_checked':len(input_keys),
            'jumping_entry_draw_updates_checked':jump_entry_updates,
            'jumping_actor_height_words_checked':24,'separate_terminal_header_read_checked':True,
            'keeper_approach_route':approach,
            'initialized_sequence_updates_checked':updates,'manifest_sha256':hashlib.sha256((directory/'atlases.json').read_bytes()).hexdigest(),
            'input_sha256':{path.relative_to(ROOT).as_posix():hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted({directory/'atlases.json',jump_proof_path,*approach_inputs})},
            'sources_sha256':{path.relative_to(ROOT).as_posix():hashlib.sha256(path.read_bytes()).hexdigest() for path in (Path(__file__).resolve(),ROOT/'powergoal/keeper_animations.py',ROOT/'powergoal/goal_animations.py',ROOT/'logic/recovered_keeper_animation.c',ROOT/'logic/recovered_keeper_animation.h')},
            'scope':'Exported tables equal ROM entries and durations; existing selector mappings match the animation C helpers and all12288 jumping-selector inputs match the independent original-ROM/private-keeper-C proof. Complete initialized cycles and the first24 entry draws produce their exact exported poses. The24 actor-height words and later header read are separate from cached body draw height. This is data/helper/proof integration, not additional MC68020 test cases.'}
    (directory/'sequence-validation.json').write_text(json.dumps(report,indent=2)+'\n');return report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--atlases',type=Path,default=ROOT/'build/pwrgoal/keeper-animations/atlases')
    parser.add_argument('--jump-proof',type=Path,default=ROOT/'build/pwrgoal/keeper-jump/validation.json')
    parser.add_argument('--approach-proof',type=Path,default=ROOT/'build/pwrgoal/keeper-approach/validation.json')
    args=parser.parse_args();report=validate(args.program,args.atlases,args.jump_proof,args.approach_proof)
    print(json.dumps({k:v for k,v in report.items() if k not in ('sources_sha256','input_sha256','keeper_approach_route')},indent=2))
    print(json.dumps({k:v for k,v in report['keeper_approach_route'].items() if k!='captures'},indent=2))
