#!/usr/bin/env python3
"""Compare native fade task 4 with original instructions at every yield.

Only queue acceptance (0x35ea), coroutine yield (0x974), task deletion (0xb18)
and task creation (0xa80) are explicit boundaries. Fade instructions remain
unchanged. RAM writes, D2/D4, video address, task parameter and queue arguments
are checked. Large raw timing words use bounded coroutine prefixes.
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
import tempfile

ROOT=Path(__file__).resolve().parents[1]
PROGRAM_SHA256='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
STACK=0x41fd00
STOP=0x7fff0


class State(C.Structure):
    _fields_=[('video_address',C.c_uint32),('value',C.c_uint16),('accumulator',C.c_uint16),
              ('interval',C.c_uint16),('control',C.c_uint8),('remaining',C.c_uint8),('phase',C.c_uint8)]


class Event(C.Structure):
    _fields_=[('video_address',C.c_uint32),('value',C.c_uint16),('count_minus_one',C.c_uint16),
              ('queue_requested',C.c_uint8),('yielded',C.c_uint8),('finished',C.c_uint8)]


def w16(data,offset,value):struct.pack_into('>H',data,offset,value&65535)
def w32(data,offset,value):struct.pack_into('>I',data,offset,value&0xffffffff)


def validate(program:Path,output:Path)->dict:
    import unicorn
    from unicorn import m68k_const as k
    rom=program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==PROGRAM_SHA256
    uc=unicorn.Uc(unicorn.UC_ARCH_M68K,unicorn.UC_MODE_BIG_ENDIAN)
    uc.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom)
    uc.mem_map(0x400000,0x20000);uc.mem_map(0x610000,0x20000)
    uc.mem_write(0xa80,b'\x4e\x75')
    queues=[];created=[];boundary=[];writes=[];unexpected=[]
    def observe(emulator,address,size,_):
        sp=emulator.reg_read(k.UC_M68K_REG_A7)
        if address==0x35ea:
            queues.append((emulator.reg_read(k.UC_M68K_REG_A1),emulator.reg_read(k.UC_M68K_REG_D0)&65535,emulator.reg_read(k.UC_M68K_REG_D1)&65535))
        elif address==0x974:
            ret=struct.unpack('>I',emulator.mem_read(sp,4))[0]
            count=struct.unpack('>H',emulator.mem_read(sp+4,2))[0]
            boundary.append(('yield',ret,count));emulator.emu_stop()
        elif address==0xb18:
            boundary.append(('finished',address,0));emulator.emu_stop()
        elif address==0xa80:created.append(struct.unpack('>HI',emulator.mem_read(sp+4,6)))
    for address in (0x35ea,0x974,0xb18,0xa80):uc.hook_add(unicorn.UC_HOOK_CODE,observe,begin=address,end=address)
    def observe_write(emulator,access,address,size,value,_):
        writes.append((address,size))
        if not (0x40f546<=address and address+size<=0x40f548) and not (STACK-10<=address and address+size<=STACK+4):
            unexpected.append((address,size,value));emulator.emu_stop()
    uc.hook_add(unicorn.UC_HOOK_MEM_WRITE,observe_write)
    rng=random.Random(0x953ad6)
    base=bytes(rng.getrandbits(8) for _ in range(0x20000))
    groups=Counter();totals=Counter();examples=[]
    with tempfile.TemporaryDirectory(prefix='powergoal-fade-') as tmp:
        library=Path(tmp)/'presentation.so'
        subprocess.run(['cc','-shared','-fPIC','-O2','-std=c11','-Wall','-Wextra','-Werror',str(ROOT/'logic/recovered_presentation.c'),'-o',str(library)],check=True)
        native=C.CDLL(str(library));byteptr=C.POINTER(C.c_uint8)
        native.powergoal_fade_request.argtypes=[byteptr,C.c_uint32];native.powergoal_fade_request.restype=C.c_uint32
        native.powergoal_fade_begin.argtypes=[byteptr,C.POINTER(State),C.c_uint32,C.c_uint16]
        native.powergoal_fade_tick.argtypes=[byteptr,C.POINTER(State),C.c_uint8];native.powergoal_fade_tick.restype=Event

        def finish_ram(actual):
            original=bytearray(uc.mem_read(0x400000,0x20000));expected=bytes(actual)
            first=STACK-0x400000-10;last=STACK-0x400000+4
            original[first:last]=expected[first:last]
            assert bytes(original)==expected,'Work RAM differs outside bounded task stack'
            assert not unexpected,unexpected

        def request_case(argument,busy):
            data=bytearray(base);w16(data,0xf546,busy);w32(data,STACK-0x400000,STOP)
            actual=(C.c_uint8*len(data)).from_buffer_copy(data)
            expected=native.powergoal_fade_request(actual,argument)
            uc.mem_write(0x400000,bytes(data));uc.reg_write(k.UC_M68K_REG_SR,0x2000)
            uc.reg_write(k.UC_M68K_REG_A5,0x410000);uc.reg_write(k.UC_M68K_REG_A7,STACK);uc.reg_write(k.UC_M68K_REG_D0,argument)
            queues.clear();created.clear();boundary.clear();writes.clear();unexpected.clear()
            uc.emu_start(0x3ac0,STOP,count=100)
            assert uc.reg_read(k.UC_M68K_REG_PC)==STOP and uc.reg_read(k.UC_M68K_REG_A7)==STACK+4
            assert created==[(4,expected)] and not queues and not boundary
            finish_ram(actual);groups['task_request']+=1;totals['memory_write_events']+=len(writes)

        def task_case(group,argument,word,offset=0,busy=1,policy='accept',limit=256):
            data=bytearray(base);w16(data,0x810c,offset);w16(data,0xf546,busy);w32(data,STACK-0x400000,argument)
            actual=(C.c_uint8*len(data)).from_buffer_copy(data);state=State()
            native.powergoal_fade_begin(actual,C.byref(state),argument,word)
            uc.mem_write(0x400000,bytes(data));uc.mem_write(state.video_address,struct.pack('>H',word))
            uc.reg_write(k.UC_M68K_REG_SR,0x2000);uc.reg_write(k.UC_M68K_REG_A5,0x410000);uc.reg_write(k.UC_M68K_REG_A7,STACK)
            queues.clear();created.clear();boundary.clear();writes.clear();unexpected.clear()
            uc.emu_start(0x3ad6,0x3ae4,count=20)
            assert uc.reg_read(k.UC_M68K_REG_PC)==0x3ae4
            assert uc.reg_read(k.UC_M68K_REG_A2)==state.video_address
            assert uc.reg_read(k.UC_M68K_REG_D2)&65535==state.value and uc.reg_read(k.UC_M68K_REG_D4)==0
            pc=0x3ae4;steps=0;attempts=0;rejected=0;finished=False
            for step in range(limit):
                accepted=not (policy=='initial_reject' and attempts<5 or policy=='alternating' and attempts%3==0)
                queues.clear();boundary.clear()
                # Real 35a2/35e4 rejection preserves D0 and returns Z clear;
                # success at 3610 uses MOVEQ #0. Retry does not reload D0.
                uc.mem_write(0x35ea,b'\x70\x00\x4e\x75' if accepted else b'\x02\x3c\x00\xfb\x4e\x75')
                uc.ctl_remove_cache(0x35ea,0x35f0)
                event=native.powergoal_fade_tick(actual,C.byref(state),int(accepted))
                uc.emu_start(pc,STOP,count=300)
                assert len(boundary)==1 and not unexpected,(group,hex(argument),word,step,boundary,unexpected)
                expected_queue=[(event.video_address,event.value,event.count_minus_one)] if event.queue_requested else []
                assert queues==expected_queue,('queue',group,hex(argument),word,step,queues,expected_queue)
                assert (uc.reg_read(k.UC_M68K_REG_D2)&65535,uc.reg_read(k.UC_M68K_REG_D4)&65535)==(state.value,state.accumulator),('registers',group,hex(argument),word,step,uc.reg_read(k.UC_M68K_REG_D2)&65535,uc.reg_read(k.UC_M68K_REG_D4)&65535,state.value,state.accumulator)
                assert uc.mem_read(STACK,4)==struct.pack('>BBH',state.control,state.remaining,state.interval)
                assert bytes(uc.mem_read(0x40f546,2))==bytes(actual[0xf546:0xf548])
                steps+=1
                if event.queue_requested:attempts+=1;rejected+=int(not accepted)
                if boundary[0][0]=='finished':
                    assert event.finished and not event.yielded and state.phase==4
                    finished=True;break
                assert event.yielded and not event.finished and boundary[0][2]==1
                pc=boundary[0][1]
                assert state.phase=={0x3b38:1,0x3b4a:3,0x3b5c:2}[pc]
                # The explicit yield boundary returns to its original caller
                # on the following native tick; argument cleanup executes there.
                uc.reg_write(k.UC_M68K_REG_A7,uc.reg_read(k.UC_M68K_REG_A7)+4)
            finish_ram(actual)
            if finished:
                old=bytes(actual);event=native.powergoal_fade_tick(actual,C.byref(state),1)
                assert event.finished and not event.yielded and not event.queue_requested and bytes(actual)==old
            groups[group]+=1;totals['coroutines_completed' if finished else 'bounded_prefixes']+=1
            totals['coroutine_segments_compared']+=steps;totals['original_yields']+=steps-int(finished)
            totals['queue_attempts']+=attempts;totals['queue_rejections']+=rejected;totals['memory_write_events']+=len(writes)
            if group=='representative':examples.append({'argument':hex(argument),'initial_word':word,'segments':steps,'queue_attempts':attempts,'rejected':rejected,'finished':finished,'final_word':state.value,'final_busy':int.from_bytes(bytes(actual[0xf546:0xf548]),'big')})

        for argument in (0,0x04000000,0xffffffff,0x0f100010,0x8f100010,*[rng.randrange(1<<32) for _ in range(27)]):
            for busy in (0,1,2,0x7fff,0xfffe,0xffff):request_case(argument,busy)
        for control in (*range(16),*range(0x80,0x90)):
            for word in (0,0xffff,0xf00f,0x7654):task_case('nibble_masks',control<<24|3<<16|16,word)
        for control in (0x0f,0x8f):
            for count in (0,1,2,3,16,127,128,255):
                for interval in (0,1,15,16,17,31,32,0x7fff,0x8000,0xffff):
                    task_case('timing_words',control<<24|count<<16|interval,0x7654)
        for policy in ('initial_reject','alternating'):
            for control in (0,0x0f,0x8f):
                for interval in (0,1,16,32,0x7fff,0x8000,0xffff):
                    task_case('queue_retry',control<<24|3<<16|interval,0x1234,policy=policy)
        for offset in (0,1,2,0x7fff,0x8000,0xfffe,0xffff):
            for busy in (0,1,0xffff):task_case('video_address_and_counter',0x8f020010,0,offset,busy)
        for _ in range(96):task_case('seeded_integer_parameters',rng.randrange(1<<32),rng.randrange(65536),rng.randrange(65536),rng.randrange(65536),limit=64)
        for argument,word,policy in ((0x0b100010,0xffff,'accept'),(0x8b100010,0,'accept'),(0x00100010,0x7654,'accept'),(0x0f100010,0xffff,'initial_reject')):
            task_case('representative',argument,word,policy=policy)
    report={'passed':True,'program_sha256':PROGRAM_SHA256,'original_entries':['0x3ac0','0x3ad6'],
            'reconstruction':'logic/recovered_presentation.c','reconstruction_sha256':hashlib.sha256((ROOT/'logic/recovered_presentation.c').read_bytes()).hexdigest(),
            'emulator':f'Unicorn {unicorn.__version__}','cpu_model':'MC68020','case_counts':dict(groups),'cases_passed':sum(groups.values()),
            **dict(totals),'unexpected_writes':0,'examples':examples,
            'comparison':'All Work RAM except 14 bounded task-stack bytes at each case end; every original queue argument, yield location/count, D2/D4 word, task-parameter byte and busy counter at every segment',
            'boundaries':{'0x35ea':'Queue return is scripted as accepted/rejected; enqueue arguments recorded','0x974':'One-update yield recorded and resumed at its original return address','0xb18':'Task deletion boundary; body not executed','0xa80':'Task creation arguments recorded; allocation body replaced by RTS'},
            'scope':'Task creation request and bounded/full fade-task execution; video queue allocation, line-RAM rendering and complete scheduler remain external. Raw timing prefixes are explicitly counted separately.'}
    output.parent.mkdir(parents=True,exist_ok=True);output.write_text(json.dumps(report,indent=2)+'\n');return report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/presentation/original-instruction-validation.json')
    args=parser.parse_args();print(json.dumps(validate(args.program,args.output),indent=2))
