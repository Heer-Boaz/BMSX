"""Export original AI/contact/pass/aerial frames and measured timing examples."""
from __future__ import annotations
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile

from powergoal.keeper_animations import _pack
from powergoal.animations import FRAME_RATE,render_graphic
from powergoal.frame_assets import _write_rgba_png
from powergoal.high_ball_animations import high_ball_metadata,high_ball_graphic_ids
from powergoal.goal_animations import goal_metadata,goal_graphic_ids,write_goal_index

ROOT=Path(__file__).resolve().parents[1]
WORDS=(0,3,6,0x8000,0x8003,0x8006)
FAMILIES={
 'ordinary':{'entry':0x156f0,'base_table':0x156ca,'poses':10,'label':'Gewoon lopen'},
 'contact_left':{'entry':0x15634,'base_table':0x1561c,'poses':3,'label':'Contact, eerste zijde'},
 'contact_right':{'entry':0x1563c,'base_table':0x15624,'poses':3,'label':'Contact, tweede zijde'},
 'condition_walk':{'entry':0x32d26,'base_table':0x32dd0,'poses':8,'base_count':6,'label':'Bijzondere loopfase'},
 'slow_walk':{'entry':0x32ddc,'base_table':0x32e6c,'poses':10,'label':'Langzaam lopen'},
 'formation_still':{'entry':0x32e78,'base_table':0x32e94,'poses':1,'label':'Formatiehouding'},
 'lob_prepare':{'entry':0x157b8,'base_table':0x15788,'poses':4,'base_count':4,'duration_table':0x14fda,'label':'Lob/pas voorbereiden'},
 'lob_follow':{'entry':0x1586e,'base_table':0x15780,'poses':7,'base_count':4,'duration_table':0x15944,'label':'Lob/pas uitzwaaien'},
 'aerial_first':{'entry':0x3244e,'base_table':0x3247a,'poses':6,'base_count':4,'details':[0,1,2,3],'aerial_variant':0,'label':'Luchtbalactie, eerste zijde'},
 'aerial_second':{'entry':0x3244e,'base_table':0x32472,'poses':6,'base_count':4,'details':[0,1,2,3],'aerial_variant':2,'label':'Luchtbalactie, tweede zijde'},
 'ground_action':{'entry':0x1761a,'base_table':0x15b10,'poses':6,'base_count':4,'details':[0,1,2,3],'duration_table':0x15b96,'label':'Grondduel, glijactie'},
 'ground_recovery':{'entry':0x15cb2,'base_table':0x15caa,'poses':2,'base_count':4,'details':[0,1,2,3],'duration_table':0x15cc0,'label':'Grondduel, opstaan'},
 'reaction_airborne':{'entry':0x16b66,'base_table':0x16b5e,'poses':6,'base_count':4,'details':[0,1,2,3],'duration_table':0x16c6a,'pose_table':0x16c78,'label':'Geraakte speler, valreactie'},
 'reaction_forward_airborne':{'entry':0x16ab2,'base_table':0x16aaa,'poses':6,'base_count':4,'details':[0,1,2,3],'duration_table':0x16b50,'pose_table':0x16c78,'label':'Geraakte speler, voorwaartse valreactie'},
 'reaction_prone':{'entry':0x16c16,'base_table':0x16c06,'poses':1,'base_count':4,'details':[0,1,2,3],'label':'Geraakte speler, blijven liggen'},
 'reaction_getup':{'entry':0x16c48,'base_table':0x16c0e,'poses':3,'base_count':4,'details':[0,1,2,3],'duration_table':0x16b48,'label':'Geraakte speler, opstaan'},
 'contact_action':{'entry':0x32bd8,'poses':1,'details':[0],'label':'Contactactie, aanloop/sprong/herstel'},
 'restart_approach':{'entry':0x10d7c,'base_table':0x10d70,'poses':10,'base_count':6,
                     'details':[0,1,2,3,4,5],'restart_walk':True,'label':'Hervatting, naar de bal lopen'},
 'restart_adjust':{'entry':0x10d24,'base_table':0x10d18,'poses':10,'base_count':6,
                   'details':[0,1,2,3,4,5],'restart_walk':True,'label':'Hervatting, rondstappen bij richten'},
 'corner_kick_e3be':{'entry':0xe810,'base_table':0xe3b8,'poses':11,'corner_sequence':0xe3be,
                     'label':'Hoekschop, trapreeks van 65 updates'},
 'corner_kick_e3ec':{'entry':0xe810,'base_table':0xe3b8,'poses':10,'corner_sequence':0xe3ec,
                     'label':'Hoekschop, trapreeks van 59 updates'},
 'high_ball_31c52':{'entry':0x31c52,'base_table':0x31ef2,'poses':4,'base_count':6,
                    'details':[0,1,2,3,4,5],'high_ball_action':True,
                    'label':'Hoge-balroute 0x31c52 / 0x31c5a, volledig voorbeeld'},
 'high_ball_31f16':{'entry':0x31f16,'base_table':0x32252,'poses':6,'base_count':6,
                    'details':[0,1,2,3,4,5],'high_ball_action':True,
                    'label':'Hoge-balroute 0x31f16 / 0x31f1e, volledig voorbeeld'},
 'goal_walking_underlay':{'entry':0x10d52,'base_table':0x10d4c,'poses':10,'base_count':3,
                           'restart_walk':True,'label':'Doelpuntreactie, lopende onderlaag'},
 'official_idle':{'entry':0x7b76,'base_table':0x7b66,'poses':1,
                   'official_image':True,'label':'Scheidsrechter, stilstaan'},
 'official_walk':{'entry':0x7ba2,'base_table':0x7b94,'poses':10,
                   'official_image':True,'label':'Scheidsrechter, lopen'},
}

class Image(C.Structure):
 _fields_=[('graphic_id',C.c_uint16),('pixel_dx',C.c_int16),('pixel_dy',C.c_int16)]
class Result(C.Structure):
 _fields_=[('external_entry',C.c_uint32),('render_word',C.c_uint16),('sound_command',C.c_uint16),('count',C.c_uint8),('wait_ticks',C.c_uint8),('images',Image*2)]
class AerialResult(C.Structure):
 _fields_=[('body_graphic_id',C.c_uint16),('body_render_word',C.c_uint16),('shadow_graphic_id',C.c_uint16),('shadow_render_word',C.c_uint16),('body_visible',C.c_uint8)]
