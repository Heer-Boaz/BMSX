#!/usr/bin/env python3
"""Compare native possession/dribble/kick with original bounded M68020 routines.

The audio dispatcher and visual-effect allocator are explicit event boundaries;
all their call arguments are checked, while their independent implementation is
outside this validator. No game instruction in the reconstructed bodies changes.
"""
import argparse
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
RAM=0x400000; SIZE=0x20000; STACK=0x417000; RETURN=0xff000
BALL=0x413b48; OWNER=0x4123c8; OTHER=0x412ec8
EXPECTED_SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'

class Effect(C.Structure):
    _fields_=[('requested',C.c_uint8)]+[(s,C.c_uint16) for s in ('kind','x','y','height','angle')]

def put16(b,a,v): struct.pack_into('>H',b,a-RAM,v&65535)
def put32(b,a,v): struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def get16(b,a): return struct.unpack_from('>H',b,a-RAM)[0]


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--program',type=Path,required=True);p.add_argument('--output',type=Path,required=True)
    p.add_argument('--captures',type=Path,default=ROOT/'captures')
    args=p.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=args.program.read_bytes()[:0x100000]
    if hashlib.sha256(rom).hexdigest()!=EXPECTED_SHA: raise ValueError('Wrong Power Goal program')
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(RAM,SIZE)
    # Observable boundaries: preserve caller registers for sound; allocator fails
    # after recording the requested effect. Its cosmetic output is a native event.
    uc.mem_write(0x1886,bytes.fromhex('4e75'))
    uc.mem_write(0x52be,bytes.fromhex('70014e75'))
    events=[]; writes=[]; bad=[]; permitted=[]
    def call_hook(u,a,size,data):
        if a==0x1886:
            sp=u.reg_read(K.UC_M68K_REG_A7)
            events.append(('sound',int.from_bytes(u.mem_read(sp+4,2),'big')))
        elif a==0x52be:
            vals=[u.reg_read(k)&65535 for k in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D2,K.UC_M68K_REG_D3,K.UC_M68K_REG_D4)]
            angle=int.from_bytes(u.mem_read(BALL+0x20,2),'big')
            events.append(('effect',*vals,angle))
    def write_hook(u,access,a,size,value,data):
        writes.append((a,size))
        if not any(lo<=a and a+size<=hi for lo,hi in permitted):
            bad.append((a,size));u.emu_stop()
    uc.hook_add(U.UC_HOOK_CODE,call_hook,begin=0x1886,end=0x1886)
    uc.hook_add(U.UC_HOOK_CODE,call_hook,begin=0x52be,end=0x52be)
    uc.hook_add(U.UC_HOOK_MEM_WRITE,write_hook)
    rng=random.Random(0x9502afaa)
    counts={};write_counts={};event_counts={}
    def initial():
        ram=bytearray([0xcd])*SIZE
        for address in (BALL,OWNER,OTHER): ram[address-RAM:address-RAM+256]=rng.randbytes(256)
        put32(ram,0x411b8a,OTHER)
        return ram
    sources=[ROOT/'logic/recovered_ball_control.c',ROOT/'logic/recovered_movement.c']
    source_hashes=source_snapshot(ROOT,sources,__file__)
    with tempfile.TemporaryDirectory() as temporary:
        so=Path(temporary)/'ball-control.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_claim_ball.argtypes=[ptr,C.c_uint32];lib.powergoal_claim_ball.restype=C.c_uint16
        lib.powergoal_release_ball.argtypes=[ptr,C.c_uint32];lib.powergoal_release_ball.restype=None
        lib.powergoal_ground_kick.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint32,C.c_uint8,tab];lib.powergoal_ground_kick.restype=C.c_uint16
        lib.powergoal_apply_ground_kick.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint32,tab];lib.powergoal_apply_ground_kick.restype=None
        lib.powergoal_dribble_follow.argtypes=[ptr,tab];lib.powergoal_dribble_follow.restype=Effect
        lib.powergoal_collect_slow_ball.argtypes=[ptr];lib.powergoal_collect_slow_ball.restype=C.c_uint16
        lib.powergoal_tick_ball_core.argtypes=[ptr,tab];lib.powergoal_tick_ball_core.restype=Effect
        def check(name,entry,ram,registers,expected,expected_events=(),return16=None,stop=RETURN):
            uc.mem_write(RAM,bytes(ram));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
            uc.reg_write(K.UC_M68K_REG_SR,0x2000);uc.reg_write(K.UC_M68K_REG_A5,0x410000);uc.reg_write(K.UC_M68K_REG_A7,STACK)
            for k,v in registers.items(): uc.reg_write(k,v)
            writes.clear();events.clear();bad.clear()
            uc.emu_start(entry,stop,count=2000)
            if bad or uc.reg_read(K.UC_M68K_REG_PC)!=stop: raise AssertionError((name,'execution',bad,hex(uc.reg_read(K.UC_M68K_REG_PC))))
            actual=bytearray(uc.mem_read(RAM,SIZE));wanted=bytearray(bytes(expected))
            wanted[STACK-RAM-32:STACK-RAM+4]=actual[STACK-RAM-32:STACK-RAM+4]
            if wanted!=actual:
                where=next(i for i,(a,b) in enumerate(zip(wanted,actual)) if a!=b)
                raise AssertionError((name,counts.get(name,0),'RAM',hex(where+RAM),wanted[where],actual[where]))
            if list(expected_events)!=events: raise AssertionError((name,'events',expected_events,events))
            if return16 is not None and uc.reg_read(K.UC_M68K_REG_D0)&65535!=return16: raise AssertionError((name,'return'))
            counts[name]=counts.get(name,0)+1;write_counts[name]=write_counts.get(name,0)+len(writes);event_counts[name]=event_counts.get(name,0)+len(events)
        stack=[(STACK-32,STACK)]
        permitted[:]=stack+[(OWNER+1,OWNER+2),(OTHER+1,OTHER+2),(BALL,BALL+1),(BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),(0x411b88,0x411b92),(0x41009c,0x41011c)]
        for flags in range(256):
            for team in (0,1):
                for old in (OWNER,OTHER):
                    ram=initial();ram[BALL-RAM]=flags;ram[OWNER-RAM]=(ram[OWNER-RAM]&254)|team;put32(ram,0x411b8a,old)
                    native=(C.c_uint8*SIZE).from_buffer_copy(ram);ret=lib.powergoal_claim_ball(native,OWNER)
                    check('claim',0x2b22a,ram,{K.UC_M68K_REG_A2:OWNER},native,return16=ret)
        permitted[:]=stack+[(OWNER+1,OWNER+2),(BALL,BALL+1),(BALL+0x3c,BALL+0x3e),(BALL+0x82,BALL+0x83)]
        for flags in range(256):
            for old in (OWNER,OTHER):
                ram=initial();ram[BALL-RAM]=flags;put32(ram,0x411b8a,old)
                native=(C.c_uint8*SIZE).from_buffer_copy(ram);lib.powergoal_release_ball(native,OWNER)
                check('release',0x2b288,ram,{K.UC_M68K_REG_A2:OWNER},native)
        permitted[:]=stack+[(OWNER+1,OWNER+2),(BALL,BALL+1),(BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x2a),(BALL+0x2c,BALL+0x30),(BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),(0x412eb8,0x412eba),(0x4139b8,0x4139ba)]
        for curve,entry in ((255,0x2af96),(1,0x2af9e),(0,0x2afa6)):
            for angle in range(256):
                for speed in (0,1,16,63,0x7fff,0x8000,0xffff):
                    ram=initial();velocity=rng.getrandbits(32);put16(ram,0x40e860,rng.getrandbits(16))
                    native=(C.c_uint8*SIZE).from_buffer_copy(ram)
                    sound=lib.powergoal_ground_kick(native,OWNER,angle,speed,velocity,curve,q14)
                    check('ground_kick',entry,ram,{K.UC_M68K_REG_A2:OWNER,K.UC_M68K_REG_D0:angle,K.UC_M68K_REG_D1:speed,K.UC_M68K_REG_D2:velocity},native,[('sound',sound)])
        permitted[:]=[span for span in permitted if span!=(BALL+0x82,BALL+0x83)]
        for i in range(512):
            ram=initial();angle=rng.getrandbits(16);speed=rng.getrandbits(16);velocity=rng.getrandbits(32)
            native=(C.c_uint8*SIZE).from_buffer_copy(ram)
            lib.powergoal_apply_ground_kick(native,OWNER,angle,speed,velocity,q14)
            check('ground_kick_common',0x2afb4,ram,{K.UC_M68K_REG_A2:OWNER,K.UC_M68K_REG_D0:angle,K.UC_M68K_REG_D1:speed,K.UC_M68K_REG_D2:velocity},native)
        permitted[:]=stack+[(BALL+6,BALL+12),(BALL+0x20,BALL+0x24),(BALL+0x2c,BALL+0x30)]
        cases=[]
        for angle in range(256):
            for different in (0,1): cases.append((angle,(angle+different*75)&255,52,16,0,50,0))
        for distance in (0,24,52,53,67,68,0x7fff,0x8000,0xffff):
            for height in (0,24,25,64,65,0xffff):
                for speed in (0,1,12,16,40,0x7fff,0x8000,0xffff): cases.append((0,0,distance,speed,height,40,0))
        for _ in range(1024): cases.append(tuple(rng.getrandbits(16) for _ in range(7)))
        for angle,facing,distance,speed,height,limit,to_ball in cases:
            ram=initial();put32(ram,0x411b8a,OWNER)
            for a,v in ((BALL+0x20,angle),(OWNER+0x5e,facing),(OWNER+0x70,to_ball),(OWNER+0x72,distance),(OWNER+0x88,speed),(OWNER+0x42,limit),(BALL+10,height)):put16(ram,a,v)
            native=(C.c_uint8*SIZE).from_buffer_copy(ram);eff=lib.powergoal_dribble_follow(native,q14)
            ev=[('effect',eff.kind,eff.x,eff.y,eff.height,eff.angle)] if eff.requested else []
            check('dribble_follow',0x2ae20,ram,{K.UC_M68K_REG_A2:BALL},native,ev)
        permitted[:]=stack+[(0x4123c9+team*0xb00+slot*256,0x4123ca+team*0xb00+slot*256) for team in range(2) for slot in range(10)]+[(BALL,BALL+1),(BALL+0x20,BALL+0x24),(BALL+0x2c,BALL+0x30),(BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),(0x411b88,0x411b92),(0x41009c,0x41011c)]
        for case in range(1200):
            ram=initial();put16(ram,0x410090,1 if case%11==0 else 0)
            ram[BALL-RAM]=rng.randrange(128);put16(ram,BALL+0x22,rng.randrange(17));put16(ram,BALL+0x3c,rng.choice((0,7,8,9,100)))
            put16(ram,BALL+10,rng.choice((0,100,448,449,65535)))
            for team in range(2):
                for slot in range(10):
                    addr=0x4123c8+team*0xb00+slot*256
                    put16(ram,addr,rng.choice((0,1,1,0x101,0xa041)))
                    put16(ram,addr+10,rng.choice((0,0,100,65535)))
                    put16(ram,addr+0x72,rng.choice((127,128,129,160,161,384,385,65535)))
            native=(C.c_uint8*SIZE).from_buffer_copy(ram);value=lib.powergoal_collect_slow_ball(native)
            check('slow_contact',0x2aa74,ram,{K.UC_M68K_REG_A2:BALL},native,return16=value)
        permitted[:]=stack+[(BALL,BALL+1),(BALL+6,BALL+12),(BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x2a),(BALL+0x2c,BALL+0x30),(BALL+0x3c,BALL+0x83),(0x411b88,0x411b8a)]
        for case in range(1024):
            ram=initial();put32(ram,0x411b8a,OWNER)
            ram[BALL-RAM]=case&255
            native=(C.c_uint8*SIZE).from_buffer_copy(ram);eff=lib.powergoal_tick_ball_core(native,q14)
            ev=[('effect',eff.kind,eff.x,eff.y,eff.height,eff.angle)] if eff.requested else []
            stop=0x2a4ec if ram[BALL-RAM]&0x88==0x88 else 0x2a478
            check('ball_frame_prefix',0x2a410,ram,{K.UC_M68K_REG_A2:BALL},native,ev,stop=stop)
        actual_cases=[]
        from validate_gameplay import verify_return
        for kind,entry in (('claim',0x2b22a),('dribble',0x2ae20),('kick',0x2afb4),('ball_tick',0x2a410)):
            directory=args.captures/f'ball-control-{kind}-001'
            receipt=json.loads((directory/'run.json').read_text())
            before=receipt['before_registers'];after=receipt['after_registers']
            data=(directory/'before-workram.bin').read_bytes();actual=bytearray((directory/'after-workram.bin').read_bytes())
            if kind=='ball_tick':
                assert before['PC']==entry and after['PC']==0x2a478 and before['SP']==after['SP']
                verified_return={'entry_pc':hex(entry),'end_pc':'0x2a478','stack_pointer_unchanged':True}
            else:verified_return=verify_return(before,after,data,entry)
            native=(C.c_uint8*SIZE).from_buffer_copy(data)
            if kind=='claim':
                value=lib.powergoal_claim_ball(native,before['A2'])
                if value!=after['D0']&65535:raise AssertionError('MAME claim return mismatch')
            elif kind=='dribble':
                effect=lib.powergoal_dribble_follow(native,q14)
                if effect.requested:raise AssertionError('This full-RAM comparison requires an observed call without allocation effects')
            elif kind=='ball_tick':
                effect=lib.powergoal_tick_ball_core(native,q14)
                if effect.requested:raise AssertionError('Captured prefix includes an external effect allocation')
            else:lib.powergoal_apply_ground_kick(native,before['A2'],before['D0']&65535,before['D1']&65535,before['D2'],q14)
            expected=bytearray(bytes(native));stack_offset=before['SP']-RAM
            expected[stack_offset-32:stack_offset]=actual[stack_offset-32:stack_offset]
            if expected!=actual:
                changes=[hex(i+RAM) for i,(x,y) in enumerate(zip(expected,actual)) if x!=y]
                raise AssertionError(('MAME',kind,changes[:20]))
            actual_cases.append({'kind':kind,'capture':str(directory.relative_to(ROOT)),'return':verified_return,'all_workram_matches_except_bounded_stack':True,'actor':hex(before['A2'] if kind!='dribble' else struct.unpack_from('>I',data,0x11b8a)[0]),'ball_before':list(struct.unpack_from('>3h',data,BALL-RAM+6)),'ball_after':list(struct.unpack_from('>3h',actual,BALL-RAM+6))})
    report={'passed':True,'program_sha256':EXPECTED_SHA,'original_instruction_cases':counts,'total_cases_passed':sum(counts.values()),'memory_write_events':write_counts,'unexpected_writes':0,'observed_boundary_calls':event_counts,'memory_comparison':'All 128 KiB Work RAM, except 32 bounded stack-scratch bytes and synthetic return address','claim_includes_history_helper_0x68c8':True,'explicit_event_boundaries':{'0x1886':'Sound request argument recorded; dispatcher replaced by RTS. Native sound production has separate validation.','0x52be':'Effect kind and XYZ/angle recorded; allocation returns failure. Native output is a render event.'},'limitations':'No surrounding action selection, frame scheduler or renderer/audio engine is executed; directed and random integer states do not establish gameplay reachability','random_seed':'0x9502afaa','sources_sha256':verify_source_snapshot(ROOT,source_hashes),'sources_unchanged_during_run':True}
    report['independent_mame_cases']=actual_cases
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))

if __name__=='__main__':main()
