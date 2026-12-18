#!/usr/bin/env python3
"""Verify a real visible keeper sequence against C, native sprite blocks and RGB.

Default window follows the observed airborne action at continuation0x1cf1a.
It uses the plain0x22996 interpreter and its actual render-word5, not a guessed
direction offset or airborne palette. The previous frame is drawn before the
stored frame/countdown advances; the hardware sprite buffer adds one frame.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT));sys.path.insert(0,str(ROOT/'scripts'))
from powergoal.animations import FRAME_RATE,_export_clip,_write_apng,read_sequence,render_graphic
from powergoal.frame_assets import export_frame_assets
from tools.verify_sprite_captures import read_png_rgba
from validate_walk_capture import sprite_pixel_owners
from validate_keeper_animation import Event

def word(data,offset):return struct.unpack_from('>H',data,offset)[0]
def longword(data,offset):return struct.unpack_from('>I',data,offset)[0]

def validate(args):
    rom=args.rom.read_bytes();indices=args.sprite_indices.read_bytes();offset=args.actor-0x400000
    tables={};states={};observations=[];entries=[];screen_frames=[]
    excluded=args.exclude_rect or []
    for x,y,w,h in excluded:
        if min(x,y)<0 or min(w,h)<=0 or x+w>320 or y+h>224:raise ValueError('Exclusion exceeds the captured 320x224 screen')
    args.out.mkdir(parents=True,exist_ok=True)
    for frame in range(args.first-1,args.last+2):
        stem=args.capture_dir/f'frame-{frame:06d}'
        states[frame]={'stem':stem,'ram':Path(str(stem)+'-workram.bin').read_bytes()}
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-visible-') as tmp:
        shared=Path(tmp)/'keeper.so'
        subprocess.run(['cc','-shared','-fPIC','-O2','-std=c11','-Wall','-Wextra','-Werror',
                        str(ROOT/'logic/recovered_keeper_animation.c'),'-o',str(shared)],check=True)
        library=C.CDLL(str(shared));fn=getattr(library,'powergoal_keeper_animation_plain_tick' if args.plain else 'powergoal_keeper_animation_tick')
        fn.argtypes=[C.POINTER(C.c_uint8),C.POINTER(C.c_uint8)];fn.restype=Event
        overlay_fn=library.powergoal_keeper_ball_plain_overlay
        overlay_fn.argtypes=fn.argtypes;overlay_fn.restype=Event
        program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        for frame in range(args.first,args.last+1):
            previous=states[frame-1]['ram'][offset:offset+256];actor=states[frame]['ram'][offset:offset+256]
            sequence=longword(actor,0xe6)&0xffffff
            if sequence!=longword(previous,0xe6)&0xffffff:raise AssertionError(f'Sequence changed before frame{frame}; use a bounded single-sequence window')
            if sequence not in tables:tables[sequence]=read_sequence(rom,sequence)
            # Projection and physical motion are caller work. Preserve current
            # draw arguments and substitute only the previous interpreter state.
            before=bytearray(actor);before[0x58:0x5c]=previous[0x58:0x5c]
            native=(C.c_uint8*256).from_buffer_copy(before)
            overlay=overlay_fn(native,program) if args.check_plain_overlay else None
            event=fn(native,program)
            if bytes(native)!=actor:raise AssertionError(f'Native sequence update mismatch at{frame}')
            if not event.requested:raise AssertionError(f'Keeper is outside original draw window at{frame}')
            stem=states[frame]['stem'];palette=Path(str(stem)+'-palette.bin').read_bytes()
            frame_dir=args.out/f'frame-{frame:06d}'
            snapshot=export_frame_assets(indices,palette,Path(str(stem)+'-sprites.bin').read_bytes(),frame_dir,capture_label=f'Keeper frame{frame}')
            meta,rgba=render_graphic(rom,indices,palette,event.graphic_id,render_word=event.render_word,
                                    screen_flip=snapshot['list']['flip_screen'],pen_mask=snapshot['list']['pen_mask'])
            placed=[p for p in meta['placements'] if p['tile_id']]
            left=min(p['x'] for p in placed);top=min(p['y'] for p in placed)
            right=max(p['x'] for p in placed)+16;bottom=max(p['y'] for p in placed)+16
            cropped=b''.join(rgba[(y*meta['width']+left)*4:(y*meta['width']+right)*4] for y in range(top,bottom))
            tile_ids=sorted(p['tile_id'] for p in placed);matches=[]
            for block in snapshot['blocks']:
                if block['assembled'] and sorted(block['tile_ids'])==tile_ids:
                    width,height,actual=read_png_rgba(frame_dir/block['file'])
                    if (width,height)==(right-left,bottom-top) and actual==cropped:matches.append(block['block_id'])
            if len(matches)!=1:raise AssertionError(f'Expected unique exact keeper block at{frame}; got{matches}, graphic{event.graphic_id:x}')
            _,_,layer=read_png_rgba(frame_dir/'sprite-layer.png')
            _,_,screen=read_png_rgba(Path(str(states[frame+1]['stem'])+'-screen.png'))
            owners=sprite_pixel_owners(snapshot['list'],indices,palette)
            selected_all=[pixel*4 for pixel,owner in enumerate(owners) if owner in matches]
            selected=[p for p in selected_all if not any(x<=((p//4)%320)<x+w and y<=((p//4)//320)<y+h for x,y,w,h in excluded)]
            exact=sum(layer[p:p+3]==screen[p:p+3] for p in selected)
            if not selected or exact!=len(selected):raise AssertionError(f'Visible pixels differ at{frame}: {exact}/{len(selected)}')
            observation={'frame':frame,'sequence_address':sequence,'previous_frame_index':word(previous,0x58),
                         'frame_index':word(actor,0x58),'countdown':word(actor,0x5a),
                         'graphic_id':event.graphic_id,'render_word':event.render_word,
                         'height':word(actor,10),'native_block_id':matches[0],'native_rgba_sha256':hashlib.sha256(rgba).hexdigest(),
                         'screen_frame':frame+1,'visible_pixels':len(selected),'exact_rgb_matches':exact,
                         'pixels_inside_excluded_rectangles':len(selected_all)-len(selected),
                         'state_matches_c':True,'native_block_matches':True,'all_pixels_match':True}
            if overlay is not None:
                # The frame renderer consumes/clears the queue head, but the
                # allocations from A5-0x16fa up to A5-0x1702 remain in RAM.
                ram=states[frame]['ram'];free=longword(ram,0xe8fe)
                if not 0x40e906<=free<=0x40fc00 or (free-0x40e906)%16:raise AssertionError('Unexpected original queue extent')
                nodes=[struct.unpack_from('>II4H',ram,address-0x400000) for address in range(0x40e906,free,16)]
                found=[]
                for draw in (overlay,event):
                    expected=(draw.graphic_id|(draw.render_word<<16),draw.projected_x,draw.projected_y,draw.draw_word_50,draw.sort_word_52)
                    matches_queue=[i for i,node in enumerate(nodes) if node[1:]==expected]
                    if len(matches_queue)!=1:raise AssertionError(('queue event differs',frame,expected,matches_queue))
                    found.append(matches_queue[0])
                if found[0]>=found[1]:raise AssertionError('Overlay/body allocation order differs')
                observation['original_queue_nodes_checked']=2
                observation['overlay_graphic_id']=overlay.graphic_id
                observation['queue_allocation_indices']=found
            observations.append(observation)
            if args.screen_animation:screen_frames.append(screen)
            entries.append({'index':len(entries),'graphic_id':event.graphic_id,'ticks':1,'capture_frame':frame,
                            'height':word(actor,10),'frame_index_before_draw':word(previous,0x58)})
            print(f'Frame{frame}: graphic{event.graphic_id:04x}, word{event.render_word:04x}, {exact} pixels exact',flush=True)
    report={'passed':True,'capture_directory':str(args.capture_dir),'actor_address':args.actor,
            'routine':hex(0x22996 if args.plain else 0x228e2),'first_frame':args.first,'last_frame':args.last,
            'program_sha256':hashlib.sha256(rom[:0x100000]).hexdigest(),
            'observations':observations,'state_updates_checked':len(observations),
            'distinct_drawn_frame_indices':sorted({o['previous_frame_index'] for o in observations}),
            'exact_rgb_comparisons':sum(o['exact_rgb_matches'] for o in observations),
            'all_checks_passed':True,
            'excluded_screen_rectangles':excluded,
            'exclusion_scope':'Whole predeclared rectangles, independent of pixel comparison; native sprite-block comparisons still cover the complete sprite',
            'pixels_inside_excluded_rectangles':sum(o['pixels_inside_excluded_rectangles'] for o in observations),
            'original_queue_nodes_checked':sum(o.get('original_queue_nodes_checked',0) for o in observations),
            'scope':'Observed real keeper animation state, complete native sprite blocks and compared screen pixels outside predeclared exclusions. Caller decisions/physics remain external. Complete initialized table timing is established only when the explicit completion field below is true.'}
    first_actor=states[args.first-1]['ram'][offset:offset+256];last_actor=states[args.last]['ram'][offset:offset+256]
    table=tables[observations[0]['sequence_address']]
    report['complete_initialized_table_sequence']=(len(tables)==1 and word(first_actor,0x58)==0 and word(first_actor,0x5a)==table['entries'][0]['countdown'] and table['cycle_ticks']==len(observations) and (word(last_actor,0x58)==0xffff if table['termination']=='terminal_flag' else word(last_actor,0x58)==0 and word(last_actor,0x5a)==table['entries'][0]['countdown']))
    if args.screen_animation:
        _write_apng(args.out/'captured-screen.png',320,224,screen_frames,[1]*len(screen_frames),False)
        report['screen_animation']='captured-screen.png'
    words={o['render_word'] for o in observations};first_palette=Path(str(states[args.first]['stem'])+'-palette.bin').read_bytes()
    if len(words)==1 and all(hashlib.sha256(render_graphic(rom,indices,first_palette,o['graphic_id'],render_word=o['render_word'])[1]).hexdigest()==o['native_rgba_sha256'] for o in observations):
        sequence={'routine_address':0x22996 if args.plain else 0x228e2,'entries':entries,'termination':'terminal_flag','cycle_ticks':len(entries),
                  'clock_hz':{'numerator':FRAME_RATE.numerator,'denominator':FRAME_RATE.denominator},
                  'scope':'Captured actual action window; plays once rather than pretending to be a complete looping sequence'}
        clip=_export_clip(rom,indices,first_palette,sequence,args.out/'captured-action',render_word=next(iter(words)),label=args.label)
        clip['status']='Every animation state update, complete native sprite block and compared screen pixel outside declared exclusions matches the original capture'
        (args.out/'captured-action/animation.json').write_text(json.dumps(clip,indent=2)+'\n')
        report['exported_sequence']='captured-action/animation.json'
    (args.out/'validation.json').write_text(json.dumps(report,indent=2)+'\n')
    return report

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture-dir',type=Path,default=ROOT/'captures/keeper-visible-001')
    parser.add_argument('--rom',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--sprite-indices',type=Path,default=ROOT/'build/pwrgoal/assets/sprites/tiles.indices.bin')
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper-animations/runtime-validation')
    parser.add_argument('--actor',type=lambda x:int(x,0),default=0x4138c8)
    parser.add_argument('--first',type=int,default=1544);parser.add_argument('--last',type=int,default=1572)
    parser.add_argument('--plain',action=argparse.BooleanOptionalAction,default=True)
    parser.add_argument('--exclude-rect',type=lambda x:tuple(map(int,x.split(','))),action='append',help='Predeclared screen rectangle x,y,w,h outside RGB comparison; complete native sprites are still checked')
    parser.add_argument('--check-plain-overlay',action='store_true',help='Compare both draw events to real completed-frame queue allocations')
    parser.add_argument('--screen-animation',action='store_true',help='Package all compared MAME screen frames in a one-shot APNG')
    parser.add_argument('--label',default='Original keeper · verified visible action window')
    args=parser.parse_args();result=validate(args)
    print(json.dumps({key:value for key,value in result.items() if key!='observations'},indent=2))