class ContactActionResult(C.Structure):
 _fields_=[('body_graphic_id',C.c_uint16),('body_render_word',C.c_uint16),('shadow_graphic_id',C.c_uint16),('shadow_render_word',C.c_uint16),('body_visible',C.c_uint8),('shadow_requested',C.c_uint8)]
class HighBallResult(C.Structure):
 _fields_=[('external_entry',C.c_uint32),('scale_for_conversion',C.c_uint32),('body_graphic_id',C.c_uint16),('body_render_word',C.c_uint16),('shadow_graphic_id',C.c_uint16),('shadow_render_word',C.c_uint16),('body_visible',C.c_uint8),('shadow_requested',C.c_uint8)]

def reaction_heights(rom, ticks, entry=0x16b66):
    """Original live D4 path, independent of movement and the pose renderer.

    D4 starts at one, not zero. Pose zero skips the integrator. Later poses
    add the signed word at +9a, then subtract four only if height remains
    nonnegative. Landing clears D4 permanently for the rest of this action.
    These are world-height words; they are never exported as pixel offsets.
    """
    initial,integrator={0x16b66:(0x16b82,0x16ba6),0x16ab2:(0x16ac2,0x16ae6)}[entry]
    assert rom[initial:initial+2] == bytes.fromhex('7801')
    assert rom[initial+2:initial+8] == bytes.fromhex('357c0020009a')
    assert rom[integrator:integrator+14] == bytes.fromhex('d86a009a6b06596a009a600c7800')
    height, velocity = 1, struct.unpack_from('>H',rom,initial+4)[0]
    result=[]
    for pose, duration in enumerate(ticks):
        for _ in range(duration):
            if pose and height:
                height=(height+velocity)&65535
                if height&0x8000:height=0
                else:velocity=(velocity-4)&65535
            result.append(height)
    return result

def contact_action_metadata(rom):
    """Original32bd8 counts and32d02 direct bases, with world height separate."""
    assert rom[0x32bee:0x32bf2]==bytes.fromhex('7c147e0e')
    assert rom[0x32cd8:0x32cdc]==bytes.fromhex('35460004')
    assert rom[0x32cee:0x32d00]==bytes.fromhex('df6a009a302a009ae2403540000a55465747')
    assert rom[0x32d08:0x32d0c]==bytes.fromhex('064013d1')
    assert rom[0x32d1a:0x32d20]==bytes.fromhex('e74806400f7c')
    start,finish=(struct.unpack_from('>H',rom,p)[0] for p in (0x32c54,0x32ca8))
    pose=struct.unpack_from('>H',rom,0x32c5a)[0]
    assert struct.unpack_from('>H',rom,0x32cae)[0]==pose==3
    raw_base=struct.unpack_from('>H',rom,0x32d1e)[0]
    airborne=struct.unpack_from('>H',rom,0x32d0a)[0]
    grounded=(raw_base+(pose<<3))&65535
    height_accum=0;impulse=rom[0x32bf1];heights=[]
    while True:
        height_accum=(height_accum+impulse)&65535
        signed=height_accum if height_accum<32768 else height_accum-65536
        height=signed//2
        if height<0:break
        heights.append(height);impulse=(impulse-3)&65535
    return {'bases':[grounded,airborne],'ticks':[start,len(heights),finish],
            'pose_words':[pose]*start+[0]*len(heights)+[pose]*finish,
            'world_height_words':[0]*start+heights+[0]*finish,
            'phase_base_ids':[grounded,airborne,grounded],
            'body_renderer_by_phase':[0x1796e,0x17960,0x1796e],
            'original_count_addresses':[0x32c54,0x32ca8],
            'base_literal_addresses':[0x32d1e,0x32d0a],
            'height_source_range':[0x32cd8,0x32d02],
            'terminal_negative_height':height,
            'height_rule':'Signed ASR.W1 of the word accumulator: initial impulse14, decrement3 after each movement; the first negative height triggers grounded recovery in the same interval.',
            'lod_note':'No LOD selection. These helpers use direct literal bases plus ADD.B16/LSR.W5 rounded facing.',
            'shadow':{'graphic_id':0x3d5,'render_word':0,'entry':0x177fa,'pixel_offset':[0,0],
                      'phase':1,'world_anchor':'Same post-move actorX/Y as airborne body, height0; separate ground projection4580 and scale conversion4716'},
            'gallery_scope':'Complete20-draw action with native pivots. World height is metadata, never a pixel offset. Four initial and six recovery draws have no shadow; ten airborne draws request the original ground shadow.'}

def corner_kick_metadata(rom, sequence):
    """Original ea7c/ea7e loop: initial predecrement, signed release marker.

    The selected A3 table remains separate from approach/aim duration. Every
    graphic offset is a literal table word; the shorter table skips offset18.
    """
    if sequence not in (0xe3be,0xe3ec):raise ValueError('Unknown original corner sequence')
    assert rom[0xea7c:0xea7e]==bytes.fromhex('3e1b')
    assert rom[0xeaa2:0xeaa4]==bytes.fromhex('5347')
    assert rom[0xeab4:0xeab6]==bytes.fromhex('4887')
    pointer=sequence;entries=[];elapsed=0;release=[]
    while True:
        raw=struct.unpack_from('>H',rom,pointer)[0]
        if not raw:break
        pose=struct.unpack_from('>H',rom,pointer+2)[0]
        duration=(raw&255) if raw&0x8000 else raw
        ticks=duration-int(not entries)
        assert ticks>0
        entry={'rom_address':pointer,'countdown_word':raw,'pose_offset':pose,
               'draw_updates':ticks,'release_ball':bool(raw&0x8000)}
        if entry['release_ball']:release.append(elapsed+1)
        entries.append(entry);elapsed+=ticks;pointer+=4
        if len(entries)>16:raise ValueError('Unbounded corner sequence')
    assert len(release)==1
    return {'sequence_entries':entries,'pose_offsets':[e['pose_offset'] for e in entries],
            'ticks':[e['draw_updates'] for e in entries],'draw_updates':elapsed,
            'release_draw_update':release[0],'terminator_address':pointer,
            'body_renderer':0x10dd6,'projection_entry':0x4580,'scale_conversion_entry':0x4730,
            'world_anchor':'Post-move actor+6/+8, ground height0; no separate shadow or held-ball overlay.',
            'direction_rule':'MOVEQ16 plus ADD.B actor+5f then LSR.W5: high facing byte ignored.',
            'render_word_rule':'Full actor+20 word, no added team flip or height substitution.',
            'timing_scope':'Complete selected corner trap sequence only. First countdown loses one update before the first draw; signed8006 releases at the first draw of that entry. Following interval jumps to14ba8. Approach/aim duration and actual ball launch are owned by restart logic.',
            'source_code_ranges':[[0xea7c,0xeb78],[0x10dd6,0x10e0a]]}

