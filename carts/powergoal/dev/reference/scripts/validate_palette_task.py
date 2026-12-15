#!/usr/bin/env python3
"""Original task-3 palette instructions versus native C at every yield.

Read/write video queues are explicit accept/reject/data-transfer boundaries.
The original target decoding, interpolation, busy waits, intervals, descriptor
release and completion counter execute unchanged on the MC68020 emulator.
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
DESCRIPTOR=0x40f748
QUEUE=0x40f446
STOP=0x7fff0


class State(C.Structure):
    _fields_=[('descriptor_address',C.c_uint32),('video_address',C.c_uint32),
              ('color_count',C.c_uint16),('interval',C.c_uint16),('accumulator',C.c_uint16),
              ('remaining',C.c_uint8),('step',C.c_uint8),('phase',C.c_uint8),('changed',C.c_uint8),
              ('target',C.c_uint8*192),('current',C.c_uint8*192)]


class Event(C.Structure):
    _fields_=[('video_address',C.c_uint32),('rgb',C.POINTER(C.c_uint8)),('count_minus_one',C.c_uint16),
              ('operation',C.c_uint8),('queue_requested',C.c_uint8),('yielded',C.c_uint8),('finished',C.c_uint8)]


def w16(data,offset,value):struct.pack_into('>H',data,offset,value&65535)
def w32(data,offset,value):struct.pack_into('>I',data,offset,value&0xffffffff)


def validate(program:Path,output:Path)->dict:
    import unicorn
    from unicorn import m68k_const as k
    rom=program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==PROGRAM_SHA256
    uc=unicorn.Uc(unicorn.UC_ARCH_M68K,unicorn.UC_MODE_BIG_ENDIAN)
    uc.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(0x400000,0x20000)
    queues=[];boundary=[];writes=[];unexpected=[]
    accept_current=True;initial_rgb=b'';video_rgb=b'';initializing=False
    def observe(emulator,address,size,_):
        nonlocal video_rgb
        sp=emulator.reg_read(k.UC_M68K_REG_A7)
        if address==0x39d6:
            if initializing:emulator.emu_stop()
        elif address in (0x3644,0x364c):
            a0=emulator.reg_read(k.UC_M68K_REG_A0);a1=emulator.reg_read(k.UC_M68K_REG_A1)
            count=emulator.reg_read(k.UC_M68K_REG_D0)&65535
            if address==0x364c:
                queues.append((1,a0,count,None))
                if accept_current:emulator.mem_write(a1,initial_rgb[:3*(count+1)])
            else:
                payload=bytes(emulator.mem_read(a0,3*(count+1)))
                queues.append((2,a1,count,payload))
                if accept_current:video_rgb=payload
            if accept_current:emulator.reg_write(k.UC_M68K_REG_A0,QUEUE)
        elif address==0x974:
            ret=struct.unpack('>I',emulator.mem_read(sp,4))[0]
            count=struct.unpack('>H',emulator.mem_read(sp+4,2))[0]
            boundary.append(('yield',ret,count));emulator.emu_stop()
        else:boundary.append(('finished',address,0));emulator.emu_stop()
    for address in (0x39d6,0x3644,0x364c,0x974,0xb18):uc.hook_add(unicorn.UC_HOOK_CODE,observe,begin=address,end=address)
    def observe_write(emulator,access,address,size,value,_):
        writes.append((address,size))
        if not (STACK-0x196<=address and address+size<=STACK+4) and not (DESCRIPTOR<=address and address+size<=DESCRIPTOR+4) and not (0x40f546<=address and address+size<=0x40f548):
            unexpected.append((address,size,value));emulator.emu_stop()
    uc.hook_add(unicorn.UC_HOOK_MEM_WRITE,observe_write)
    rng=random.Random(0x95394c);base=bytes(rng.getrandbits(8) for _ in range(0x20000))
    groups=Counter();totals=Counter();examples=[]
    with tempfile.TemporaryDirectory(prefix='powergoal-palette-task-') as tmp:
        library=Path(tmp)/'presentation.so'
        subprocess.run(['cc','-shared','-fPIC','-O2','-std=c11','-Wall','-Wextra','-Werror',str(ROOT/'logic/recovered_presentation.c'),'-o',str(library)],check=True)
        native=C.CDLL(str(library));byteptr=C.POINTER(C.c_uint8);program_array=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        native.powergoal_palette_begin.argtypes=[byteptr,byteptr,C.c_uint32,C.POINTER(State),C.c_uint32];native.powergoal_palette_begin.restype=C.c_int
        native.powergoal_palette_tick.argtypes=[byteptr,C.POINTER(State),C.c_uint8,C.c_uint8,byteptr];native.powergoal_palette_tick.restype=Event

        def case(group,groupword,parameter,source_kind='rom',initial='random',policy='accept',busy_word=0,busy_ticks=0,limit=512,rom_source=0x467b2):
            nonlocal accept_current,initial_rgb,video_rgb,initializing
            data=bytearray(base);w16(data,0xf546,1);w32(data,STACK-0x400000,DESCRIPTOR)
            w32(data,DESCRIPTOR-0x400000,parameter);w16(data,DESCRIPTOR-0x400000+4,groupword)
            count=(((groupword>>9)&7)+1)*16
            if source_kind=='relative':
                source=0x408000
                for n in range(count//16):
                    pointer=source+2*n;displacement=0x100 if n%2==0 else -0x100
                    w16(data,pointer-0x400000,displacement)
                    for j in range(16):w16(data,pointer+displacement-0x400000+2*j,rng.randrange(65536))
            elif source_kind=='ram':source=0x408200
            else:source=rom_source
            w32(data,DESCRIPTOR-0x400000+6,source)
            actual=(C.c_uint8*len(data)).from_buffer_copy(data);state=State()
            assert native.powergoal_palette_begin(actual,program_array,len(rom),C.byref(state),DESCRIPTOR)==1
            initial_rgb=(bytes(state.target[:3*count]) if initial=='equal' else bytes([0]*3*count) if initial=='zero' else bytes([255]*3*count) if initial=='white' else bytes(rng.getrandbits(8) for _ in range(3*count)))
            video_rgb=initial_rgb;rgb=(C.c_uint8*len(initial_rgb)).from_buffer_copy(initial_rgb)
            uc.mem_write(0x400000,bytes(data));uc.reg_write(k.UC_M68K_REG_SR,0x2000)
            uc.reg_write(k.UC_M68K_REG_A5,0x410000);uc.reg_write(k.UC_M68K_REG_A7,STACK);uc.reg_write(k.UC_M68K_REG_A6,0x41eeee)
            queues.clear();boundary.clear();writes.clear();unexpected.clear()
            initializing=True;uc.emu_start(0x394c,STOP,count=10000);initializing=False
            assert uc.reg_read(k.UC_M68K_REG_PC)==0x39d6 and uc.reg_read(k.UC_M68K_REG_A6)==STACK,('begin',hex(uc.reg_read(k.UC_M68K_REG_PC)),hex(uc.reg_read(k.UC_M68K_REG_A6)),unexpected)
            assert bytes(uc.mem_read(STACK-0x18c,3*count))==bytes(state.target[:3*count]),('target',group,hex(groupword))
            assert struct.unpack('>I',uc.mem_read(STACK-10,4))[0]==state.video_address
            assert struct.unpack('>H',uc.mem_read(STACK-2,2))[0]+1==state.color_count
            assert uc.mem_read(STACK-6,4)==struct.pack('>BBH',state.remaining,state.step,state.interval)
            assert bytes(actual)==data
            pc=0x39d6;attempts=steps=rejected=0;busy_left=0;finished=False;read_done=False;write_count=0
            for step in range(limit):
                accept_current=not (policy=='initial_reject' and attempts<3 or policy=='alternating' and attempts%4==0)
                busy=busy_word if state.phase==4 and busy_left>0 else 0
                if busy_left and state.phase==4:busy_left-=1
                actual[QUEUE-0x400000]=busy;uc.mem_write(QUEUE,bytes([busy]))
                queues.clear();boundary.clear()
                for address in (0x3644,0x364c):
                    uc.mem_write(address,b'\x70\x00\x4e\x75' if accept_current else b'\x02\x3c\x00\xfb\x4e\x75')
                    uc.ctl_remove_cache(address,address+6)
                event=native.powergoal_palette_tick(actual,C.byref(state),int(accept_current),busy,rgb)
                uc.emu_start(pc,STOP,count=10000)
                assert len(boundary)==1 and not unexpected,(group,hex(groupword),hex(parameter),step,boundary,unexpected)
                payload=C.string_at(event.rgb,3*(event.count_minus_one+1)) if event.queue_requested and event.operation==2 else None
                expected=[(event.operation,event.video_address,event.count_minus_one,payload)] if event.queue_requested else []
                assert queues==expected,('queue',group,hex(groupword),hex(parameter),step,[(x[:3],hashlib.sha256(x[3]).hexdigest() if x[3] else None) for x in queues],[(x[:3],hashlib.sha256(x[3]).hexdigest() if x[3] else None) for x in expected])
                if event.queue_requested:
                    attempts+=1;rejected+=int(not accept_current)
                    if accept_current and event.operation==1:read_done=True
                    if accept_current and event.operation==2:write_count+=1;busy_left=busy_ticks
                assert bytes(uc.mem_read(STACK-0x18c,3*count))==bytes(state.target[:3*count]),('target changed',group,step)
                if read_done:assert bytes(uc.mem_read(STACK-0xcc,3*count))==bytes(state.current[:3*count]),('current',step)
                assert uc.mem_read(STACK-6,4)==struct.pack('>BBH',state.remaining,state.step,state.interval),('parameter',group,step)
                if state.phase not in (0,1):assert struct.unpack('>H',uc.mem_read(STACK-12,2))[0]==state.accumulator,('interval',group,step)
                assert uc.mem_read(0x40f546,2)==bytes(actual[0xf546:0xf548])
                assert uc.mem_read(DESCRIPTOR,10)==bytes(actual[DESCRIPTOR-0x400000:DESCRIPTOR-0x400000+10])
                steps+=1
                if boundary[0][0]=='finished':assert event.finished and not event.yielded and state.phase==6;finished=True;break
                assert event.yielded and not event.finished and boundary[0][2]==1
                pc=boundary[0][1]
                assert state.phase=={0x39f2:0,0x3a00:1,0x3a6c:3,0x3a78:4,0x3aa2:5}[pc],('phase',group,step,hex(pc),state.phase)
                uc.reg_write(k.UC_M68K_REG_A7,uc.reg_read(k.UC_M68K_REG_A7)+4)
            original=bytearray(uc.mem_read(0x400000,0x20000));expected=bytes(actual)
            start=STACK-0x400000-0x196;end=STACK-0x400000+4;original[start:end]=expected[start:end]
            assert bytes(original)==expected,'Work RAM differs outside bounded task stack'
            if finished:
                old=bytes(actual);event=native.powergoal_palette_tick(actual,C.byref(state),1,0,rgb)
                assert event.finished and not event.queue_requested and not event.yielded and old==bytes(actual)
            groups[group]+=1;totals['coroutines_completed' if finished else 'bounded_prefixes']+=1
            totals['coroutine_segments_compared']+=steps;totals['original_yields']+=steps-int(finished)
            totals['queue_attempts']+=attempts;totals['queue_rejections']+=rejected;totals['accepted_palette_writes']+=write_count;totals['memory_write_events']+=len(writes)
            if group in ('representative','announcement_30'):examples.append({'group':group,'group_word':hex(groupword),'parameter':hex(parameter),'source':hex(source),'colors':count,'segments':steps,'queue_attempts':attempts,'finished':finished,'palette_sha256':hashlib.sha256(video_rgb).hexdigest(),'final_busy':int.from_bytes(bytes(actual[0xf546:0xf548]),'big')})

        for count in range(4):
            for kind,flags in (('rom',0),('ram',0),('relative',0x8000),('zero',0x4000)):
                for initial in ('equal','zero','white','random'):
                    case('target_forms',48|(count<<9)|flags,0x04080010,source_kind=kind,initial=initial)
        for parameter in (0,0x00000010,0x00010000,0x01010010,0x010f0020,0x10ff0000,0x80010010,0xff800010,0x03010001,0x0301000f,0x03010011,0x0301001f,0x03010020,0x03017fff,0x03018000,0x0301ffff):
            case('parameters',48,parameter,initial='white',limit=256)
        for policy in ('initial_reject','alternating'):
            for interval in (0,16,32,0x7fff,0x8000,0xffff):
                case('queue_retries',48,0x03100000|interval,policy=policy,limit=256)
        for busy in (1,127,128,255):
            for interval in (0,16,32,0x8000):case('busy_status',48,0x03080000|interval,busy_word=busy,busy_ticks=3)
        for _ in range(64):
            group= rng.randrange(512)|(rng.randrange(4)<<9)
            case('seeded_integer_parameters',group,rng.randrange(1<<32),limit=64)
        for parameter in (0x00100010,0x00010001,0x10040010):case('representative',48,parameter,initial='white')
        for parameter,source in ((0x00040010,0x467b2),(0x00020010,0x467b2),(0x00080010,0x3bc0)):
            case('announcement_30',0x248,parameter,initial='white',rom_source=source)
    report={'passed':True,'program_sha256':PROGRAM_SHA256,'original_entries':['0x394c','0x3518'],
            'reconstruction':'logic/recovered_presentation.c','reconstruction_sha256':hashlib.sha256((ROOT/'logic/recovered_presentation.c').read_bytes()).hexdigest(),
            'emulator':f'Unicorn {unicorn.__version__}','cpu_model':'MC68020','case_counts':dict(groups),'cases_passed':sum(groups.values()),**dict(totals),'unexpected_writes':0,
            'comparison':'All Work RAM except 410 bounded task-stack bytes at each case end; every queue request/RGB payload, yield location/count, target/current RGB byte, parameter, interval, descriptor and busy counter',
            'examples':examples,'boundaries':{'0x364c':'Video snapshot queue: explicit acceptance and RGB delivery before its required yield','0x3644':'Video write queue: acceptance and exact RGB payload; explicit status-byte consumption','0x974':'One-update yield recorded and resumed','0xb18':'Task deletion boundary'},
            'scope':'Original task-3 worker for 16..64 colours, normal/zero/relative-pointer ROM or Work RAM targets. Allocation routine38f8 is checked with announcement logic. Video queue allocation/rendering and the complete scheduler remain external.'}
    output.parent.mkdir(parents=True,exist_ok=True);output.write_text(json.dumps(report,indent=2)+'\n');return report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/presentation/palette-instruction-validation.json')
    args=parser.parse_args();print(json.dumps(validate(args.program,args.output),indent=2))
