#!/usr/bin/env python3
"""Differential MC68020 checks for announcement task25 and its task7 effects."""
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
RAM=0x400000;SIZE=0x20000;STACK=0x407e00;STORAGE=0x407000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class Event(C.Structure):
    _fields_=[('kind',C.c_uint16),('id',C.c_uint16),('size',C.c_uint16),('count',C.c_uint16),('entry',C.c_uint32),('address',C.c_uint32),('value',C.c_uint32),('accepted',C.c_uint8),('reserved',C.c_uint8*3)]
class Result(C.Structure):
    _fields_=[('count',C.c_uint16),('wait_ticks',C.c_uint16),('external_entry',C.c_uint32),('finished',C.c_uint8),('reserved',C.c_uint8*3),('events',Event*320)]
class State(C.Structure):
    _fields_=[('entry',C.c_uint32),('erase_cursor',C.c_uint32),('line_address',C.c_uint32),('storage_address',C.c_uint32),('id',C.c_uint16),('counter',C.c_uint16),('scroll_phase',C.c_uint16),('scroll_step',C.c_uint16),('score_first',C.c_uint16),('score_second',C.c_uint16),('score_extra_first',C.c_uint16),('score_extra_second',C.c_uint16),('erase_step',C.c_int16),('finished',C.c_uint8),('reserved',C.c_uint8),('context',C.c_uint8*128)]
class Effect(C.Structure):
    _fields_=[('entry',C.c_uint32),('line_address',C.c_uint32),('storage_address',C.c_uint32),('d5',C.c_uint32),('d6',C.c_uint32),('opacity',C.c_uint16),('finished',C.c_uint8),('reserved',C.c_uint8)]
