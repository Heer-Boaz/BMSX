#!/usr/bin/env python3
"""M19 original MC68020 cdf0 versus portable C, compact M18 inputs only.

Each interval preserves original registers, actual helper returns, selected
actor stack pointers and original974 wait arguments. Audio/callback/scheduler
bodies are explicit event contracts, not assumed worker implementations.
"""
import argparse
from collections import Counter
import ctypes as C
import gzip
import hashlib
import json
import os
from pathlib import Path
import random
import re
import shutil
import struct
import subprocess
import tempfile

from validate_match import Event, Result, evs
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM,SIZE,STACK,RETURN=0x400000,0x20000,0x417000,0xff000
ACTOR,VICTIM,TEAM,OTHER,POOL=0x412ec8,0x412cc8,0x413a48,0x4139c8,0x412ec8
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
SOURCES=('foul','ball_control','movement')
CLEANUP_RETURNS={0xd3fe,0x8274,0xcef6,0xcf4a,0xcf58,0xcfac,0xcff0,0xd03a,0xd05a,0xd112}

class Registers(C.Structure):
    _fields_=[('d',C.c_uint32*8),('a',C.c_uint32*7),('d_known',C.c_uint32*8),('a_known',C.c_uint32*7)]
class State(C.Structure):
    _fields_=[('entry',C.c_uint32),('regs',Registers),('stack',C.c_uint8*64),
              ('stack_used',C.c_uint16),('wait_ticks',C.c_uint16),
              ('selected_count',C.c_uint8),('finished',C.c_uint8),('external_call',C.c_uint8),('reserved',C.c_uint8)]
