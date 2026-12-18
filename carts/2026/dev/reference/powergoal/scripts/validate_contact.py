#!/usr/bin/env python3
"""Compare fielder contacts and rebounds with the original MC68020 instructions."""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import random
import struct
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
ACTORS=[0x4123c8+t*0xb00+i*256 for t in range(2) for i in range(10)]

class Event(C.Structure):
    _fields_=[('kind',C.c_uint16),('id',C.c_uint16),('actor_address',C.c_uint32)]
class Result(C.Structure):
    _fields_=[('original_result',C.c_uint16),('event_count',C.c_uint16),('contact_count',C.c_uint16),('reserved',C.c_uint16),
              ('contacted_actor',C.c_uint32),('fault_entry',C.c_uint32),('events',Event*40)]
class ReceiveState(C.Structure):
    _fields_=[(n,C.c_uint16) for n in ('phase','sequence_index','remaining','high_ball')]+[('external_entry',C.c_uint32)]
class ReceiveEvents(C.Structure):
    _fields_=[('external_entry',C.c_uint32),('render_table',C.c_uint32)]+[(n,C.c_uint16) for n in ('pose_offset','render_x','render_y','render_facing','sound_command')]+[(n,C.c_uint8) for n in ('rendering','completed','callback_count','reserved')]

