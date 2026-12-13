#!/usr/bin/env python3
"""Unmodified MC68020 oracle and original contiguous camera-task evidence."""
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
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class Follow(C.Structure): _fields_=[('actor',C.c_uint32),('context',C.c_uint32)]
class Projection(C.Structure): _fields_=[(k,C.c_uint16) for k in ('y','angle','focal','height','refresh')]
class Settle(C.Structure): _fields_=[('remaining',C.c_uint16),('finished',C.c_uint16)]
class Event(C.Structure): _fields_=[('entry',C.c_uint32),('kind',C.c_uint16),('value',C.c_uint16)]
class Result(C.Structure): _fields_=[(k,C.c_uint16) for k in ('wait_ticks','finished','event_count','reserved')]+[('events',Event*8)]
def r16(b,a):return int.from_bytes(b[a-RAM:a-RAM+2],'big')
def r32(b,a):return int.from_bytes(b[a-RAM:a-RAM+4],'big')
def w16(b,a,v):b[a-RAM:a-RAM+2]=(v&65535).to_bytes(2,'big')
def w32(b,a,v):b[a-RAM:a-RAM+4]=(v&0xffffffff).to_bytes(4,'big')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def events(result):return [(e.entry,e.kind,e.value) for e in result.events[:result.event_count]]

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/camera-goal-002')
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/camera/validation.json')
    ap.add_argument('--quick',action='store_true',help='Development only: small sample, no final receipt')
    ap.add_argument('--skip-capture',action='store_true',help='Development only: no final natural receipt')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    basepath=args.capture/'follow_before0000-workram.bin'
    base=basepath.read_bytes();program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    counts=Counter();branches=Counter();writecounts=Counter();natural=[]
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE);u.mem_map(0x620000,0x10000)
    observed=[];stop=0;group='';writes=[]
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def code(uc,pc,size,user):
        if pc in (0x6b3e,0x6988,0x6996,0x6a02,0x6936,0x6b00,0x6bf6,0x6e02,0x6d86,0x6dd0,
                  0x44a8,0x44a4,0x44d2,0x44d8,0x47a2,0x47d0,0x4942,0x4946,0x48aa,0x8dce,0x6e8c):branches[hex(pc)]+=1
        if pc==stop or pc in (0x974,0xb18):uc.emu_stop();return
        if pc in (0x4d72,0x1886,0x1a4e):
            sp=reg('A7');ret=int.from_bytes(uc.mem_read(sp,4),'big')
            value=reg('D0')&65535 if pc==0x4d72 else int.from_bytes(uc.mem_read(sp+4,2),'big')
            observed.append((pc,1 if pc==0x4d72 else 3 if pc==0x1886 else 4,value))
            uc.reg_write(K.UC_M68K_REG_A7,sp+4);uc.reg_write(K.UC_M68K_REG_PC,ret)
    def write(uc,access,address,size,value,user):writes.append((address,size))
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,write)
    def run(entry,b,registers=None,video=None,end=RETURN):
        nonlocal stop
        stop=end;observed.clear();writes.clear();u.mem_write(RAM,bytes(b));u.mem_write(0x620000,bytes(video) if video is not None else bytes(0x10000))
        for name in ['D'+str(i) for i in range(8)]+['A'+str(i) for i in range(7)]:u.reg_write(getattr(K,'UC_M68K_REG_'+name),0)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A5,0x410000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        if entry not in (0x6dfc,0x445e,0x6e78):u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        if registers:
            for name,value in registers.items():
                if name=='PC':continue
                u.reg_write(getattr(K,'UC_M68K_REG_'+('A7' if name=='SP' else name)),value)
        try:u.emu_start(entry,end,count=2000000)
        except U.UcError as error:raise AssertionError((group,counts[group],hex(entry),hex(reg('PC')),str(error))) from error
        assert reg('PC') in (end,0x974,0xb18),(group,'unexpected PC',hex(reg('PC')))
        return bytearray(u.mem_read(RAM,SIZE)),bytearray(u.mem_read(0x620000,0x10000))
    def check_ram(actual,wanted,sp=STACK,extra=4,ranges=None):
        actual=bytearray(actual);wanted=bytearray(wanted)
        wanted[sp-RAM-128:sp-RAM+extra]=actual[sp-RAM-128:sp-RAM+extra]
        if ranges is not None:
            keep=bytearray(actual)
            for lo,hi in ranges:keep[lo-RAM:hi-RAM]=wanted[lo-RAM:hi-RAM]
            wanted=keep
        if actual!=wanted:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((group,counts[group],'RAM',diff[:24]))
    sources=[ROOT/'logic/recovered_camera.c'];hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/capture_camera.py',ROOT/'scripts/capture_ai.py',ROOT/'scripts/validate_gameplay.py',ROOT/'scripts/validation_provenance.py'])
    with tempfile.TemporaryDirectory(prefix='powergoal-camera-') as temp:
        so=Path(temp)/'camera.so';bridge=Path(temp)/'probe.c'
        bridge.write_text('#include \"'+str(sources[0])+'\"\nuint16_t acceleration_probe(uint8_t*r,uint32_t a,uint32_t b,uint16_t d){return follow_acceleration(r,at(r,a),at(r,b),d); }\nuint16_t trig_probe(const uint8_t*p,uint16_t a,uint16_t c){return c?cosine(p,a):sine(p,a); }\n')
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',str(bridge),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8)
        lib.powergoal_camera_follow_tick.argtypes=[ptr,C.POINTER(Follow),ptr];lib.powergoal_camera_follow_tick.restype=Result
        lib.powergoal_camera_projection_tick.argtypes=[ptr,C.POINTER(Projection),ptr,ptr];lib.powergoal_camera_projection_tick.restype=Result
        lib.powergoal_camera_background_sound.argtypes=[ptr,ptr];lib.powergoal_camera_background_sound.restype=Result
        lib.powergoal_camera_settle_tick.argtypes=[ptr,C.POINTER(Settle)];lib.powergoal_camera_settle_tick.restype=Result
        lib.powergoal_camera_settle_begin.argtypes=[C.POINTER(Settle)];lib.powergoal_camera_settle_begin.restype=None
        lib.powergoal_camera_import.argtypes=[ptr,C.POINTER(Follow),C.POINTER(Projection)];lib.powergoal_camera_import.restype=C.c_int
        lib.acceleration_probe.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint16];lib.acceleration_probe.restype=C.c_uint16
        lib.trig_probe.argtypes=[ptr,C.c_uint16,C.c_uint16];lib.trig_probe.restype=C.c_uint16
        def follow_case(b,actor=0x413b48,context=0x408b36,registers=None,expected=None):
            n=(C.c_uint8*SIZE).from_buffer_copy(b);state=Follow(actor,context)
            result=lib.powergoal_camera_follow_tick(n,C.byref(state),program)
            rr={'A2':actor,'A6':context};rr.update(registers or {})
            actual,_=run(0x6dfc,b,rr,end=0x8dec);sp=rr.get('SP',STACK)
            check_ram(actual,n,sp,2);assert reg('A2')==state.actor
            wanted=events(result);assert observed+[(0x8dec,2,0)]==wanted,(group,'events',observed,wanted)
            assert result.wait_ticks==1 and not result.finished
            if expected is not None:check_ram(expected,n,sp,2,[(context,context+60),(0x40813c,0x40813e),(0x408144,0x408146),(0x40fc20,0x40fc64),(0x41012a,0x410140)])
            counts[group]+=1;writecounts[group]+=len(writes)
            return result,state,bytes(n)
        def projection_case(b,state,registers=None,video=None,expected=None,expected_video=None):
            n=(C.c_uint8*SIZE).from_buffer_copy(b);v=(C.c_uint8*0x10000).from_buffer_copy(video or bytes(0x10000))
            old=Projection.from_buffer_copy(state);rr={'D2':old.y,'D3':old.angle,'D4':old.focal,'D5':old.height};rr.update(registers or {})
            sp=rr.get('SP',STACK);initial=bytearray(b);w16(initial,sp,1);w16(initial,sp+2,old.refresh)
            result=lib.powergoal_camera_projection_tick(n,C.byref(state),program,v)
            actual,vid=run(0x445e,initial,rr,video=video,end=0x974)
            check_ram(actual,n,sp,4)
            if vid!=bytes(v):
                diffs=[(hex(i+0x620000),v[i],vid[i]) for i in range(0x10000) if v[i]!=vid[i]]
                raise AssertionError((group,counts[group],'video',diffs[:24]))
            real=[reg(k)&65535 for k in ('D2','D3','D4','D5')]+[r16(actual,sp+2)]
            assert real==[getattr(state,k) for k,_ in Projection._fields_],(group,'state',real,[getattr(state,k) for k,_ in Projection._fields_])
            assert result.wait_ticks==1 and not result.finished
            if expected is not None:check_ram(expected,n,sp,4,[(0x40f820,0x40fc4a),(0x41033e,0x41033f)])
            if expected_video is not None and bytes(v)!=expected_video:
                bank=r16(b,0x40810c);bank=bank if bank<32768 else bank-65536
                indices=[i for start in (0x4400,0x8400,0xa400) for i in range(start+bank,start+bank+450)]
                diffs=[(hex(i+0x620000),v[i],expected_video[i]) for i in indices if v[i]!=expected_video[i]]
                assert not diffs,(group,counts[group],'natural camera video',len(diffs),diffs[:24])
            counts[group]+=1;writecounts[group]+=len(writes)
            return bytes(n)
        def sound_case(b):
            n=(C.c_uint8*SIZE).from_buffer_copy(b);result=lib.powergoal_camera_background_sound(n,program)
            actual,_=run(0x8d6a,b);check_ram(actual,n);assert observed==events(result),(group,'sound',observed,events(result))
            counts[group]+=1;writecounts[group]+=len(writes)
        rng=random.Random(0x6a40)
        group='follow_natural_input_oracle'
        for i in range(6 if args.quick else 96):
            folder=args.capture;index=i*3
            b=(folder/f'follow_before{index:04d}-workram.bin').read_bytes()
            from validate_gameplay import parse_registers
            rr=parse_registers(folder/'debug.log',f'FOLLOW_BEFORE{index:04d}')
            follow_case(b,rr['A2'],rr['A6'],rr,(folder/f'follow_after{index:04d}-workram.bin').read_bytes())
        group='projection_natural_input_oracle'
        for i in range(6 if args.quick else 96):
            folder=args.capture;index=i*3
            b=(folder/f'projection_before{index:04d}-workram.bin').read_bytes();rr=parse_registers(folder/'debug.log',f'PROJECTION_BEFORE{index:04d}')
            state=Projection(*(rr[k]&65535 for k in ('D2','D3','D4','D5')),r16(b,rr['SP']+2))
            projection_case(b,state,rr,(folder/f'projection_before{index:04d}-video.bin').read_bytes(),
                (folder/f'projection_after{index:04d}-workram.bin').read_bytes(),(folder/f'projection_after{index:04d}-video.bin').read_bytes())
        group='follow_commands_and_motion'
        for i in range(60 if args.quick else 2400):
            b=bytearray(base);ctx=0x408b36;actor=0x4130c8
            flags=(0,128,64,32,224,192,96,31,1,255)[i%10];b[0x1013e]=flags;b[0x1083c]=255 if i%31==0 else 0
            b[0x1013f]=255 if i%23==0 else 0;w32(b,0x41012a,(0,actor,0x413b48)[i%3]);w16(b,0x410132,(1,2,7,30,90)[i%5])
            w16(b,0x410138,(0,40,104,120,192,193,65535)[i%7]);w16(b,0x41013a,(0,15,16,48,88,256,257)[i%7])
            w16(b,0x410134,rng.randrange(-128,129));w16(b,0x410136,rng.randrange(-128,129))
            w16(b,actor+6,rng.randrange(-7000,7001));w16(b,actor+8,rng.randrange(0,8193));w16(b,actor+4,rng.randrange(0,90));w16(b,actor+0x5c,rng.randrange(256))
            w16(b,ctx+6,rng.randrange(-7000,7001));w16(b,ctx+8,rng.randrange(0,8193))
            follow_case(b,actor,ctx)
        group='projection_full_and_scroll'
        for i in range(40 if args.quick else 1600):
            b=bytearray(base);angle=i%193;height=(16,17,48,88,128,255,256)[(i//193)%7]
            w16(b,0x40810c,(i&1)*2);w16(b,0x40810a,0xffff if i&2 else 0);w16(b,0x40fc46,432 if i&4 else 496)
            w16(b,0x40fc2a,angle);w16(b,0x40fc2c,height);w16(b,0x40813c,rng.randrange(-16,481));w16(b,0x40fc40,rng.randrange(-16,400))
            w16(b,0x40fc32,0);w16(b,0x40fc34,0);w16(b,0x40fc36,0);w16(b,0x40fc38,224);w16(b,0x40fc3a,224);w16(b,0x40fc3c,224)
            state=Projection(0xffff,0xffff,0xffff,0xffff,0);projection_case(b,state)
        group='projection_refresh_transitions'
        for angle in (0,40,104,120,192):
            for height in (16,48,88,256):
                for camera_y in (-16,0,200,480):
                    b=bytearray(base);w16(b,0x40fc2a,angle);w16(b,0x40fc2c,height);w16(b,0x40813c,camera_y)
                    for off in (0xfc32,0xfc34,0xfc36):w16(b,RAM+off,0)
                    for off in (0xfc38,0xfc3a,0xfc3c):w16(b,RAM+off,224)
                    state=Projection(0xffff,0xffff,0xffff,0xffff,0)
                    for phase in range(7):
                        if phase==3:w16(b,0x40813c,(camera_y+1)&65535)
                        b=bytearray(projection_case(b,state))
        group='background_sound_prefix'
        for i in range(50 if args.quick else 3200):
            b=bytearray(base);b[0xf7b5]=16 if i%13 else 0;b[0x1033b]=1 if i%5 else 0;b[0x1033c]=(0,0x93,0x94,0x95,0x96,0x97)[i%6]
            w16(b,0x40fc4a,(0,0xffff)[i%2]);w16(b,0x40fc54,rng.randrange(-512,513));w16(b,0x40fc56,rng.randrange(-512,769));sound_case(b)
        group='settling_task36'
        for i in range(40 if args.quick else 640):
            b=bytearray(base);remaining=(0,1,2,29,30,31,32767,32768)[i%8]
            w16(b,0x40fc2a,(104,103)[(i//8)%2]);w16(b,0x40fc2c,(88,89)[(i//16)%2])
            n=(C.c_uint8*SIZE).from_buffer_copy(b);state=Settle(remaining,0);result=lib.powergoal_camera_settle_tick(n,C.byref(state))
            actual,_=run(0x6e78,b,{'D0':remaining});check_ram(actual,n)
            assert state.remaining==reg('D0')&65535 and result.finished==(reg('PC')==0xb18),(group,remaining,events(result),hex(reg('PC')))
            counts[group]+=1;writecounts[group]+=len(writes)
        group='follow_acceleration_widths'
        speeds=(0,1,2,3,254,255,256,257,511,512,513,32766,32767,32768,65534,65535)
        distances=(0,1,2,3,5,16,32766,32767,32768,65534,65535)
        for speed in speeds:
            for distance in distances:
                for flag in (0,1,127,128,255):
                    for limit in ((512,) if args.quick else (0,2,512,32767)):
                        b=bytearray(base);a0=0x416014;a1=0x41603a;w16(b,a0,speed);b[a1-RAM]=flag;w16(b,0x41013c,limit)
                        n=(C.c_uint8*SIZE).from_buffer_copy(b);value=lib.acceleration_probe(n,a0,a1,distance)
                        actual,_=run(0x6e10,b,{'A0':a0,'A1':a1,'D0':distance});check_ram(actual,n)
                        assert value==reg('D0')&65535,(group,speed,distance,flag,limit,value,reg('D0')&65535)
                        counts[group]+=1;writecounts[group]+=len(writes)
        group='original_trigonometric_table'
        for angle in range(256):
            for kind,entry in enumerate((0x57f0,0x57fc)):
                value=lib.trig_probe(program,angle,kind);actual,_=run(entry,base,{'D0':angle})
                check_ram(actual,base);assert value==reg('D0')&65535,(group,angle,kind)
                counts[group]+=1;writecounts[group]+=len(writes)
        # Read-only native adapter: import the actual saved scheduler registers.
        imported_follow=Follow();imported_projection=Projection();copy=(C.c_uint8*SIZE).from_buffer_copy(base)
        assert lib.powergoal_camera_import(copy,C.byref(imported_follow),C.byref(imported_projection))==1
        assert imported_follow.actor==0x413b48 and imported_follow.context==0x408b36 and bytes(copy)==base
        imported_regs=parse_registers(args.capture/'debug.log','PROJECTION_BEFORE0000')
        imported_ram=(args.capture/'projection_before0000-workram.bin').read_bytes()
        assert [getattr(imported_projection,k) for k,_ in Projection._fields_]==[imported_regs[k]&65535 for k in ('D2','D3','D4','D5')]+[r16(imported_ram,imported_regs['SP']+2)]
        adapter_checks=1
        if not args.quick and not args.skip_capture:
            capture=args.capture.resolve();report=json.loads((capture/'run.json').read_text());assert report['complete']
            for name,digest in report['sha256'].items():assert sha(capture/name)==digest,(name,'capture leaf changed')
            assert report['program_sha256']==SHA
            carry_follow=None;carry_projection=None;settling=[]
            def task_record(ram,task):
                for slot in range(0x408776,0x40e776,0x200):
                    if r16(ram,slot)&0x8000 and r16(ram,slot+6)==task:
                        saved=r32(ram,slot+2);return {'slot':slot,'entry':r32(ram,saved+60),'d0':r32(ram,saved)}
                return None
            for row in report['intervals']:
                i=row['update']-1;group='independent_mame_follow';b=(capture/f'follow_before{i:04d}-workram.bin').read_bytes();rr=row['follow_before_registers']
                if carry_follow is not None:
                    a,c,data=carry_follow;assert (rr['A2'],rr['A6'])==(a,c)
                    assert b[c-RAM:c-RAM+60]==data[c-RAM:c-RAM+60],('follow live context',i)
                result,follow,follow_ram=follow_case(b,rr['A2'],rr['A6'],rr,(capture/f'follow_after{i:04d}-workram.bin').read_bytes())
                carry_follow=(follow.actor,follow.context,follow_ram)
                group='independent_mame_background_sound';sound_before=(capture/f'follow_after{i:04d}-workram.bin').read_bytes();sound_case(sound_before)
                snd=(C.c_uint8*SIZE).from_buffer_copy(sound_before);lib.powergoal_camera_background_sound(snd,program)
                snd_expected=(capture/f'projection_before{i:04d}-workram.bin').read_bytes();assert bytes(snd)[0x1033b:0x1033d]==snd_expected[0x1033b:0x1033d]
                settle_before=task_record(b,0x36)
                group='independent_mame_projection';b=(capture/f'projection_before{i:04d}-workram.bin').read_bytes();rr=row['projection_before_registers']
                state=Projection(*(rr[k]&65535 for k in ('D2','D3','D4','D5')),r16(b,rr['SP']+2))
                if carry_projection is not None:assert tuple(getattr(state,k) for k,_ in Projection._fields_)==carry_projection,('projection live state',i)
                projection_ram=projection_case(b,state,rr,(capture/f'projection_before{i:04d}-video.bin').read_bytes(),
                    (capture/f'projection_after{i:04d}-workram.bin').read_bytes(),(capture/f'projection_after{i:04d}-video.bin').read_bytes())
                carry_projection=tuple(getattr(state,k) for k,_ in Projection._fields_)
                if settle_before is not None and i+1<len(report['intervals']):
                    assert settle_before['entry'] in (0x6e76,0x6e9c),settle_before
                    group='independent_mame_settling';remaining=30 if settle_before['entry']==0x6e76 else settle_before['d0']&65535
                    b=(capture/f'projection_after{i:04d}-workram.bin').read_bytes();n=(C.c_uint8*SIZE).from_buffer_copy(b);state36=Settle(remaining,0)
                    if settle_before['entry']==0x6e76:lib.powergoal_camera_settle_begin(C.byref(state36))
                    result36=lib.powergoal_camera_settle_tick(n,C.byref(state36));actual,_=run(0x6e76 if settle_before['entry']==0x6e76 else 0x6e78,b,{'D0':remaining})
                    check_ram(actual,n);assert reg('D0')&65535==state36.remaining
                    nxt=task_record((capture/f'follow_before{i+1:04d}-workram.bin').read_bytes(),0x36)
                    if result36.finished:assert nxt is None,('settling finish',i,nxt)
                    else:assert nxt is not None and nxt['entry']==0x6e9c and nxt['d0']&65535==state36.remaining,('settling next',i,nxt,state36.remaining)
                    settling.append({'frame':row['frame'],'before':remaining,'after':state36.remaining,'finished':bool(result36.finished)})
                    counts[group]+=1;writecounts[group]+=len(writes)
            natural.append({'capture':str(capture.relative_to(ROOT)),'frames':len(report['intervals']),'task_intervals':len(report['intervals'])*2,
                'first_frame':report['intervals'][0]['frame'],'last_frame':report['intervals'][-1]['frame'],'leaf_hashes_checked':len(report['sha256']),
                'run_sha256':sha(capture/'run.json'),'settling_frames':settling,'follow_context_chained':True,'projection_live_state_chained':True,'comparison':'Full128KiB C/original-instruction comparison outside transient stack. Natural comparison uses154 camera-owned follow bytes and1067 projection bytes, excluding asynchronous original IRQ/input/audio writes; complete128KiB dumps retained, all64KiB video compared against original CPU;1350 owned video bytes compared naturally, excluding unrelated interrupt-driven video writes.'})
        assert bytes(u.mem_read(0,0x100000))==rom
    verify_source_snapshot(ROOT,hashes)
    total=sum(v for k,v in counts.items() if not k.startswith('independent_mame'))
    receipt={'passed':True,'rom_sha256':SHA,'total_cases_passed':total,'counts':dict(counts),'write_counts':dict(writecounts),
        'source_sha256':hashes,'branches':dict(branches),'independent_mame':natural,
        'oracle':'Unmodified original MC68020 instructions. External4d72 tile population and1886/1a4e audio producers intercepted at real entries; original call/return stack preserved.',
        'external_scope':['Background8dec after its separately translated sound prefix8d6a','Tile population4d72; task8 emits its original input word'],
        'adapter_checks':adapter_checks,'frame_import':'Original saved974 frames, no game RAM mutation or future capture initialization'}
    if not args.quick and not args.skip_capture:args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps({'passed':True,'counts':dict(counts),'total_cases_passed':total,'natural':[{'frames':x['frames'],'task_intervals':x['task_intervals'],'settling_intervals':len(x['settling_frames']),'leaf_hashes_checked':x['leaf_hashes_checked']} for x in natural]},indent=2))

if __name__=='__main__':main()