def sha(b):return hashlib.sha256(b).hexdigest()
def buf(b):return (C.c_uint8*len(b)).from_buffer_copy(b)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def stack_bytes(values):return b''.join(struct.pack('>I',v) for v in values)

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/foul/validation.json')
    ap.add_argument('--quick',action='store_true')
    ap.add_argument('--skip-mame',action='store_true')
    ap.add_argument('--mame',default=str(ROOT/'scripts/mame_headless.sh'))
    ap.add_argument('--natural',type=Path,help='Compact newly recorded naturalCDF0 capture directory; never an old frame history.')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()
    assert len(rom)==0x100000 and sha(rom)==SHA
    # Bind the original instruction shapes which are easiest to misinterpret.
    for pc,op in {0xce9c:'3e00',0xce92:'4caa000c0006',0xcec0:'51c8ffe4',
                  0xcf4c:'51ed23c2',0xd090:'205f',0xd0ca:'6b06',
                  0xd0ee:'66ff00003d60',0x5078:'7208',0x5098:'3b7c0009fc92',
                  0x52da:'48a8001c0004',0xd158:'4ef80b18'}.items():
        assert rom[pc:pc+len(bytes.fromhex(op))]==bytes.fromhex(op),(hex(pc),'opcode binding')
    program=buf(rom);inputs=[];fixtures={}
    for name in ('before-next-attempt','at-boundary'):
        stem=ROOT/f'captures/native-m18-boundaries/neutral-{name}'
        raw=Path(str(stem)+'-workram.bin').read_bytes()
        snapshot=json.loads(Path(str(stem)+'-snapshot.json').read_text())
        assert len(raw)==SIZE and snapshot['tick']==6835
        fixtures[name]=raw
        for suffix in ('-workram.bin','-snapshot.json'):
            path=Path(str(stem)+suffix);inputs.append(dict(path=str(path.relative_to(ROOT)),bytes=path.stat().st_size,sha256=sha(path.read_bytes())))
    assert sha(fixtures['at-boundary'])=='6d3ca47c51e3ef3dfbb8c7aae601387bd091e60a5d5dc8fafe8cd25183c812b8'
    sources=[ROOT/f'logic/recovered_{n}.c' for n in SOURCES]
    hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'scripts/validate_match.py'])
    rng=random.Random(0x9519cdf0);counts=Counter();instruction_counts=Counter();writes_count=Counter();event_counts=Counter();branches=Counter();digests={};chains=[];mame_cases=[]
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,len(rom));u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    boundaries={0x1886:1,0x1a4e:2,0xa80:3,0xaee:4,0xb8a:6}
    for pc in boundaries:u.mem_write(pc,b'\x4e\x75')
    stops={0x974,0xb18,0x10e50,0xd458};events=[];writes=[];steps=0;accepted=(1<<64)-1
    actor_ids={}
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def wr(n,v):u.reg_write(getattr(K,'UC_M68K_REG_'+n),v&0xffffffff)
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def hook(uc,pc,size,user):
        nonlocal steps
        if pc in stops:uc.emu_stop();return
        steps+=1
        if pc in (0xced0,0xcee0,0xcfd4,0xcf92,0xcfa2,0xcfb4,0xcfc4,0xd032,0xd052,0xd090,0xd0e2,0xd118,0xd132):branches[hex(pc)]+=1
        if pc in boundaries:
            ident=gw(reg('A7')+4);a=b=c=0
            if pc==0xb8a:
                a=actor_ids.get(ident,0);b=int(ident<64 and bool(accepted&(1<<ident)))
                wr('SR',(reg('SR')&~1)|(1-b))
            elif pc==0xaee:a=gl(reg('A7')+6)
            events.append((boundaries[pc],ident,pc,a,b,c))
    def memory(uc,access,a,n,v,user):
        assert RAM<=a and a+n<=RAM+SIZE,('write range',hex(reg('PC')),hex(a),n)
        writes.append((a,n))
    u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def incoming(overrides=None):
        rr=Registers()
        for i in range(8):rr.d[i]=rng.getrandbits(32);rr.d_known[i]=0xffffffff
        for i in range(7):rr.a[i]=rng.randrange(0,0x100000)&~1;rr.a_known[i]=0xffffffff
        rr.a[5]=0x410000
        for name,value in (overrides or {}).items():getattr(rr,name[0].lower())[int(name[1])]=value&0xffffffff
        return rr
    def initial():
        raw=bytearray(fixtures['at-boundary']);w16(raw,0x410162,0);raw[0xf7b5]=0
        raw[0x1011d]=255;raw[0x107a2]=0;raw[0x10152]=0;w16(raw,0x4123c2,0)
        w16(raw,0x4106dc,1);w32(raw,0x410140,0xffffffff);w32(raw,0x410144,ACTOR);w32(raw,0x410148,VICTIM)
        w16(raw,ACTOR,0x101);w16(raw,ACTOR+10,0);w16(raw,ACTOR+0x30,0);w16(raw,ACTOR+0x34,0)
        w16(raw,TEAM+6,0);w16(raw,TEAM+10,0);w32(raw,TEAM+0x4c,POOL);w32(raw,OTHER+0x4c,0x4123c8)
        w32(raw,ACTOR+0x66,TEAM);w32(raw,VICTIM+0x66,OTHER)
        return raw
    with tempfile.TemporaryDirectory(prefix='powergoal-foul-') as td:
        so=Path(td)/'foul.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8)
        lib.powergoal_foul_begin.argtypes=[C.POINTER(State),C.POINTER(Registers)]
        lib.powergoal_foul_tick.argtypes=[ptr,C.POINTER(State),ptr,C.c_uint64];lib.powergoal_foul_tick.restype=Result
        lib.powergoal_foul_return_external.argtypes=[C.POINTER(State),C.POINTER(Registers)];lib.powergoal_foul_return_external.restype=C.c_int
        lib.powergoal_foul_supply_d4.argtypes=[C.POINTER(State),C.c_uint32,C.c_uint32];lib.powergoal_foul_supply_d4.restype=C.c_int
        def setup(raw,entry=0xcdf0,rr=None,stack=(),known=True):
            rr=rr or incoming({'A2':ACTOR,'A3':0xffffffff,'A0':ACTOR,'A1':POOL,'D7':rng.getrandbits(16)<<16})
            st=State();lib.powergoal_foul_begin(C.byref(st),C.byref(rr));st.entry=entry
            b=stack_bytes(stack);st.stack_used=len(b)
            for i,v in enumerate(b):st.stack[i]=v
            oracle_stack=(b'\x00\x01' if entry in CLEANUP_RETURNS else b'')+b
            u.mem_write(RAM,bytes(raw));u.mem_write(STACK,struct.pack('>I',RETURN));u.mem_write(STACK-len(oracle_stack),oracle_stack)
            wr('SR',0x2000)
            for i in range(8):wr('D'+str(i),st.regs.d[i])
            for i in range(7):wr('A'+str(i),st.regs.a[i])
            wr('A7',STACK-len(oracle_stack));wr('PC',entry)
            actor_ids.clear()
            for side in range(2):
                for i in range(11):
                    a=0x4123c8+side*0xb00+i*256;actor_ids[r16(raw,a+0x22)]=a
            actor_ids[0x24]=0x413ac8;actor_ids[0x2c]=0
            return buf(raw),st
        def run():
            nonlocal steps
            steps=0;events.clear();writes.clear()
            try:u.emu_start(reg('PC'),RETURN,count=1000000)
            except Exception as error:raise AssertionError(('original',hex(reg('PC')),hex(reg('A7')),str(error)))
            pc=reg('PC');assert pc in stops,('endpoint',hex(pc),hex(reg('A7')))
            if pc==0xb18:events.append((11,0,pc,0,0,0))
            return pc
        def compare(group,n,st,out,pc):
            actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(n)
            wanted[STACK-RAM-512:STACK-RAM+16]=actual[STACK-RAM-512:STACK-RAM+16]
            if actual!=wanted:
                diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
                raise AssertionError((group,counts[group],'RAM',diff[:22],hex(pc),hex(st.entry)))
            assert evs(out)==events,(group,counts[group],'events',evs(out),events)
            assert not out.fault_entry,(group,'fault',hex(out.fault_entry))
            assert (pc==0x974)==bool(out.wait_ticks),(group,'yield',hex(pc),out.wait_ticks)
            if pc==0x974:
                assert gw(reg('A7')+4)==out.wait_ticks and gl(reg('A7'))==st.entry
            elif pc!=0xb18:assert out.external_entry==pc,(group,'external',hex(pc),hex(out.external_entry))
            for prefix,num in (('D',8),('A',7)):
                for i in range(num):
                    value=getattr(st.regs,prefix.lower())[i]
                    assert value==reg(prefix+str(i)),(group,counts[group],'register',prefix+str(i),hex(value),hex(reg(prefix+str(i))),hex(st.entry))
            assert STACK-reg('A7')==st.stack_used,(group,'stack length',hex(reg('A7')),st.stack_used,hex(st.entry))
            assert bytes(st.stack[:st.stack_used])==bytes(u.mem_read(reg('A7'),st.stack_used)),(group,'stack bytes',bytes(st.stack[:st.stack_used]).hex(),bytes(u.mem_read(reg('A7'),st.stack_used)).hex())
            counts[group]+=1;instruction_counts[group]+=steps;writes_count[group]+=len(writes);event_counts[group]+=len(events)
            d=digests.setdefault(group,hashlib.sha256());d.update(actual[:STACK-RAM-512]);d.update(actual[STACK-RAM+16:]);d.update(bytes(st));d.update(json.dumps(events).encode())
        def one(group,raw,entry=0xcdf0,rr=None,stack=(),keep=False):
            n,st=setup(raw,entry,rr,stack);before_regs={**{'D'+str(i):st.regs.d[i] for i in range(8)},**{'A'+str(i):st.regs.a[i] for i in range(7)}}
            out=lib.powergoal_foul_tick(n,C.byref(st),program,accepted);pc=run();compare(group,n,st,out,pc)
            if keep:mame_cases.append(dict(group=group,entry=entry,raw=bytes(raw),registers=before_regs,stack=(b'\x00\x01' if entry in CLEANUP_RETURNS else b'')+stack_bytes(stack),ram=bytes(n),state=bytes(st),events=events.copy(),pc=pc))
            return n,st,out,pc
        def resume_original():
            sp=reg('A7');wr('PC',gl(sp));wr('A7',sp+4)
        def edit_live(n,edits):
            b=bytearray(n)
            for a,width,v in edits:
                if width==1:b[a-RAM]=v&255
                elif width==2:w16(b,a,v)
                else:w32(b,a,v)
            C.memmove(n,bytes(b),SIZE)
            live_stack=bytes(u.mem_read(STACK-512,528));u.mem_write(RAM,bytes(b));u.mem_write(STACK-512,live_stack)

        for i in range(8 if args.quick else 128):
            rr=incoming();rr.d_known[7]=0
            _,st,_,_=one('M18_boundary_real_busy_actor',fixtures['at-boundary'],rr=rr,keep=i==0)
            assert st.regs.d[7]==rr.d[7] and st.regs.d_known[7]==0
        for i in range(16):
            raw=fixtures['at-boundary'];rr=incoming();rr.d_known[0]=0
            n,st=setup(raw,0x557c,rr);stops.add(0xcdf0);run();stops.remove(0xcdf0)
            assert reg('PC')==0xcdf0 and reg('D0')==(rr.d[0]&0xffff0000)|3
            rr.d[0]=reg('D0');rr.d_known[0]=65535;lib.powergoal_foul_begin(C.byref(st),C.byref(rr))
            out=lib.powergoal_foul_tick(n,C.byref(st),program,accepted);pc=run();compare('real_557c_dispatch_caller_D0_word',n,st,out,pc)
        for flag in (0,1,0x7f,0x80,0xa1,0xff):
            for height in (0,1,0x7fff,0x8000,0xffff):
                b=initial();b[ACTOR-RAM]=flag;w16(b,ACTOR+10,height)
                one('actor_ready_signed_byte_and_height',b,keep=flag==0x80 and height==0x8000)
        for team_count in (0,1,4,5,6,0x7fff,0x8000,0xffff):
            for actor_count in (0,1,2,0x7ffe,0x7fff,0xffff):
                for controller in (0xffffffff,0x4101ac):
                    b=initial();w16(b,TEAM+10,team_count);w16(b,ACTOR+0x30,actor_count);w32(b,0x410140,controller)
                    if controller!=0xffffffff:w16(b,controller+0x16,0xffff);w16(b,controller+0x1a,0xffff)
                    w16(b,TEAM+6,0xffff);w16(b,ACTOR+0x34,0xffff);w16(b,0x4106dc,0xffff)
                    _,st,_,_=one('counter_signed_branch_wrap_and_controller',b,keep=team_count==4 and actor_count==1 and controller==0x4101ac)
                    assert st.regs.d_known[7]&65535==65535
        for case in range(16 if args.quick else 512):
            b=initial();x=rng.randrange(65536);y=rng.randrange(65536)
            for i in range(10):
                a=POOL+i*256;w16(b,a,rng.choice((0,1,0x101,0x8000,0xffff)));w16(b,a+6,rng.randrange(65536));w16(b,a+8,rng.randrange(65536))
                if case%8==0:w16(b,a,1);w16(b,a+6,x+256);w16(b,a+8,y)
                if case%8==1:w16(b,a,0)
            w16(b,ACTOR,0x101);w16(b,ACTOR+6,x);w16(b,ACTOR+8,y);w16(b,ACTOR+10,0)
            rr=incoming({'A2':ACTOR,'A3':0xffffffff,'A0':ACTOR});rr.d_known[7]=0
            _,st,_,_=one('three_actor_selection_flags_ties_and_D7high',b,rr=rr,keep=case==0)
            assert st.regs.d[7]&0xffff0000==rr.d[7]&0xffff0000 and st.regs.d_known[7]==65535
        #8256's internal8276 retains a real additional825c return over waits.
        for ident in (0,13,14,15,0xfff3,0xfff2,0xfff1):
            for busy in (0,1,0xffff):
                b=initial();w16(b,0x410162,busy)
                one('announcement_nested_returns_and_signed_word',b,0x8256,incoming({'D0':0xa5a50000|ident,'A2':ACTOR,'A3':0xffffffff}),[0xcf18],keep=ident==0xfff3 and busy==1)
        for value in (0,1,0x0100,0x0101,0x8000,0xffff):
            b=initial();w16(b,0x4123c2,value)
            n,st,out,pc=one('ordinary_BYTE_clear_then_WORD_gate',b,0xcf4a,keep=value==0x0101)
            assert r16(n,0x4123c2)==value&255
            resume_original();out=lib.powergoal_foul_tick(n,C.byref(st),program,accepted);pc=run();compare('ordinary_BYTE_clear_then_WORD_gate',n,st,out,pc)
        for mode in (0,0x7f,0x80,0xff):
            for flags in (0,16,32,48):
                for counter in (0,39,40,0x8000,0xffff):
                    for random_word in (0,1,2,3):
                        b=initial();b[0x1011d]=mode;b[0xf7b5]=flags;w16(b,0x4106dc,counter);w16(b,0x40e860,random_word)
                        for i in range(16):w32(b,0x40fc96+i*32,1)
                        rr=incoming({'A2':ACTOR,'A3':0xffffffff,'D7':0x5a5a0000})
                        one('rare_effect_mode_flags_counter_rng_guards',b,0xcf58,rr)
        for free_slot in range(17):
            b=initial();b[0xf7b5]=32;w16(b,0x4106dc,40);w16(b,0x40e860,0)
            for i in range(16):w32(b,0x40fc96+i*32,0 if i==free_slot else 0xdeadbeef)
            rr=incoming({'A2':ACTOR,'A3':0xffffffff,'D7':0x70700000})
            one('effect_allocator_16_slots_live_D4',b,0xcf58,rr,keep=free_slot in (0,15,16))
        for known in (0,0xff,0xff00,0xffff0000):
            b=initial();b[0xf7b5]=32;w16(b,0x4106dc,40);w16(b,0x40e860,0)
            rr=incoming({'A2':ACTOR,'A3':0xffffffff,'D7':0x55aa0000});rr.d_known[4]=known
            n,st=setup(b,0xcf58,rr);stops.add(0x52be)
            out=lib.powergoal_foul_tick(n,C.byref(st),program,accepted);pc=run();compare('unknown_D4_stops_before_effect_write',n,st,out,pc)
            stops.remove(0x52be)
            assert st.external_call and bytes(st.stack[:4])==struct.pack('>I',0xcfa2)
            assert lib.powergoal_foul_supply_d4(C.byref(st),rr.d[4],known)==0
            assert lib.powergoal_foul_supply_d4(C.byref(st),rr.d[4],65535)==1
            out=lib.powergoal_foul_tick(n,C.byref(st),program,accepted);pc=run();compare('unknown_D4_stops_before_effect_write',n,st,out,pc)
        for flag in (0,1,255):
            for counter in (0,1,0xffff):
                b=initial();b[0x106ea]=flag;w16(b,0x4106dc,counter)
                _,st,_,pc=one('effect_wait_or_exact_external_D458',b,0xcfac,incoming({'A2':ACTOR,'A3':0xffffffff,'D7':0x8a5a0000}),keep=flag==1 and counter==1)
                assert bool(st.external_call)==bool(flag)
                if pc==0xd458:
                    rr=Registers.from_buffer_copy(bytes(st.regs));assert lib.powergoal_foul_return_external(C.byref(st),None)==0
                    assert lib.powergoal_foul_return_external(C.byref(st),C.byref(rr))==1 and st.entry==0xcfb8
        for i in range(16):
            b=initial();w32(b,0x4106e6,((i&1)*0x8000<<16)|0x1000)
            rr=incoming({'A2':ACTOR,'A3':0xffffffff,'D7':0x81810000})
            n,st=setup(b,0xd458,rr,[0xcfb8]);st.external_call=1
            assert lib.powergoal_foul_return_external(C.byref(st),C.byref(rr))==1
            # Explicit callee result fixture: no d458 body is claimed here.
            wr('PC',gl(reg('A7')));wr('A7',reg('A7')+4)
            out=lib.powergoal_foul_tick(n,C.byref(st),program,accepted);pc=run();compare('external_D458_return_contract_only',n,st,out,pc)
        for value in (0,1,0xffff):
            b=initial();w16(b,0x410162,value)
            one('severe_wait_requires_new_announcement',b,0xd03a,keep=value==1)
        for busy in (0,1,255):
            for pending in (0,1,0x100,0x8000,0xffff):
                b=initial();b[0x10152]=busy;w16(b,0x4123c2,pending)
                one('severe_dual_completion_gates',b,0xd05a,incoming({'A2':ACTOR,'D7':0x12340000}))
        for count in range(4):
            for accepted_value in (0,(1<<64)-1):
                accepted=accepted_value;b=initial();lst=[POOL+256*(i+1) for i in range(count)];rr=incoming({'A2':ACTOR,'A3':0xffffffff,'D7':0x80010000|count})
                _,_,out,_=one('callbacks_restore_exact_LIFO_and_acceptance',b,0xd072,rr,list(reversed(lst)),keep=count==3 and accepted==0)
                assert [e[3] for e in evs(out) if e[0]==6][:count+1]==[ACTOR,*reversed(lst)]
        accepted=(1<<64)-1
        for x in (0,0x1b00,0x1c00,0x1c01,0x7fff,0x8000,0x8001,0xe3ff,0xe400,0xffff):
            for y in (0,0x27f,0x280,0xfff,0x1000,0x1d80,0x1d81,0x7fff,0x8000,0x8fff,0x9000,0xffff):
                b=initial();w16(b,0x41014c,x);w16(b,0x41014e,y)
                one('coordinate_WORD_overflow_and_BMI_not_BLT',b,0xd0aa,keep=x==0x8000 and y==0x8000)
        for selector in (1,0x80,255):
            b=initial();b[0x107a2]=selector
            _,st,_,pc=one('penalty_direct_branch_no_fake_return',b,0xd0aa,keep=selector==1)
            assert pc==0x10e50 and not st.external_call and not st.stack_used
        for case in range(16 if args.quick else 512):
            b=initial();pool=0x4123c8;x=rng.randrange(65536);y=rng.randrange(65536)
            for i in range(10):
                a=pool+i*256;w16(b,a,rng.choice((0,1,0x8000,0xffff)));w16(b,a+6,rng.randrange(65536));w16(b,a+8,rng.randrange(65536));w16(b,a+10,0)
                if case%8==0:w16(b,a,1);w16(b,a+6,x+256);w16(b,a+8,y)
                if case%8==1:w16(b,a,0)
            if case%8==0:w16(b,pool+9*256+6,x)
            rr=incoming({'A1':pool,'A2':ACTOR,'A3':VICTIM,'D2':x,'D3':y,'D7':0xabab0000})
            _,st,_,_=one('nearest_only_first_nine_with_ties',b,0xd112,rr,keep=case==0)
            if case%8==0:assert st.regs.a[0]==pool
        for height in (0,1,0x7fff,0x8000,0xffff):
            for announcement in (0,1):
                b=initial();w16(b,VICTIM,1);w16(b,VICTIM+10,height);w16(b,0x410162,announcement)
                rr=incoming({'A0':VICTIM,'A2':ACTOR,'A3':VICTIM,'D7':0x43430000})
                one('receiver_ready_and_final_announcement',b,0xd400,rr,[0xd12c],keep=height==1 and announcement==1)

        # Complete controller chains use labeled external inputs at real
        # gates; they never claim the asynchronous actor workers were run.
        for severe in (False,True):
            for case in range(4 if args.quick else 32):
                b=initial();w16(b,ACTOR+0x30,1 if severe else 0)
                b[ACTOR-RAM]=(b[ACTOR-RAM]&~1)|(case&1);b[0xf7b5]=16 if case&2 else 0
                b[0x1011d]=255 if case&1 else 0
                n,st=setup(b);trace=[];gate_visits=Counter()
                for interval in range(60):
                    if interval:
                        edits=[];gate_visits[st.entry]+=1
                        if st.entry==0x8274 and gate_visits[st.entry]%2==0:edits.append((0x410162,2,0))
                        if st.entry==0xd03a and gate_visits[st.entry]==2:edits.append((0x410162,2,13))
                        if st.entry==0xd05a and gate_visits[st.entry]==2:edits.extend([(0x410152,1,0),(0x4123c2,2,0)])
                        if st.entry==0xd3fe and gate_visits[st.entry]>=2:
                            a=st.regs.a[0];edits.extend([(a,1,n[a-RAM]&127),(a+10,2,0)])
                        edit_live(n,edits);resume_original()
                    out=lib.powergoal_foul_tick(n,C.byref(st),program,accepted);pc=run()
                    group='full_severe_controller_with_external_inputs' if severe else 'full_ordinary_controller_with_external_inputs'
                    compare(group,n,st,out,pc);trace.append(dict(pc=hex(pc),continuation=hex(st.entry),wait=out.wait_ticks,stack_bytes=st.stack_used,events=evs(out)))
                    if pc!=0x974:break
                else:raise AssertionError(('chain did not finish',severe,case,hex(st.entry)))
                assert pc==0xb18 and not st.stack_used
                if case==0:chains.append(dict(group=group,external_inputs='Announcement/worker completion and actor readiness explicitly supplied at actual gates; no worker body equivalence claim.',intervals=trace))

        unknown=State();lib.powergoal_foul_begin(C.byref(unknown),None)
        assert all(v==0 for v in unknown.regs.d_known) and unknown.regs.a_known[5]==0xffffffff
        n=buf(fixtures['at-boundary']);out=lib.powergoal_foul_tick(n,C.byref(unknown),program,accepted)
        assert out.wait_ticks==1 and unknown.regs.d_known[7]==0 and unknown.regs.d[7]==0
        mame=dict(executed=False,reason='Explicit --skip-mame')
        if not args.skip_mame:mame=mame_compare(args.mame,Path(td)/'mame',mame_cases)
        natural=dict(executed=False,reason='No --natural capture supplied')
        if args.natural:
            natural=natural_compare(lib,program,args.natural)
            counts['natural_MAME_CDF0_intervals']=natural['intervals']
            inputs.extend(natural['inputs'])
    verify_source_snapshot(ROOT,hashes)
    report=dict(passed=True,program_sha256=SHA,source_sha256=hashes,inputs=inputs,
        cases=sum(counts.values()),groups=dict(counts),original_instructions=dict(instruction_counts),
        original_memory_writes=dict(writes_count),events=dict(event_counts),branches=dict(branches),
        result_digests={k:v.hexdigest() for k,v in digests.items()},chains=chains,independent_mame=mame,natural_mame=natural,
        proof=dict(full_workram_equal_except_synthetic_stack=True,all_D0_D7_A0_A6_equal=True,
            full_workram_scope='The2560 directed original-instruction cases and16 separately corroborating injected MAME intervals. Natural MAME has the explicitly listed7520-byte region scope.',
            original_task_owned_stack_equal=True,ordered_events_equal=True,actual_waits_and_returns_equal=True,
            scope='cdf0..d15c plus exact503a/5070/5098,52be,d400,8256/8276,6e68/6ec0,d438 and reused2b288.',
            external_bodies=['1886','1a4e','b8a','aee','a80','974','b18','d458','10e50'],
            limitations=['Native M18 input is not a physical CPU register capture; unknown incoming registers are varied.',
             'D7 belongs to matchtask21 and preserves high16; actor16142 remains separately active.',
             'Effect slot+8 copies incoming D4.low, whose unknown mask remains explicit in state.',
             'Audio/callback/scheduler bodies are ordered external events, not fake executed workers.',
             'D458 and penalty10e50 stop at their real call/branch with live registers/stack.',
             'Injected MAME intervals, when executed, are not natural gameplay.']))
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    (args.out.parent/'routine-map.json').write_text(json.dumps(routine_map(rom),indent=2)+'\n')
    print(json.dumps(dict(passed=True,cases=sum(counts.values()),groups=dict(counts),independent_mame=mame,report=str(args.out)),indent=2))