def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    p.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/contact/validation.json')
    p.add_argument('--captures',type=Path,default=ROOT/'captures')
    args=p.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=args.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    rng=random.Random(0x952aa74)
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    atan=(C.c_uint8*513).from_buffer_copy(rom[0x2bcc2:0x2bcc2+513])
    uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(RAM,SIZE)
    # External boundaries. Event arguments are compared; callback continuation
    # stack surgery and independent audio packet production do not run here.
    for pc in (0xb8a,0x1886):uc.mem_write(pc,bytes.fromhex('4e75'))
    events=[];writes=[];bad=[];permitted=[];reaction_mode=False;stops=set();object_mode=False;callback_carry=0
    def call_hook(u,pc,size,user):
        sp=u.reg_read(K.UC_M68K_REG_A7)
        actor_register=K.UC_M68K_REG_A2 if reaction_mode else K.UC_M68K_REG_A0
        actor=0x413ac8 if object_mode else u.reg_read(actor_register)
        events.append((1 if pc==0xb8a else 2,int.from_bytes(u.mem_read(sp+4,2),'big'),actor))
        if object_mode and pc==0xb8a:
            u.reg_write(K.UC_M68K_REG_SR,(u.reg_read(K.UC_M68K_REG_SR)&~1)|callback_carry)
    def receive_hook(u,pc,size,user):
        if not reaction_mode:return
        if pc in stops:u.emu_stop();return
        a=u.reg_read(K.UC_M68K_REG_A2);sp=u.reg_read(K.UC_M68K_REG_A7)
        if pc==0xb7e:events.append((3,int.from_bytes(u.mem_read(sp+4,4),'big'),a))
        elif pc==0x17368:events.append((4,u.reg_read(K.UC_M68K_REG_A3),u.reg_read(K.UC_M68K_REG_D5)&65535,u.reg_read(K.UC_M68K_REG_D2)&65535,u.reg_read(K.UC_M68K_REG_D3)&65535,int.from_bytes(u.mem_read(a+0x5e,2),'big')))
    def write_hook(u,access,a,size,value,user):
        writes.append((a,size))
        if not any(lo<=a and a+size<=hi for lo,hi in permitted):bad.append((a,size));u.emu_stop()
    for pc in (0xb8a,0x1886):uc.hook_add(U.UC_HOOK_CODE,call_hook,begin=pc,end=pc)
    uc.hook_add(U.UC_HOOK_MEM_WRITE,write_hook)
    uc.hook_add(U.UC_HOOK_CODE,receive_hook)
    counts={};write_counts={};event_counts={};fault_count=0;outcomes={}
    def initial():
        b=bytearray([0xcd])*SIZE
        for a in ACTORS:
            b[a-RAM:a-RAM+256]=rng.randbytes(256);w16(b,a,0);w16(b,a+0x22,ACTORS.index(a)+10)
            w16(b,a+0x72,0xffff);w16(b,a+10,0)
        b[BALL-RAM:BALL-RAM+256]=rng.randbytes(256);b[BALL-RAM]=0
        w16(b,BALL+0x3c,8);w16(b,BALL+0x3e,0xffff);w16(b,BALL+10,0);w16(b,BALL+0x22,60)
        w16(b,0x410090,0);w16(b,0x40e860,0);w16(b,0x411b88,0xffff)
        w32(b,0x411b8a,ACTORS[-1]);return b
    with tempfile.TemporaryDirectory() as temp:
        so=Path(temp)/'contact.so'
        sources=[ROOT/'logic'/name for name in ('recovered_contact.c','recovered_ball_control.c','recovered_movement.c','recovered_geometry.c')]
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_contact_fielder_ball.argtypes=[ptr,C.c_uint8,tab];lib.powergoal_contact_fielder_ball.restype=Result
        lib.powergoal_deflect_ball.argtypes=[ptr,C.c_uint16,C.c_uint16,C.c_uint16,tab];lib.powergoal_deflect_ball.restype=C.c_uint32
        lib.powergoal_receive_ball_step.argtypes=[ptr,tab];lib.powergoal_receive_ball_step.restype=None
        lib.powergoal_receive_player_tick.argtypes=[ptr,C.c_uint32,C.POINTER(ReceiveState),ptr,tab];lib.powergoal_receive_player_tick.restype=ReceiveEvents
        lib.powergoal_contact_object_413ac8.argtypes=[ptr,C.c_uint8,ptr,tab,tab];lib.powergoal_contact_object_413ac8.restype=Result
        native_program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        stack=[(STACK-64,STACK)]
        def verify(name,entry,b,native,d1,expected_events=(),value=None,fault=0,registers=None):
            nonlocal fault_count
            uc.mem_write(RAM,bytes(b));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
            for k in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D1,K.UC_M68K_REG_D2,K.UC_M68K_REG_D3,K.UC_M68K_REG_D4,K.UC_M68K_REG_D5,K.UC_M68K_REG_D6,K.UC_M68K_REG_D7,K.UC_M68K_REG_A0,K.UC_M68K_REG_A1,K.UC_M68K_REG_A3,K.UC_M68K_REG_A4,K.UC_M68K_REG_A6):uc.reg_write(k,0x1234abcd)
            uc.reg_write(K.UC_M68K_REG_D1,d1);uc.reg_write(K.UC_M68K_REG_A2,BALL)
            uc.reg_write(K.UC_M68K_REG_A5,0x410000);uc.reg_write(K.UC_M68K_REG_SR,0x2000);uc.reg_write(K.UC_M68K_REG_A7,STACK)
            for k,v in (registers or {}).items():uc.reg_write(k,v)
            events.clear();writes.clear();bad.clear();error=None
            try:uc.emu_start(entry,RETURN,count=4000)
            except U.UcError as e:error=e
            pc=uc.reg_read(K.UC_M68K_REG_PC)
            if fault:
                assert error is not None and pc==fault,(name,'fault',error,hex(pc),hex(fault));fault_count+=1
            else:assert error is None and pc==RETURN,(name,'execution',error,hex(pc))
            assert not bad,(name,'write bounds',bad)
            actual=bytearray(uc.mem_read(RAM,SIZE));wanted=bytearray(bytes(native))
            wanted[STACK-RAM-64:STACK-RAM+4]=actual[STACK-RAM-64:STACK-RAM+4]
            if wanted!=actual:
                differences=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
                raise AssertionError((name,counts.get(name,0),'RAM',differences[:20]))
            assert list(expected_events)==events,(name,'events',expected_events,events)
            if value is not None and not fault:assert uc.reg_read(K.UC_M68K_REG_D0)&65535==value,(name,'return',hex(uc.reg_read(K.UC_M68K_REG_D0)),value)
            if not fault:assert uc.reg_read(K.UC_M68K_REG_A7)==STACK+4
            counts[name]=counts.get(name,0)+1;write_counts[name]=write_counts.get(name,0)+len(writes);event_counts[name]=event_counts.get(name,0)+len(events)
        def contact(name,b,d1=0):
            native=(C.c_uint8*SIZE).from_buffer_copy(b)
            result=lib.powergoal_contact_fielder_ball(native,d1&255,q14)
            ev=[(x.kind,x.id,x.actor_address) for x in result.events[:result.event_count]]
            verify(name,0x2aa74,b,native,d1,ev,result.original_result,result.fault_entry)
            key='fault' if result.fault_entry else ('possession' if native[BALL-RAM]&0x80 else ('rebound' if result.original_result else ('callbacks' if result.event_count else 'none')))
            outcomes[key]=outcomes.get(key,0)+1
        permitted[:]=stack+[(a+1,a+2) for a in ACTORS]+[(a+0x3d,a+0x3e) for a in ACTORS]+[(a+0x5c,a+0x60) for a in ACTORS]+[
            (BALL,BALL+1),(BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x30),(BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),
            (0x411b84,0x411b92),(0x41009c,0x41011c),(0x410836,0x410838)]
        for block in (0,1,0xffff):
            for flags in (0,1,64,65,128,255):
                for age in (0,7,8,0xffff):
                    b=initial();w16(b,0x410090,block);b[BALL-RAM]=flags;w16(b,BALL+0x3c,age)
                    w16(b,ACTORS[0],1);w16(b,ACTORS[0]+0x72,0);contact('entry_guards',b,255)
        speeds=(0,16,17,34,35,36,37,40,41,48,49,64,256,1024,65535)
        for index,a in enumerate(ACTORS):
            for speed in speeds:
                for variant in range(8):
                    b=initial();w16(b,a,0x101 if variant&1 else 1);w16(b,a+0x72,(127,128,129,160,161,175,176,177)[variant]);w16(b,BALL+0x22,speed)
                    w16(b,BALL+0x3e,(0,1,15,16,24,255,0x7fff,0xffff)[variant]);w16(b,0x411b88,0 if variant&2 else 0xffff)
                    w16(b,0x40e860,(0,1,2,3,0x0100,0x100,0xfeed,0xfef0)[variant]);b[a-RAM+0x47]=(variant*37)&255
                    contact('ordinary_boundaries',b)
        for flags in range(1,128,2):
            for incoming in (0,1,255):
                b=initial();b[BALL-RAM]=flags;w16(b,BALL+0x22,64)
                for a in ACTORS:w16(b,a,1);w16(b,a+0x72,384)
                contact('special_ball_caller_byte',b,incoming)
        for case in range(1200):
            b=initial();b[BALL-RAM]=rng.randrange(128);w16(b,BALL+0x22,rng.choice(speeds));w16(b,BALL+0x3e,rng.getrandbits(16))
            w16(b,0x40e860,rng.getrandbits(16));w16(b,0x411b88,rng.getrandbits(16));w16(b,BALL+10,rng.choice((0,100,448,449,65535)))
            for a in ACTORS:
                w16(b,a,rng.choice((0,1,0x101,0x40,0x8001,0x2001)));w16(b,a+10,rng.choice((0,100,65535)))
                w16(b,a+0x72,rng.choice((0,128,160,176,384,65535)))
            contact('mixed_pool_state',b,rng.getrandbits(8))
        # Enter the real rebound helper directly to cover all angle bytes and
        # signed height arithmetic independently of collision selection.
        permitted[:]=stack+[(BALL,BALL+1),(BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x30),
            (BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),(0x411b84,0x411b8a)]
        for angle in range(256):
            for height in (0,128,0x7fff,0x8000,0xffff):
                b=initial();w16(b,BALL+10,height);distance=rng.randrange(320,672);speed=rng.choice((12,13,16,64,256,1024))
                native=(C.c_uint8*SIZE).from_buffer_copy(b);fault=lib.powergoal_deflect_ball(native,angle,distance,speed,q14)
                verify('rebound_arithmetic',0x2b1b8,b,native,distance,fault=fault,registers={K.UC_M68K_REG_D0:angle,K.UC_M68K_REG_D2:speed})
        permitted[:]=stack+[(BALL+6,BALL+12),(BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x30),(BALL+0x40,BALL+0x82)]
        for case in range(512):
            b=initial();b[BALL-RAM]=rng.getrandbits(8);w16(b,BALL+10,rng.getrandbits(16))
            native=(C.c_uint8*SIZE).from_buffer_copy(b);lib.powergoal_receive_ball_step(native,q14)
            verify('receive_ball_step',0x2adcc,b,native,0)
        for pc in (0xb7e,0x17368,0x974):uc.mem_write(pc,bytes.fromhex('4e75'))
        reaction_mode=True;actor=ACTORS[0]
        permitted[:]=[(STACK-128,STACK+4)]+[(actor,actor+2),(actor+4,actor+6),(actor+10,actor+12),
            (actor+0x28,actor+0x2c),(actor+0x3d,actor+0x40),(actor+0x60,actor+0x62),(actor+0x88,actor+0x8a),
            (actor+0x90,actor+0x92),(actor+0x94,actor+0x96),(actor+0xb0,actor+0xb2),
            (BALL,BALL+1),(BALL+6,BALL+12),(BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x30),(BALL+0x40,BALL+0x82)]
        sequence_receipts=[]
        external_targets=set(struct.unpack_from('>16I',rom,0x168fe))-{0x16994}
        for direction in (0,15,16,31,32,63,64,95,96,127,128,159,160,191,192,223,224,239,240,255):
            for height in (0,1,191,192,448,65535):
                for input_byte in (0xff,0xef,0xe7,0xd7):
                    b=initial();w16(b,actor,0xc1);w16(b,actor+0x3c,2);w16(b,actor+0x5e,direction)
                    b[actor-RAM+0x29]=input_byte;b[BALL-RAM]=0x80;w16(b,BALL+10,height)
                    native=(C.c_uint8*SIZE).from_buffer_copy(b);state=ReceiveState()
                    uc.mem_write(RAM,bytes(b));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
                    for n in range(8):
                        uc.reg_write(getattr(K,'UC_M68K_REG_D'+str(n)),0);uc.reg_write(getattr(K,'UC_M68K_REG_A'+str(n)),0)
                    for key,value in ((K.UC_M68K_REG_SR,0x2000),(K.UC_M68K_REG_A2,actor),(K.UC_M68K_REG_A5,0x410000),(K.UC_M68K_REG_A6,STACK),(K.UC_M68K_REG_A7,STACK)):uc.reg_write(key,value)
                    pc=0x168d6;draws=[]
                    for tick in range(12):
                        out=lib.powergoal_receive_player_tick(native,actor,C.byref(state),native_program,q14)
                        expected_events=[(3,0x168d6,actor)]*out.callback_count
                        if out.sound_command:expected_events.append((2,out.sound_command,actor))
                        if out.rendering:expected_events.append((4,out.render_table,out.pose_offset,out.render_x,out.render_y,out.render_facing))
                        events.clear();writes.clear();bad.clear();stops.clear();stops.update((0x974,0x14bf4,*external_targets))
                        uc.emu_start(pc,RETURN,count=4000)
                        actual_pc=uc.reg_read(K.UC_M68K_REG_PC)
                        expected_pc=out.external_entry or (0x14bf4 if out.completed else 0x974)
                        assert actual_pc==expected_pc,('receive endpoint',tick,hex(actual_pc),hex(expected_pc))
                        assert not bad,('receive writes',bad)
                        actual=bytearray(uc.mem_read(RAM,SIZE));wanted=bytearray(bytes(native))
                        wanted[STACK-RAM-128:STACK-RAM+4]=actual[STACK-RAM-128:STACK-RAM+4]
                        if wanted!=actual:
                            differences=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
                            raise AssertionError(('receive RAM',direction,height,input_byte,tick,differences[:20]))
                        assert expected_events==events,('receive events',expected_events,events)
                        name='receive_continuation';counts[name]=counts.get(name,0)+1;write_counts[name]=write_counts.get(name,0)+len(writes);event_counts[name]=event_counts.get(name,0)+len(events)
                        if out.rendering:draws.append(out.pose_offset)
                        if out.completed or out.external_entry:break
                        sp=uc.reg_read(K.UC_M68K_REG_A7);pc=int.from_bytes(uc.mem_read(sp,4),'big');uc.reg_write(K.UC_M68K_REG_A7,sp+4)
                    assert out.completed and len(draws) in (0,10)
                    sequence_receipts.append({'facing':direction,'height':height,'input_byte':input_byte,'yield_frames':len(draws),'pose_offsets':draws,'completed':bool(out.completed)})
        # A harder/high-priority callback must stop at its real action entry,
        # rather than silently using the newly recovered reception animation.
        for flags in [1,*[(1<<bit)|suffix for bit in range(2,16) for suffix in (0,2)]]:
            b=initial();w16(b,actor,0xc1);w16(b,actor+0x3c,flags)
            native=(C.c_uint8*SIZE).from_buffer_copy(b);state=ReceiveState()
            out=lib.powergoal_receive_player_tick(native,actor,C.byref(state),native_program,q14)
            assert out.external_entry and state.phase==3 and not out.rendering and not out.completed
            uc.mem_write(RAM,bytes(b));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
            for key,value in ((K.UC_M68K_REG_SR,0x2000),(K.UC_M68K_REG_A2,actor),(K.UC_M68K_REG_A5,0x410000),(K.UC_M68K_REG_A6,STACK),(K.UC_M68K_REG_A7,STACK)):uc.reg_write(key,value)
            events.clear();writes.clear();bad.clear();stops.clear();stops.add(out.external_entry)
            uc.emu_start(0x168d6,RETURN,count=1000)
            assert uc.reg_read(K.UC_M68K_REG_PC)==out.external_entry and not bad and not events
            actual=bytearray(uc.mem_read(RAM,SIZE));wanted=bytearray(bytes(native))
            wanted[STACK-RAM-128:STACK-RAM+4]=actual[STACK-RAM-128:STACK-RAM+4]
            assert wanted==actual
            name='external_reaction_priority';counts[name]=counts.get(name,0)+1;write_counts[name]=write_counts.get(name,0)+len(writes);event_counts[name]=0
        reaction_mode=False
        object_mode=True;object_outcomes={}
        permitted[:]=stack+[(0x413ac8,0x413ac9),(0x413aec,0x413af0),
            (BALL,BALL+1),(BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x30),
            (BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),(0x411b84,0x411b8a)]
        def object_initial():
            b=initial();b[0x13ac8:0x13b08]=rng.randbytes(64);b[0x13ac8]=0
            w16(b,0x413ace,0);w16(b,0x413ad0,4096);w16(b,0x413ad2,0)
            w16(b,BALL+6,0);w16(b,BALL+8,4096);return b
        def object_contact(name,b,carry):
            nonlocal callback_carry
            callback_carry=carry
            native=(C.c_uint8*SIZE).from_buffer_copy(b)
            result=lib.powergoal_contact_object_413ac8(native,carry,atan,q15,q14)
            ev=[(x.kind,x.id,x.actor_address) for x in result.events[:result.event_count]]
            verify(name,0x2ac0e,b,native,0,ev,result.original_result,result.fault_entry)
            outcome='fault' if result.fault_entry else ('rebound' if len(ev)>1 else ('accepted' if result.original_result else ('callback_rejected' if ev else 'no_contact')))
            object_outcomes[outcome]=object_outcomes.get(outcome,0)+1
        for block in (0,1,0xffff):
            for flags in (0,1,0x20,0x40,0x60,0x80):
                for speed in (0,8,9,65535):
                    b=object_initial();w16(b,0x410090,block);b[0x13ac8]=flags;w16(b,BALL+0x22,speed)
                    object_contact('object_413ac8_guards',b,0)
        coordinates=[(0,0),(71,0),(72,0),(73,0),(-71,0),(-72,0),(-73,0),
                     (0,71),(0,72),(0,73),(0,-71),(0,-72),(0,-73),
                     (50,50),(51,51),(52,52),(-51,-51),(51,-51),(32767,0),(-32768,0),(-32768,-32768)]
        for dx,dy in coordinates:
            for height in (0,383,384,385,65535):
                for carry in (0,1):
                    b=object_initial();w16(b,BALL+6,dx);w16(b,BALL+8,4096+dy);w16(b,BALL+10,height)
                    object_contact('object_413ac8_geometry',b,carry)
        for carry in (0,1):
            for flags in (0,1,64,65,128,129,192,255):
                for speed in (9,34,48,49,256,1024,65535):
                    for random_high in (0,1,2,3,4,0xfc):
                        b=object_initial();b[BALL-RAM]=flags;w16(b,BALL+0x22,speed)
                        w16(b,0x40e860,(random_high<<8)|rng.randrange(256))
                        object_contact('object_413ac8_callback_and_rebound',b,carry)
        object_mode=False
        # A real MAME fast-ball collection. The selected branch has made no RAM
        # changes before0x2ab96; its preceding pool scan is read-only. Preserve
        # the separately measured external scheduler mutations exactly, without
        # claiming that callback continuation surgery is part of this port.
        directory=args.captures/'contact-collect-001'
        receipt=json.loads((directory/'run.json').read_text());before=receipt['before_registers'];after=receipt['after_registers']
        raw=(directory/'before-workram.bin').read_bytes();actual=(directory/'after-workram.bin').read_bytes()
        cb_before=(directory/'callback-before-workram.bin').read_bytes();cb_after=(directory/'callback-after-workram.bin').read_bytes()
        native=(C.c_uint8*SIZE).from_buffer_copy(raw);out=lib.powergoal_contact_fielder_ball(native,before['D1']&255,q14)
        assert out.original_result==after['D0']&65535 and out.contacted_actor==before['A0']
        callback_regs=receipt['callback_before_registers'];callback_id=r16(cb_before,callback_regs['SP']+4)
        assert [(e.kind,e.id,e.actor_address) for e in out.events[:out.event_count]]==[(1,callback_id,before['A0'])]
        stack_lo=before['SP']-128;stack_hi=before['SP']+4
        external_changes=[i for i in range(SIZE) if cb_before[i]!=cb_after[i] and not stack_lo<=i+RAM<stack_hi]
        assert all(0x408776<=i+RAM<0x40e776 for i in external_changes)
        wanted=bytearray(bytes(native))
        for i in external_changes:wanted[i]=cb_after[i]
        wanted[stack_lo-RAM:stack_hi-RAM]=actual[stack_lo-RAM:stack_hi-RAM]
        assert wanted==actual,('MAME differences',[hex(i+RAM) for i in range(SIZE) if wanted[i]!=actual[i]][:20])
        independent={'passed':True,'capture':str(directory.relative_to(ROOT)),'branch_entry':hex(before['PC']),'return':receipt['return'],
            'actor':hex(before['A0']),'ball_speed_before':r16(raw,BALL+0x22),'native_collection_result':out.original_result,
            'callback_id':callback_id,'callback_registers_and_return_checked':True,'callback_memory_delta_bytes':len(external_changes),
            'callback_memory_delta':[{'address':hex(i+RAM),'before':cb_before[i],'after':cb_after[i]} for i in external_changes],
            'comparison':'All Work RAM except128 bounded stack bytes and synthetic return span; separately captured external scheduler byte mutations applied. Callback execution is not claimed as native.'}
    report={'passed':True,'program_sha256':SHA,'random_seed':'0x952aa74','original_instruction_cases':counts,
      'total_cases_passed':sum(counts.values()),'memory_write_events':write_counts,'unexpected_writes':0,
      'event_boundary_calls':event_counts,'contact_outcomes':outcomes,'original_divide_fault_cases':fault_count,
      'comparison':'All 128 KiB Work RAM except bounded stack scratch (64 bytes for contact/ball helpers, 128 for continuations) and synthetic return address; ordered callback/sound/render arguments, D0.w and return SP where applicable',
      'explicit_boundaries':{'0xb8a':'Actor-ID callback requests are recorded; scheduler continuation mutation is external.','0x1886':'Sound requests are recorded; independently verified packet producer is external.'},
      'limitations':['Both ten-fielder pools; goalkeepers are separate.','Special ball-bit0 uses the original incoming D1.b contract.','Actor reaction continuations and original scheduler are not executed.','Random states are arithmetic/branch cases, not a gameplay-reachability claim.'],
      'sources_sha256':{str(path.relative_to(ROOT)):hashlib.sha256(path.read_bytes()).hexdigest() for path in sources}}
    report['receive_continuations']={'scenarios':len(sequence_receipts),'full_sequences':sum(x['yield_frames']==10 for x in sequence_receipts),'early_input_exits':sum(x['yield_frames']==0 for x in sequence_receipts),'details':sequence_receipts,'completion_boundary':'0x14bf4 before ordinary player dispatch; not an extra yield','stack_scratch_bytes':128}
    report['independent_mame_collection']=independent
    report['object_413ac8']={'entry':'0x2ac0e','task_id':'0x24','task_entry':'0x6f86','outcomes':object_outcomes,
        'callback_carry_contract':'Both real external callback outcomes are supplied explicitly: carry1 rejects, carry0 accepts. No original task24 continuation or visual referee behavior is claimed.'}
    report['explicit_boundaries'].update({'0xb7e':'Handler0x168d6 registration is an observed event.','0x17368':'Reception render arguments are recorded; renderer itself does not run.','0x974':'Original yield boundary; only this actor continuation is resumed.'})
    report['limitations'][2]='Ordinary reception continuation is included; other actor reactions and the original scheduler remain external.'
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))

if __name__=='__main__':main()
