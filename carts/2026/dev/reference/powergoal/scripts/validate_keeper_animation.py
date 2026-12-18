#!/usr/bin/env python3
"""Compare keeper sequence interpreters and held-ball overlay with native C.

Only sprite queue entry0x31a0 is an explicit event boundary. Its original call
arguments are observed and it returns without allocating the separate queue.
All instruction bytes in the selected helpers remain original.
"""
import argparse
import ctypes as C
from collections import Counter
import hashlib
import json
from pathlib import Path
import random
import struct
import subprocess
import sys
import tempfile
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from powergoal.animations import read_sequence

PROGRAM_SHA256='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
SEQUENCES=(0x218a4,0x218ac,0x218bc,0x218cc,0x218dc,0x218f8,0x21914,
           0x21930,0x2195c,0x21988,0x21f24,0x21f2c,0x21f34,0x21f44,0x22170,0x222b4,
           0x21894,0x2189c,0x2235c,0x22394,0x223cc,0x223ec,0x2240c,0x22414,0x2241c,0x2242c,
           *(0x21b04+i*0x1c for i in range(6)),*(0x21bac+i*0x1c for i in range(6)),
           *(0x21c54+i*0x30 for i in range(6)),*(0x21d74+i*0x30 for i in range(6)))
PLAIN_OVERLAYS=((0x225d0,13),(0x225ea,13),(0x22604,7),(0x22612,7),(0x22620,1),(0x22622,1),
                *((0x22624+i*12,6) for i in range(6)),*((0x2266c+i*22,11) for i in range(6)))
SELECTORS=(0x20ab8,0x20b6a,0x20c1c,0x20cce,0x1fd42,0x2002a)
DEFLECT_SELECTORS=(0x20800,0x20ec8)
DIVE_SELECTORS=(0x20312,0x20d2c)
DEFLECT_SEQUENCES=(0x21fcc,0x221ac,0x21ff4,0x22008,0x221c0,0x22030,
                   0x220bc,0x221d4,0x220e4,0x220f8,0x221e8,0x22120,
                   0x22044,0x2206c,0x22080,0x220a8,0x22134,0x221fc,
                   0x2215c,0x22170,0x22210,0x22198,0x22284,0x22294,0x222a4,0x222b4)
SEQUENCES=tuple(dict.fromkeys((*SEQUENCES,*DEFLECT_SEQUENCES,
                            *(0x21fcc+i*0x14 for i in range(24)),
                            *(0x22224+i*0x18 for i in range(4)),0x219b4,0x219e0,0x21a0c,
                            0x21f74,0x21f80,0x21f8c,0x21fac)))
PLAIN_OVERLAYS=(*PLAIN_OVERLAYS,*((0x22720+i*8,4) for i in range(12)),
                *((0x226f8+i*10,5) for i in range(4)))
STATE6_SEQUENCES=(0x21f14,*(0x22528+i*0x1c for i in range(6)))
STATE6_OVERLAYS=tuple((0x22794+i*12,6) for i in range(6))
ACTOR=0x4138c8
STACK=0x41ff00
STOP=0x7fff0

class Event(C.Structure):
    _fields_=[(name,C.c_uint16) for name in ('requested','graphic_id','render_word','projected_x','projected_y','draw_word_50','sort_word_52')]

def w16(data,off,value):struct.pack_into('>H',data,off,value&65535)
def w32(data,off,value):struct.pack_into('>I',data,off,value&0xffffffff)

