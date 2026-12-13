#!/usr/bin/env python3
"""Compare original formation/defensive decision intervals with native C.

No original instruction is patched. Each case stops at a declared shared
movement/render/action boundary, compares all Work RAM outside bounded call
stack bytes, and checks the live boundary argument used by the next routine.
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

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class Action(C.Structure):_fields_=[('entry',C.c_uint32),('d0',C.c_uint16),('d1',C.c_uint16),('d2',C.c_uint16),('reserved',C.c_uint16)]
class Anchor(C.Structure):_fields_=[('d2',C.c_uint16),('d3',C.c_uint16)]
def w16(b,a,n):struct.pack_into('>H',b,a-RAM,n&65535)
def w32(b,a,n):struct.pack_into('>I',b,a-RAM,n&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/ai-support/validation.json')
    args=parser.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    counts=Counter();writecounts=Counter();boundaries=Counter();paths=Counter();writes=[];unexpected=[];stops=set();mame=[]
    actor=0x412ec8;tracked=set(range(0x33002,0x333c8,2))|set(range(0x3127e,0x31810,2))
    def code(uc,pc,size,user):
        if pc in tracked:paths[hex(pc)]+=1
        if pc in stops:uc.emu_stop()
    def write(uc,access,a,n,value,user):
        writes.append((a,n))
        if not (actor<=a and a+n<=actor+256 or STACK-256<=a and a+n<=STACK+4):
            unexpected.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,write)
    base=(ROOT/'captures/scenario-player-right-early-001/frame-002580-workram.bin').read_bytes()
    rng=random.Random(0x9533002)
    def initial(side=0,ordinal=0):
        nonlocal actor
        actor=0x4123c8+side*0xb00+ordinal*256;b=bytearray(base);team=0x4139c8+side*128
        w32(b,actor+0x66,team);w16(b,actor+0x24,ordinal);w16(b,actor+0x78,0xffff)
        b[actor+1-RAM]=1;b[actor+0x60-RAM]=0;b[actor+0xfd-RAM]=0
        w16(b,0x410090,0);w16(b,actor+0x88,0);w16(b,actor+0x5c,0);w16(b,actor+0x5e,0)
        w16(b,actor+0x5a,0);w16(b,actor+0xbc,0);w32(b,actor+0xbe,0)
        return b,team
    def execute(entry,b,stopset,d2=0xabcd,d3=0x7890):
        stops.clear();stops.update(stopset);writes.clear();unexpected.clear();u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for n in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(n)),0x1234abcd)
        for n in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(n)),0x1234abcd)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        u.reg_write(K.UC_M68K_REG_A2,actor);u.reg_write(K.UC_M68K_REG_A3,r32(b,actor+0x66));u.reg_write(K.UC_M68K_REG_A5,0x410000)
        u.reg_write(K.UC_M68K_REG_D2,d2);u.reg_write(K.UC_M68K_REG_D3,d3)
        try:u.emu_start(entry,RETURN,count=1000000)
        except U.UcError as e:raise AssertionError(('original execution',hex(entry),hex(u.reg_read(K.UC_M68K_REG_PC)),str(e))) from e
        pc=u.reg_read(K.UC_M68K_REG_PC)
        assert pc==RETURN or pc in stops,('unreached boundary',hex(entry),hex(pc))
        assert not unexpected,('unexpected writes',unexpected[:20])
        return pc
    def compare(name,native,pc):
        actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(native)
        wanted[STACK-RAM-256:STACK-RAM+4]=actual[STACK-RAM-256:STACK-RAM+4]
        if actual!=wanted:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((name,counts[name],hex(pc),'RAM mismatch',diff[:24]))
        counts[name]+=1;writecounts[name]+=len(writes);boundaries[hex(pc)]+=1
    sources=[ROOT/'logic'/n for n in ('recovered_ai_support.c','recovered_ai.c','recovered_player.c','recovered_ball_control.c','recovered_movement.c','recovered_geometry.c')]
    with tempfile.TemporaryDirectory(prefix='powergoal-ai-support-') as tmp:
        libpath=Path(tmp)/'support.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(libpath)],check=True)
        lib=C.CDLL(str(libpath));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_ai_formation_target.argtypes=[ptr,C.c_uint32,ptr,tab,Anchor];lib.powergoal_ai_formation_target.restype=Anchor
        lib.powergoal_ai_formation_move.argtypes=[ptr,C.c_uint32,tab,tab,ptr];lib.powergoal_ai_formation_move.restype=Action
        lib.powergoal_ai_defend.argtypes=[ptr,C.c_uint32,ptr,tab,tab,C.c_uint16];lib.powergoal_ai_defend.restype=Action
        for i in range(2200):
            b,team=initial(i&1,(i//2)%10);w16(b,team,(i//20)%32)
            w16(b,0x410090,i%8);w16(b,0x4106d6,(i//8)%4)
            for a in (actor+6,actor+8,actor+0xd0,actor+0xd2,0x411b84,0x411b86,0x413b4e,0x413b50,0x41014c,0x41014e,0x4106e6,0x4106e8):w16(b,a,rng.randrange(65536))
            w16(b,0x411b88,rng.choice((0xffff,0x8000,0,1)));w32(b,0x411b8a,actor)
            b[team+0x18-RAM]=rng.choice((0,0,255));b[team+0x19-RAM]=rng.choice((0,0,255));b[actor+1-RAM]|=rng.choice((0,0,0,2))
            b[0x13b48]=rng.choice((0,0x80));w16(b,0x413b84,rng.choice((0,31,32,33,255)))
            for a in (0x413bcc,0x413bd0):w16(b,a,rng.randrange(256));w16(b,a+2,rng.choice((0,0x7ff,0x800,0x801,0xcff,0xd00,0xd01)))
            n=(C.c_uint8*SIZE).from_buffer_copy(b);incoming=Anchor(rng.getrandbits(16),rng.getrandbits(16))
            result=lib.powergoal_ai_formation_target(n,actor,program,q14,incoming)
            pc=execute(0x33002,b,(),incoming.d2,incoming.d3);compare('formation_target',n,pc)
            actual=(u.reg_read(K.UC_M68K_REG_D2)&65535,u.reg_read(K.UC_M68K_REG_D3)&65535)
            assert actual==(result.d2,result.d3),('formation registers',i,actual,(result.d2,result.d3))
        print('Formation targets passed',sum(counts.values()),flush=True)
        drawstops={0x17aa4,0x2fb0a,0x32ddc,0x32e78}
        for i in range(1400):
            b,team=initial(i&1,(i//2)%10)
            for a in (actor+6,actor+8,actor+0xcc,actor+0xce):w16(b,a,rng.randrange(0x4000))
            for a in (actor+0x88,actor+0x40,actor+0x58,actor+0x5a,actor+0x72,actor+0x4c):w16(b,a,rng.choice((0,1,2,3,8,16,29,30,31,32,64,0x8000,0xffff)))
            for a in (actor+0x5c,actor+0x5e,actor+0x0c,actor+0x70):w16(b,a,rng.randrange(256))
            b[actor+1-RAM]|=rng.choice((0,0,2,64));b[actor+0x60-RAM]=rng.choice((0,0,1));b[0x13b48]=rng.choice((0,128));w16(b,0x408114,i%4)
            if i%4==0:
                other=0x412ec8 if actor<0x412ec8 else 0x4123c8;w16(b,actor+0x78,0);w32(b,actor+0x7a,other)
                w16(b,actor+0x80,rng.choice((0,79,80,81,127,128,129,192,193)));w16(b,actor+0x7e,rng.randrange(256))
                b[other+1-RAM]=rng.choice((1,33,65));w16(b,other+0x5c,rng.randrange(256))
            n=(C.c_uint8*SIZE).from_buffer_copy(b);result=lib.powergoal_ai_formation_move(n,actor,q14,q15,C.cast(C.byref(program,0x2bcc2),ptr))
            pc=execute(0x33236,b,drawstops);compare('formation_move',n,pc)
            assert pc==result.entry,('move boundary',i,hex(pc),hex(result.entry))
            if pc==0x17aa4:assert result.d0==(u.reg_read(K.UC_M68K_REG_D0)&65535)
        print('Formation movement passed',sum(counts.values()),flush=True)
        saved=[0,0x3132a,0x31372,0x31454,0x31568,0x315ba,0x316d2,0x3170e,0x31742,0x3177e,0x33236]
        stopdef={0x2f9f0,0x2fa30,0x2fb0a,0x33236,0x15442,0x15b18}
        stopdef.update(struct.unpack_from('>5I',rom,0x303a6))
        for i in range(3200):
            b,team=initial(i&1,(i//2)%10);other=0x412ec8 if actor<0x412ec8 else 0x4123c8
            w16(b,0x411b88,rng.choice((0xffff,0,1,20)));b[0x13b48]=rng.choice((0,128));w32(b,0x411b8a,other)
            for a in (actor+6,actor+8,0x411b84,0x411b86):w16(b,a,rng.randrange(8192))
            for a in (actor+0x72,actor+0x76):w16(b,a,rng.choice((0,47,48,49,71,72,73,255,768,769,1500,3000)))
            for a in (actor+0x74,actor+0x70,actor+0x5c,actor+0x5e,actor+0xd8):w16(b,a,rng.randrange(256))
            for a in (actor+0x40,actor+0x88,actor+0xba,team+0x56,team+0x1a):w16(b,a,rng.choice((0,1,2,8,16,30,50,128,0x8000,0xffff)))
            b[actor+0x48-RAM]=rng.randrange(16);b[actor+0x4b-RAM]=rng.randrange(16)
            w16(b,actor+0x4c,rng.choice((0,0xa4,0xa5,0xff5c,0xff5b)))
            b[team+0x16-RAM]=rng.choice((0,1));b[team+0x19-RAM]=rng.choice((0,255));b[team+0x6c-RAM]=rng.choice((0,255))
            for a in (team+0x24,team+0x26):w16(b,a,rng.choice((r16(b,actor+0x24),9,0xffff)))
            w16(b,actor+0xbc,rng.choice((0,0x110,0x120,0x130,0x150)));w32(b,actor+0xbe,rng.choice(saved[1:]))
            w16(b,actor+0x30,rng.choice((0,1)));w16(b,0x410124,rng.randrange(8));w16(b,0x40e860,rng.getrandbits(16))
            w16(b,actor+0x78,rng.choice((0xffff,0)));w32(b,actor+0x7a,other);b[other+1-RAM]=rng.choice((1,65))
            w16(b,actor+0x7e,rng.randrange(256));w16(b,actor+0x80,rng.choice((0,255,256,512,767,1023,1024)))
            d2=rng.getrandbits(16);n=(C.c_uint8*SIZE).from_buffer_copy(b)
            result=lib.powergoal_ai_defend(n,actor,program,q14,q15,d2)
            pc=execute(0x3127e,b,stopdef,d2);compare('defensive_decisions',n,pc)
            assert pc==result.entry,('defense boundary',i,hex(pc),hex(result.entry))
            if pc in (0x2f9f0,0x2fa30):assert result.d2==(u.reg_read(K.UC_M68K_REG_D2)&65535),('speed',i,result.d2,u.reg_read(K.UC_M68K_REG_D2)&65535)
        print('Defensive decisions passed',sum(counts.values()),flush=True)
        # Independently recorded MAME execution, with genuine register inputs
        # and complete captured Work RAM. These are corroborating observations,
        # not additional randomized Unicorn cases in the aggregate above.
        for kind,name in (('formation','ai-formation-001'),('defense','ai-defense-001'),('set_piece','ai-set-piece-001')):
            directory=ROOT/'captures'/name;receipt=json.loads((directory/'run.json').read_text())
            assert receipt['complete'] and receipt['program_sha256']==SHA
            before=receipt['before_registers'];after=receipt['after_registers']
            data=(directory/'before-workram.bin').read_bytes();captured=(directory/'after-workram.bin').read_bytes()
            n=(C.c_uint8*SIZE).from_buffer_copy(data);address=before['A2'];live={}
            if kind=='formation':
                result=lib.powergoal_ai_formation_target(n,address,program,q14,Anchor(before['D2']&65535,before['D3']&65535))
                assert (result.d2,result.d3)==(after['D2']&65535,after['D3']&65535)
                live={'d2':result.d2,'d3':result.d3}
            elif kind=='defense':
                result=lib.powergoal_ai_defend(n,address,program,q14,q15,before['D2']&65535)
                assert result.entry==after['PC'],(kind,hex(result.entry),hex(after['PC']))
                if result.entry in (0x2f9f0,0x2fa30):
                    assert result.d2==(after['D2']&65535);live={'d2':result.d2}
            else:
                result=lib.powergoal_ai_formation_move(n,address,q14,q15,C.cast(C.byref(program,0x2bcc2),ptr))
                assert result.entry==after['PC'],(kind,hex(result.entry),hex(after['PC']))
                if result.entry==0x17aa4:
                    assert result.d0==(after['D0']&65535);live={'d0':result.d0}
            actual=bytearray(captured);expected=bytes(n);sp=before['SP']-RAM
            actual[sp-256:sp+4]=expected[sp-256:sp+4]
            if bytes(actual)!=expected:
                mismatch=[(hex(i+RAM),expected[i],actual[i]) for i in range(SIZE) if expected[i]!=actual[i]]
                raise AssertionError(('MAME',kind,mismatch[:30]))
            mame.append({'passed':True,'capture':str(directory.relative_to(ROOT)),
                         'entry':hex(before['PC']),'end':hex(after['PC']),'actor':hex(address),
                         'full_workram_except256_bounded_stack_bytes_and4_return_bytes':True,
                         'live_registers_compared':live,'original_instructions_patched':False,
                         'run_json_sha256':digest(directory/'run.json'),
                         'before_workram_sha256':digest(directory/'before-workram.bin'),
                         'after_workram_sha256':digest(directory/'after-workram.bin')})
        print('Independent MAME captures passed',len(mame),flush=True)
    out={'passed':True,'program_sha256':SHA,'emulator':'Unicorn '+U.__version__,'cpu_model':'MC68020','seed':'0x9533002',
        'original_instruction_cases':dict(counts),'total_cases_passed':sum(counts.values()),'memory_write_events':dict(writecounts),'unexpected_writes':0,
        'original_instructions_patched':False,'boundary_counts':dict(boundaries),'observed_instruction_addresses':sorted(paths,key=lambda v:int(v,16)),
        'comparison':'All128KiB Work RAM except256 bounded stack bytes and4-byte synthetic return slot; formation D2/D3 and live shared movement D2 or render selector D0; exact endpoint.',
        'sources_sha256':{str(p.relative_to(ROOT)):digest(p) for p in [*sources,ROOT/'logic/recovered_ai_support.h',Path(__file__)]},
        'independent_mame':mame,
        'limits':['Rendering, coroutine scheduling and returned action handlers are separate boundaries.','Fixture cases vary original state deliberately and are not all claimed reachable in a normal match.']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(out,indent=2)+'\n')
    print(json.dumps({k:out[k] for k in ('passed','total_cases_passed','original_instruction_cases')},indent=2))

if __name__=='__main__':main()