def mame_compare(executable,directory,cases):
    directory.mkdir(parents=True)
    for name in ('config','nvram'):(directory/name).mkdir()
    commands=['focus maincpu']
    for i,case in enumerate(cases):
        raw=bytearray(case['raw']);w32(raw,STACK,RETURN);offset=STACK-RAM-len(case['stack']);raw[offset:offset+len(case['stack'])]=case['stack']
        (directory/f'input{i}.bin').write_bytes(raw)
        commands+=['bpclear',f'load input{i}.bin,400000,20000','sr=2000']
        commands += [f'{name.lower()}={value:08x}' for name,value in case['registers'].items()]
        commands += [f'sp={STACK-len(case["stack"]):08x}',f'pc={case["entry"]:08x}',
            'bpset 1886,1,{printf "EV 1 %X 1886 0 0 0\\n",w@(sp+4);pc=d@sp;sp=sp+4;g}',
            'bpset 1a4e,1,{printf "EV 2 %X 1A4E 0 0 0\\n",w@(sp+4);pc=d@sp;sp=sp+4;g}',
            'bpset a80,1,{printf "EV 3 %X A80 0 0 0\\n",w@(sp+4);pc=d@sp;sp=sp+4;g}',
            'bpset aee,1,{printf "EV 4 %X AEE %X 0 0\\n",w@(sp+4),d@(sp+6);pc=d@sp;sp=sp+4;g}',
            # Callback identity/actor mapping is compared below from RAM IDs.
            'bpset b8a,1,{printf "CB %X\\n",w@(sp+4);pc=d@sp;sp=sp+4;g}',
            'bpset 974','bpset b18','bpset 10e50','bpset d458',f'printf "BEGIN {i}\\n"','g',
            f'printf "END {i} PC=%08X SP=%08X\\n",pc,sp',
            'printf "D %08X %08X %08X %08X %08X %08X %08X %08X\\n",d0,d1,d2,d3,d4,d5,d6,d7',
            'printf "A %08X %08X %08X %08X %08X %08X %08X\\n",a0,a1,a2,a3,a4,a5,a6',
            f'save after{i}.bin,400000,20000']
    commands+=['quit',''];script=directory/'probe.debug';script.write_text('\n'.join(commands))
    exe=shutil.which(executable);assert exe,('MAME executable',executable)
    cmd=[str(Path(exe).resolve()),'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-skip_gameinfo','-noplugins','-inipath',str(directory/'config'),'-cfg_directory',str(directory/'config'),'-nvram_directory',str(directory/'nvram')]
    env=os.environ.copy();env.update(SDL_VIDEODRIVER='dummy',SDL_AUDIODRIVER='dummy',QT_QPA_PLATFORM='offscreen')
    with (directory/'mame.log').open('w') as stream:proc=subprocess.run(cmd,cwd=directory,env=env,stdout=stream,stderr=subprocess.STDOUT,timeout=60)
    assert proc.returncode==0,('MAME return',proc.returncode,(directory/'mame.log').read_text()[-2000:])
    log=(directory/'debug.log').read_text();digest=hashlib.sha256()
    for i,case in enumerate(cases):
        m=re.search(rf'^BEGIN {i}\n(.*?)^END {i} PC=(\w+) SP=(\w+)\n.*?^D ([0-9A-F ]+)\n.*?^A ([0-9A-F ]+)',log,re.M|re.S)
        assert m,('missing MAME case',i,log[-2000:]);pc,sp=int(m[2],16),int(m[3],16);st=State.from_buffer_copy(case['state'])
        assert pc==case['pc'] and sp==STACK-st.stack_used
        assert [int(x,16) for x in m[4].split()]==list(st.regs.d),('MAME D',i,m[4],list(st.regs.d))
        assert [int(x,16) for x in m[5].split()]==list(st.regs.a),('MAME A',i,m[5],list(st.regs.a))
        actual=(directory/f'after{i}.bin').read_bytes();wanted=bytearray(case['ram']);wanted[STACK-RAM-512:STACK-RAM+16]=actual[STACK-RAM-512:STACK-RAM+16]
        assert actual==wanted,('MAME RAM',i,[(hex(j+RAM),wanted[j],actual[j]) for j in range(SIZE) if wanted[j]!=actual[j]][:20])
        assert actual[sp-RAM:STACK-RAM]==bytes(st.stack[:st.stack_used]),('MAME stack',i)
        observed=[];callbacks=iter([x for x in case['events'] if x[0]==6])
        for line in m[1].splitlines():
            if line.startswith('EV '):observed.append(tuple(int(x,16) for x in line.split()[1:]))
            elif line.startswith('CB '):
                event=next(callbacks);assert int(line.split()[1],16)==event[1];observed.append(event)
        if pc==0xb18:observed.append((11,0,0xb18,0,0,0))
        assert observed==case['events'],('MAME events',i,observed,case['events'])
        digest.update(actual);digest.update(json.dumps(observed).encode())
    return dict(executed=True,passed=True,engine='MAME0.276 original MC68020',role='Independent injected caller-local intervals, not natural capture',intervals=len(cases),full_nonstack_ram_equal=True,all_registers_equal=True,task_owned_stack_equal=True,ordered_events_equal=True,result_sha256=digest.hexdigest(),debug_script_sha256=sha(script.read_bytes()),temporary_dump_bytes=len(cases)*SIZE,retained_dump_bytes=0)