def validate(program,output):
    import unicorn
    from unicorn import m68k_const as k
    rom=Path(program).read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest()==PROGRAM_SHA256
    tables={ptr:read_sequence(rom,ptr) for ptr in SEQUENCES}
    provenance=source_snapshot(ROOT,[ROOT/'logic/recovered_keeper_animation.c'],Path(__file__))
    uc=unicorn.Uc(unicorn.UC_ARCH_M68K,unicorn.UC_MODE_BIG_ENDIAN)
    uc.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom)
    uc.mem_write(0x31a0,b'\x4e\x75')
    uc.mem_map(0x400000,0x20000)
    calls=[];writes=[];unexpected=[]
    allowed_writes=[(ACTOR+0x58,ACTOR+0x5c)]
    def observe_call(emulator,address,size,_):
        value=emulator.reg_read(k.UC_M68K_REG_D0)
        calls.append((value&65535,value>>16,
                      emulator.reg_read(k.UC_M68K_REG_D2)&65535,
                      emulator.reg_read(k.UC_M68K_REG_D3)&65535,
                      emulator.reg_read(k.UC_M68K_REG_D4)&65535,
                      emulator.reg_read(k.UC_M68K_REG_A0)&65535))
    def observe_write(emulator,access,address,size,value,_):
        writes.append((address,size))
        if not any(start<=address and address+size<=end for start,end in allowed_writes) and not (STACK-4<=address and address+size<=STACK):
            unexpected.append((address,size,value));emulator.emu_stop()
    uc.hook_add(unicorn.UC_HOOK_CODE,observe_call,begin=0x31a0,end=0x31a0)
    uc.hook_add(unicorn.UC_HOOK_MEM_WRITE,observe_write)
    rng=random.Random(0x95228e2)
    base=bytes(rng.getrandbits(8) for _ in range(0x20000))
    counts=Counter();write_count=0;call_count=0
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-animation-') as tmp:
        shared=Path(tmp)/'keeper-animation.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',
                        str(ROOT/'logic/recovered_keeper_animation.c'),'-o',str(shared)],check=True)
        library=C.CDLL(str(shared));rom_array=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        functions={0x228e2:library.powergoal_keeper_animation_tick,
                   0x22996:library.powergoal_keeper_animation_plain_tick,
                   0x22a2e:library.powergoal_keeper_ball_overlay,
                   0x22a5c:library.powergoal_keeper_ball_plain_overlay}
        for fn in functions.values():fn.argtypes=[C.POINTER(C.c_uint8),C.POINTER(C.c_uint8)];fn.restype=Event
        def case(group,entry,ptr,index,countdown,direction=0,x=0,y=0,z=0,team=0,render_word=5,pointer_high=0):
            nonlocal write_count,call_count
            data=bytearray(base);offset=ACTOR-0x400000
            actor=bytearray(data[offset:offset+256]);actor[0]=(actor[0]&254)|team
            w16(actor,10,z);w16(actor,0x20,render_word)
            w16(actor,0x4c,x);w16(actor,0x4e,y);w16(actor,0x50,0x1234);w16(actor,0x52,0xabcd)
            w16(actor,0x58,index);w16(actor,0x5a,countdown);w16(actor,0xec,direction)
            w32(actor,0xf6 if entry in (0x22a2e,0x22a5c) else 0xe6,ptr|(pointer_high<<24));data[offset:offset+256]=actor
            w32(data,STACK-0x400000,STOP)
            native=(C.c_uint8*256).from_buffer_copy(actor)
            event=functions[entry](native,rom_array)
            expected=bytearray(data);expected[offset:offset+256]=bytes(native)
            calls.clear();writes.clear();unexpected.clear();uc.mem_write(0x400000,bytes(data))
            uc.reg_write(k.UC_M68K_REG_SR,0x2000);uc.reg_write(k.UC_M68K_REG_A2,ACTOR)
            uc.reg_write(k.UC_M68K_REG_A5,0x410000);uc.reg_write(k.UC_M68K_REG_A7,STACK)
            uc.reg_write(k.UC_M68K_REG_D0,0xa5a55a5a)
            uc.emu_start(entry,STOP,count=200)
            if unexpected or uc.reg_read(k.UC_M68K_REG_PC)!=STOP or uc.reg_read(k.UC_M68K_REG_A7)!=STACK+4:
                raise AssertionError(('boundary/write',group,entry,ptr,index,countdown,unexpected))
            if entry in (0x22a2e,0x22a5c) and any(not (STACK-4<=address and address+size<=STACK) for address,size in writes):
                raise AssertionError(('overlay changed actor memory',writes))
            actual=bytearray(uc.mem_read(0x400000,0x20000))
            actual[STACK-0x400000-4:STACK-0x400000]=expected[STACK-0x400000-4:STACK-0x400000]
            if actual!=expected:
                diffs=[hex(i+0x400000) for i,(a,b) in enumerate(zip(actual,expected)) if a!=b]
                raise AssertionError(('state',group,hex(entry),hex(ptr),index,countdown,diffs[:15]))
            expected_calls=[tuple(getattr(event,name) for name,_ in Event._fields_[1:])] if event.requested else []
            if calls!=expected_calls:raise AssertionError(('render',group,calls,expected_calls))
            counts[group]+=1;write_count+=len(writes);call_count+=len(calls)
        for entry in (0x228e2,0x22996):
            for ptr,table in tables.items():
                for index,item in enumerate(table['entries']):
                    for countdown in sorted({0,1,item['countdown'],0xffff}):
                        for direction in (0,7):
                            case('sequence_timing',entry,ptr,index,countdown,direction,pointer_high=0x9a)
                for countdown in (0,1,0xffff):case('terminal_index',entry,ptr,-1,countdown,7)
            for x in (-225,-224,-223,0,223,224,225,32767,-32768):
                for y in (-113,-112,-111,0,255,256,257,32767,-32768):
                    for z,team in ((-32768,0),(-1,1),(9,0),(10,0),(10,1),(32767,1)):
                        case('visibility_and_height',entry,0x21988,2,1,5,x,y,z,team,0x8005)
            for direction in (0,1,7,8,255,256,0x7fff,0x8000,0xffff):
                for render_word in (0,2,5,0x31,0x32,0x8000,0xffff):
                    case('raw_render_words',entry,0x21914,3,0,direction,render_word=render_word)
            for _ in range(256):
                ptr=rng.choice(SEQUENCES);index=rng.randrange(len(tables[ptr]['entries']))
                case('seeded_integer_states',entry,ptr,index,rng.randrange(65536),rng.randrange(65536),
                     rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),rng.randrange(2),rng.randrange(65536),rng.randrange(256))
        for ptr,indices in ((0x226f0,(-32768,-1,0)),(0x226f2,(-32768,-1,0,1,2))):
            for index in indices:
                for direction in (0,1,7,8,255,256,0x7fff,0x8000,0xffff):
                    for x,y,z in ((0,0,0),(-225,-113,10),(224,256,32767),(32767,-32768,-32768)):
                        case('held_ball_overlay',0x22a2e,ptr,index,0xffff,direction,x,y,z,1,0x8005,0xa7)
        for index in (-32768,-1,*range(10)):
            for direction in (0,1,4,7,0xffff):
                case('carrying_reposition_overlay',0x22a2e,0x22780,index,0xffff,direction)
        for ptr,length in PLAIN_OVERLAYS:
            for index in (-32768,-1,*range(length)):
                for direction in (0,7,0xffff):
                    case('plain_ball_overlay',0x22a5c,ptr,index,0xffff,direction,32767,-32768,32767,1,0x8005,0xa7)
        select=library.powergoal_keeper_select_animation
        select.argtypes=[C.POINTER(C.c_uint8),C.c_uint32,C.c_uint16];select.restype=C.c_int
        allowed_writes[:]=[(ACTOR+0xe6,ACTOR+0xea),(ACTOR+0xec,ACTOR+0xee),(ACTOR+0xf6,ACTOR+0xfa)]
        def selector_case(entry,team,direction,lod,facing=None,shot_direction=None):
            nonlocal write_count
            data=bytearray(base);offset=ACTOR-0x400000
            data[offset]=(data[offset]&254)|team;w16(data,offset+0xec,direction)
            if facing is not None:w16(data,offset+0x5e,facing)
            if shot_direction is not None:w16(data,offset+0xf0,shot_direction)
            w16(data,0xfc48,lod);w32(data,STACK-0x400000,STOP)
            native=(C.c_uint8*256).from_buffer_copy(data[offset:offset+256])
            assert select(native,entry,lod)==1
            expected=bytearray(data);expected[offset:offset+256]=bytes(native)
            calls.clear();writes.clear();unexpected.clear();uc.mem_write(0x400000,bytes(data))
            uc.reg_write(k.UC_M68K_REG_SR,0x2000);uc.reg_write(k.UC_M68K_REG_A2,ACTOR)
            uc.reg_write(k.UC_M68K_REG_A5,0x410000);uc.reg_write(k.UC_M68K_REG_A7,STACK)
            uc.emu_start(entry,STOP,count=100)
            assert not unexpected and not calls and uc.reg_read(k.UC_M68K_REG_PC)==STOP and uc.reg_read(k.UC_M68K_REG_A7)==STACK+4
            actual=bytes(uc.mem_read(0x400000,0x20000))
            if actual!=expected:raise AssertionError(('selector',hex(entry),team,direction,lod,facing,shot_direction))
            assert len(writes)==(1 if entry in (0x20cce,0x20ec8) else 3 if entry==0x20312 else 2)
            counts['state6_sequence_selectors' if entry==0x21098 else 'dive_sequence_selectors' if entry in DIVE_SELECTORS else 'deflection_sequence_selectors' if entry in DEFLECT_SELECTORS else 'sequence_selectors']+=1
            write_count+=len(writes)
        for entry in SELECTORS:
            for team in (0,1):
                for direction in (*range(16),0x7fff,0x8000,0xffff):
                    for lod in (0,1,2,3,0x7fff,0x8000,0xffff):
                        selector_case(entry,team,direction,lod)
        for entry in DEFLECT_SELECTORS:
            for team in (0,1):
                for facing in (*range(256),0x7fff,0x8000,0xffff,0x1234):
                    for shot in (0x7f,0x80):
                        for lod in (0,1,2,3,0x7fff,0x8000,0xffff):
                            selector_case(entry,team,0xa55a,lod,facing,shot)
        # 20312 dispatches from the incoming EC word, not from facing. Each
        # leaf writes a new EC literal as well as both sequence pointers.
        # 20d2c instead uses the facing byte and preserves incoming EC.
        for entry in DIVE_SELECTORS:
            for team in (0,1):
                for raw in (*range(256),0x7fff,0x8000,0xffff,0x1234):
                    for shot in (0x7f,0x80):
                        for lod in (0,1,2,3,0x7fff,0x8000,0xffff):
                            selector_case(entry,team,raw if entry==0x20312 else 0xa55a,lod,
                                          0x5aa5 if entry==0x20312 else raw,shot)
            for direction in (0,1,4,7,0xffff):
                for shot in (0,0xff,0xff00,0xff7f,0xff80,0x7f00,0x8000):
                    selector_case(entry,1,direction,2,direction*32&65535,shot)
        # M13 additions follow every M12 case, retaining the original seeded
        # test order and table population.21098 preserves EC and aliases all
        # three original LOD branches; its ambiguous2/6 buckets use teambit0.
        for team in (0,1):
            for direction in (*range(256),0x1234,0x7fff,0x8000,0xffff):
                for lod in (0,1,2,3,0x7fff,0x8000,0xffff):
                    selector_case(0x21098,team,direction,lod)
        allowed_writes[:]=[(ACTOR+0x58,ACTOR+0x5c)]
        for ptr in STATE6_SEQUENCES:
            entry=0x228e2 if ptr==0x21f14 else 0x22996
            sequence=read_sequence(rom,ptr)
            for index,item in enumerate(sequence['entries']):
                for countdown in sorted({0,1,item['countdown'],0xffff}):
                    for direction in (0,7):
                        case('state6_sequence_timing',entry,ptr,index,countdown,direction,pointer_high=0x9a)
            for countdown in (0,1,0xffff):
                case('state6_terminal_index',entry,ptr,-1,countdown,7)
        for ptr,length in STATE6_OVERLAYS:
            for index in (-32768,-1,*range(length)):
                for direction in (0,7,0xffff):
                    case('state6_plain_overlay',0x22a5c,ptr,index,0xffff,direction,32767,-32768,32767,1,0x8005,0xa7)
    report={'passed':True,'program_sha256':PROGRAM_SHA256,'original_entries':[hex(v) for v in (0x228e2,0x22996,0x22a2e,0x22a5c,*SELECTORS,*DEFLECT_SELECTORS,*DIVE_SELECTORS,0x21098)],
            'reconstruction':'logic/recovered_keeper_animation.c','reconstruction_sha256':hashlib.sha256((ROOT/'logic/recovered_keeper_animation.c').read_bytes()).hexdigest(),
            'emulator':f'Unicorn {unicorn.__version__}','cpu_model':'MC68020','case_counts':dict(counts),
            'cases_passed':sum(counts.values()),'memory_write_events':write_count,'unexpected_writes':0,
            'original_render_calls_observed':call_count,'comparison':'Full128KiB Work RAM except four bounded callee-stack bytes; exact render-call argument tuples and return stack',
            'sequence_addresses':[hex(ptr) for ptr in (*SEQUENCES,*STATE6_SEQUENCES)],
            'overlay_table_addresses':['0x226f0','0x226f2','0x22780'],
            'plain_overlay_tables':[{'address':hex(ptr),'entries':length} for ptr,length in (*PLAIN_OVERLAYS,*STATE6_OVERLAYS)],
            'sources_sha256':verify_source_snapshot(ROOT,provenance),'sources_unchanged_during_run':True,
            'event_boundary':'0x31a0 render queue call arguments recorded; queue body replaced by RTS. Interpreter bytes unchanged.',
            'limitations':['Sequence and caller index must reference valid supplied ROM data.','Global sprite queue allocation, projection computation, actor scheduling and visible pixels are separate contracts.','Raw integer cases do not assert gameplay reachability.']}
    output=Path(output);output.parent.mkdir(parents=True,exist_ok=True);output.write_text(json.dumps(report,indent=2)+'\n')
    return report

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/keeper-animations/original-instruction-validation.json')
    args=parser.parse_args();print(json.dumps(validate(args.program,args.output),indent=2))