def restart_indicator_metadata(rom):
    """Original1091a aim worker: controller WORD, ADD.B and two literal IDs."""
    assert rom[0x1096a:0x10970]==bytes.fromhex('700c323c0223')
    assert rom[0x10978:0x1097e]==bytes.fromhex('52417000300a')
    assert rom[0x10988:0x10992]==bytes.fromhex('d000d04191c84eb831a0')
    base=struct.unpack_from('>H',rom,0x1096e)[0];rows=[]
    for controller in (0xffff,0,1,2,3):
        doubled=(controller&0xff00)|((controller*2)&255)
        rows.append({'controller_word':controller,'label':'Computer' if controller==0xffff else f'Controller {controller+1}',
                     'segment_within_counter':(doubled+base)&65535,
                     'segment_after_counter':(doubled+base+1)&65535})
    return {'worker_entry':0x1091a,'renderer_callsite':0x1098e,'queue_entry':0x31a0,
            'render_word':0,'sort_word':0,'segments_per_draw_update':12,'controller_choices':rows,
            'selection_code_range':[0x1096a,0x10992],
            'selection_rule':'WORD((controller&ff00)|BYTE(controller.low*2)) +223, plus1 when segment_index>global.word0798; no facing addition.',
            'world_anchor':'Each of twelve original generated worldXY points, ground height0. Projection4580 is followed by double32-bit scale and4716; no body10dee clip test.',
            'scope':'Separate original restart indicator sprites, not player frames, ball overlays or shadows. AIffff and the four ordinary controller slots are exported. Arbitrary raw controller words remain arithmetic test inputs, not invented playable controller families.'}

def export_indicator_gallery(rom,indices,palette,metadata,out):
    directory=out/'restart-indicators';directory.mkdir(parents=True,exist_ok=True)
    graphics={};rows=[]
    for item in metadata['controller_choices']:
        cells=[]
        for field in ('segment_within_counter','segment_after_counter'):
            graphic=item[field];meta,rgba=render_graphic(rom,indices,palette,graphic,render_word=0)
            name=f'graphic-{graphic:04x}.png';_write_rgba_png(directory/name,meta['width'],meta['height'],rgba)
            graphics[str(graphic)]={'graphic_id':graphic,'render_word':0,'file':f'restart-indicators/{name}',
                                    'width':meta['width'],'height':meta['height'],
                                    'anchor':[-meta['anchor_left'],-meta['anchor_top']],
                                    'native_rgba_sha256':hashlib.sha256(rgba).hexdigest()}
            cells.append(f'<td><img src="restart-indicators/{name}" width="{meta["width"]*4}" height="{meta["height"]*4}" alt="Originele indicator 0x{graphic:04x}"><br>0x{graphic:04x}</td>')
        rows.append('<tr><th>'+item['label']+'</th>'+''.join(cells)+'</tr>')
    metadata['graphics']=graphics
    html='''<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Power Goal · hervattingsmarkeringen</title><style>body{background:#111b23;color:#eef6fa;font:17px/1.6 system-ui;margin:32px auto;max-width:900px;padding:0 24px}a{color:#a7d7ff}table{border-collapse:collapse;width:100%}td,th{padding:18px;border-bottom:1px solid #587282;text-align:center}img{image-rendering:pixelated;background:#183c2b}</style></head><body><p><a href="index.html">Speleranimaties</a> · <a href="../../../docs/ai-animation.md">Logica en bewijs</a></p><h1>Oorspronkelijke hervattingsmarkeringen</h1><p>De richtwerker vraagt twaalf afzonderlijke markeringen op echte wereldposities aan. Hieronder staan de twee oorspronkelijke beelden per controller, steeds met renderwoord 0. De twee kolommen tonen alternatieven; hun plaats in deze tabel is geen spelpositie of animatie.</p><table><thead><tr><th>Controller</th><th>Segment binnen de teller</th><th>Segment na de teller</th></tr></thead><tbody>'''+''.join(rows)+'''</tbody></table><p>De afbeeldingspixels en ankers komen uit de ROM-export. Het palet is een vastgelegde momentopname; de viermaal vergrote weergave en deze tabel zijn presentatiekeuzes. De spelcode bepaalt positie, richtingsvector, teller en duur van de twaalf markeringen.</p></body></html>'''
    (out/'restart-indicators.html').write_text(html)
    return metadata

