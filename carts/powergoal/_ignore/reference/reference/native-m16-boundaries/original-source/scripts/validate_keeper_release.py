#!/usr/bin/env python3
"""Original MC68020 checks for held keeper, throw/kick and return to normal."""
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
from validate_keeper import (ROOT,RAM,SIZE,ACTOR,CONTEXT,BALL,STACK,RETURN,SHA,
    Pair,Result,BallEffect,w16,w32,r16,r32,s16,event_tuple)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    p.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/keeper/release-validation.json')
    args=p.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=args.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a));q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    boundary={0x1886:1,0x9e4:2,0xaee:3,0x52be:4,0x31a0:5,0xa36:6,0x1a4e:7,0xa8a:8}
    for pc in boundary:u.mem_write(pc,b'\x4e\x75')
    calls=[];writes=[];unexpected=[];external_stop=0
    allowed=[];counts=Counter();write_counts=Counter();call_counts=Counter();modes=Counter();branches=Counter()
    def hook(uc,pc,size,user):
        if pc==external_stop:uc.emu_stop();return
        if pc not in boundary:return
        kind=boundary[pc];sp=uc.reg_read(K.UC_M68K_REG_A7)
        if kind in (1,2,3,6,7,8):calls.append((kind,int.from_bytes(uc.mem_read(sp+4,2),'big'),0,0,0,0,int.from_bytes(uc.mem_read(sp+6,4),'big') if kind==8 else 0))
        elif kind==4:calls.append((kind,uc.reg_read(K.UC_M68K_REG_D0)&65535,uc.reg_read(K.UC_M68K_REG_D2)&65535,uc.reg_read(K.UC_M68K_REG_D3)&65535,uc.reg_read(K.UC_M68K_REG_D4)&65535,0,0))
        else:
            d0=uc.reg_read(K.UC_M68K_REG_D0)
            calls.append((kind,d0&65535,d0>>16,uc.reg_read(K.UC_M68K_REG_D2)&65535,uc.reg_read(K.UC_M68K_REG_D3)&65535,uc.reg_read(K.UC_M68K_REG_D4)&65535,uc.reg_read(K.UC_M68K_REG_A0)&65535))
    u.hook_add(U.UC_HOOK_CODE,hook)
    def written(uc,access,a,size,value,user):
        writes.append((a,size))
        if not any(lo<=a and a+size<=hi for lo,hi in allowed):unexpected.append((a,size));uc.emu_stop()
    u.hook_add(U.UC_HOOK_MEM_WRITE,written)
    rng=random.Random(0x951e60a);base=(ROOT/'build/pwrgoal/keeper/ground-shot-workram.bin').read_bytes()
    def initial(side=1,human=0):
        b=bytearray(base);a=ACTOR;ctx=CONTEXT;team=0x413a48 if side else 0x4139c8
        b[a-RAM]=side;b[a+1-RAM]|=64;w16(b,a+6,-6600 if side else 6600);w16(b,a+8,4096);w16(b,a+10,0);w16(b,a+4,0)
        w16(b,a+0x40,20);w16(b,a+0xfa,24);w16(b,a+0x5e,0 if side else 128);w16(b,a+0x58,0xffff);w16(b,a+0x5a,0);w16(b,a+0xec,0 if side else 4)
        w16(b,a+0x4c,0);w16(b,a+0x4e,0);w32(b,a+0xde,0x1e60a);w16(b,a+0xe2,13);w16(b,a+0xe4,13);w32(b,a+0x66,team);b[team+0x16-RAM]=human;b[a+0x28-RAM]=255
        w32(b,team+0x2c,0x4130c8);w32(b,team+0x30,0x4131c8)
        for addr,x,y in ((0x4130c8,-2000 if side else 2000,4096),(0x4131c8,-500 if side else 500,4200)):
            w16(b,addr+6,x);w16(b,addr+8,y)
        b[ctx-RAM:ctx-RAM+58]=bytes(58);w16(b,ctx+0x2c,0x1200)
        b[BALL-RAM]=0x80|(side<<6);w16(b,BALL+6,r16(b,a+6));w16(b,BALL+8,4096);w16(b,BALL+10,256);w16(b,BALL+0x22,0);w32(b,BALL+0x2c,0);b[BALL+0x82-RAM]=0
        w32(b,0x411b8a,a);w32(b,0x411b8e,a);w16(b,0x410090,5);w16(b,0x40e860,0);w16(b,0x408114,1);w16(b,0x40fc48,0);b[0x410126-RAM]=0;b[0x40f7b5-RAM]&=0xbf
        return b
    def verify(name,entry,b,n,events=(),value=None,external=0,dispatch=False,actor=ACTOR,context=CONTEXT):
        nonlocal external_stop
        external_stop=external;calls.clear();writes.clear();unexpected.clear();u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for reg in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D1,K.UC_M68K_REG_D2,K.UC_M68K_REG_D3,K.UC_M68K_REG_D4,K.UC_M68K_REG_D5,K.UC_M68K_REG_D6,K.UC_M68K_REG_D7,K.UC_M68K_REG_A0,K.UC_M68K_REG_A1,K.UC_M68K_REG_A3,K.UC_M68K_REG_A4):u.reg_write(reg,0x1234abcd)
        u.reg_write(K.UC_M68K_REG_A2,actor);u.reg_write(K.UC_M68K_REG_A6,context);u.reg_write(K.UC_M68K_REG_A5,0x410000);u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        stop=0x1bed0 if dispatch else RETURN
        try:u.emu_start(entry,stop,count=3000000)
        except U.UcError as e:raise AssertionError((name,counts[name],'original error',hex(u.reg_read(K.UC_M68K_REG_PC)),str(e))) from e
        assert u.reg_read(K.UC_M68K_REG_PC)==(external or stop),(name,'stop',hex(u.reg_read(K.UC_M68K_REG_PC)),hex(external or stop))
        assert not unexpected,(name,counts[name],'write bounds',unexpected)
        actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(n);wanted[STACK-RAM-256:STACK-RAM+4]=actual[STACK-RAM-256:STACK-RAM+4]
        if wanted!=actual:
            ds=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((name,counts[name],hex(entry),'RAM',ds[:25]))
        assert calls==list(events),(name,counts[name],hex(entry),'events',calls,list(events))
        if value is not None:assert (u.reg_read(K.UC_M68K_REG_D0)&65535,u.reg_read(K.UC_M68K_REG_D1)&65535)==value,(name,'pair',value,hex(u.reg_read(K.UC_M68K_REG_D0)),hex(u.reg_read(K.UC_M68K_REG_D1)))
        if not external:assert u.reg_read(K.UC_M68K_REG_A7)==STACK+(0 if dispatch else 4)
        counts[name]+=1;write_counts[name]+=len(writes);call_counts[name]+=len(calls)
    sources=[ROOT/'logic'/n for n in ('recovered_keeper.c','recovered_keeper_animation.c','recovered_contact.c','recovered_ball_launch.c','recovered_ball_control.c','recovered_movement.c','recovered_player.c','recovered_geometry.c','recovered_walk_animation.c')]
    source_hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_keeper.py'])
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-release-') as tmp:
        shared=Path(tmp)/'keeper.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(shared)],check=True)
        lib=C.CDLL(str(shared));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_keeper_tick.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_tick.restype=Result
        lib.powergoal_keeper_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_continue.restype=Result
        lib.powergoal_keeper_release.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr];lib.powergoal_keeper_release.restype=Result
        lib.powergoal_keeper_lofted_plan.argtypes=[ptr,C.c_uint32,C.c_uint32,tab];lib.powergoal_keeper_lofted_plan.restype=Pair
        lib.powergoal_tick_ball_core.argtypes=[ptr,tab];lib.powergoal_tick_ball_core.restype=BallEffect
        allowed[:]=[(STACK-256,STACK+4),(CONTEXT,CONTEXT+58)]
        for variant in range(600):
            b=initial(variant&1);x=rng.choice((-8000,-7200,-7168,-6700,-6300,-4000,4000,6300,6700,7168,7200,8000));y=rng.choice((2500,0xbd3,0xbd4,0xc9c,4096,0x1364,0x142c,0x142d,5700))
            w16(b,0x411b84,x);w16(b,0x411b86,y);w16(b,0x411b88,rng.randrange(1,100));w16(b,BALL+6,rng.choice((-7200,-6600,0,6600,7200)));w16(b,BALL+10,rng.randrange(1200));w32(b,BALL+0x2c,rng.getrandbits(24));b[BALL-RAM]=rng.choice((0x20,0x60));b[BALL+0x82-RAM]=rng.choice((0,0,1,255));w16(b,BALL+0x22,rng.randrange(16,100));angle=rng.randrange(256);w16(b,BALL+0x20,angle);w16(b,BALL+0x24,(q15[angle]+1)*r16(b,BALL+0x22)//32768);w16(b,BALL+0x28,(q15[(angle+192)&255]+1)*r16(b,BALL+0x22)//32768)
            n=(C.c_uint8*SIZE).from_buffer_copy(b);result=lib.powergoal_keeper_lofted_plan(n,ACTOR,CONTEXT,q15);verify('lofted_prediction',0x22c1c,b,n,value=(result.a,result.b));modes[hex(n[CONTEXT+3-RAM])]+=1
        print('Lofted prediction passed',sum(counts.values()),flush=True)
        allowed[:]=[(STACK-256,STACK+4),(ACTOR,ACTOR+256),(CONTEXT,CONTEXT+58),(BALL,BALL+256),(0x412dc8,0x412ec8),(0x40fc94,0x40fc95),(0x410090,0x410092),(0x41015d,0x41015e),(0x41033b,0x41033c),(0x4106ea,0x4106ec),(0x410778,0x41079e),(0x411b84,0x411b8a),(0x412eb8,0x412eba),(0x4139b8,0x4139ba)]
        def case(name,entry,b,dispatch=False):
            n=(C.c_uint8*SIZE).from_buffer_copy(b)
            if dispatch:result=lib.powergoal_keeper_tick(n,ACTOR,CONTEXT,program,q15)
            elif entry in (0x1f978,0x1f9cc):result=lib.powergoal_keeper_release(n,ACTOR,CONTEXT,entry,program)
            else:result=lib.powergoal_keeper_continue(n,ACTOR,CONTEXT,entry,program,q15)
            verify(name,0x1be9a if dispatch else entry,b,n,[event_tuple(e) for e in result.events[:result.event_count]],external=result.external_entry,dispatch=dispatch)
            branches[hex(result.external_entry or result.next_entry)]+=1
            return bytearray(n),result
        for entry in (0x1e60a,0x1e760,0x1e7ea,0x1e878,0x1e93c,0x1e9e8,0x1eb16):
            for variant in range(72):
                b=initial(variant&1,(variant>>1)&1);w16(b,0x40fc48,variant%3);w16(b,0x408114,variant%4);w16(b,0x40e860,rng.getrandbits(16));w16(b,CONTEXT+0x14,rng.choice((1,2,10,11,179,180,181,240)));w16(b,CONTEXT+0x12,rng.choice((0,1,2,20,30)));b[ACTOR+0x28-RAM]=rng.choice((255,254,253,251,247,239,223,207));b[CONTEXT+0x34-RAM]=rng.randrange(3)
                w16(b,ACTOR+0x5e,rng.choice((0,1,63,64,65,127,128,191,192,193,255)));w16(b,BALL+10,rng.choice((-1,0,1,15,255,256)));w32(b,BALL+0x2c,rng.choice((0xffff0000,0x00010000,0x00020000,0x00100000,0x00008000)))
                if variant%12==0:w16(b,0x410090,rng.choice((0,2,3,5)))
                case('held_decisions_and_timers',entry,b)
        for entry,max_index in ((0x1ea2a,6),(0x1eb5c,11)):
            for index in range(-1,max_index):
                for countdown in (0,1,2,0xffff):
                    for side in (0,1):
                        b=initial(side,index&1);w16(b,0x40fc48,index%3);w16(b,ACTOR+0x58,index);w16(b,ACTOR+0x5a,countdown);w16(b,ACTOR+0xec,rng.randrange(8));w16(b,CONTEXT+0x2c,0x1400);b[CONTEXT+0x34-RAM]=0 if index%3 else 1
                        case('release_animation_gates',entry,b)
        for entry in (0x1eab0,0x1eac2,0x1ec00,0x1ec0e):
            for counter in (0,1,59,60,61,62,65535):
                for side in (0,1):
                    b=initial(side);w16(b,CONTEXT+0x12,counter);case('recovery_counter_boundaries',entry,b)
        for entry in (0x1f978,0x1f9cc):
            for side in (0,1):
                for human in (0,1):
                    for distance in (0x100,0x1000,0x1300,0x1400,0x1800):
                        b=initial(side,human);w16(b,CONTEXT+0x2c,distance);w16(b,ACTOR+0x5e,rng.randrange(256));b[BALL+0x82-RAM]=rng.choice((0,1,255));case('release_caller',entry,b)
        print('Held/release/recovery branches passed',sum(counts.values()),flush=True)
        flows=[]
        for side in (0,1):
            for style in (0,1,2,3):
                for action in ('throw','kick'):
                    b=initial(side);w16(b,0x408114,style);w16(b,0x40e860,0 if action=='throw' else 60)
                    # The target pointer fallback used when low seed bits=0
                    # selects a captured-style teammate position at the same
                    # exact original distance boundary as the random branch.
                    receiver_x=(r16(b,ACTOR+6)+(4608 if action=='throw' else 5088)*(1 if side else -1))&65535
                    w16(b,0x4130c8+6,receiver_x);w16(b,0x4130c8+8,4096)
                    active=False;released=False;normal=False;trace=[]
                    for frame in range(420):
                        b,result=case('continuous_'+action,0,b,dispatch=True)
                        for e in result.events[:result.event_count]:
                            if e.kind==2 and e.id==0x1f:active=False
                            if e.kind==6 and e.id==0x1f:active=True
                        assert not result.external_entry,(side,style,action,frame,hex(result.external_entry))
                        if not(b[ACTOR+1-RAM]&64):released=True
                        trace.append({'tick':frame,'state':r16(b,ACTOR+0xe2),'entry':hex(r32(b,ACTOR+0xde)),'frame':s16(r16(b,ACTOR+0x58)),'ball_owned':bool(b[ACTOR+1-RAM]&64),'ball_task_active':active,'ball_x':s16(r16(b,BALL+6)),'ball_y':s16(r16(b,BALL+8)),'ball_z':s16(r16(b,BALL+10)),'match':r16(b,0x410090),'events':[event_tuple(e) for e in result.events[:result.event_count]]})
                        if released and r16(b,ACTOR+0xe2)==1 and r16(b,ACTOR+0xe4)==1 and r32(b,ACTOR+0xde)==0x1bfa8:normal=True;break
                        if active:
                            n=(C.c_uint8*SIZE).from_buffer_copy(b);lib.powergoal_tick_ball_core(n,q14);b=bytearray(n)
                    assert normal,(side,style,action,'did not return',trace[-5:])
                    assert released and r16(b,0x410090)==0 and active
                    command=0x5b if action=='throw' else 0x7c
                    assert any(any(ev[0]==1 and ev[1]==command for ev in row['events']) for row in trace),(side,style,action,'wrong release')
                    flows.append({'team':side,'holding_choice':style,'action':action,'ticks':len(trace),'trace':trace})
        mame={}
        for name,kind in (('keeper-held-001','held'),('keeper-throw-001','release'),('keeper-kick-001','release')):
            directory=ROOT/'captures'/name;before=(directory/'before-workram.bin').read_bytes();after=(directory/'after-workram.bin').read_bytes();receipt=json.loads((directory/'run.json').read_text());reg=receipt['before_registers'];n=(C.c_uint8*SIZE).from_buffer_copy(before)
            if kind=='held':result=lib.powergoal_keeper_continue(n,reg['A2'],reg['A6'],reg['PC'],program,q15)
            else:result=lib.powergoal_keeper_release(n,reg['A2'],reg['A6'],reg['PC'],program)
            assert not result.external_entry
            ranges=[(reg['A2'],256),(reg['A6'],58),(BALL,256),(0x412dc8,2),(0x4138c8,2),(0x410090,2),(0x41015d,1),(0x41033b,1),(0x410778,38),(0x411b84,6),(0x412eb8,2),(0x4139b8,2)]
            for address,length in ranges:
                off=address-RAM;ds=[(hex(address+i),before[off+i],n[off+i],after[off+i]) for i in range(length) if n[off+i]!=after[off+i]]
                assert not ds,(name,'independent RAM',ds)
            mame[name]={'passed':True,'instruction_mutations':False,'compared_regions':[(hex(a),n) for a,n in ranges],'native_events':[event_tuple(e) for e in result.events[:result.event_count]],'outside_comparison':'Original audio queues, sprite allocator and scheduler task slots execute in MAME; represented by exact events in native C.'}
    verify_source_snapshot(ROOT,source_hashes)
    report={'passed':True,'program_sha256':SHA,'emulator':U.__version__,'cpu':'MC68020','seed':'0x951e60a','original_instruction_cases':dict(counts),'total_cases_passed':sum(counts.values()),'memory_write_events':dict(write_counts),'event_boundary_calls':dict(call_counts),'unexpected_writes':0,'lofted_modes':dict(modes),'continuations':dict(branches),'mame_captures':mame,'continuous_flows':flows,'comparison':'Entire128KiB RAM except bounded256-byte call-stack scratch and return slot; ordered eight external event kinds and return SP; lofted helper D0.w/D1.w','boundaries':{hex(k):v for k,v in boundary.items()},'limitations':['Scheduler, UI task7, sound production and sprite/effect allocation remain explicit events.','The231ce planner and its normal caller are now checked separately by validate_keeper_lofted.py; unrelated aerial reaction states remain external.','Continuous scenarios interleave the independently verified native ball kernel with original-instruction-checked keeper intervals; the full original scheduler and teammate AI do not run.'],'sources_sha256':source_hashes,'sources_unchanged_during_run':True}
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:v for k,v in report.items() if k not in ('continuous_flows','sources_sha256','continuations')},indent=2))

if __name__=='__main__':main()
