#!/usr/bin/env python3
"""Compare the newly integrated normal keeper lofted-ball caller and planner.

Runs unmodified1c130..1c1bc and231ce..2327a, including shared23056 fallback,
through their original RTS. Full Work RAM and bounded original writes agree.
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
from validate_keeper import ROOT,RAM,SIZE,ACTOR,CONTEXT,BALL,STACK,RETURN,SHA,Result,w16,w32,r16

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper/lofted-caller-validation.json')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    base=(ROOT/'captures/scenario-player-right-early-001/frame-002580-workram.bin').read_bytes()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    writes=[];bad=[];counts=Counter();writecounts=Counter();branches=Counter();modes=Counter();rng=random.Random(0x951c130)
    allowed=[(ACTOR,ACTOR+256),(CONTEXT,CONTEXT+58),(0x40fc94,0x40fc95),(STACK-128,STACK+4)]
    def write(uc,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    def code(uc,pc,size,user):
        if pc in (0x1c14c,0x1c164,0x1c178,0x1c194,0x1c19e,0x1c1ae,0x1e2bc,0x1e2c0,0x23246,0x23270,0x23056,0x230be,0x230ec,0x2311e):branches[hex(pc)]+=1
    u.hook_add(U.UC_HOOK_MEM_WRITE,write);u.hook_add(U.UC_HOOK_CODE,code)
    def initial(side):
        b=bytearray(base);b[ACTOR-RAM]=side;b[ACTOR+1-RAM]=0x21
        w16(b,ACTOR+6,-6600 if side else 6600);w16(b,ACTOR+8,4096);w16(b,ACTOR+0x40,26);w16(b,ACTOR+0xfa,31)
        w16(b,ACTOR+0xe2,1);w16(b,ACTOR+0xe4,1);w32(b,ACTOR+0xde,0x1bfa8)
        b[CONTEXT-RAM:CONTEXT-RAM+58]=bytes(58);b[BALL-RAM]=0x20|(side<<6);b[BALL+0x82-RAM]=0
        w16(b,BALL+0x22,32);w16(b,BALL+0x24,0);w16(b,BALL+0x28,32);w16(b,BALL+10,256);w32(b,BALL+0x2c,0x100000)
        w16(b,0x411b88,40);return b
    def compare(group,entry,b,native):
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x9876abcd)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        u.reg_write(K.UC_M68K_REG_A2,ACTOR);u.reg_write(K.UC_M68K_REG_A6,CONTEXT);u.reg_write(K.UC_M68K_REG_A5,0x410000)
        writes.clear();bad.clear();u.emu_start(entry,RETURN,count=1000000)
        assert u.reg_read(K.UC_M68K_REG_PC)==RETURN,(group,'stop',hex(u.reg_read(K.UC_M68K_REG_PC)))
        assert u.reg_read(K.UC_M68K_REG_A7)==STACK+4
        assert not bad,(group,'unexpected writes',bad)
        actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(native)
        wanted[STACK-RAM-128:STACK-RAM+4]=actual[STACK-RAM-128:STACK-RAM+4]
        if wanted!=actual:
            ds=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((group,counts[group],ds[:24]))
        counts[group]+=1;writecounts[group]+=len(writes);modes[hex(native[CONTEXT-RAM+3])]+=1
    sources=[ROOT/'logic'/n for n in ('recovered_keeper.c','recovered_keeper_animation.c','recovered_contact.c','recovered_ball_launch.c','recovered_ball_control.c','recovered_movement.c','recovered_player.c','recovered_geometry.c','recovered_walk_animation.c')]
    source_hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_keeper.py'])
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-lofted-') as tmp:
        so=Path(tmp)/'keeper.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_keeper_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_continue.restype=Result
        lib.powergoal_keeper_lofted_intercept_plan.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab]
        for i in range(1600):
            b=initial(i&1)
            for a in (ACTOR+6,ACTOR+8,BALL+6,BALL+8,CONTEXT+0x16,CONTEXT+0x18):w16(b,a,rng.randrange(65536))
            w16(b,CONTEXT+0x1a,rng.choice((0,1,0x17f,0x180,0x181,0x3a0,0x3a1,65535,rng.randrange(65536))))
            for a in (ACTOR+0x40,ACTOR+0xfa,BALL+0x22):w16(b,a,rng.choice((0,1,18,26,31,80,256,65535)))
            n=(C.c_uint8*SIZE).from_buffer_copy(b);lib.powergoal_keeper_lofted_intercept_plan(n,ACTOR,CONTEXT,program,q15)
            compare('lofted_intercept_plan',0x231ce,b,n)
        for i in range(1200):
            b=initial(i&1);sign=-1 if i&1 else 1
            w16(b,0x411b84,rng.choice((-8000,-7200,-7168,-6700,-6300,-4000,0,4000,6300,6700,7168,7200,8000)))
            w16(b,0x411b86,rng.choice((2500,0xbd3,0xbd4,0xc9c,4096,0x1364,0x142c,0x142d,5700)))
            w16(b,0x411b88,rng.randrange(1,100));w16(b,BALL+6,rng.choice((-7200,-6600,0,6600,7200)))
            w16(b,BALL+8,rng.randrange(2500,5700));w16(b,BALL+10,rng.randrange(1200));w32(b,BALL+0x2c,rng.getrandbits(24))
            b[BALL-RAM]=rng.choice((0x20,0x60));b[BALL+0x82-RAM]=rng.choice((0,0,1,255))
            w16(b,BALL+0x22,rng.randrange(16,100));angle=rng.randrange(256);w16(b,BALL+0x20,angle)
            w16(b,BALL+0x24,(q15[angle]+1)*r16(b,BALL+0x22)//32768);w16(b,BALL+0x28,(q15[(angle+192)&255]+1)*r16(b,BALL+0x22)//32768)
            w16(b,ACTOR+6,sign*rng.randrange(6000,7000));w16(b,ACTOR+8,rng.randrange(3300,4900));w16(b,ACTOR+0x40,rng.choice((0,18,26,32,50)))
            n=(C.c_uint8*SIZE).from_buffer_copy(b);e=lib.powergoal_keeper_continue(n,ACTOR,CONTEXT,0x1c130,program,q15)
            assert not e.external_entry and not e.event_count,(i,e.external_entry,e.event_count)
            compare('normal_lofted_caller',0x1c130,b,n)
            if not i%4:
                n=(C.c_uint8*SIZE).from_buffer_copy(b);e=lib.powergoal_keeper_continue(n,ACTOR,CONTEXT,0x1e296,program,q15)
                assert not e.external_entry and not e.event_count,(i,'return caller',e.external_entry,e.event_count)
                compare('return_lofted_intercept_caller',0x1e296,b,n)
    verify_source_snapshot(ROOT,source_hashes)
    report={'program_sha256':SHA,'status':'passed','original_instruction_cases':sum(counts.values()),'groups':dict(counts),'write_events':dict(writecounts),
        'unexpected_writes':0,'unpatched_original_instructions':True,'branches':dict(sorted(branches.items())),'planner_modes':dict(sorted(modes.items())),
        'comparison':'All128KiB Work RAM except128 bounded call-stack bytes and synthetic return word; original RTS/SP and every write address/width',
        'boundaries':['Newly selected keeper reaction states are dispatched by the existing module; unimplemented jump/dive states remain external.','Arbitrary random fixtures prove arithmetic/control-flow equality, not gameplay reachability.'],
        'sources':source_hashes,'sources_unchanged_during_run':True}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'status':'passed','cases':sum(counts.values()),'groups':dict(counts),'branches':dict(branches),'report':str(args.out)},indent=2))

if __name__=='__main__':main()