def examples(rom, families):
    result={};ptr=C.POINTER(C.c_uint8);romc=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    with tempfile.TemporaryDirectory(prefix='powergoal-ai-poses-') as tmp:
        so=Path(tmp)/'animation.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',
                        str(ROOT/'logic/recovered_ai_animation.c'),str(ROOT/'logic/recovered_walk_animation.c'),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));lib.powergoal_ai_animation_tick.argtypes=[ptr,ptr,C.c_uint32,C.c_uint32,C.c_uint16,C.c_uint8,C.c_uint8,C.c_uint16]
        lib.powergoal_ai_animation_tick.restype=Result
        lib.powergoal_ai_aerial_images.argtypes=[ptr,ptr,C.c_uint32,C.c_uint16,C.c_uint8,C.c_uint8]
        lib.powergoal_ai_aerial_images.restype=AerialResult
        lib.powergoal_ai_contact_action_images.argtypes=[ptr,C.c_uint32,C.c_uint8]
        lib.powergoal_ai_contact_action_images.restype=ContactActionResult
        lib.powergoal_ai_restart_body.argtypes=[ptr,C.c_uint16,C.c_uint16,C.c_uint16]
        lib.powergoal_ai_restart_body.restype=Result
        lib.powergoal_ai_restart_walk_tick.argtypes=[ptr,ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint16]
        lib.powergoal_ai_restart_walk_tick.restype=Result
        lib.powergoal_ai_official_tick.argtypes=[ptr,ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint16]
        lib.powergoal_ai_official_tick.restype=Result
        lib.powergoal_ai_high_ball_images.argtypes=[ptr,ptr,C.c_uint32,C.c_uint16,C.c_uint32,C.c_uint16,C.c_uint16]
        lib.powergoal_ai_high_ball_images.restype=HighBallResult
        for name,family in families.items():
            for lod in family.get('details',range(3)):
                for direction in range(8):
                    key=f'{name}/{lod}/{direction}';frames=[]
                    if family.get('high_ball_action'):
                        data=bytearray(256);struct.pack_into('>H',data,0x20,3)
                        for item in family['example_frames']:
                            facing=family['initial_facing_by_direction' if item['facing_stage']=='initial' else 'recovery_facing_by_direction'][direction]
                            struct.pack_into('>H',data,0x5e,facing)
                            struct.pack_into('>H',data,0x5a,item['pose_word'])
                            struct.pack_into('>H',data,0x0a,item['world_height']&65535)
                            if item['render_helper']==family['body_renderer']:
                                native=(C.c_uint8*len(data)).from_buffer_copy(data)
                                event=lib.powergoal_ai_high_ball_images(native,romc,item['render_helper'],lod%3,
                                                                       0x1ffff if lod>=3 else 0x20000,0,0)
                                assert not event.external_entry and event.body_visible and event.shadow_requested
                                graphic=event.body_graphic_id
                                layers=[{'graphic_id':event.shadow_graphic_id,'render_word':event.shadow_render_word,
                                         'pixel_dx':0,'pixel_dy':0,'role':'shadow','world_height':0}]
                            else:
                                assert item['render_helper']==0x1796e and not item['shadow_when_visible']
                                rounded=((facing&0xff00)|((facing+16)&255))>>5
                                graphic=(item['render_base']+rounded)&65535;layers=[]
                            layers.append({'graphic_id':graphic,'pixel_dx':0,'pixel_dy':0,'role':'body','world_height':item['world_height']})
                            frames.append(layers)
                    elif family.get('official_image'):
                        data=bytearray(256);struct.pack_into('>H',data,0x2c,direction*32)
                        struct.pack_into('>H',data,0x30,20)
                        native=(C.c_uint8*len(data)).from_buffer_copy(data)
                        for _ in range(40 if family['entry']==0x7ba2 else 1):
                            event=lib.powergoal_ai_official_tick(native,romc,family['entry'],lod,0,0)
                            assert event.count==1 and event.render_word==0 and not event.external_entry
                            frames.append([{'graphic_id':event.images[0].graphic_id,'render_word':0,
                                            'pixel_dx':0,'pixel_dy':0,'role':'official'}])
                    elif family.get('restart_walk') or 'corner_sequence' in family:
                        data=bytearray(256);struct.pack_into('>H',data,0x20,3)
                        struct.pack_into('>H',data,0x5e,direction*32)
                        struct.pack_into('>H',data,0x88,20);data[1]=0x20 if lod>=3 else 0
                        native=(C.c_uint8*len(data)).from_buffer_copy(data)
                        if family.get('restart_walk'):
                            for _ in range(40):
                                event=lib.powergoal_ai_restart_walk_tick(native,romc,family['entry'],lod%3,0,0)
                                assert event.count==1 and not event.external_entry
                                frames.append([{'graphic_id':event.images[0].graphic_id,'pixel_dx':0,'pixel_dy':0,'role':'body'}])
                        else:
                            for item in family['sequence_entries']:
                                event=lib.powergoal_ai_restart_body(native,(family['bases'][lod]+item['pose_offset'])&65535,0,0)
                                assert event.count==1
                                for _ in range(item['draw_updates']):
                                    frames.append([{'graphic_id':event.images[0].graphic_id,'pixel_dx':0,'pixel_dy':0,'role':'body'}])
                    elif 'aerial_variant' in family:
                        data=bytearray(0x20000);a=0x124c8
                        struct.pack_into('>H',data,a+0x20,3);struct.pack_into('>H',data,a+0x5e,direction*32)
                        data[a+0x8a]=family['aerial_variant']
                        for pose,ticks in enumerate(family['ticks']):
                            struct.pack_into('>H',data,a+0x5a,pose)
                            native=(C.c_uint8*len(data)).from_buffer_copy(data)
                            event=lib.powergoal_ai_aerial_images(native,romc,0x4124c8,min(lod,2),1,lod==3)
                            assert event.body_visible and event.shadow_graphic_id==0x3d5 and event.shadow_render_word==0
                            layers=[{'graphic_id':event.shadow_graphic_id,'render_word':event.shadow_render_word,'pixel_dx':0,'pixel_dy':0,'role':'shadow'},
                                    {'graphic_id':event.body_graphic_id,'pixel_dx':0,'pixel_dy':0,'role':'body'}]
                            frames.extend([layers for _ in range(ticks)])
                    elif name=='contact_action':
                        data=bytearray(0x20000);a=0x124c8
                        struct.pack_into('>H',data,a+0x20,3);struct.pack_into('>H',data,a+0x5e,direction*32)
                        for pose,height in zip(family['pose_words'],family['world_height_words']):
                            struct.pack_into('>H',data,a+0x5a,pose)
                            native=(C.c_uint8*len(data)).from_buffer_copy(data)
                            event=lib.powergoal_ai_contact_action_images(native,0x4124c8,1)
                            layers=[{'graphic_id':event.body_graphic_id,'pixel_dx':0,'pixel_dy':0,'role':'body','world_height':height}]
                            if event.shadow_requested:
                                layers.insert(0,{'graphic_id':event.shadow_graphic_id,'render_word':event.shadow_render_word,'pixel_dx':0,'pixel_dy':0,'role':'shadow','world_height':0})
                            frames.append(layers)
                    elif name.startswith('reaction_'):
                        index=0
                        for pose,ticks in zip(family['pose_values'],family['ticks']):
                            for _ in range(ticks):
                                height=family.get('world_height_words',[0]*sum(family['ticks']))[index]
                                body={'graphic_id':family['bases'][lod]+pose*8+direction,'pixel_dx':0,'pixel_dy':0,'role':'body','world_height':height}
                                layers=[body]
                                if 'shadow' in family:
                                    layers.insert(0,{'graphic_id':0x3d5,'render_word':0,'pixel_dx':0,'pixel_dy':0,'role':'shadow','world_height':0})
                                frames.append(layers);index+=1
                    elif 'duration_table' in family:
                        for pose,ticks in enumerate(family['ticks']):
                            for _ in range(ticks):frames.append([{'graphic_id':family['bases'][lod]+pose*8+direction,'pixel_dx':0,'pixel_dy':0}])
                    else:
                        data=bytearray(0x20000);a=0x124c8
                        struct.pack_into('>H',data,a+0x20,3);struct.pack_into('>H',data,a+0x22,10)
                        struct.pack_into('>H',data,a+0x88,20);struct.pack_into('>H',data,a+0x5e,direction*32);data[a+1]=1
                        native=(C.c_uint8*len(data)).from_buffer_copy(data)
                        count=240 if name.startswith('contact_') else 40 if name=='ordinary' else 32 if name=='condition_walk' else 16 if name=='slow_walk' else 1
                        for _ in range(count):
                            event=lib.powergoal_ai_animation_tick(native,romc,0x4124c8,family['entry'],lod,1,0,0)
                            assert not event.external_entry
                            frames.append([{'graphic_id':image.graphic_id,'pixel_dx':image.pixel_dx,'pixel_dy':image.pixel_dy} for image in event.images[:event.count]])
                    result[key]=frames
    return result

