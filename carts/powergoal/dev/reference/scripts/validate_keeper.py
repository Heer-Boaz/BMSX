#!/usr/bin/env python3
"""Differentially check recovered keeper geometry, planning and continuations.

Original MC68020 instructions execute unchanged inside each recovered region.
Only sound, task, effect and sprite allocation calls are event boundaries.
Unrecovered action branches stop at their original entry addresses.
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
from validation_provenance import source_snapshot,verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x4138c8;CONTEXT=0x40bf3c
BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'

class Pair(C.Structure):
    _fields_=[('a',C.c_uint16),('b',C.c_uint16)]
class Event(C.Structure):
    _fields_=[(n,C.c_uint16) for n in ('kind','id','p1','p2','p3','p4')]+[('address',C.c_uint32)]
class Result(C.Structure):
    _fields_=[('external_entry',C.c_uint32),('next_entry',C.c_uint32)]+[(n,C.c_uint16) for n in ('event_count','original_result','external_d0','external_d1','external_d2','reserved')]+[('events',Event*16)]
class BallEffect(C.Structure):
    _fields_=[('requested',C.c_uint8)]+[(n,C.c_uint16) for n in ('kind','x','y','height','angle')]

def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def s16(v):return v if v<32768 else v-65536
def event_tuple(e):return tuple(getattr(e,n) for n,_ in Event._fields_)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/keeper/validation.json')
    args=parser.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=args.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    rng=random.Random(0x951c370)
    uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(RAM,SIZE)
    boundary={0x1886:1,0x9e4:2,0xaee:3,0x52be:4,0x31a0:5,0x3220:9}
    for pc in boundary:uc.mem_write(pc,b'\x4e\x75')
    observed=[];writes=[];unexpected=[];external_stop=0
    allowed=[];counts=Counter();write_counts=Counter();event_counts=Counter();modes=Counter();outcomes=Counter()
    def hook(u,pc,size,user):
        if pc==external_stop:u.emu_stop();return
        if pc not in boundary:return
        kind=boundary[pc];sp=u.reg_read(K.UC_M68K_REG_A7)
        if kind<=3:observed.append((kind,int.from_bytes(u.mem_read(sp+4,2),'big'),0,0,0,0,0))
        elif kind==4:observed.append((kind,u.reg_read(K.UC_M68K_REG_D0)&65535,u.reg_read(K.UC_M68K_REG_D2)&65535,u.reg_read(K.UC_M68K_REG_D3)&65535,u.reg_read(K.UC_M68K_REG_D4)&65535,0,0))
        elif kind==9:
            a=u.reg_read(K.UC_M68K_REG_A2)
            observed.append((kind,u.reg_read(K.UC_M68K_REG_D0)&65535,int.from_bytes(u.mem_read(a+6,2),'big'),int.from_bytes(u.mem_read(a+8,2),'big'),0,0,0))
        else:
            d0=u.reg_read(K.UC_M68K_REG_D0)
            observed.append((kind,d0&65535,d0>>16,u.reg_read(K.UC_M68K_REG_D2)&65535,u.reg_read(K.UC_M68K_REG_D3)&65535,u.reg_read(K.UC_M68K_REG_D4)&65535,u.reg_read(K.UC_M68K_REG_A0)&65535))
    # A single hook also catches an intentionally exposed action entry.
    uc.hook_add(U.UC_HOOK_CODE,hook)
    def written(u,access,a,size,value,user):
        writes.append((a,size))
        if not any(lo<=a and a+size<=hi for lo,hi in allowed):unexpected.append((a,size));u.emu_stop()
    uc.hook_add(U.UC_HOOK_MEM_WRITE,written)
    base=(ROOT/'captures/keeper-reaction-001/before-workram.bin').read_bytes()
    def initial():
        b=bytearray(base)
        w16(b,0x410090,0);b[0x410126-RAM]=0;b[0x40f7b5-RAM]&=0xbf
        w32(b,ACTOR+0x66,0x413a48);b[0x413a5e-RAM]=1
        b[ACTOR-RAM]=1;b[ACTOR+1-RAM]&=0xbf
        w16(b,ACTOR+6,-6600);w16(b,ACTOR+8,4096);w16(b,ACTOR+10,0)
        w16(b,ACTOR+0x40,26);w16(b,ACTOR+0xfa,31);w16(b,ACTOR+0xf0,128)
        w16(b,ACTOR+0x58,0xffff);w16(b,ACTOR+0x5a,0)
        w16(b,ACTOR+0x4c,0);w16(b,ACTOR+0x4e,0)
        w32(b,ACTOR+0xe6,0x218cc);w32(b,ACTOR+0xf6,0x226f0);w16(b,ACTOR+0xec,4)
        w16(b,ACTOR+0xe2,1);w16(b,ACTOR+0xe4,1);w32(b,ACTOR+0xde,0x1bfa8)
        b[CONTEXT-RAM:CONTEXT-RAM+58]=bytes(58)
        b[BALL-RAM]=0x10;w16(b,BALL+6,-4000);w16(b,BALL+8,4096);w16(b,BALL+10,0)
        w16(b,BALL+0x20,128);w16(b,BALL+0x22,80);w16(b,BALL+0x24,-80);w16(b,BALL+0x28,0);w32(b,BALL+0x2c,0)
        w16(b,BALL+0x3e,0xffff);b[BALL+0x82-RAM]=0
        w32(b,0x411b8a,0x4123c8);w32(b,0x411b8e,0x4123c8)
        return b
    def compare_memory(name,b,native,actual,stack=STACK):
        want=bytearray(native);want[stack-RAM-256:stack-RAM+4]=actual[stack-RAM-256:stack-RAM+4]
        if want!=actual:
            differences=[(hex(i+RAM),b[i],want[i],actual[i]) for i in range(SIZE) if want[i]!=actual[i]]
            raise AssertionError((name,counts[name],'RAM',differences[:25]))
    def verify(name,entry,b,native,expected=(),value=None,external=0,registers=None,dispatcher=False):
        nonlocal external_stop
        external_stop=external;observed.clear();writes.clear();unexpected.clear()
        uc.mem_write(RAM,bytes(b));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for reg in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D1,K.UC_M68K_REG_D2,K.UC_M68K_REG_D3,K.UC_M68K_REG_D4,K.UC_M68K_REG_D5,K.UC_M68K_REG_D6,K.UC_M68K_REG_D7,K.UC_M68K_REG_A0,K.UC_M68K_REG_A1,K.UC_M68K_REG_A3,K.UC_M68K_REG_A4):uc.reg_write(reg,0x1234abcd)
        uc.reg_write(K.UC_M68K_REG_A2,ACTOR);uc.reg_write(K.UC_M68K_REG_A5,0x410000);uc.reg_write(K.UC_M68K_REG_A6,CONTEXT)
        uc.reg_write(K.UC_M68K_REG_SR,0x2000);uc.reg_write(K.UC_M68K_REG_A7,STACK)
        for k,v in (registers or {}).items():uc.reg_write(k,v)
        stop=0x1bed0 if dispatcher else RETURN
        try:uc.emu_start(entry,stop,count=3000000)
        except U.UcError as e:raise AssertionError((name,'original execution',hex(uc.reg_read(K.UC_M68K_REG_PC)),str(e))) from e
        pc=uc.reg_read(K.UC_M68K_REG_PC)
        assert pc==(external or stop),(name,'stopped',hex(pc),hex(external or stop))
        assert not unexpected,(name,'unexpected writes',unexpected)
        actual=bytearray(uc.mem_read(RAM,SIZE));compare_memory(name,b,native,actual)
        assert observed==list(expected),(name,counts[name],'events',observed,list(expected))
        if value is not None:assert (uc.reg_read(K.UC_M68K_REG_D0)&65535,uc.reg_read(K.UC_M68K_REG_D1)&65535)==value,(name,'register result',value,hex(uc.reg_read(K.UC_M68K_REG_D0)),hex(uc.reg_read(K.UC_M68K_REG_D1)))
        if not external:assert uc.reg_read(K.UC_M68K_REG_A7)==STACK+(0 if dispatcher else 4),(name,'stack return')
        counts[name]+=1;write_counts[name]+=len(writes);event_counts[name]+=len(observed)
    sources=[ROOT/'logic'/n for n in ('recovered_keeper.c','recovered_keeper_animation.c','recovered_contact.c','recovered_movement.c','recovered_ball_control.c','recovered_ball_launch.c','recovered_player.c','recovered_geometry.c','recovered_walk_animation.c')]
    source_hashes=source_snapshot(ROOT,sources,Path(__file__))
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-') as tmp:
        shared=Path(tmp)/'keeper.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(shared)],check=True)
        lib=C.CDLL(str(shared));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_keeper_geometry.argtypes=[ptr,C.c_uint16,C.c_uint16,ptr,tab];lib.powergoal_keeper_geometry.restype=Pair
        lib.powergoal_keeper_target.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,ptr,tab];lib.powergoal_keeper_target.restype=Pair
        lib.powergoal_keeper_plan.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab]
        lib.powergoal_keeper_contact.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr];lib.powergoal_keeper_contact.restype=Result
        lib.powergoal_keeper_tick.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_tick.restype=Result
        lib.powergoal_keeper_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_continue.restype=Result
        lib.powergoal_tick_ball_core.argtypes=[ptr,tab];lib.powergoal_tick_ball_core.restype=BallEffect
        lib.powergoal_apply_ground_kick.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint32,tab]
        stack=[(STACK-256,STACK+4)]
        allowed[:]=stack+[(0x40fc94,0x40fc95)]
        numbers=(-32768,-32767,-10000,-512,-17,-16,-1,0,1,16,17,512,10000,32767)
        vectors=[(x,y) for x in numbers for y in numbers]+[(rng.randrange(-32768,32768),rng.randrange(-32768,32768)) for _ in range(500)]
        for dx,dy in vectors:
            b=initial();n=(C.c_uint8*SIZE).from_buffer_copy(b)
            result=lib.powergoal_keeper_geometry(n,dx&65535,dy&65535,program,q15)
            verify('older_polar_geometry',0x4ea8,b,n,value=(result.a,result.b),registers={K.UC_M68K_REG_D0:dx&65535,K.UC_M68K_REG_D1:dy&65535})
        for side in (0,1):
            for x in (-32768,-32767,-8000,-7168,-6400,-1,0,1,6400,7168,8000,32767):
                for y in (-32768,-1,0,0xf7f,0xf80,0x1000,0x107f,0x1080,0x1081,8192,32767):
                    b=initial();b[ACTOR-RAM]=side;n=(C.c_uint8*SIZE).from_buffer_copy(b)
                    result=lib.powergoal_keeper_target(n,ACTOR,x&65535,y,program,q15)
                    verify('goal_position_target',0x22a86,b,n,value=(result.a,result.b),registers={K.UC_M68K_REG_D0:x&65535,K.UC_M68K_REG_D1:y})
        allowed[:]=stack+[(0x40fc94,0x40fc95),(ACTOR,ACTOR+256),(CONTEXT,CONTEXT+58)]
        def plan(name,b):
            n=(C.c_uint8*SIZE).from_buffer_copy(b);lib.powergoal_keeper_plan(n,ACTOR,CONTEXT,program,q15)
            verify(name,0x22eea,b,n);modes[hex(n[CONTEXT-RAM+3])]+=1;return n
        plan('planner_captured_input',bytearray(base))
        for angle in range(256):
            for height,vertical,curve in ((0,0,0),(335,0xffff0000,1),(336,0x00100000,255),(544,0x001f0000,0)):
                b=initial();w16(b,BALL+0x20,angle);w16(b,BALL+10,height);w32(b,BALL+0x2c,vertical);b[BALL+0x82-RAM]=curve
                w16(b,BALL+0x24,(q15[angle]+1)*80//32768);w16(b,BALL+0x28,(q15[(angle+192)&255]+1)*80//32768)
                plan('planner_angles_height_curve',b)
        # A nearby high ball with sufficient jump travel selects mode42.
        b=initial();w16(b,ACTOR+8,3946);w16(b,BALL+6,-6000);w16(b,BALL+10,430);w16(b,BALL+0x22,80);w16(b,ACTOR+0x40,18);w16(b,ACTOR+0xfa,80)
        w32(b,BALL+0x2c,0x00090000)
        assert plan('planner_jump_coverage',b)[CONTEXT-RAM+3]==0x42
        for _ in range(600):
            b=initial();side=rng.randrange(2);sign=-1 if side else 1;b[ACTOR-RAM]=side
            w16(b,ACTOR+6,sign*rng.randrange(6000,7000));w16(b,ACTOR+8,rng.randrange(3300,4900));w16(b,ACTOR+0x40,rng.choice((0,18,26,32,50)));w16(b,ACTOR+0xfa,rng.choice((0,31,50,80)))
            w16(b,BALL+6,sign*rng.randrange(2000,7200));w16(b,BALL+8,rng.randrange(2500,5500));angle=rng.randrange(256);speed=rng.randrange(16,150)
            w16(b,BALL+0x20,angle);w16(b,BALL+0x22,speed);w16(b,BALL+0x24,(q15[angle]+1)*speed//32768);w16(b,BALL+0x28,(q15[(angle+192)&255]+1)*speed//32768)
            w16(b,BALL+10,rng.randrange(900));w32(b,BALL+0x2c,rng.randrange(0x200000));b[BALL+0x82-RAM]=rng.choice((0,0,1,255));plan('planner_seeded_states',b)
        print('Geometry and planner comparisons passed',sum(counts.values()),flush=True)
        allowed[:]=stack+[(ACTOR,ACTOR+256),(CONTEXT,CONTEXT+58),(BALL,BALL+256),(0x4123c8,0x4124c8),(0x411b8e,0x411b92)]
        for speed in (0,16,40,41,55,56,80,65535):
            for dx in (-161,-160,-121,-120,-97,-96,0,96,97,120,121,160,161):
                for dy in (-153,-152,-113,-112,0,112,113,152,153):
                    b=initial();w16(b,BALL+6,r16(b,ACTOR+6)+dx);w16(b,BALL+8,r16(b,ACTOR+8)+dy);w16(b,BALL+0x22,speed)
                    n=(C.c_uint8*SIZE).from_buffer_copy(b);result=lib.powergoal_keeper_contact(n,ACTOR,CONTEXT,program)
                    verify('opponent_contact_rectangles',0x213aa,b,n,[event_tuple(e) for e in result.events[:result.event_count]],external=result.external_entry)
                    assert uc.reg_read(K.UC_M68K_REG_D0)&65535==result.original_result
                    outcomes['eligible' if result.original_result else 'miss']+=1
        for variant in range(512):
            b=initial();w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8));b[BALL-RAM]=rng.choice((0,1,16,32,64,80,128,255));b[ACTOR-RAM]=rng.choice((0,1,32,33,128,129));b[ACTOR+1-RAM]=rng.choice((0,64))
            w16(b,0x410090,rng.choice((0,0,0,2,5)));b[0x410126-RAM]=rng.choice((0,0,1));w16(b,BALL+10,rng.choice((0,96,97,543,544,545,65535)));w16(b,BALL+0x22,rng.choice((0,40,41,55,56,80)))
            n=(C.c_uint8*SIZE).from_buffer_copy(b);result=lib.powergoal_keeper_contact(n,ACTOR,CONTEXT,program)
            verify('contact_guards_and_clearance_boundaries',0x213aa,b,n,[event_tuple(e) for e in result.events[:result.event_count]],external=result.external_entry)
            if result.external_entry:
                assert tuple(uc.reg_read(k)&65535 for k in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D1,K.UC_M68K_REG_D2))==(result.external_d0,result.external_d1,result.external_d2)
                outcomes[hex(result.external_entry)]+=1
            else:assert uc.reg_read(K.UC_M68K_REG_D0)&65535==result.original_result
        print('Contact comparisons passed',sum(counts.values()),flush=True)
        allowed[:]=stack+[(ACTOR,ACTOR+256),(CONTEXT,CONTEXT+58),(BALL,BALL+256),(0x4123c8,0x4124c8),(0x40fc94,0x40fc95),(0x410090,0x41011c),(0x41015d,0x41015e),(0x4106ea,0x4106ec),(0x410836,0x410838),(0x410870,0x410872),(0x411b84,0x411b92)]
        def tick(name,b,entry=None):
            n=(C.c_uint8*SIZE).from_buffer_copy(b)
            if entry is None:result=lib.powergoal_keeper_tick(n,ACTOR,CONTEXT,program,q15)
            else:result=lib.powergoal_keeper_continue(n,ACTOR,CONTEXT,entry,program,q15)
            verify(name,entry or 0x1be9a,b,n,[event_tuple(e) for e in result.events[:result.event_count]],external=result.external_entry,dispatcher=entry is None)
            outcomes['external_'+hex(result.external_entry) if result.external_entry else 'tick_completed']+=1
            return bytearray(n),result
        for entry in (0x1bf5c,0x1bf86,0x1bfa8,0x1c370,0x1c3d4,0x1c598,0x1c714,0x1c7ae,0x1c964,0x1ca34):
            for variant in range(60):
                b=initial();w32(b,ACTOR+0xde,entry);w16(b,ACTOR+0xe2,2 if entry>=0x1c370 else 1);w16(b,ACTOR+0xe4,r16(b,ACTOR+0xe2))
                w16(b,0x40fc48,variant%3);w16(b,0x40e860,rng.getrandbits(16));b[ACTOR-RAM]|=rng.choice((0,0,32,128));b[CONTEXT-RAM]=variant&1;b[CONTEXT+1-RAM]=variant&1
                b[CONTEXT+3-RAM]=rng.choice((0x40,0x40,0x40,0x41,0x44));w16(b,CONTEXT+0x12,rng.choice((0,1,2,23,24,25)));w16(b,CONTEXT+0x20,rng.choice((0,1,4,20)));w16(b,CONTEXT+0x22,rng.choice((0,1,4,20)));w16(b,CONTEXT+0x24,rng.choice((0,0,0,2)));w16(b,CONTEXT+0x26,rng.choice((0,26,31)))
                b[CONTEXT+0x33-RAM]=variant%13==0;b[CONTEXT+0x35-RAM]=variant%17==0;b[CONTEXT+0x37-RAM]=variant%19==0
                w16(b,ACTOR+0x5e,rng.randrange(256));w16(b,ACTOR+0x70,rng.randrange(256));w16(b,ACTOR+0x72,600)
                if variant%4==0:w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8))
                if variant%5==0:w16(b,0x410090,rng.choice((2,3,5)))
                if variant%7==0:b[ACTOR+1-RAM]|=0x40;b[BALL-RAM]|=0x80
                tick('bounded_keeper_continuations',b)
        # A continuous low shot enters the original normal state, uses its
        # planner and reaction, then reaches the held-state13 boundary.
        b=initial()
        setup_dir=ROOT/'captures/keeper-native-setup-001'
        setup=(setup_dir/'before-workram.bin').read_bytes();setup_regs=json.loads((setup_dir/'run.json').read_text())['before_registers']
        b[ACTOR-RAM:ACTOR-RAM+256]=setup[ACTOR-RAM:ACTOR-RAM+256]
        original_context=setup_regs['A6']-RAM
        b[CONTEXT-RAM:CONTEXT-RAM+58]=setup[original_context:original_context+58]
        w16(b,ACTOR+6,-6600);w16(b,ACTOR+8,3900);w16(b,BALL+6,-5200);w16(b,BALL+8,4096);w16(b,0x40e860,0)
        native=(C.c_uint8*SIZE).from_buffer_copy(b)
        lib.powergoal_apply_ground_kick(native,0x4123c8,128,60,0x00100000,q14)
        b=bytearray(native)
        timeline=[];ball_task_active=True
        fixture=bytes(b)
        for frame in range(180):
            b,result=tick('continuous_ground_shot',b,entry=setup_regs['PC'] if frame==0 else None)
            for event in result.events[:result.event_count]:
                if event.kind==2 and event.id==0x1f:ball_task_active=False
            timeline.append({'tick':frame,'keeper_x':s16(r16(b,ACTOR+6)),'keeper_y':s16(r16(b,ACTOR+8)),'keeper_speed_stat':r16(b,ACTOR+0x40),'ball_x':s16(r16(b,BALL+6)),'ball_y':s16(r16(b,BALL+8)),'ball_z':s16(r16(b,BALL+10)),'ball_speed':r16(b,BALL+0x22),'ball_task_active':ball_task_active,'continuation':hex(r32(b,ACTOR+0xde)),'state':r16(b,ACTOR+0xe2),'planner_mode':hex(b[CONTEXT+3-RAM]),'owns_ball':bool(b[ACTOR+1-RAM]&64),'external':hex(result.external_entry)})
            assert not result.external_entry,('continuous shot external',timeline[-1])
            if b[ACTOR+0xde-RAM]==13:break
            if ball_task_active:
                # The independently validated native ball prefix supplies the
                # next input; every following keeper interval is checked
                # again against the original instructions on that same RAM.
                native=(C.c_uint8*SIZE).from_buffer_copy(b);lib.powergoal_tick_ball_core(native,q14);b=bytearray(native)
        else:raise AssertionError('Ground shot did not reach held boundary')
        assert b[ACTOR+1-RAM]&64 and r16(b,0x410090)==5
        # Original MAME planner capture: no calls were patched in that run.
        capture=ROOT/'captures/keeper-reaction-001';before=(capture/'before-workram.bin').read_bytes();after=bytearray((capture/'after-workram.bin').read_bytes());receipt=json.loads((capture/'run.json').read_text())
        n=(C.c_uint8*SIZE).from_buffer_copy(before);lib.powergoal_keeper_plan(n,receipt['before_registers']['A2'],receipt['before_registers']['A6'],program,q15)
        compare_memory('independent_mame_planner',before,n,after,receipt['before_registers']['SP'])
        mame={'keeper-reaction-001':{'passed':True,'comparison':'Entire128KiB RAM except bounded256-byte call-stack scratch and return slot','instruction_mutations':False}}
        for name,kind in (('keeper-normal-002','normal'),('keeper-contact-001','contact'),('keeper-catch-001','catch')):
            capture=ROOT/'captures'/name;before=(capture/'before-workram.bin').read_bytes();after=bytearray((capture/'after-workram.bin').read_bytes());receipt=json.loads((capture/'run.json').read_text());registers=receipt['before_registers']
            n=(C.c_uint8*SIZE).from_buffer_copy(before)
            if kind=='contact':result=lib.powergoal_keeper_contact(n,registers['A2'],registers['A6'],program)
            else:result=lib.powergoal_keeper_continue(n,registers['A2'],registers['A6'],registers['PC'],program,q15)
            assert not result.external_entry,(name,hex(result.external_entry))
            if kind=='catch':
                # The actual unpatched renderer/effect allocators also write
                # queue and scheduler memory. Their separate state is outside
                # this capture comparison; graphics validates its two real
                # new sprite nodes independently in its own receipt.
                ranges=[(registers['A2'],256),(registers['A6'],58),(BALL,256),(0x40fc94,1)]
                for address,length in ranges:
                    off=address-RAM
                    differences=[(hex(address+i),before[off+i],n[off+i],after[off+i]) for i in range(length) if n[off+i]!=after[off+i]]
                    assert not differences,(name,hex(address),'capture region mismatch',differences)
                comparison='All256 keeper bytes,58 context bytes,256 ball bytes and geometry scratch byte; renderer/effect allocator state is outside this claim'
            else:
                compare_memory(name,before,n,after,registers['SP']);comparison='Entire128KiB RAM except bounded256-byte call-stack scratch and return slot'
            mame[name]={'passed':True,'comparison':comparison,'instruction_mutations':False,'native_event_count':result.event_count}
    verify_source_snapshot(ROOT,source_hashes)
    fixture_path=args.output.parent/'ground-shot-workram.bin'
    report={'passed':True,'program_sha256':SHA,'emulator':f'Unicorn {U.__version__}','cpu_model':'MC68020','random_seed':'0x951c370','original_instruction_cases':dict(counts),'total_cases_passed':sum(counts.values()),'memory_write_events':dict(write_counts),'event_boundary_calls':dict(event_counts),'unexpected_writes':0,'planner_modes':dict(modes),'outcomes':dict(outcomes),'comparison':'Entire128KiB Work RAM except bounded256-byte stack scratch plus synthetic return slot; ordered external event arguments and successful SP return; geometry D0.w/D1.w; contact D0.w and external launch arguments','boundaries':{hex(k):v for k,v in boundary.items()},'mame_captures':mame,'continuous_ground_shot':timeline,'continuous_ground_shot_input':{'workram_file':fixture_path.name,'sha256':hashlib.sha256(fixture).hexdigest(),'actor_address':hex(ACTOR),'context_address':hex(CONTEXT),'keeper_template_capture':'keeper-native-setup-001','original_context_address':hex(setup_regs['A6']),'first_resume_entry':hex(setup_regs['PC']),'keeper_position':[-6600,3900,0],'ball_position':[-5200,4096,0],'launch':{'original_entry':'0x2afb4','actor':'0x4123c8','angle':128,'speed':60,'vertical_velocity_raw':'0x00100000'},'random_word_40e860':0,'ball_task_pause':'Original9e4(task1f) event; table0xcfe+0x1f*4 points to2a40c, and scheduler942/944 skips the resulting nonnegative task status'},'limitations':['Jump/dive alternatives and same-team launch kernels stop at explicit original entries.','This legacy catch suite stops at the state13 request; the release continuation is checked separately by validate_keeper_release.py.','This module begins after the outer keeper projection/facing-copy stage.','Sprite/effect allocation, scheduler and sound packet production are represented by original ordered calls.','Random cases establish arithmetic/control flow correspondence, not gameplay reachability.'],'sources_sha256':source_hashes,'sources_unchanged_during_run':True}
    args.output.parent.mkdir(parents=True,exist_ok=True);fixture_path.write_bytes(fixture);args.output.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:v for k,v in report.items() if k not in ('continuous_ground_shot','sources_sha256')},indent=2))

if __name__=='__main__':main()