def natural_compare(lib,program,directory):
    """Replay measured BEFORE inputs; compare only recorded same-task intervals.

    This does not claim a native full-game scheduler or workers. The other
    tasks' actual next-frame RAM changes are the next interval's inputs.
    """
    directory=directory.resolve();path=directory/'trace.json.gz'
    if path.exists():run=json.loads(gzip.decompress(path.read_bytes()))
    else:path=directory/'run.json';run=json.loads(path.read_text())
    stack_args_measured=run['schema']=='powergoal.compact-natural-foul.v2'
    assert run['complete'] and run['program_sha256']==SHA and not run['interrupted_resume']
    entry_path=directory/'action_entry-workram.bin';raw=bytearray(entry_path.read_bytes());assert len(raw)==SIZE
    assert sha(raw)==run['retained_files_sha256']['action_entry-workram.bin']
    cache={};decoded=[];sizes={q['name']:q['bytes'] for q in run['regions']}
    for sample in run['samples']:
        current={}
        for name,part in sample['regions'].items():
            if 'hex' in part:cache[name]=bytearray.fromhex(part['hex'])
            else:
                for offset,data in part['patches']:cache[name][offset:offset+len(bytes.fromhex(data))]=bytes.fromhex(data)
            assert len(cache[name])==sizes[name] and sha(cache[name])==part['sha256'],('natural delta',sample['label'],name)
            current[name]=bytes(cache[name])
        decoded.append((sample,current))
    rr=Registers();entry=run['entry_registers'];anchor=entry['SP'];addresses=run['resolved_region_addresses']
    for i in range(8):rr.d[i]=entry['D'+str(i)];rr.d_known[i]=0xffffffff
    for i in range(7):rr.a[i]=entry['A'+str(i)];rr.a_known[i]=0xffffffff
    st=State();lib.powergoal_foul_begin(C.byref(st),C.byref(rr));n=buf(raw)
    checked=('match','foul','actors','ball','effect','modes');digest=hashlib.sha256();waits=Counter();eventcounts=Counter();calls=[];first_waits=0
    for interval in range(run['recorded_intervals']):
        before,br=decoded[2*interval];after,ar=decoded[2*interval+1]
        assert before['label']==f'BEFORE{interval:04d}' and after['label']==f'AFTER{interval:04d}'
        if interval:
            assert before['registers']['PC']==st.entry and before['registers']['SP']==anchor-st.stack_used+4
            offset=before['registers']['SP']-addresses['stack']
            # Original scheduler has decremented the pushed durationWORD to0
            # before returning to ADDQ cleanup. Native stores the requested
            # duration and consumes it on the next externally due tick.
            assert br['stack'][offset:offset+2]==b'\0\0',('natural elapsed duration',interval)
            assert br['stack'][offset+2:offset+st.stack_used-4]==bytes(st.stack[6:st.stack_used]),('natural resume stack',interval)
        for prefix,num in (('D',8),('A',7)):
            for i in range(num):assert getattr(st.regs,prefix.lower())[i]==before['registers'][prefix+str(i)],('natural entry registers',interval,prefix,i)
        # Restore every recorded Work RAM area, including real other-task
        # mutations since the previous yield. Sharedaudio is external here.
        for name,data in br.items():
            address=addresses[name]
            if RAM<=address<RAM+SIZE:raw[address-RAM:address-RAM+len(data)]=data
        C.memmove(n,bytes(raw),SIZE)
        out=lib.powergoal_foul_tick(n,C.byref(st),program,(1<<64)-1)
        regs=after['registers'];pc=regs['PC'];assert not out.external_entry and not out.fault_entry
        assert (pc==0x974)==bool(out.wait_ticks) and (pc==0xb18)==bool(out.finished)
        for name in checked:
            offset=addresses[name]-RAM;actual=bytes(n[offset:offset+sizes[name]])
            if actual!=ar[name]:
                diff=[(hex(addresses[name]+i),actual[i],ar[name][i]) for i in range(sizes[name]) if actual[i]!=ar[name][i]]
                raise AssertionError(('natural RAM',interval,name,diff[:25],hex(st.entry)))
            digest.update(actual)
        for prefix,num in (('D',8),('A',7)):
            for i in range(num):assert getattr(st.regs,prefix.lower())[i]==regs[prefix+str(i)],('natural final register',interval,prefix,i,hex(getattr(st.regs,prefix.lower())[i]),hex(regs[prefix+str(i)]))
        assert anchor-regs['SP']==st.stack_used,('natural stack depth',interval,anchor-regs['SP'],st.stack_used)
        offset=regs['SP']-addresses['stack'];actual_stack=ar['stack'][offset:offset+st.stack_used]
        assert actual_stack==bytes(st.stack[:st.stack_used]),('natural stack bytes',interval,actual_stack.hex(),bytes(st.stack[:st.stack_used]).hex())
        if out.wait_ticks:
            assert struct.unpack_from('>H',actual_stack,4)[0]==out.wait_ticks
            waits[out.wait_ticks]+=1
            if st.entry==0xd3fe and r32(n,0x41012a)!=st.regs.a[2]:first_waits+=1
        # These events are helper-entry measurements. Successful callbacks'
        # scheduler record mutations and Cflag are outside this core contract.
        observed=[]
        for e in before['events']:
            kind=e['kind'];eventcounts[kind]+=1
            if kind in ('SOUND','STOP_SOUND'):observed.append((1 if kind=='SOUND' else 2,e['id'],e['pc'],0))
            elif kind=='CALLBACK':observed.append((6,e.get('stack_id',e.get('id')),e['pc'],None))
            elif kind=='ALLOCATE' and e['pc'] in (0xa80,0xaee):observed.append((3 if e['pc']==0xa80 else 4,e.get('task_id',e.get('stack_id')),e['pc'],e.get('extra_actor') if e['pc']==0xaee else 0))
            elif kind=='ANNOUNCEMENT':
                assert e['id']==st.regs.d[0]&65535,('natural announcement argument',interval,e)
                assert e['ret'] in (0xcf18,0xcf2e,0xd012,0xd028)
                calls.append(dict(interval=interval,id=e['id'],ret=hex(e['ret']),frame=e['frame']))
        expected=[(e.kind,e.id,e.entry,e.arg0) for e in out.events[:out.count] if e.kind!=11]
        assert len(observed)==len(expected),('natural events count',interval,observed,expected)
        for actual,wanted in zip(observed,expected):
            assert actual[0]==wanted[0] and actual[2]==wanted[2],('natural event order',interval,actual,wanted)
            if actual[0] in (1,2):assert actual==wanted
            # r2 records actual stack arguments; the earlier measurement had
            # D0.low mislabeledid and is explicitly not an argument oracle.
            elif stack_args_measured:
                assert actual[1]==wanted[1],('natural stack ID',interval,actual,wanted)
                if actual[0]==4:assert actual[3]==wanted[3],('natural AEE argument',interval,actual,wanted)
        digest.update(bytes(st));digest.update(json.dumps(observed).encode())
    assert st.finished and st.entry==0xb18 and not st.stack_used
    return dict(executed=True,passed=True,engine='MAME0.276 natural original task21 capture',intervals=run['recorded_intervals'],
        inputs=[dict(path=str(p.relative_to(ROOT)),bytes=p.stat().st_size,sha256=sha(p.read_bytes())) for p in (path,entry_path)],
        task_slot=hex(run['entry_context']['slot']),entry_sp=hex(anchor),measured_entry_D7=hex(entry['D7']),
        frame_start=run['entry_context']['frame'],frame_finish=run['finish_context']['frame'],
        all_15_registers_equal=True,task_owned_stack_equal=True,actual_waits_equal=True,waits=dict(waits),
        compared_regions=[dict(name=name,address=hex(addresses[name]),bytes=sizes[name]) for name in checked],
        compared_bytes_per_interval=sum(sizes[name] for name in checked),full_workram_interval_claim=False,
        helper_entry_order_equal=True,sound_arguments_equal=True,stack_event_arguments_equal=stack_args_measured,
        callback_success_Cflag_measured=False,event_counts=dict(eventcounts),announcements=calls,
        external_actor_inputs='Each measured BEFORE region is restored; asynchronous16142/dd90/e1de/official/announcement workers are not translated by this comparison.',
        result_sha256=digest.hexdigest())