def export(rom,indices,palette,out):
    directory=out/'atlases';directory.mkdir(parents=True,exist_ok=True)
    families={name:{**spec,**({'bases':list(struct.unpack_from('>'+str(spec.get('base_count',3))+'H',rom,spec['base_table']))} if 'base_table' in spec else contact_action_metadata(rom)),'directions':8}
              for name,spec in FAMILIES.items()}
    ids=set();official_ids=set()
    for family in families.values():
        if family.get('high_ball_action'):
            family.update(high_ball_metadata(rom,family['entry']))
        if 'corner_sequence' in family:
            family.update(corner_kick_metadata(rom,family['corner_sequence']))
            assert len(family['sequence_entries'])==family['poses']
        if family.get('restart_walk'):
            is_goal=family['entry']==0x10d52
            family.update(detail_labels={str(i):f'{"Keeper" if i>=3 else "Veldspeler"} · LOD {i%3}' for i in range(len(family['bases']))},
                          selector_rule='Three original LOD0..2 bases; actor.byte1 bit5 is ignored.' if is_goal else 'LOD0..2 plus3 when actor.byte1 bit5 is set; all six original table words retained.',
                          body_renderer=0x10dd6,projection_entry=0x4580,scale_conversion_entry=0x4730,
                          example_speed=20,example_updates=40,
                          phase_rule='WORD(phase+(speed>>3)); unsigned>=80 resets0; phase low byte maskedf8 for the pose. Phase and actor+4 speed writes occur before clipping.',
                          direction_rule='MOVEQ16 plus ADD.B actor+5f then LSR.W5: high facing byte ignored.',
                          timing_scope='One40-update cycle at explicit example speed20, generated by the tested C helper. The goal/restart controller selects actual speed, movement and duration.',
                          world_anchor='Post-move actor+6/+8, ground height0. This helper submits one layer; the goal caller can independently request a dad4-offset overlay.' if is_goal else 'Post-move actor+6/+8, ground height0. No shadow or overlay.',
                          live_D6_exit='((written_phase&ff00)|(written_phase&f8))>>2; highword0')
        if family.get('official_image'):
            family.update(body_renderer=family['entry'],render_words=[0],default_render_word=0,
                          projection_entry=0x4580,scale_conversion_entry=0x4730,
                          direction_rule='MOVEQ16 plus ADD.B actor+2d thenLSR.W5; facing highbyte ignored.',
                          phase_rule='Walk phaseword+36 adds speedword+30>>3 withWORD wrap and unsigned80 reset; idle clears+4. The first7c08 clip precedes all writes.',
                          visible_cache_words=['+28','+2a'],
                          timing_scope='One40-update walk cycle at speed20, or one idle image. Actual duration, movement and7b30 look logic are owned by the official actor core.',
                          world_anchor='Original official actor+6/+8 at ground height0; no shadow or overlay.')
        if family.get('high_ball_action'):
            ids.update(high_ball_graphic_ids(family))
        else:
            offsets=family.get('pose_offsets',[pose*8 for pose in range(family['poses'])])
            selected_ids=official_ids if family.get('official_image') else ids
            selected_ids.update((base+offset+direction)&65535 for base in family['bases'] for offset in offsets for direction in range(8))
        if 'duration_table' in family:
            words=list(struct.unpack_from('>'+str(family['poses']+1)+'H',rom,family['duration_table']))
            assert words[-1]==0xffff
            family['duration_words']=words[:-1];family['ticks']=[w+1 for w in words[:-1]]
        if family['entry'] in (0x1761a,0x15cb2):
            family['body_renderer']=0x179d0 if family['entry']==0x1761a else 0x17368
            family['world_anchor']='post-move actor+6/+8' if family['entry']==0x1761a else 'pre-move actor+6/+8'
            family['timing_scope']='Complete original duration table. The action controller owns movement, contact and sound; this family has no separate shadow call.'
        if family['entry'] in (0x16b66,0x16ab2,0x16c16,0x16c48):
            family['pose_values']=list(struct.unpack_from('>'+str(family['poses'])+'H',rom,family['pose_table'])) if 'pose_table' in family else list(range(family['poses']))
            family['body_renderer']={0x16b66:0x179c4,0x16ab2:0x179c4,0x16c16:0x17a3a,0x16c48:0x17368}[family['entry']]
            family['projection_entry']=0x45fa if family['entry'] in (0x16b66,0x16ab2) else 0x4580
            family['scale_conversion_entry']=0x4716 if family['entry']==0x16c16 else 0x4730
            family['world_anchor']='pre-move actor+6/+8, height0' if family['entry']==0x16c48 else 'current actor+6/+8, height0'
            family['gallery_scope']='Native composite pivots, poses and exact duration words. The viewer does not render a world-height trajectory; world_height is metadata, never a pixel offset.'
            if family['entry'] in (0x16b66,0x16ab2):
                family['world_height_words']=reaction_heights(rom,family['ticks'],family['entry'])
                family['world_anchor']='post-move actor+6/+8 with live D4 height copied to actor+0a'
                family['height_rule']={'initial_height':1,'initial_velocity_word':32,'decrement':4,
                                       'source_instructions':([0x16b82,0x16b84,0x16b9c,0x16ba6,0x16bac,0x16bb2,0x16bd0] if family['entry']==0x16b66 else [0x16ac2,0x16ac4,0x16adc,0x16ae6,0x16aec,0x16af2,0x16b16])}
                family['shadow']={'graphic_id':0x3d5,'render_word':0,'entry':0x177fa,'pixel_offset':[0,0],
                                  'world_anchor':'Same post-move actorX/Y as body, height0; separate ground projection4580 and scale conversion4716'}
                family['original_submission_order']=['body','shadow'];family['gallery_layer_order']=['shadow','body']
            elif family['entry']==0x16c16:
                family['ticks']=[1]
                family['timing_scope']='Single static pose shown once. Actual DBRA duration is unsigned actor.byte[0x46]+1, or121 when global.word[0x0090]==3.'
                family['duration_rule']={'counter_byte':0x46,'normal_ticks_min':1,'normal_ticks_max':256,
                                         'special_global_offset':0x10090,'special_global_value':3,'special_ticks':121,
                                         'source_range':[0x16c1a,0x16c48]}
        if 'aerial_variant' in family:
            addresses=[0x32296,0x322c6,0x32322,0x3239e,0x323b6,0x323d6]
            counts=[struct.unpack_from('>H',rom,address)[0] for address in addresses]
            family['counter_immediates']=[{'address':address,'word':word} for address,word in zip(addresses,counts)]
            family['ticks']=[counts[0],counts[1]+counts[2],counts[3],counts[4]+1,counts[4]+1,counts[5]]
            family['timing_scope']='Maximum preparation without early ball possession:48 updates. Actual contact can shorten or skip pose0; action controller owns that branch.'
            family['original_submission_order']=['body','shadow']
            family['gallery_layer_order']=['shadow','body']
            family['shadow']={'graphic_id':0x3d5,'render_word':0,'entry':0x177fa,'pixel_offset':[0,0],'world_anchor':'same current actor+6/+8 ground anchor as the body; bodyheight ignored by both original callers'}
    body_bases=list(struct.unpack_from('>3H',rom,0x1562c))
    ids.update(base+pose*8+direction for base in body_bases for pose in range(10) for direction in range(8))
    ids.add(0x3d5)
    goal=goal_metadata(rom);goal_ids=goal_graphic_ids(goal)
    ids.update(goal_ids)
    official_ids.update(goal_graphic_ids(goal,official=True))
    new_family_ids=set(ids)|official_ids
    walk=json.loads((ROOT/'build/pwrgoal/walk-animations/atlases/atlases.json').read_text())
    keeper=json.loads((ROOT/'build/pwrgoal/keeper-animations/atlases/atlases.json').read_text())
    match=json.loads((ROOT/'build/pwrgoal/match-animations/atlases/atlases.json').read_text())
    support=set(map(int,walk['graphics']))|set(map(int,keeper['render_variants']['6']['graphics']))|set(map(int,match['render_variants']['6']['graphics']))
    ids|=support
    indicators=export_indicator_gallery(rom,indices,palette,restart_indicator_metadata(rom),out)
    indicator_ids=set(map(int,indicators['graphics']))
    variants={};pages=[]
    for word in WORDS:
        graphics,page=_pack(rom,indices,palette,ids|indicator_ids|official_ids if word==0 else ids,word,directory,atlas_width=4096)
        variants[str(word)]={'render_word':word,'graphics':graphics};pages.append(page)
    manifest={'program_sha256':hashlib.sha256(rom[:0x100000]).hexdigest(),
              'palette_source':'captures/walk-controlled-001/frame-002580-palette.bin',
              'palette_sha256':hashlib.sha256(palette).hexdigest(),'screen_flip':True,'pen_mask':63,
              'render_variants':variants,'atlases':pages,'families':families,
              'contact_body':{'base_table':0x1562c,'bases':body_bases,'phase_limit':80,'offset_routine':0xdad4,
                              'overlay_phase':'ae/af oscillates0,1,2,1 with12 updates perphase; b2 uses originaldecrement.',
                              'offset_coordinates':'Offsets are original projected coordinates. Subtract pixel_dx/dy when using these screen_flip=true atlases.'},
              'distinct_graphic_ids':len(ids|indicator_ids|official_ids),'ai_family_graphic_ids':len(new_family_ids),
              'official_graphic_ids':len(official_ids),'official_render_words':[0],
              'goal_programs':goal,'goal_program_graphic_ids':len(goal_ids),
              'restart_indicators':indicators,'restart_indicator_graphic_ids':len(indicator_ids),
              'existing_support_graphic_ids':len(support),'rendered_images':sum(len(v['graphics']) for v in variants.values()),
              'clock_hz':{'numerator':FRAME_RATE.numerator,'denominator':FRAME_RATE.denominator},
              'scope':'Original AI/contact/lob-pass, complete32bd8 contact-action, standing aerial body/shadow, ground-duel action/recovery, both victim falling/prone/get-up routes original corner approach/aim/65-or59-update kick sequences, and complete31c52/31f16 high-ball action examples with all six original body slots and shared recovery, with existing walking, receiving and kickoff support for both teams, including flipped variants and the original enlarged fourth table bases. Reaction/contact/high-ball-action world height is separate metadata; gallery poses retain native image pivots without a world-height projection. Fixed captured palette; no full camera or sprite-priority reconstruction.'}
    (directory/'atlases.json').write_text(json.dumps(manifest,indent=2)+'\n')
    write_goal_index(goal,manifest,keeper,out)
    timed=examples(rom,families)
    examples_data={'source':'C animationtick for ordinary/contact/slow/static families; ROM DBRA durations for lob/pass/ground/reaction clips; C aerial image selection with original instruction counter immediates for the maximum preparation route. Both reaction heights follow original live-D4 arithmetic. Complete32bd8 contact-action uses its C image helper and signature-checked original counters/world-height arithmetic. Restart approach/adjust examples use the tested10d24/10d7c helpers at speed20; complete corner clips use literal e3be/e3ec counts and offsets with the original initial predecrement and release marker. Complete high-ball examples use tested31e82/321d0 image selection, original input-facing/recovery-facing maps, signature-checked counters and29 nonnegative integrator draws; the no-early-contact timing is separately compared to complete original action scenarios. World heights are metadata, never pixel offsets.',
                   'speed_word':20,'projected_scale_word':0,'initial_phase':0,'examples':timed,
                   'C_source_sha256':hashlib.sha256((ROOT/'logic/recovered_ai_animation.c').read_bytes()).hexdigest()}
    (out/'examples.json').write_text(json.dumps(examples_data,separators=(',',':'))+'\n')
    from tools.verify_sprite_captures import read_png_rgba
    decoded={page['file']:read_png_rgba(directory/page['file']) for page in pages};checked=0
    for word,variant in variants.items():
        for item in variant['graphics'].values():
            width,height,pixels=decoded[item['atlas']];x,y,w,h=item['rect']
            assert min(x,y)>=0 and x+w<=width and y+h<=height
            crop=b''.join(pixels[((y+row)*width+x)*4:((y+row)*width+x+w)*4] for row in range(h))
            assert hashlib.sha256(crop).hexdigest()==item['native_rgba_sha256']
            assert item['render_word']==int(word);checked+=1
    for graphic,item in indicators['graphics'].items():
        width,height,rgba=read_png_rgba(out/item['file'])
        assert [width,height]==[item['width'],item['height']]
        assert hashlib.sha256(rgba).hexdigest()==item['native_rgba_sha256']==variants['0']['graphics'][graphic]['native_rgba_sha256']
    lookups=0
    for frames in timed.values():
        for layers in frames:
            for image in layers:
                for word in WORDS:
                    assert str(image['graphic_id']) in variants[str(image.get('render_word',word))]['graphics'];lookups+=1
    goal_lookups=0
    for name,program in goal['programs'].items():
        target=keeper['render_variants'] if name.startswith('other_keeper_') else variants
        for base in program['bases']:
            for entry in program['entries']:
                for direction in range(program['directions']):
                    for offset in program.get('graphic_additive_offsets',[0]):
                        for word in program['render_words']:
                            graphic=(base+entry['pose_offset']+direction+offset)&65535
                            assert str(graphic) in target[str(word)]['graphics'];goal_lookups+=1
    for direct in goal['direct_graphics']:
        for word in direct['render_words']:
            assert str(direct['graphic_id']) in variants[str(word)]['graphics'];goal_lookups+=1
    report={'passed':True,'atlas_files_checked':len(pages),'atlas_crops_checked':checked,
            'restart_indicator_native_images_checked':len(indicator_ids),
            'timed_examples':len(timed),'example_frame_lookups':lookups,
            'goal_program_table_lookups_checked':goal_lookups,
            'scope':'Every RGBA crop checked against its native composite hash; all C/ROM example graphics resolve for all six renderwords. Runtime animation state compared separately with original instructions.'}
    (directory/'packing-validation.json').write_text(json.dumps(report,indent=2)+'\n')
    gallery(manifest,timed,out)
    return manifest,report

