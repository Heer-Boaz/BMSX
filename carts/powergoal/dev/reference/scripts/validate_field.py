#!/usr/bin/env python3
"""Compare field/net boundaries, ball relations and goal-award prefix with ROM."""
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
RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000
BALL=0x413b48;OWNER=0x4123c8;OTHER=0x412ec8
EXPECTED='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class Event(C.Structure):_fields_=[('kind',C.c_uint16),('id',C.c_uint16),('entry',C.c_uint32)]
class Events(C.Structure):_fields_=[('count',C.c_uint16),('match_request',C.c_uint16),('events',Event*8)]
class Award(C.Structure):_fields_=[('actor_address',C.c_uint32),('team_address',C.c_uint32),('continuation',C.c_uint32),('own_goal',C.c_uint8)]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    p.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/field/validation.json')
    a=p.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=a.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==EXPECTED
    uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(RAM,SIZE)
    for boundary in (0x1886,0xa8a,0xaee,0x2b752,0x2b806):uc.mem_write(boundary,bytes.fromhex('4e75'))
    events=[];writes=[];bad=[];allowed=[];request=[0]
    def hook(u,address,size,data):
        sp=u.reg_read(K.UC_M68K_REG_A7)
        if address==0x1886:events.append((1,int.from_bytes(u.mem_read(sp+4,2),'big'),address))
        elif address==0xa8a:events.append((2,int.from_bytes(u.mem_read(sp+4,2),'big'),int.from_bytes(u.mem_read(sp+6,4),'big')))
        elif address==0xaee:events.append((3,int.from_bytes(u.mem_read(sp+4,2),'big'),address))
        elif address in (0x2b752,0x2b806):events.append((4,int(address==0x2b806),address))
        elif address==0x5514:request[0]=u.reg_read(K.UC_M68K_REG_D0)&65535
    for boundary in (0x1886,0xa8a,0xaee,0x2b752,0x2b806,0x5514):uc.hook_add(U.UC_HOOK_CODE,hook,begin=boundary,end=boundary)
    def memory(u,access,address,size,value,data):
        writes.append((address,size))
        if not any(lo<=address and address+size<=hi for lo,hi in allowed):bad.append((address,size));u.emu_stop()
    uc.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    rng=random.Random(0x952b2aa);counts={};writecounts={};eventcounts={}
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    atan=(C.c_uint8*513).from_buffer_copy(rom[0x2bcc2:0x2bcc2+513]);depth=(C.c_uint16*16)(*struct.unpack_from('>16H',rom,0x2b8ec))
    def initial():
        data=bytearray(rng.randbytes(SIZE))
        w32(data,0x411b8a,OWNER);w32(data,0x411b8e,OTHER)
        for side in range(2):
            team=0x4139c8+side*0x80;pool=OWNER+side*0xb00
            w32(data,team+0x4c,pool)
            for n in range(4):w32(data,team+0x2c+n*4,pool+n*0x100);w32(data,team+0x3c+n*4,pool+n*0x100)
            for n in range(11):
                actor=pool+n*0x100;w32(data,actor+0x66,team);w32(data,actor+0x6a,0x413c48+side*0x20)
        return data
    def check(name,entry,before,native,expected_events=(),match=0,stop=RETURN):
        uc.mem_write(RAM,bytes(before));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
        uc.reg_write(K.UC_M68K_REG_SR,0x2000);uc.reg_write(K.UC_M68K_REG_A5,0x410000);uc.reg_write(K.UC_M68K_REG_A7,STACK);uc.reg_write(K.UC_M68K_REG_A2,BALL)
        for reg in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D1,K.UC_M68K_REG_D2,K.UC_M68K_REG_D3,K.UC_M68K_REG_D4,K.UC_M68K_REG_D5,K.UC_M68K_REG_D6,K.UC_M68K_REG_D7):uc.reg_write(reg,rng.getrandbits(32))
        events.clear();writes.clear();bad.clear();request[0]=0
        uc.emu_start(entry,stop,count=30000)
        pc=uc.reg_read(K.UC_M68K_REG_PC)
        if bad or pc!=stop:raise AssertionError((name,counts.get(name,0),'execution',hex(pc),bad))
        actual=bytearray(uc.mem_read(RAM,SIZE));wanted=bytearray(native)
        wanted[STACK-RAM-128:STACK-RAM+4]=actual[STACK-RAM-128:STACK-RAM+4]
        if actual!=wanted:
            diffs=[(hex(i+RAM),b,c) for i,(b,c) in enumerate(zip(wanted,actual)) if b!=c]
            Path('/tmp/powergoal-field-failed-before.bin').write_bytes(before)
            raise AssertionError((name,counts.get(name,0),'RAM',diffs[:20]))
        assert events==list(expected_events),(name,counts.get(name,0),'events',events,expected_events)
        assert request[0]==match,(name,'match',request[0],match)
        assert uc.reg_read(K.UC_M68K_REG_A7)==STACK+(4 if stop==RETURN else 0)
        counts[name]=counts.get(name,0)+1;writecounts[name]=writecounts.get(name,0)+len(writes);eventcounts[name]=eventcounts.get(name,0)+len(events)
    with tempfile.TemporaryDirectory() as tmp:
        libpath=Path(tmp)/'field.so'
        subprocess.run(['cc','-O2','-std=c11','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),*[str(ROOT/'logic'/n) for n in ('recovered_field.c','recovered_geometry.c','recovered_ball_control.c','recovered_movement.c')],'-o',str(libpath)],check=True)
        lib=C.CDLL(str(libpath));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_field_boundaries.argtypes=[ptr,C.POINTER(C.c_uint16)];lib.powergoal_field_boundaries.restype=Events
        lib.powergoal_update_ball_relations.argtypes=[ptr,ptr,tab,tab];lib.powergoal_update_ball_relations.restype=None
        lib.powergoal_begin_goal_award.argtypes=[ptr];lib.powergoal_begin_goal_award.restype=Award
        stack=[(STACK-128,STACK)]
        allowed[:]=stack+[(BALL,BALL+2),(BALL+6,BALL+12),(BALL+0x20,BALL+0x24),(BALL+0x2c,BALL+0x30),(BALL+0x3e,BALL+0x40),(BALL+0x82,BALL+0x83),(OWNER+1,OWNER+2),(0x411b88,0x411b8e),(0x410090,0x410092),(0x4106ea,0x4106ec),(0x410836,0x410838),(0x4106c8,0x4106ca)]
        cases=[]
        for side in (-1,1):
            for y in (0xcff,0xd00,0xd01,0xd2f,0xd30,0x1000,0x12d0,0x12d1,0x12ff,0x1300,0x1301):
                for z in (0,0x250,0x251,0x280,0x281):
                    for prev in (0,4,0x20,0xa0,0xa2):cases.append((side*0x1c01,y,z,prev))
            for x in (0x1bff,0x1c00,0x1c01,0x1ce8,0x1d06,0x1dde,0x21ff,0x2200,0x2201,0x7fff):
                for y in (0xcff,0xd00,0xd01,0xd40,0x1000,0x12c0,0x12ff,0x1300,0x1301):
                    for prev in (0x20,0xa0,0xa2):cases.append((side*x,y,rng.choice((0,0x250,0x280)),prev))
        for y in (-32768,-1,0,1,0x27f,0x280,0x281,0x1d7f,0x1d80,0x1d81,0x1fff,0x2000,0x2001,32767):
            for x in (-0x1c00,-0x1801,-0x1800,-0x1401,-0x1400,0,0x1400,0x1401,0x1800,0x1801,0x1c00):cases.append((x,y,0,0))
        cases.extend((rng.randrange(-32768,32768),rng.randrange(65536),rng.randrange(65536),rng.randrange(256)) for _ in range(2048))
        for i,(x,y,z,prev) in enumerate(cases):
            data=initial();w16(data,BALL+6,x);w16(data,BALL+8,y);w16(data,BALL+10,z);data[BALL-RAM+1]=prev
            data[BALL-RAM]=rng.choice((0,2,0x40,0x80,0x10,0x12,0xc0,0x41))
            w16(data,0x410090,rng.choice((0,0,2)));w32(data,0x410158,rng.choice((0,1,1)))
            w16(data,BALL+0x22,rng.choice((0,9,10,11,18,19,39,40,64,0x8000,0xffff)))
            native=(C.c_uint8*SIZE).from_buffer_copy(data);out=lib.powergoal_field_boundaries(native,depth)
            check('boundaries',0x2b2aa,data,bytes(native),[(e.kind,e.id,e.entry) for e in out.events[:out.count]],out.match_request)
        actors=[OWNER+side*0xb00+n*256 for side in range(2) for n in range(11)]
        allowed[:]=stack+[(addr+1,addr+2) for addr in actors]+[(addr+0x70,addr+0x78) for addr in actors]+[(0x411b94,0x411b9c),(0x4139e4,0x413a14),(0x413a64,0x413a94)]
        for case in range(768):
            data=initial();data[BALL-RAM]=rng.randrange(256);w16(data,0x411b88,rng.choice((0,1,0x7fff,0x8000,0xffff)))
            w16(data,BALL+0x22,rng.choice((0,16,17,60)));data[BALL-RAM+0x82]=rng.choice((0,0,1,255))
            for addr in actors:
                w16(data,addr,rng.choice((1,1,0x101,0x8001,0x41,0x21,0)))
                if case%7==0:w16(data,addr+6,0);w16(data,addr+8,4096)
            native=(C.c_uint8*SIZE).from_buffer_copy(data);lib.powergoal_update_ball_relations(native,atan,q14,q15)
            check('ball_relations',0x2b924,data,bytes(native))
        allowed[:]=stack+[(0x41015d,0x41015e),(0x4106de,0x4106e0),(0x4106d4,0x4106d6),(0x4106e2,0x4106e6),(0x411b9e,0x411b9f),(OWNER+1,OWNER+2),(OWNER+0x2c,OWNER+0x2e),(BALL,BALL+1),(BALL+0x3c,BALL+0x3e),(BALL+0x82,BALL+0x83),(0x4139ca,0x4139cc),(0x413a4a,0x413a4c),(0x413c5a,0x413c5c)]
        for case in range(512):
            data=initial();data[OWNER-RAM]=(data[OWNER-RAM]&254)|(case&1);w32(data,OWNER+0x66,0x4139c8+(case&1)*0x80)
            w32(data,OWNER+0x6a,0 if case%4==0 else 0x413c48)
            w16(data,BALL+6,-0x1c01 if case&2 else 0x1c01)
            native=(C.c_uint8*SIZE).from_buffer_copy(data);out=lib.powergoal_begin_goal_award(native)
            check('goal_award_prefix',0xc9ca,data,bytes(native),stop=out.continuation)
        capture=ROOT/'captures/field-relations-001'
        receipt=json.loads((capture/'run.json').read_text())
        before=(capture/'before-workram.bin').read_bytes()
        after=(capture/'after-workram.bin').read_bytes()
        native=(C.c_uint8*SIZE).from_buffer_copy(before)
        lib.powergoal_update_ball_relations(native,atan,q14,q15)
        sp=receipt['before_registers']['SP']
        wanted=bytearray(native);wanted[sp-RAM-128:sp-RAM+4]=after[sp-RAM-128:sp-RAM+4]
        assert wanted==after,'Independent MAME ball relations differ'
        assert receipt['after_registers']['SP']==sp+4
        mame={'passed':True,'capture':'captures/field-relations-001',
            'entry':hex(receipt['before_registers']['PC']),'returned_to':hex(receipt['after_registers']['PC']),
            'stack_pointer_advanced_by':4,'full_workram_equal_except_128_bounded_stack_bytes':True,
            'no_game_state_intervention':True,
            'hashes':{name:hashlib.sha256((capture/name).read_bytes()).hexdigest() for name in ('run.json','before-workram.bin','after-workram.bin')}}
        (ROOT/'build/pwrgoal/field/mame-validation.json').write_text(json.dumps(mame,indent=2)+'\n')
        report={'passed':True,'program_sha256':EXPECTED,'original_instruction_cases':counts,'total_cases_passed':sum(counts.values()),'memory_write_events':writecounts,'unexpected_writes':0,'boundary_event_counts':eventcounts,'random_seed':'0x952b2aa','compared':'Full128KiB Work RAM except128 bounded stack-scratch bytes and synthetic return; ordered sound/task/net-render requests and exact end-PC/SP',
            'boundaries':{'0x1886':'Sound command event; dispatcher separately verified','0xa8a':'Task allocation event','0xaee':'Task wake event;5514 state publication executes original instructions','0x2b752,0x2b806':'Net-render helper requests; rendering excluded'},
            'mame_ball_relations':mame,'sources_sha256':{str(path.relative_to(ROOT)):hashlib.sha256(path.read_bytes()).hexdigest() for path in [Path(__file__),ROOT/'logic/recovered_field.c',ROOT/'logic/recovered_field.h',ROOT/'logic/recovered_geometry.c',ROOT/'logic/recovered_ball_control.c']},
            'goal_award_scope':'0xc9ca through0xca22 or0xcc30; stops before post-score update and celebration',
            'limitations':['No full scheduler, net compositor, goal celebration or restart is executed','Random edge cases do not establish normal gameplay reachability']}
        a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main()