def r16(b,a):return int.from_bytes(b[a-RAM:a-RAM+2],'big')
def w16(b,a,v):b[a-RAM:a-RAM+2]=(v&65535).to_bytes(2,'big')
def w32(b,a,v):b[a-RAM:a-RAM+4]=(v&0xffffffff).to_bytes(4,'big')
def events(r):
    result=[]
    for e in r.events[:r.count]:
        if e.kind==1:result.extend((1,0,e.address+j*e.size,e.value,e.size,1,0,0) for j in range(e.count))
        else:result.append((e.kind,e.entry,e.address,e.value,e.size,e.count,e.id,e.accepted))
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin');p.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/announcement/validation.json');args=p.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=args.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom);rng=random.Random(0x95829a)
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE);u.mem_map(0x610000,0x20000);u.mem_map(0x440000,0x10000)
    for pc in (0x1886,0xaf8,0xa8a,0xb8a,0xb7e):u.mem_write(pc,b'\x4e\x75')
    actual=[];writes=[];wait=0;finished=False;external=0;accept=True;resume_pc=0;resume_sp=0
    counts=Counter();write_counts=Counter();event_counts=Counter();flow_summaries=[]
    def hook(uc,pc,size,user):
        nonlocal wait,finished,external,resume_pc,resume_sp
        sp=uc.reg_read(K.UC_M68K_REG_A7)
        if pc==0x974:
            wait=int.from_bytes(uc.mem_read(sp+4,2),'big');resume_pc=int.from_bytes(uc.mem_read(sp,4),'big');resume_sp=sp+4;uc.emu_stop();return
        if pc==0xb18:finished=True;uc.emu_stop();return
        if pc==0x8640:external=pc;uc.emu_stop();return
        if pc in (0x35f0,0x363e):
            value=uc.reg_read(K.UC_M68K_REG_D0) if pc==0x35f0 else uc.reg_read(K.UC_M68K_REG_A0)
            count=(uc.reg_read(K.UC_M68K_REG_D1) if pc==0x35f0 else uc.reg_read(K.UC_M68K_REG_D0))&65535
            actual.append((2,pc,uc.reg_read(K.UC_M68K_REG_A1),value,0,(count+1)&65535,0,int(accept)))
            if accept:uc.reg_write(K.UC_M68K_REG_A0,0x40f446)
        elif pc==0x1886:actual.append((3,pc,0,0,0,0,int.from_bytes(uc.mem_read(sp+4,2),'big'),0))
        elif pc in (0xaf8,0xa8a):actual.append((4,pc,0,int.from_bytes(uc.mem_read(sp+6,4),'big'),0,0,int.from_bytes(uc.mem_read(sp+4,2),'big'),0))
        elif pc==0xb8a:actual.append((5,pc,0,0,0,0,int.from_bytes(uc.mem_read(sp+4,2),'big'),0))
        elif pc==0xb7e:actual.append((6,pc,0,int.from_bytes(uc.mem_read(sp+4,4),'big'),0,0,7,0))
    def written(uc,access,a,size,value,user):
        writes.append((a,size,value))
        if 0x610000<=a<0x630000 or 0x440000<=a<0x450000:actual.append((1,0,a,value,size,1,0,0))
    u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,written)
    fixture=ROOT/'captures/keeper-native-setup-001/before-workram.bin';base=fixture.read_bytes()
    def initial():
        b=bytearray(base);b[STACK-RAM-1024:STACK-RAM+16]=bytes(1040);b[STORAGE-RAM:STORAGE-RAM+256]=bytes(256);b[0xf748:0xf7a2]=bytes(90);w16(b,0x40f546,0);b[0xf446]=0;return b
    def setup(b,entry=0x829a):
        nonlocal resume_pc,resume_sp
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for reg in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D1,K.UC_M68K_REG_D2,K.UC_M68K_REG_D3,K.UC_M68K_REG_D4,K.UC_M68K_REG_D5,K.UC_M68K_REG_D6,K.UC_M68K_REG_D7,K.UC_M68K_REG_A0,K.UC_M68K_REG_A1,K.UC_M68K_REG_A2,K.UC_M68K_REG_A3,K.UC_M68K_REG_A4,K.UC_M68K_REG_A6):u.reg_write(reg,0x1234abcd)
        u.reg_write(K.UC_M68K_REG_A5,0x410000);u.reg_write(K.UC_M68K_REG_A7,STACK);u.reg_write(K.UC_M68K_REG_SR,0x2000);resume_pc=entry;resume_sp=STACK
    def run(name,n,result,queue_accept=True,queue_complete=True,context=None,context_bytes=52,stop=RETURN):
        nonlocal wait,finished,external,accept
        accept=queue_accept;actual.clear();writes.clear();wait=0;finished=False;external=0
        stub=b'\x70\x00\x4e\x75' if accept else b'\x4a\x39\x00\x40\xf4\x47\x4e\x75'
        for pc in (0x35f0,0x363e):u.mem_write(pc,stub);u.ctl_remove_cache(pc,pc+16)
        # The accepted-copy descriptor is an external renderer boundary.
        u.mem_write(0x40f446,bytes([0 if queue_complete else 1,1]));n[0xf446]=0 if queue_complete else 1;n[0xf447]=1
        u.reg_write(K.UC_M68K_REG_A7,resume_sp)
        try:u.emu_start(resume_pc,stop,count=3000000)
        except U.UcError as e:raise AssertionError((name,counts[name],hex(resume_pc),hex(u.reg_read(K.UC_M68K_REG_PC)),str(e))) from e
        wanted=events(result)
        if actual!=wanted:
            mismatch=next((i for i,(a,b) in enumerate(zip(actual,wanted)) if a!=b),min(len(actual),len(wanted)))
            raise AssertionError((name,counts[name],hex(resume_pc),'events',mismatch,actual[max(0,mismatch-2):mismatch+3],wanted[max(0,mismatch-2):mismatch+3],len(actual),len(wanted)))
        assert (wait,int(finished),external)==(result.wait_ticks,result.finished,result.external_entry),(name,counts[name],hex(resume_pc),'control',(wait,finished,hex(external)),(result.wait_ticks,result.finished,hex(result.external_entry)))
        a=bytearray(u.mem_read(RAM,SIZE));b=bytearray(n);b[STACK-RAM-1024:STACK-RAM+16]=a[STACK-RAM-1024:STACK-RAM+16]
        if a!=b:
            ds=[(hex(i+RAM),b[i],a[i]) for i in range(SIZE) if a[i]!=b[i]];raise AssertionError((name,counts[name],hex(resume_pc),'RAM',ds[:25]))
        if context is not None:
            a6=u.reg_read(K.UC_M68K_REG_A6);length=STACK-a6
            assert length in (52,128),(hex(a6),hex(resume_pc))
            assert bytes(context)[128-context_bytes:]==bytes(u.mem_read(a6+length-context_bytes,context_bytes)),(name,counts[name],hex(resume_pc),'context',bytes(context)[128-context_bytes:].hex(),bytes(u.mem_read(a6+length-context_bytes,context_bytes)).hex())
        counts[name]+=1;write_counts[name]+=len(writes);event_counts[name]+=len(actual)
    sources=[ROOT/'logic/recovered_announcement.c',ROOT/'logic/recovered_presentation.c']
    source_hashes=source_snapshot(ROOT,sources,Path(__file__))
    with tempfile.TemporaryDirectory(prefix='powergoal-announcement-') as tmp:
        so=Path(tmp)/'core.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True);lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8)
        lib.powergoal_announcement_begin.argtypes=[C.POINTER(State),C.c_uint32];lib.powergoal_announcement_resume.argtypes=[ptr,C.POINTER(State),ptr,C.c_int,C.c_int];lib.powergoal_announcement_resume.restype=Result
        lib.powergoal_announcement_draw_record.argtypes=[ptr,ptr,C.c_uint32,C.c_uint32,C.c_uint16];lib.powergoal_announcement_draw_record.restype=Result
        lib.powergoal_announcement_effect_begin.argtypes=[C.POINTER(Effect),C.c_uint32,C.c_uint32];lib.powergoal_announcement_effect_resume.argtypes=[ptr,C.POINTER(Effect),C.c_int];lib.powergoal_announcement_effect_resume.restype=Result
        lib.powergoal_announcement_effect_signal.argtypes=[C.POINTER(Effect)]
        lib.powergoal_palette_expand_word.argtypes=[ptr,C.c_uint16];lib.powergoal_palette_expand_word.restype=C.c_uint32
        # 363e queues34a8, which reads packed16-bit palette words and emits
        # one32-bit00RRGGBB colour per word. It is not a raw32-bit memcpy.
        patterns=(0,1,0xffff,0xfff0,0xfff1,0x8880,0x888e,0xf008,0x0f04,0x00f2,0x000e,0x8420,0x1234,0xa55a,0x5aa5)
        transfer_cases=[(STORAGE,[word]) for word in patterns]
        for count in (2,3,7,16,32,64):transfer_cases.append((STORAGE,[rng.getrandbits(16) for _ in range(count)]))
        for source in (0x3bc0,0x3c40,0x467b2):
            for count in (1,2,16,32):transfer_cases.append((source,list(struct.unpack_from('>'+str(count)+'H',rom,source))))
        for source,words in transfer_cases:
            b=initial()
            if source>=RAM:
                for i,word in enumerate(words):w16(b,source+i*2,word)
            n=(C.c_uint8*SIZE).from_buffer_copy(b);result=Result();result.count=len(words)
            for i,word in enumerate(words):
                e=result.events[i];e.kind=1;e.address=0x441200+i*4;e.value=lib.powergoal_palette_expand_word(program,word);e.size=4;e.count=1
            setup(b,0x34a8);u.reg_write(K.UC_M68K_REG_A3,source);u.reg_write(K.UC_M68K_REG_A4,0x441200);u.reg_write(K.UC_M68K_REG_D3,len(words)-1);u.reg_write(K.UC_M68K_REG_D0,rng.getrandbits(32));u.reg_write(K.UC_M68K_REG_D1,rng.getrandbits(32))
            run('palette_queue34a8',n,result)
            assert u.reg_read(K.UC_M68K_REG_A3)==source+len(words)*2
            assert u.reg_read(K.UC_M68K_REG_A4)==0x441200+len(words)*4
            assert u.reg_read(K.UC_M68K_REG_D3)&65535==65535
        print('Packed palette transfer passed',sum(counts.values()),flush=True)
        # All original glyph records, four orientations, and GOAL's compressed image.
        records=sorted(set(struct.unpack_from('>40I',rom,0x5c7e)))+[0x4923e,0x48948]
        for record in records:
            for orientation in range(4):
                b=initial();n=(C.c_uint8*SIZE).from_buffer_copy(b);style=(orientation<<14)|rng.randrange(0x4000);result=lib.powergoal_announcement_draw_record(n,program,0x611800,record,style);setup(b,0x3664);u.reg_write(K.UC_M68K_REG_A0,0x611800);u.reg_write(K.UC_M68K_REG_A1,record);u.reg_write(K.UC_M68K_REG_D0,style);run('compressed_tilemap',n,result)
        print('Tilemap decoder passed',sum(counts.values()),flush=True)
        # Continuous original coroutine intervals; wait lengths are compared,
        # not replaced with synthetic one-frame timers.
        # e810 supplies decimal +/-11 (hex +/-0b), not hexadecimal11.
        # Its two-row CORNER/KICK record follows the existing ordinary path.
        for ident in (9,-9,11,-11,34,-34,19,28,31,32,33,35):
            for flip in (0,255):
                for score in ((0,1),(9,10),(10,9),(99,12)) if abs(ident)==34 else ((0,1),):
                    b=initial();w16(b,0x410162,ident);w16(b,0x40810a,flip);w16(b,0x40810c,0x100 if flip else 0);w16(b,0x4139ca,score[0]);w16(b,0x413a4a,score[1]);n=(C.c_uint8*SIZE).from_buffer_copy(b);s=State();lib.powergoal_announcement_begin(C.byref(s),STORAGE);setup(b);ticks=0
                    for interval in range(200):
                        result=lib.powergoal_announcement_resume(n,C.byref(s),program,1,1);run('announcement_'+str(abs(ident)),n,result,context=s.context);ticks+=result.wait_ticks
                        if result.finished:break
                    else:raise AssertionError(('unfinished',ident,flip,score,hex(s.entry)))
                    assert r16(n,0x410162)==0
                    flow_summaries.append({'id':ident,'flip':flip,'score':score,'yield_intervals':interval+1,'wait_ticks':ticks})
        print('Text and score coroutines passed',sum(counts.values()),flush=True)
        # Initial acceptance failure retries without advancing scroll or text.
        for ident in (9,-9,34,-34):
            b=initial();w16(b,0x410162,ident);n=(C.c_uint8*SIZE).from_buffer_copy(b);s=State();lib.powergoal_announcement_begin(C.byref(s),STORAGE);setup(b)
            for accepted in (False,False,True):
                result=lib.powergoal_announcement_resume(n,C.byref(s),program,int(accepted),1);run('initial_enqueue_retry',n,result,accepted,context=s.context)
        # A regular middle scroll enqueue failure reaches the original diagnostic.
        for ident in (9,34):
            b=initial();w16(b,0x410162,ident);n=(C.c_uint8*SIZE).from_buffer_copy(b);s=State();lib.powergoal_announcement_begin(C.byref(s),STORAGE);setup(b)
            result=lib.powergoal_announcement_resume(n,C.byref(s),program,1,1);run('scroll_failure',n,result,context=s.context)
            result=lib.powergoal_announcement_resume(n,C.byref(s),program,0,1);run('scroll_failure',n,result,False,context=s.context)
        # Original task7 scaling effect and its registered callback.
        for flip in (0,255):
            b=initial();w16(b,0x40810a,flip);w16(b,0x40810c,0x100);n=(C.c_uint8*SIZE).from_buffer_copy(b);s=Effect();lib.powergoal_announcement_effect_begin(C.byref(s),0x8878,STORAGE);setup(b,0x8878)
            for interval in range(70):
                if interval==3:lib.powergoal_announcement_effect_signal(C.byref(s));resume_pc=0x88da
                result=lib.powergoal_announcement_effect_resume(n,C.byref(s),1);run('goal_scaling_effect',n,result)
                if result.finished:break
            else:raise AssertionError('effect did not finish')
        b=initial();n=(C.c_uint8*SIZE).from_buffer_copy(b);s=Effect();lib.powergoal_announcement_effect_begin(C.byref(s),0x8858,STACK-256);setup(b,0x8858)
        for interval in range(4):
            if interval==3:w16(n,0x410164,0);u.mem_write(0x410164,bytes(2))
            result=lib.powergoal_announcement_effect_resume(n,C.byref(s),1);run('goal_storage_effect',n,result)
        assert result.finished
        # Empty IDs leave the existing sound word intact while ending task25.
        b=initial();w16(b,0x410162,0);w16(b,0x410164,0xa55a);n=(C.c_uint8*SIZE).from_buffer_copy(b);s=State();lib.powergoal_announcement_begin(C.byref(s),STORAGE);setup(b)
        result=lib.powergoal_announcement_resume(n,C.byref(s),program,1,1);run('empty_announcement',n,result,context=s.context)
        # The final clear request is intentionally unchecked in the ROM.
        for ident in (9,34):
            b=initial();w16(b,0x410162,ident);n=(C.c_uint8*SIZE).from_buffer_copy(b);s=State();lib.powergoal_announcement_begin(C.byref(s),STORAGE);setup(b)
            for interval in range(100):
                accepted=not(s.entry==0x846a and s.counter==0)
                result=lib.powergoal_announcement_resume(n,C.byref(s),program,int(accepted),1);run('final_clear_failure',n,result,accepted,context=s.context)
                if result.finished:break
            assert result.finished and not accepted
        print('Queue gates and effect passed',sum(counts.values()),flush=True)
        # GOAL30: palette worker and task7 stack publication are explicit
        # scheduler boundaries, injected identically into original/native RAM.
        for ident in (30,-30):
            for flip in (0,255):
                b=initial();w16(b,0x410162,ident);w16(b,0x40810a,flip);w16(b,0x40810c,0x100 if flip else 0);n=(C.c_uint8*SIZE).from_buffer_copy(b);s=State();lib.powergoal_announcement_begin(C.byref(s),STORAGE);setup(b);ticks=0
                for interval in range(100):
                    if s.entry==0x8714 and interval>5:
                        w16(n,0x40f546,0);u.mem_write(0x40f546,bytes(2))
                    if s.entry==0x8760:
                        w16(n,0x410164,STORAGE-0x410000);u.mem_write(0x410164,((STORAGE-0x410000)&65535).to_bytes(2,'big'))
                    accepted=not(s.entry in (0x3860,0x37f8) and interval%2==0);complete=not(s.entry==0x3818 and interval%2==0)
                    result=lib.powergoal_announcement_resume(n,C.byref(s),program,int(accepted),int(complete));run('goal_announcement',n,result,accepted,complete,context=s.context,context_bytes=128 if s.entry in (0x8810,0x8488) else 52);ticks+=result.wait_ticks
                    if result.finished:break
                else:raise AssertionError(('goal incomplete',ident,flip,hex(s.entry)))
                flow_summaries.append({'id':ident,'flip':flip,'yield_intervals':interval+1,'wait_ticks_with_forced_queue_palette_waits':ticks})
        print('GOAL coroutine passed',sum(counts.values()),flush=True)
        mame={}
        for name in ('announcement-goal-draw-002','announcement-kickoff-font-001'):
            folder=ROOT/'captures'/name
            if not (folder/'run.json').exists():continue
            receipt=json.loads((folder/'run.json').read_text());assert receipt['complete'];registers=receipt['before_registers'];before=(folder/'before-workram.bin').read_bytes();after=(folder/'after-workram.bin').read_bytes()
            n=(C.c_uint8*SIZE).from_buffer_copy(before);result=lib.powergoal_announcement_draw_record(n,program,registers['A0'],registers['A1'],registers['D0']&65535)
            expected=bytearray(n);sp=registers['SP']-RAM;expected[sp-32:sp+4]=after[sp-32:sp+4];assert expected==after,(name,'MAME RAM')
            video=bytearray((folder/'before-video.bin').read_bytes())
            for e in result.events[:result.count]:
                assert e.kind==1
                for i in range(e.count):
                    off=e.address+i*e.size-0x610000;video[off:off+e.size]=int(e.value).to_bytes(e.size,'big')
            assert video==(folder/'after-video.bin').read_bytes(),(name,'MAME video')
            mame[name]={'passed':True,'source_address':hex(registers['A1']),'destination_address':hex(registers['A0']),'style_word':hex(registers['D0']&65535),'native_long_writes':result.count,'comparison':'Entire128KiB captured tilemap/line RAM and128KiB Work RAM except32-byte original register-save stack plus4-byte return slot. Snapshot comparison; ordered writes are covered separately by original-instruction checks.','instruction_mutations':False,'ordinary_input_events':12}
    verify_source_snapshot(ROOT,source_hashes)
    report={'passed':True,'program_sha256':SHA,'emulator':f'Unicorn {U.__version__}','cpu_model':'MC68020','random_seed':'0x95829a','original_instruction_cases':dict(counts),'total_cases_passed':sum(counts.values()),'memory_write_events':dict(write_counts),'ordered_event_comparisons':dict(event_counts),'flows':flow_summaries,'mame_captures':mame,'comparison':'Entire128KiB Work RAM except bounded1024-byte synthetic task stack plus16-byte return region; original52/128-byte private context checked separately; every ordered direct video write, queue request, sound/task call, wait length and termination/diagnostic boundary.','boundaries':['974 yield and b18 task termination','35f0/363e video enqueue result and363e descriptor completion supplied identically','1886/af8/a8a/b8a/b7e ordered event arguments','task3 palette completion and8858 storage publication supplied identically in GOAL controller cases; separate workers checked elsewhere'],'sources_sha256':source_hashes,'sources_unchanged_during_run':True,
        'corner_announcement':{'caller_entry':'0xe810','caller_ids_decimal':[11,-11],'record':'0x8a18','lines':['CORNER','KICK'],'sound_command':'0x000a','original_instruction_cases':counts['announcement_11'],
            'scope':'Both signs and both screen flips follow the complete existing ordinary announcement coroutine through real waits and b18 termination. The e810 actor caller is validated separately by the restart module.'}}
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'passed':True,'cases':sum(counts.values()),'report':str(args.output)}))
if __name__=='__main__':main()
