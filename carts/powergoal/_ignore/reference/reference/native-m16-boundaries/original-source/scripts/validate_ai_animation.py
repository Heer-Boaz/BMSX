#!/usr/bin/env python3
"""Compare AI draw routing and animation state against original MC68020 code.

Projection, sprite allocation and sound publication are explicit boundaries.
The original routing, byte/word counters, table selection and overlay placement
execute unchanged. Reports separate these state tests from a full F3 renderer.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib
import json
from pathlib import Path
import random
import struct
import subprocess
import tempfile
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
HASH='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
ACTOR=0x4124c8;OTHER=0x4130c8;TEAM=0x4139c8;STACK=0x41f800;STOP=0x7fff0

class Image(C.Structure):
    _fields_=[('graphic_id',C.c_uint16),('pixel_dx',C.c_int16),('pixel_dy',C.c_int16)]
class Result(C.Structure):
    _fields_=[('external_entry',C.c_uint32),('render_word',C.c_uint16),('sound_command',C.c_uint16),
              ('count',C.c_uint8),('wait_ticks',C.c_uint8),('images',Image*2)]
class AerialResult(C.Structure):
    _fields_=[('body_graphic_id',C.c_uint16),('body_render_word',C.c_uint16),
              ('shadow_graphic_id',C.c_uint16),('shadow_render_word',C.c_uint16),
              ('body_visible',C.c_uint8)]
class ContactActionResult(C.Structure):
    _fields_=[('body_graphic_id',C.c_uint16),('body_render_word',C.c_uint16),
              ('shadow_graphic_id',C.c_uint16),('shadow_render_word',C.c_uint16),
              ('body_visible',C.c_uint8),('shadow_requested',C.c_uint8)]
class HighBallResult(C.Structure):
    _fields_=[('external_entry',C.c_uint32),('scale_for_conversion',C.c_uint32),
              ('body_graphic_id',C.c_uint16),('body_render_word',C.c_uint16),
              ('shadow_graphic_id',C.c_uint16),('shadow_render_word',C.c_uint16),
              ('body_visible',C.c_uint8),('shadow_requested',C.c_uint8)]

def w16(b,o,v):struct.pack_into('>H',b,o,v&65535)
def w32(b,o,v):struct.pack_into('>I',b,o,v&0xffffffff)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def validate(program,output):
    import unicorn
    from unicorn import m68k_const as k
    rom=program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==HASH
    base=Path(ROOT/'captures/ai-receiver-001/before0000-workram.bin').read_bytes()
    uc=unicorn.Uc(unicorn.UC_ARCH_M68K,unicorn.UC_MODE_BIG_ENDIAN)
    uc.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(0x400000,0x20000)
    for pc in (0x4580,0x45fa,0x4730,0x4716,0x31a0,0x3220,0x1886):uc.mem_write(pc,b'\x4e\x75')
    mode='';visible=1;enlarged=0;scale=0;events=[];sounds=[];writes=[];unexpected=[];projections=[]
    restart_x=restart_y=0;raw_draws=[];restart_selector_rows=[];goal_selector_rows=[];official_selector_rows=[]
    high_x=high_y=high_scale=0;high_scale_calls=[];high_selector_rows=[]
    ends={0x156f0,0x15634,0x1563c,0x32d26,0x32bd8}
    def code(em,address,size,_):
        if mode=='route' and address in ends:em.emu_stop();return
        if address in (0x4580,0x45fa):
            projections.append((address,*(em.reg_read(getattr(k,'UC_M68K_REG_D'+str(n)))&65535 for n in (2,3,4))))
            if mode=='high-ball-images':
                em.reg_write(k.UC_M68K_REG_D0,high_scale if address==0x45fa else 0x18ff0)
                em.reg_write(k.UC_M68K_REG_D2,high_x if address==0x45fa else (high_x+17)&65535)
                em.reg_write(k.UC_M68K_REG_D3,high_y if address==0x45fa else (high_y+31)&65535)
            else:
                em.reg_write(k.UC_M68K_REG_D0,0x10000 if enlarged else 0x30000)
                em.reg_write(k.UC_M68K_REG_D2,restart_x if mode=='restart-images' else 0 if visible else 500)
                em.reg_write(k.UC_M68K_REG_D3,restart_y if mode=='restart-images' else 0)
            em.reg_write(k.UC_M68K_REG_D4,scale)
            em.reg_write(k.UC_M68K_REG_A0,0x1234)
        elif mode=='high-ball-images' and address in (0x4730,0x4716):
            high_scale_calls.append((address,em.reg_read(k.UC_M68K_REG_D0)&0xffffffff))
            em.reg_write(k.UC_M68K_REG_D4,0x8192 if address==0x4730 else 0x4060)
            em.reg_write(k.UC_M68K_REG_A0,0x2345 if address==0x4730 else 0x3456)
        elif address in (0x31a0,0x3220):
            d0=em.reg_read(k.UC_M68K_REG_D0)
            events.append((d0&65535,d0>>16,em.reg_read(k.UC_M68K_REG_D2)&65535,
                           em.reg_read(k.UC_M68K_REG_D3)&65535))
            raw_draws.append((*events[-1],em.reg_read(k.UC_M68K_REG_D4)&65535,
                              em.reg_read(k.UC_M68K_REG_A0)&65535))
        elif address==0x1886:
            sp=em.reg_read(k.UC_M68K_REG_A7)
            sounds.append(int.from_bytes(em.mem_read(sp+4,2),'big'))
        elif address==0x974:em.emu_stop()
    uc.hook_add(unicorn.UC_HOOK_CODE,code)
    allowed=[]
    def write(em,access,address,size,value,_):
        writes.append((address,size))
        if not any(start<=address and address+size<=end for start,end in allowed):
            unexpected.append((address,size,value));em.emu_stop()
    uc.hook_add(unicorn.UC_HOOK_MEM_WRITE,write)
    rng=random.Random(0x9517aa4);counts=Counter();write_count=draw_count=0;targets=Counter()
    source_files=[ROOT/'logic/recovered_ai_animation.c',ROOT/'logic/recovered_walk_animation.c']
    provenance=source_snapshot(ROOT,source_files,Path(__file__))
    with tempfile.TemporaryDirectory(prefix='powergoal-ai-animation-') as td:
        so=Path(td)/'animation.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',
                        str(ROOT/'logic/recovered_ai_animation.c'),str(ROOT/'logic/recovered_walk_animation.c'),
                        '-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);romc=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        lib.powergoal_ai_animation_route.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint32]
        lib.powergoal_ai_animation_route.restype=C.c_uint32
        lib.powergoal_ai_animation_tick.argtypes=[ptr,ptr,C.c_uint32,C.c_uint32,C.c_uint16,C.c_uint8,C.c_uint8,C.c_uint16]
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
        lib.powergoal_ai_contact_offset.argtypes=[ptr,C.c_uint16,C.c_uint16,C.c_uint16,C.c_uint16,C.POINTER(C.c_int16),C.POINTER(C.c_int16)]

        def setup(data):
            w32(data,STACK-0x400000,STOP)
            uc.mem_write(0x400000,bytes(data))
            for name in ('D0','D1','D2','D3','D4','D5','D6','D7','A0','A1','A2','A3','A4','A5','A6'):
                uc.reg_write(getattr(k,'UC_M68K_REG_'+name),0)
            uc.reg_write(k.UC_M68K_REG_SR,0x2000)
            uc.reg_write(k.UC_M68K_REG_A2,ACTOR);uc.reg_write(k.UC_M68K_REG_A5,0x410000)
            uc.reg_write(k.UC_M68K_REG_A7,STACK);events.clear();sounds.clear();writes.clear();unexpected.clear();projections.clear();raw_draws.clear();high_scale_calls.clear()

        def compare(native,ignore_projection=False):
            original=bytearray(uc.mem_read(0x400000,0x20000));expected=bytes(native)
            original[STACK-0x400000-128:STACK-0x400000+4]=expected[STACK-0x400000-128:STACK-0x400000+4]
            if ignore_projection:original[ACTOR-0x400000+0x4c:ACTOR-0x400000+0x58]=expected[ACTOR-0x400000+0x4c:ACTOR-0x400000+0x58]
            if bytes(original)!=expected:
                bad=[i for i,(a,b) in enumerate(zip(original,expected)) if a!=b]
                raise AssertionError(('RAM',mode,[hex(0x400000+i) for i in bad[:16]]))
            assert not unexpected,unexpected

        for selector in range(4):
            for n in range(384):
                data=bytearray(base);a=ACTOR-0x400000;o=OTHER-0x400000
                w32(data,a+0x66,TEAM);data[TEAM-0x400000+0x19]=rng.choice((0,0,0,1,255))
                data[a+0xfd]=rng.choice((0,0,0,1,0x7f,0x80,255));data[a+0x60]=rng.choice((0,0,1,2,255))
                w16(data,a+0x7e,rng.randrange(256));w16(data,a+0x5e,rng.randrange(256));w16(data,o+0x5e,rng.randrange(256))
                for off in (0x46,0x48):data[o+off]=rng.randrange(256)
                data[a+0x46]=rng.randrange(256);w16(data,0x8114,rng.randrange(65536))
                w16(data,0x13b84,rng.choice((0,23,24,25,32,0x7fff,0x8000,0xffff)))
                setup(data);mode='route'
                allowed[:]=[(ACTOR+0x60,ACTOR+0x61),(ACTOR+0xfd,ACTOR+0xfe),(OTHER+0xfd,OTHER+0xfe)]
                uc.reg_write(k.UC_M68K_REG_D0,selector);uc.reg_write(k.UC_M68K_REG_A0,OTHER)
                native=(C.c_uint8*len(data)).from_buffer_copy(data)
                target=lib.powergoal_ai_animation_route(native,ACTOR,selector,OTHER)
                uc.emu_start(0x17aa4,STOP,count=1000)
                assert uc.reg_read(k.UC_M68K_REG_PC)==target,(selector,n,hex(uc.reg_read(k.UC_M68K_REG_PC)),hex(target))
                compare(native);counts['routing']+=1;targets[f'0x{target:x}']+=1;write_count+=len(writes)

        for entry in (0x156f0,0x15634,0x1563c,0x32d26,0x32ddc,0x32e78):
            for n in range(288):
                data=bytearray(base);a=ACTOR-0x400000;lod=n%3
                visible=0 if n%7==0 else 1;enlarged=(n//3)%2;scale=rng.choice((0,0x8080,0xffff,0x0180,0x8001,0xff00,0x00ff))
                w16(data,0xfc48,lod);w16(data,a+0x20,rng.choice((3,6,0x8003,0x8006)))
                w16(data,a+0x58,rng.randrange(80));w16(data,a+0x88,rng.choice((0,1,9,10,31,255,0x7fff,0x8000,0xffff)))
                w16(data,a+0x5e,rng.randrange(65536));w16(data,a+0x22,rng.choice((9,0x13,0x1e)))
                data[a+1]=rng.choice((1,0x41,0x81,0xc1));data[0x10842]=rng.choice((0,40,255))
                w16(data,a+0xb0,rng.choice((0,1,512,65535)))
                data[a+0xae]=rng.choice((0,1,2,3,255));data[a+0xaf]=rng.choice((0,255))
                w16(data,a+0xb2,rng.choice((0,1,12,65535)))
                setup(data);mode='animation'
                allowed[:]=[(ACTOR+0x4c,ACTOR+0x5a),(ACTOR+0xae,ACTOR+0xb4),
                            (0x410842,0x410843),(STACK-128,STACK+4)]
                native=(C.c_uint8*len(data)).from_buffer_copy(data)
                result=lib.powergoal_ai_animation_tick(native,romc,ACTOR,entry,lod,visible,enlarged,scale)
                uc.emu_start(entry,STOP,count=3000)
                assert uc.reg_read(k.UC_M68K_REG_PC)==0x974,(hex(entry),n,hex(uc.reg_read(k.UC_M68K_REG_PC)),unexpected)
                assert int.from_bytes(uc.mem_read(uc.reg_read(k.UC_M68K_REG_A7)+4,2),'big')==1
                assert not result.external_entry and result.wait_ticks==1
                expected=[(i.graphic_id,result.render_word,(i.pixel_dx+(0 if visible else 500))&65535,i.pixel_dy&65535) for i in result.images[:result.count]]
                assert events==expected,('draw',hex(entry),n,lod,visible,enlarged,scale,events,expected)
                assert sounds==([result.sound_command] if result.sound_command else []),('sound',sounds,result.sound_command)
                compare(native,True);counts[f'animation_0x{entry:x}']+=1;write_count+=len(writes);draw_count+=len(events)

        # Original3244e includes the real179d0 body selection and177fa shadow.
        # Projection/queues are the only stubs: mode, pose, facing and enlarged
        # LOD selection all execute their unchanged original instructions.
        def aerial_case(group,variant,pose,facing,lod,body_visible,large,word):
            nonlocal mode,visible,enlarged,scale,write_count,draw_count
            data=bytearray(base);a=ACTOR-0x400000
            w16(data,0xfc48,lod);w16(data,a+0x20,word)
            w16(data,a+0x5a,pose);w16(data,a+0x5e,facing);data[a+0x8a]=variant
            visible=body_visible;enlarged=large;scale=0x8080
            setup(data);mode='aerial-images'
            allowed[:]=[(ACTOR+0x4c,ACTOR+0x58),(STACK-128,STACK+4)]
            native=(C.c_uint8*len(data)).from_buffer_copy(data)
            result=lib.powergoal_ai_aerial_images(native,romc,ACTOR,lod,visible,enlarged)
            uc.emu_start(0x3244e,STOP,count=1000)
            assert uc.reg_read(k.UC_M68K_REG_PC)==STOP
            assert result.body_visible==visible
            expected=[]
            x=0 if visible else 500
            if visible:expected.append((result.body_graphic_id,result.body_render_word,x,0))
            else:assert result.body_graphic_id==result.body_render_word==0
            expected.append((result.shadow_graphic_id,result.shadow_render_word,x,0))
            assert events==expected,('aerial draw',variant,pose,facing,lod,visible,enlarged,events,expected)
            assert expected[-1][0:2]==(0x3d5,0)
            assert not sounds and bytes(native)==bytes(data)
            compare(native,True);counts[group]+=1;write_count+=len(writes);draw_count+=len(events)
        for variant in range(4):
            for pose in range(6):
                for facing in range(0,256,32):
                    for lod in range(3):
                        for large in (0,1):
                            for body_visible in (0,1):
                                angle=(facing+(0,15,16,31)[(pose+lod)%4])&255
                                word=(0,3,6,0x8000,0x8003,0x8006)[(pose+variant)%6]
                                aerial_case('aerial_body_shadow',variant,pose,angle,lod,body_visible,large,word)
        for n in range(192):
            aerial_case('aerial_word_overflow',n%4,rng.randrange(65536),rng.randrange(65536),n%3,(n//3)%2,(n//6)%2,rng.randrange(65536))

        # Original32d02 calls either XYZ17960+ground shadow177fa or ground1796e.
        # The complete direct-ID/facing/clipping paths remain original. These
        # read-only image arguments do not advance the separate32bd8 action.
        def contact_action_case(group,pose,facing,body_visible,word):
            nonlocal mode,visible,enlarged,scale,write_count,draw_count
            data=bytearray(base);a=ACTOR-0x400000
            world=[rng.randrange(65536) for _ in range(3)]
            for offset,value in zip((6,8,10),world):w16(data,a+offset,value)
            w16(data,a+0x5a,pose);w16(data,a+0x5e,facing);w16(data,a+0x20,word)
            visible=body_visible;enlarged=0;scale=0x8080
            setup(data);mode='contact-action-images'
            allowed[:]=[(ACTOR+0x4c,ACTOR+0x58),(STACK-128,STACK+4)]
            native=(C.c_uint8*len(data)).from_buffer_copy(data)
            result=lib.powergoal_ai_contact_action_images(native,ACTOR,visible)
            uc.emu_start(0x32d02,STOP,count=1000)
            assert uc.reg_read(k.UC_M68K_REG_PC)==STOP and uc.reg_read(k.UC_M68K_REG_A7)==STACK+4
            assert result.body_visible==visible and result.shadow_requested==(pose==0)
            x=0 if visible else 500;expected=[]
            if visible:expected.append((result.body_graphic_id,result.body_render_word,x,0))
            else:assert result.body_graphic_id==result.body_render_word==0
            if result.shadow_requested:expected.append((result.shadow_graphic_id,result.shadow_render_word,x,0))
            else:assert result.shadow_graphic_id==result.shadow_render_word==0
            assert events==expected,('contact action draw',pose,facing,visible,events,expected)
            assert [v[0] for v in projections]==([0x45fa,0x4580] if pose==0 else [0x4580])
            assert all(v[1:3]==tuple(world[:2]) for v in projections)
            if pose==0:assert projections[0][3]==world[2]
            assert not sounds and bytes(native)==bytes(data)
            compare(native,True);counts[group]+=1;write_count+=len(writes);draw_count+=len(events)
        for pose in (0,3):
            for facing in range(256):
                for body_visible in (0,1):
                    contact_action_case('contact_action_body_shadow',pose,facing,body_visible,
                                        (0,3,6,0x8000,0x8003,0x8006)[facing%6])
        words=(0,1,2,3,7,8,0x1fff,0x2000,0x2001,0x3fff,0x4000,0x7fff,0x8000,0x8001,0xfffe,0xffff)
        for pose in words:
            for facing in words:
                for body_visible in (0,1):
                    contact_action_case('contact_action_word_edges',pose,facing,body_visible,rng.randrange(65536))

        for lod in range(3):
            for n in range(256):
                facing=n;phase=(n%10)*8;scale=rng.choice((0,0x8080,0xffff,0x00ff,0xff00,0x0101))
                data=bytearray(base);a=ACTOR-0x400000;w16(data,0xfc48,lod);w16(data,a+0x5e,facing);w16(data,a+0x58,phase)
                setup(data);mode='offset';allowed[:]=[(STACK-128,STACK+4)]
                uc.reg_write(k.UC_M68K_REG_D2,0);uc.reg_write(k.UC_M68K_REG_D3,0);uc.reg_write(k.UC_M68K_REG_D4,scale)
                x=C.c_int16();y=C.c_int16();lib.powergoal_ai_contact_offset(romc,lod,facing,phase,scale,C.byref(x),C.byref(y))
                uc.emu_start(0xdad4,STOP,count=1000)
                assert uc.reg_read(k.UC_M68K_REG_PC)==STOP
                assert (uc.reg_read(k.UC_M68K_REG_D2)&65535,uc.reg_read(k.UC_M68K_REG_D3)&65535)==(x.value&65535,y.value&65535)
                compare((C.c_uint8*len(data)).from_buffer_copy(data));counts['contact_offset']+=1;write_count+=len(writes)

        # M11 helpers retain the unmodified10dd6/10dee clipping branches.
        # Only4580/4730 and sprite allocation are explicit boundaries. The
        # phase/speed writes happen before clipping, unlike the ordinary AI
        # loop helper above. Existing M10 cases run first with unchanged RNG.
        def restart_case(group,entry,lod,flag,facing,phase,speed,word,x,y,base_word):
            nonlocal mode,scale,restart_x,restart_y,write_count,draw_count
            data=bytearray(base);a=ACTOR-0x400000
            w16(data,0xfc48,lod);data[a+1]=(data[a+1]&0xdf)|flag
            for off,value in ((0x5e,facing),(0x58,phase),(0x88,speed),(0x20,word)):w16(data,a+off,value)
            setup(data);mode='restart-images';restart_x=x&65535;restart_y=y&65535;scale=0x8080
            allowed[:]=[(STACK-128,STACK+4)]
            if entry!=0x10dd6:allowed.extend(((ACTOR+4,ACTOR+6),(ACTOR+0x4c,ACTOR+0x5a)))
            native=(C.c_uint8*len(data)).from_buffer_copy(data);actor=C.cast(C.byref(native,a),ptr)
            if entry==0x10dd6:
                result=lib.powergoal_ai_restart_body(actor,base_word,restart_x,restart_y)
            else:
                result=lib.powergoal_ai_restart_walk_tick(actor,romc,entry,lod,restart_x,restart_y)
            uc.reg_write(k.UC_M68K_REG_D0,base_word)
            uc.reg_write(k.UC_M68K_REG_D2,restart_x);uc.reg_write(k.UC_M68K_REG_D3,restart_y)
            uc.reg_write(k.UC_M68K_REG_D4,scale);uc.reg_write(k.UC_M68K_REG_A0,0x1234)
            uc.reg_write(k.UC_M68K_REG_D6,0x89abcdef)
            uc.emu_start(entry,STOP,count=1000)
            assert uc.reg_read(k.UC_M68K_REG_PC)==STOP and uc.reg_read(k.UC_M68K_REG_A7)==STACK+4
            assert not result.external_entry and result.wait_ticks==result.sound_command==0
            visible_expected=((restart_x+224)&65535)<448 and ((restart_y+112)&65535)<368
            assert result.count==int(visible_expected)
            expected=[(i.graphic_id,result.render_word,restart_x,restart_y,scale,0x1234)
                      for i in result.images[:result.count]]
            assert raw_draws==expected,('restart raw draw',hex(entry),lod,flag,facing,phase,speed,x,y,raw_draws,expected)
            if group=='restart_walk_phase_and_selectors' and phase==speed==x==y==0:
                restart_selector_rows.append({'entry':hex(entry),'LOD':lod,'actor_byte1_bit5':bool(flag),
                                              'facing_word':facing,'original_graphic_id':raw_draws[0][0],
                                              'original_base_word':(raw_draws[0][0]-((facing+16)&255)//32)&65535})
            if group=='goal_underlay_phase_and_selectors' and phase==speed==x==y==0:
                goal_selector_rows.append({'entry':hex(entry),'LOD':lod,'actor_byte1_bit5':bool(flag),
                                           'facing_word':facing,'original_graphic_id':raw_draws[0][0],
                                           'original_base_word':(raw_draws[0][0]-((facing+16)&255)//32)&65535})
            assert not sounds and len(projections)==int(entry!=0x10dd6)
            expected_ram=bytearray(bytes(native))
            if entry==0x10dd6:
                assert bytes(native)==bytes(data) and uc.reg_read(k.UC_M68K_REG_D6)==0x89abcdef
            else:
                written_phase=struct.unpack_from('>H',expected_ram,a+0x58)[0]
                assert uc.reg_read(k.UC_M68K_REG_D6)==((written_phase&0xff00)|(written_phase&0xf8))>>2
                w16(expected_ram,a+0x4c,restart_x);w16(expected_ram,a+0x4e,restart_y)
                w32(expected_ram,a+0x54,0x10000 if enlarged else 0x30000)
            compare(expected_ram)
            counts[group]+=1;write_count+=len(writes);draw_count+=len(events)

        for high in (0,0x1200,0xff00):
            for low in range(256):
                for x in (0,224):
                    restart_case('restart_body_low_byte_facing',0x10dd6,0,0,high|low,0,0,
                                 (0,3,6,0x8000,0x8003,0x8006)[low%6],x,0,
                                 (0x9dc,0xd62,0x1281,0xffff)[low%4])
        for entry in (0x10d24,0x10d7c):
            for lod in range(3):
                for flag in (0,0x20):
                    for phase in (0,7,8,79,80,0x7fff,0xfffe,0xffff):
                        for speed in (0,7,8,16,20,255,0x7fff,0x8000,0xffff):
                            for x in (0,224):
                                restart_case('restart_walk_phase_and_selectors',entry,lod,flag,0xffef,
                                             phase,speed,0x8006,x,0,0)
        for entry in (0x10dd6,0x10d24,0x10d7c):
            for x in (-32768,-225,-224,-223,0,223,224,225,32767,65535):
                for y in (-32768,-113,-112,-111,0,255,256,257,32767,65535):
                    restart_case('restart_unsigned_clip_edges',entry,2,0x20,0xabff,79,8,0x8031,x,y,0xffff)
        for n in range(256):
            restart_case('restart_seeded_words', (0x10dd6,0x10d24,0x10d7c)[n%3],n%3,(n%2)*0x20,
                         rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),
                         rng.randrange(65536),rng.randrange(65536),rng.randrange(65536))

        # M12 custom XYZ image helpers. Unlike the earlier3244e caller,
        # clipping suppresses BOTH the body and its ground-shadow call.
        # The complete45fa source scale selects six-word table entries even
        # atLOD0; its enlarged value is observed at the4730 call boundary.
        # All existing M11 cases above keep their previous order and RNG.
        def high_ball_case(group,entry,lod,source_scale,pose,facing,word,x,y):
            nonlocal mode,scale,high_x,high_y,high_scale,write_count,draw_count
            data=bytearray(base);a=ACTOR-0x400000
            world=[rng.randrange(65536) for _ in range(3)]
            for offset,value in zip((6,8,10),world):w16(data,a+offset,value)
            w16(data,0xfc48,lod)
            for offset,value in ((0x5a,pose),(0x5e,facing),(0x20,word)):w16(data,a+offset,value)
            setup(data);mode='high-ball-images';high_scale=source_scale;high_x=x&65535;high_y=y&65535;scale=0x8080
            allowed[:]=[(ACTOR+0x4c,ACTOR+0x50),(ACTOR+0x54,ACTOR+0x58),(STACK-128,STACK+4)]
            native=(C.c_uint8*len(data)).from_buffer_copy(data);actor=C.cast(C.byref(native,a),ptr)
            result=lib.powergoal_ai_high_ball_images(actor,romc,entry,lod,source_scale,high_x,high_y)
            uc.emu_start(entry,STOP,count=1000)
            assert uc.reg_read(k.UC_M68K_REG_PC)==STOP and uc.reg_read(k.UC_M68K_REG_A7)==STACK+4
            assert not result.external_entry and bytes(native)==bytes(data) and not sounds
            wanted_visible=((high_x+224)&65535)<448 and ((high_y+128)&65535)<384
            assert result.body_visible==result.shadow_requested==int(wanted_visible)
            expected=[];expected_ram=bytearray(data)
            w16(expected_ram,a+0x4c,high_x);w16(expected_ram,a+0x4e,high_y)
            if wanted_visible:
                expected=[(result.body_graphic_id,result.body_render_word,high_x,high_y,0x8192,0x2345),
                          (result.shadow_graphic_id,result.shadow_render_word,(high_x+17)&65535,(high_y+31)&65535,0x4060,0x3456)]
                assert result.body_render_word==word and (result.shadow_graphic_id,result.shadow_render_word)==(0x3d5,0)
                assert high_scale_calls==[(0x4730,result.scale_for_conversion),(0x4716,0x18ff0)]
                assert result.scale_for_conversion==(source_scale*2 if source_scale<0x20000 else source_scale)
                w32(expected_ram,a+0x54,source_scale)
                assert [v[0] for v in projections]==[0x45fa,0x4580]
                if group=='high_ball_all_poses_LOD_renderwords' and pose==facing==word==0:
                    high_selector_rows.append({'entry':hex(entry),'LOD':lod,'source_scale':source_scale,
                                               'scale_for_conversion':high_scale_calls[0][1],
                                               'original_base_word':raw_draws[0][0],
                                               'body_table':hex(0x31ef2 if entry==0x31e82 else 0x32252)})
            else:
                assert result.body_graphic_id==result.body_render_word==result.shadow_graphic_id==result.shadow_render_word==result.scale_for_conversion==0
                assert not high_scale_calls and [v[0] for v in projections]==[0x45fa]
            assert raw_draws==expected,('high-ball raw draw',hex(entry),lod,source_scale,pose,facing,word,x,y,raw_draws,expected)
            assert projections[0]==(0x45fa,*world)
            assert all(v[1:3]==tuple(world[:2]) for v in projections)
            # Compare the complete work RAM, with the original eight cache
            # bytes modeled explicitly. The neighboring+50..53 stay equal.
            compare(expected_ram)
            counts[group]+=1;write_count+=len(writes);draw_count+=len(events)

        for entry,poses in ((0x31e82,4),(0x321d0,6)):
            for pose in range(poses):
                for facing in range(0,256,32):
                    for lod in range(3):
                        for source_scale in (0x1ffff,0x20000):
                            for word in (0,3,6,0x8000,0x8003,0x8006):
                                high_ball_case('high_ball_all_poses_LOD_renderwords',entry,lod,source_scale,pose,facing,word,0,0)
            for facing in range(256):
                for lod in range(3):
                    for source_scale in (0x10000,0x30000):
                        high_ball_case('high_ball_all_facing_bytes',entry,lod,source_scale,facing%poses,facing,
                                       (0,3,6,0x8000,0x8003,0x8006)[facing%6],0,0)
            for x in (-32768,-225,-224,-223,0,223,224,225,32767,65535):
                for y in (-32768,-129,-128,-127,0,255,256,257,32767,65535):
                    for source_scale in (0x1ffff,0x20000):
                        high_ball_case('high_ball_original_clip_edges',entry,2,source_scale,poses-1,0xe0,0x8006,x,y)
            for lod in range(3):
                for source_scale in (0,1,0xffff,0x10000,0x1ffff,0x20000,0x20001,0x7fffffff,0x80000000,0xffffffff):
                    for x in (0,224):
                        high_ball_case('high_ball_scale_edges',entry,lod,source_scale,0,0x80,0xffff,x,0)
            for pose in words:
                for facing in words:
                    for x in (0,224):
                        high_ball_case('high_ball_raw_pose_facing_words',entry,(pose+facing)%3,
                                       0x1ffff if pose&1 else 0x20000,pose,facing,rng.randrange(65536),x,0)
        for n in range(256):
            x=rng.randrange(-224,224) if n&1 else rng.randrange(65536)
            y=rng.randrange(-128,256) if n&1 else rng.randrange(65536)
            high_ball_case('high_ball_seeded_words',(0x31e82,0x321d0)[n%2],n%3,rng.randrange(0x100000000),
                           rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),x,y)
        # M13 goal underlay retains all previous seeded cases unchanged.
        # This entry has three bases and ignores actor.byte1 bit5. Its phase,
        # speed and liveD6 changes precede the original late clipping test.
        for lod in range(3):
            for flag in (0,0x20):
                for phase in (0,7,8,79,80,0x7fff,0xfffe,0xffff):
                    for speed in (0,7,8,16,20,255,0x7fff,0x8000,0xffff):
                        for x in (0,224):
                            restart_case('goal_underlay_phase_and_selectors',0x10d52,lod,flag,0xffef,
                                         phase,speed,0x8006,x,0,0)
                for facing in range(256):
                    restart_case('goal_underlay_all_facing_bytes',0x10d52,lod,flag,0xab00|facing,
                                 0,20,(0,3,6,0x8000,0x8003,0x8006)[facing%6],0,0,0)
        for x in (-32768,-225,-224,-223,0,223,224,225,32767,65535):
            for y in (-32768,-113,-112,-111,0,255,256,257,32767,65535):
                restart_case('goal_underlay_original_clip_edges',0x10d52,2,0x20,0xabff,79,8,0x8031,x,y,0)
        for n in range(256):
            restart_case('goal_underlay_seeded_words',0x10d52,n%3,(n%2)*0x20,
                         rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),
                         rng.randrange(65536),rng.randrange(65536),0)

        def official_case(group,entry,lod,facing,phase,speed,x,y):
            nonlocal mode,scale,restart_x,restart_y,write_count,draw_count
            data=bytearray(base);a=ACTOR-0x400000
            w16(data,0xfc48,lod);w16(data,0x10090,2)
            for off,value in ((0x2c,facing),(0x36,phase),(0x30,speed),(0x20,0x8031),(4,0xa55a)):
                w16(data,a+off,value)
            setup(data);mode='restart-images';restart_x=x&65535;restart_y=y&65535;scale=0x8090
            allowed[:]=[(STACK-128,STACK+4),(ACTOR+4,ACTOR+6),(ACTOR+0x28,ACTOR+0x2c),(ACTOR+0x36,ACTOR+0x38)]
            native=(C.c_uint8*len(data)).from_buffer_copy(data);actor=C.cast(C.byref(native,a),ptr)
            result=lib.powergoal_ai_official_tick(actor,romc,entry,lod,restart_x,restart_y)
            uc.reg_write(k.UC_M68K_REG_D6,0x89abcdef)
            uc.emu_start(entry,STOP,count=1000)
            assert uc.reg_read(k.UC_M68K_REG_PC)==STOP and uc.reg_read(k.UC_M68K_REG_A7)==STACK+4
            assert uc.reg_read(k.UC_M68K_REG_D6)==(0x50 if entry==0x7ba2 else 0x89abcdef)
            visible_expected=((restart_x+224)&65535)<448 and ((restart_y+112)&65535)<368
            assert result.count==int(visible_expected)
            assert result.render_word==result.external_entry==result.wait_ticks==result.sound_command==0
            expected=[(i.graphic_id,0,restart_x,restart_y,scale,0x1234) for i in result.images[:result.count]]
            assert raw_draws==expected,('official raw draw',hex(entry),lod,facing,phase,speed,x,y,raw_draws,expected)
            assert not sounds and len(projections)==1
            compare(native)
            if group=='official_phase_and_selectors' and phase==speed==x==y==0:
                official_selector_rows.append({'entry':hex(entry),'LOD':lod,'original_base_word':raw_draws[0][0]})
            counts[group]+=1;write_count+=len(writes);draw_count+=len(events)
        for entry in (0x7b76,0x7ba2):
            for lod in range(3):
                for phase in (0,7,8,79,80,0x7fff,0xfffe,0xffff):
                    for speed in (0,7,8,16,20,255,0x7fff,0x8000,0xffff):
                        for x in (0,224):official_case('official_phase_and_selectors',entry,lod,0,phase,speed,x,0)
                for facing in range(256):
                    official_case('official_all_facing_bytes',entry,lod,0xab00|facing,7,20,0,0)
            for x in (-32768,-225,-224,-223,0,223,224,225,32767,65535):
                for y in (-32768,-113,-112,-111,0,255,256,257,32767,65535):
                    official_case('official_original_clip_edges',entry,2,0xabff,79,8,x,y)
        for n in range(256):
            official_case('official_seeded_words',(0x7b76,0x7ba2)[n%2],n%3,rng.randrange(65536),
                          rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),rng.randrange(65536))
    report={'passed':True,'program_sha256':HASH,'emulator':'Unicorn 2.1.4','cpu_model':'MC68020',
            'random_seed':'0x9517aa4','case_counts':dict(counts),'cases_passed':sum(counts.values()),
            'memory_write_events':write_count,'sprite_submission_events':draw_count,'unexpected_writes':0,
            'routing_targets':dict(targets),
            'restart_images':{'entries':['0x10d24','0x10d7c','0x10dd6'],
                              'base_tables':['0x10d18','0x10d70'],'LOD_values':[0,1,2],
                              'actor_byte1_bit5_values':[0,1],'raw_renderer_arguments_compared':6,
                              'original_selector_rows':restart_selector_rows,
                              'phase_and_speed_writes_before_clip':True,'facing_high_byte_ignored':True,
                              'live_D6_and_eight_projection_cache_bytes_compared':True,
                              'clip_original_code_range':['0x10dee','0x10e0a']},
            'goal_underlay_images':{'entry':'0x10d52','base_table':'0x10d4c','LOD_values':[0,1,2],
                                    'original_selector_rows':goal_selector_rows,'actor_byte1_bit5_ignored':True,
                                    'raw_renderer_arguments_compared':6,'phase_and_speed_writes_before_clip':True,
                                    'live_D6_formula':'((written_phase&0xff00)|(written_phase&0xf8))>>2; zero highword',
                                    'projection_cache_bytes_compared':['+4c..4f','+54..57'],
                                    'neighboring_cache_bytes_preserved':['+50..53']},
            'official_images':{'entries':['0x7b76','0x7ba2'],'base_tables':['0x7b66','0x7b94'],
                               'original_selector_rows':official_selector_rows,'LOD_values':[0,1,2],
                               'raw_renderer_arguments_compared':6,'render_word':0,
                               'phase_field':'+36','facing_low_byte':'+2d','speed_field':'+30',
                               'clip_precedes_all_actor_writes':True,'visible_projection_cache_bytes':['+28..2b'],
                               'live_D6_walk':80,'live_D6_idle':'preserved',
                               'idle_7b30_scope':'Original7b30 executes with matchstate2, where its look/random branch is inactive. Active-match random look remains caller logic, outside this image helper.'},
            'high_ball_images':{'entries':['0x31e82','0x321d0'],'base_tables':['0x31ef2','0x32252'],
                                'direction_offset_table':'0x32242','LOD_values':[0,1,2],
                                'original_selector_rows':high_selector_rows,
                                'raw_renderer_arguments_compared':6,
                                'body_then_shadow_only_when_body_visible':True,
                                'full_XYZ_projection_arguments_compared':True,
                                'enlarged_branch_applies_at_LOD0':True,
                                'full_45fa_scale_before_doubling':True,
                                'original_cache_bytes_checked':['+0x4c..+0x4f','+0x54..+0x57'],
                                'scope':'Read-only image choices plus original body/shadow order, separate projection outputs and eight explicit external cache bytes. Original clipping executes unchanged; timing, contact and launch belong to the separate high-ball core.'},
            'comparison':'All128KiB Work RAM except128 bounded stackbytes and4 synthetic returnbytes; animation cases additionally exclude12 explicitly external projection-cachebytes actor+4c..57. All graphic/renderword/pixeloffset and soundrequests exact. Every write checked against these stated contracts.',
            'boundaries':{'0x4580':'External projection returns defined visible/offscreen coordinates and raw/enlarged scale.',
                          '0x45fa':'External XYZ projection; original actor XYZ arguments are observed for32d02 and both custom high-ball image helpers. Supplied full45fa D0 includes its original height correction.',
                          '0x4730 /0x4716':'External body/shadow projection scale conversion returns its defined screen coordinates unchanged.',
                          '0x31a0':'Sprite queue event, no allocator executed.',
                          '0x3220':'Original separate shadow queue event, no allocator executed.',
                          '0x1886':'Sound command event, no sound CPU executed.',
                          '0x974':'Original yield boundary; exact waitword1.',
                          '0x32bd8':'Full contact action is a separate core suite; its routing target is preserved here and its32d02 image helper is compared independently.'},
            'sources_sha256':verify_source_snapshot(ROOT,provenance),
            'sources_unchanged_during_run':True,
            'limits':['Projection, queue priority, palette and complete F3 rendering are not reconstructed here.','Contact overlay advances after a hidden body exactly as original caller; visibility is an explicit input.','This suite compares draw state and routing, not all tackle/action continuations.']}
    output.parent.mkdir(parents=True,exist_ok=True);output.write_text(json.dumps(report,indent=2)+'\n')
    return report

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    p.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/ai-animations/original-instruction-validation.json');a=p.parse_args()
    r=validate(a.program,a.output);print(json.dumps({k:r[k] for k in ('passed','cases_passed','case_counts','memory_write_events','sprite_submission_events','unexpected_writes')},indent=2))