def gallery(manifest,timed,out):
    template='''<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Power Goal · AI-animaties</title><style>
body{margin:0;background:#111b23;color:#eef6fa;font:17px/1.6 system-ui}main{max-width:1000px;margin:auto;padding:32px 24px}h1{font-size:38px;line-height:1.2}p{color:#bbccd7}a{color:#a7d7ff}select,button{padding:9px 14px;background:#263a49;color:white;border:1px solid #587282;border-radius:7px;font:inherit;margin:5px}canvas{width:100%;max-width:720px;background:#183c2b;border-radius:12px;image-rendering:pixelated}.meta{font:14px/1.8 monospace}</style></head><body><main><p><a href="../../../START-HIER.html">Projectoverzicht</a> · <a href="../../../docs/ai-animation.md">Logica en bewijs</a> · <a href="restart-indicators.html">Hervattingsmarkeringen</a></p><h1>Spelers: acties, hoge ballen en hervattingen</h1><p>Oorspronkelijke beelden en timing voor bewegen, contact, formatie, lob/pas, de staande luchtbalactie, het grondduel, de complete contactactie en beide valreacties van de geraakte speler, gevolgd door liggen en opstaan, plus aanloop, richten, de twee originele hoekschopreeksen en de volledige hoge-balroutes vanaf 0x31c52 en 0x31f16. De contactanimatie bestaat uit een bewegend lichaam en een afzonderlijke laag met eigen duurteller en oorspronkelijke pixeloffsets.</p><div><label>Actie <select id="family"></select></label><label>Detail <select id="lod"><option>0</option><option>1</option><option selected>2</option></select></label><label>Richting <select id="direction"></select></label><label>Renderwoord <select id="word"><option>3</option><option>6</option><option>32771</option><option>32774</option></select></label><button id="play">Pauzeren</button></div><canvas id="stage" width="720" height="420"></canvas><p class="meta" id="meta"></p><p>De loopvoorbeelden gebruiken snelheid 20 en ongeschaalde pixeloffsets. Loopfase en contacttellers komen uit de C-kern; lob-/pasclips en grondduelclips gebruiken hun ROM-duurwoorden. De luchtbalvoorbeelden tonen de maximale voorbereiding van 48 updates met de oorspronkelijke tellers; werkelijk balcontact kan de eerste pose verkorten of overslaan. Het grondduel heeft zes poses van 3/3/4/17/6/6 updates en twee opstaaposes van 7/7 updates. De contactactie toont 4 start-, 10 sprong- en 6 herstelupdates, met een afzonderlijke grondschaduw tijdens de sprong. Beide valreacties duren 33 updates: 3/9/9/4/4/4; opstaan duurt 17/9/9 updates. De ligpose wordt hier eenmaal getoond, terwijl de spelcode de werkelijke ligduur bepaalt. Wereldhoogte bij de val staat apart in de metadata: deze gallery toont oorspronkelijke beeldankers zonder wereldprojectie. De hoofdactie projecteert het lichaam met hoogte en de schaduw op de grond; daarvoor mag wereldhoogte niet als pixeloffset worden gebruikt. De hoekschopreeksen duren 65 of 59 tekenupdates en geven de bal op update 30 of 24 vrij; de eerste duurteller wordt vóór het eerste beeld verlaagd. Hun aanloop- en richtvoorbeelden tonen één cyclus bij snelheid 20, niet de duur van een volledige hervatting. Voor die twee loopfamilies kiest de detailselector veldspeler of keeper met elk drie oorspronkelijke LOD-bases. De nieuwe hoge-balvoorbeelden tonen 86 of 85 lichaamsaanvragen inclusief landing en gedeeld herstel, gevolgd door de oorspronkelijke return in de volgende update. Het zijn referenties zonder vroeg balbezit: werkelijk contact bepaalt het contactvenster en de balvrijgave. Hun zes detailkeuzes bewaren drie normale en drie vergrote tabelwoorden, inclusief herhaalde bases. De gekozen invoerrichting loopt eerst door de oorspronkelijke facing-kaart; de tweede familie verandert die facing opnieuw voor het herstel. De grondschaduw hoort ook bij de voorbereiding en landing en verdwijnt in het gedeelde herstel. Een mislukte oorspronkelijke cliptest onderdrukt het aangepaste lichaam en zijn schaduwaanvraag samen; deze ankerweergave toont de beeldkandidaten. Bij de overige vierbasistabellen is detail 3 de vergrote variant. De doelpunt-looponderlaag gebruikt drie oorspronkelijke bases en kan door de spelcode worden gecombineerd met een afzonderlijke dad4-offsetlaag. De scheidsrechter gebruikt eigen fase- en richtingsvelden en altijd renderwoord 0. Zijn vroege cliptest bepaalt of de fase wordt bijgewerkt. Deze loopvoorbeelden tonen één cyclus bij snelheid 20, geen volledige doelpuntviering. De vaste achtergrond, schermvergroting en het vastgelegde palet zijn viewerkeuzes.</p></main><script>
const m=@@MANIFEST@@,sequences=@@SEQUENCES@@,canvas=document.querySelector('#stage'),ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
const family=document.querySelector('#family'),lod=document.querySelector('#lod'),dir=document.querySelector('#direction'),word=document.querySelector('#word');word.replaceChildren();for(const key of Object.keys(m.render_variants)){const o=document.createElement('option');o.value=key;o.textContent='0x'+Number(key).toString(16).padStart(4,'0');word.appendChild(o)}word.value='3';for(const [key,f] of Object.entries(m.families)){const o=document.createElement('option');o.value=key;o.textContent=f.label;family.appendChild(o)}for(let i=0;i<8;i++){const o=document.createElement('option');o.value=i;o.textContent=i;dir.appendChild(o)}
const images={};let tick=0,last=0,playing=true;function details(){const keep=lod.value,indices=m.families[family.value].details||[0,1,2];lod.replaceChildren();for(const index of indices){const o=document.createElement('option');o.value=String(index);o.textContent=m.families[family.value].detail_labels?.[index]??(indices.length===1?'Vaste beeldreeks':index===3?'3 (vergrote tabel)':String(index));lod.appendChild(o)}lod.value=indices.includes(Number(keep))?keep:String(indices.includes(2)?2:indices[0])}details();for(const e of [lod,dir])e.onchange=()=>{tick=0};family.onchange=()=>{details();tick=0};document.querySelector('#play').onclick=()=>{playing=!playing;document.querySelector('#play').textContent=playing?'Pauzeren':'Afspelen'};
function sequence(){return sequences[`${family.value}/${lod.value}/${dir.value}`]}
function draw(){const height=m.families[family.value].high_ball_action?560:420;if(canvas.height!==height){canvas.height=height;ctx.imageSmoothingEnabled=false}const frames=sequence(),layers=frames[tick%frames.length];ctx.fillStyle='#183c2b';ctx.fillRect(0,0,720,canvas.height);ctx.strokeStyle='#8ba996';ctx.beginPath();ctx.moveTo(20,350);ctx.lineTo(700,350);ctx.stroke();for(const layer of layers){const g=m.render_variants[layer.render_word??word.value].graphics[layer.graphic_id],r=g.rect,a=g.anchor;ctx.drawImage(images[g.atlas],...r,360-(a[0]+layer.pixel_dx)*3,350-(a[1]+layer.pixel_dy)*3,r[2]*3,r[3]*3)}document.querySelector('#meta').textContent=`Update ${tick%frames.length+1}/${frames.length} · ${layers.map(x=>'0x'+x.graphic_id.toString(16)).join(' + ')} · ${layers.length} laag/lagen`+(layers.some(x=>x.role==='body'&&x.world_height!==undefined)?' · wereldhoogte '+layers.find(x=>x.role==='body').world_height+' (ankerweergave)':'')+(m.families[family.value].release_draw_update===tick%frames.length+1?' · BAL VRIJ':'');}
function frame(now){if(!last)last=now;if(playing&&now-last>=1000*m.clock_hz.denominator/m.clock_hz.numerator){tick+=Math.floor((now-last)/(1000*m.clock_hz.denominator/m.clock_hz.numerator));last=now}if(!playing)last=now;draw();requestAnimationFrame(frame)}Promise.all(m.atlases.map(p=>new Promise((resolve,reject)=>{const i=new Image();i.onload=resolve;i.onerror=reject;i.src='atlases/'+p.file;images[p.file]=i}))).then(()=>requestAnimationFrame(frame));
</script></body></html>'''
    (out/'index.html').write_text(template.replace('@@MANIFEST@@',json.dumps(manifest,separators=(',',':'))).replace('@@SEQUENCES@@',json.dumps(timed,separators=(',',':'))))

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/ai-animations');a=p.parse_args()
    m,r=export((ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes(),(ROOT/'build/pwrgoal/assets/sprites/tiles.indices.bin').read_bytes(),
               (ROOT/'captures/walk-controlled-001/frame-002580-palette.bin').read_bytes(),a.out)
    print(json.dumps({'distinct_graphic_ids':m['distinct_graphic_ids'],'ai_family_graphic_ids':m['ai_family_graphic_ids'],'rendered_images':m['rendered_images'],'packing':r},indent=2))
if __name__=='__main__':main()