def routine_map(rom):
    def span(a,b):return dict(start=hex(a),end_exclusive=hex(b),sha256=sha(rom[a:b]))
    def table(a,b,width,meaning):
        return dict(span(a,b),width=width,meaning=meaning,bytes_hex=rom[a:b].hex(),
                    values=list(struct.unpack('>'+('H' if width==2 else 'I')*((b-a)//width),rom[a:b])))
    blocks=[
        (0xcdf0,0xce32,'powergoal_foul_tick','case 0xcdf0:','Sounds 3/87, BYTE flags, ball bit3 and exact 2b288 release; A2 attacker/A3 controller, real d400 return ce32.'),
        (0xce32,0xce5e,'powergoal_foul_tick','case 0xce32:{','Camera actor/targets, wrapped WORD statistics and signed controller pointer; 8276 return ce5e.'),
        (0xce5e,0xce88,'powergoal_foul_tick','uint8_t*a=at(r,s->regs.a[2]);r[0x13ac8]|=16;','Official callback, attacker state1, then bit7; no worker body executes here.'),
        (0xce88,0xce9e,'powergoal_foul_tick','full(s,2,(uint32_t)sw(r16(a+6)));','MOVEM.W sign-extends D2/D3; 5098 returns count. MOVE.W D0,D7 preserves match D7.high.'),
        (0xce9e,0xced0,'powergoal_foul_tick','if((uint16_t)s->regs.d[0]){','State2 callbacks and original actor LONG pushes; AEE task2c receives the actor as extra argument.'),
        (0xced0,0xceee,'powergoal_foul_tick','int under_five=','Signed team count<5 and actor count>=2 select severe; original SLT/SGE BYTE outputs.'),
        (0xceee,0xcf34,'powergoal_foul_tick','case 0xcef6:','Actual10-tick wait, mode-guarded B4 and signed WORD announcements13/14; internal825c returns preserved.'),
        (0xcf34,0xcf6a,'powergoal_foul_tick','case 0xcf34:','Worker2c callback,120-tick wait, SF.B4123c2 then mandatory1-tick wait/TST.W; stop B4 after full WORD zero.'),
        (0xcf6a,0xcfa4,'powergoal_foul_tick','if(!(r[0x1011d]&128u)','Mode/bit5/unsigned counter/RNG-low2 gates, exact saved incident and52be call; no RNG advance.'),
        (0xcfa4,0xcfd4,'powergoal_foul_tick','case 0xcfac:','Effect BYTE high flag versus WORD counter waits; d458 is external with cfb8 return; restores incident after actual return.'),
        (0xcfd4,0xcff2,'powergoal_foul_tick','case 0xcfd4:{','Severe actor/team/controller WORD increments and actual10-tick wait.'),
        (0xcff2,0xd02e,'powergoal_foul_tick','case 0xcff0:','Severe mode guard/B4 and signed WORD announcements13/15; real nested wait returns.'),
        (0xd02e,0xd068,'powergoal_foul_tick','case 0xd03a:','Wait until new announcement nonzero, then8276 waits until zero; worker2c callback and dual completion gates.'),
        (0xd068,0xd0aa,'powergoal_foul_tick','case 0xd072:','Clear effect WORD and await announcement; conditional A8/state0 callbacks, reverse LIFO actor restoration.'),
        (0xd0aa,0xd0c2,'powergoal_foul_tick','word(s,1,0x1b00);word(s,0,r16(r+0x1014c));','WORD X negation/clamp uses signed BLE; 8000 overflows negation and is retained.'),
        (0xd0c2,0xd0e6,'powergoal_foul_tick','word(s,0,r16(r+0x1014e));','Y bound selection uses subtraction N(BMI); later bounds use signed BGT/BGE.'),
        (0xd0e6,0xd10a,'powergoal_foul_tick','addr(s,3,r32(r+0x10148));','Victim replaces controller A3; nonzero penalty BYTE branches directly10e50; ordinary team count, pool and MOVEM.W point.'),
        (0xd10a,0xd132,'powergoal_foul_tick','case 0xd112:','Mandatory1-tick wait then5070 eligibility; camera/receiver publication, real d400 return d12c and8276 return d132.'),
        (0xd132,0xd15c,'powergoal_foul_tick','case 0xd132:','Receiver state3 and official pending-bit0 callbacks followed by real JMP b18; no synthetic player reset.'),
        (0xd3f6,0xd40c,'powergoal_foul_tick','case 0xd3fe:case 0xd400:{','Busy BYTE sign/positive height gates yield at974 and resume d3fe; actual helper return remains on task stack.'),
        (0x8252,0x827e,'powergoal_foul_tick','case 0x8274:case 0x8276:','8256/8276 preserve D0 and nested825c/outer return; task25 A80 restart occurs after existing announcement becomes zero.'),
        (0x503a,0x5070,'distances','static void distances(','All ten roster distance WORDs from wrapping signed deltas and32-bit square/sum/SWAP; WORD-zero actors get ffff.'),
        (0x5070,0x5098,'nearest','static int nearest(','Only first nine eligible actors; first tie wins. Return flags come from TST.W(A0).'),
        (0x5098,0x50f0,'select_three','static void select_three(','Three DBRA selection passes over ten actors; list40fc66, count40fc92, removed distanceffff, preserved D6/D7/A2/A3.'),
        (0x52be,0x52e4,'effect','static int effect(','Sixteen-slot DBEQ allocator; exact table pointer and D2/D3/D4 WORD copies; unknown D4 stops before helper execution.'),
        (0x6e68,0x6e76,'powergoal_foul_tick','w16(r+0x10138,0x78);','Camera WORD targets0078/0030; shared6ec0 tail sets bit6.'),
        (0x6ec0,0x6ec8,'powergoal_foul_tick','w16(r+0x10138,0x78);','Shared camera flag6 tail retains other BYTE bits.'),
        (0xd438,0xd44c,'powergoal_foul_tick','if(r[0xf7b5]&16u)sound(&out,0xa8);','Mode BYTE40f7b5 bit4 requests original sound A8.')]
    groups=['M18_boundary_real_busy_actor','real_557c_dispatch_caller_D0_word','actor_ready_signed_byte_and_height',
        'counter_signed_branch_wrap_and_controller','three_actor_selection_flags_ties_and_D7high','announcement_nested_returns_and_signed_word',
        'ordinary_BYTE_clear_then_WORD_gate','rare_effect_mode_flags_counter_rng_guards','effect_allocator_16_slots_live_D4',
        'unknown_D4_stops_before_effect_write','effect_wait_or_exact_external_D458','external_D458_return_contract_only',
        'severe_wait_requires_new_announcement','severe_dual_completion_gates','callbacks_restore_exact_LIFO_and_acceptance',
        'coordinate_WORD_overflow_and_BMI_not_BLT','penalty_direct_branch_no_fake_return','nearest_only_first_nine_with_ties',
        'receiver_ready_and_final_announcement','full_ordinary_controller_with_external_inputs','full_severe_controller_with_external_inputs',
        'natural_MAME_CDF0_intervals']
    code=[(0xcdf0,0xd15c),(0xd3f6,0xd40c),(0x8252,0x827e),(0x503a,0x50f0),(0x52be,0x52e4),(0x6e68,0x6e76),(0x6ec0,0x6ec8),(0xd438,0xd44c)]
    routines=[dict(c_source='logic/recovered_foul.c',c_function='powergoal_foul_tick',title='Original foul matchtask21 coroutine',
        entries=['0xcdf0','0xd400','0x8256','0x8276','0x5098','0x5070','0x52be'],code_ranges=[span(a,b) for a,b in code],
        role='coroutine',aliases=['distances','nearest','select_three','effect','announce','reaction','callback','wait_at','call','returned'],
        tables=[table(0x52e4,0x5328,4,'Seventeen original effect worker entries; D0=13 selects13b8c'),
                table(0x555c,0x557c,4,'External557c dispatch; state3 selects cdf0'),
                table(0x5590,0x55e0,4,'External actor reaction dispatch; actions1/2/3 select dd90/e1de/e452')],
        validation_groups=groups,notes='Full translated controller with ordered external events; three actor LONGs, real nested returns and974 waitwords. D7.high retains incoming match context. Native input alone is not physical CPU evidence.',
        external_boundaries=['0x1886','0x1a4e','0xb8a','0xaee','0xa80','0x974','0xb18','0xd458','0x10e50','0x52be whenD4.lowunknown'],
        reused_helpers=[dict(entry='0x2b288',c_function='powergoal_release_ball',c_source='logic/recovered_ball_control.c',range=span(0x2b288,0x2b2aa))],
        asm_c_blocks=[dict(span(a,b),c_source='logic/recovered_foul.c',c_function=fn,c_anchor=anchor,meaning=meaning,opcode_bytes_hex=rom[a:b].hex()) for a,b,fn,anchor,meaning in blocks])]
    for name,title,notes in [
        ('powergoal_foul_begin','Native CDF0 continuation initializer','Copies explicit incoming registers/masks; NULL invents no live values. A5 is verified410000. Caller557c sets D0.low=3 before entry.'),
        ('powergoal_foul_return_external','Actual d458 return adapter','Requires actual returned registers and exact cfb8 return LONG. Does not execute external callee; penalty branch cannot return here.'),
        ('powergoal_foul_supply_d4','Known D4 input adapter','Only52be input boundary; requires known low16 before allocator writes. No guessed D4 or consumed call return.')]:
        routines.append(dict(c_source='logic/recovered_foul.c',c_function=name,title=title,entries=[],code_ranges=[],role='host-adapter',aliases=[],tables=[],validation_groups=groups,notes=notes,external_boundaries=[],asm_c_blocks=[]))
    return dict(program_sha256=SHA,address_units='Original MC68020 byte addresses; endpoints exclusive.',routines=routines,
        caller_contract=dict(span(0x557c,0x5590),opcode_bytes_hex=rom[0x557c:0x5590].hex(),meaning='Original MOVE.W matchstate,D0 preserves high half; state3 indirectly jumps to cdf0. Tested separately; no invented scheduler state.'))

if __name__=='__main__':main()
