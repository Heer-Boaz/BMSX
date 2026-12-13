#!/usr/bin/env python3
"""Compare four original standing aerial actions and their live launch helpers.

Every game/action instruction executes unchanged. Only sound/render bodies
are replaced by recording RTS boundaries; yields stop at original974. Full
Work RAM is compared outside bounded original call-stack scratch.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib
import json
from pathlib import Path
import random
import re
import struct
import subprocess
import tempfile
from validate_player import Events as PlayerEvents
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x4124c8;BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
ENTRIES=(0x3225e,0x32266,0x3226e,0x32276)
class State(C.Structure):_fields_=[('entry',C.c_uint32),('phase',C.c_uint16),('reserved',C.c_uint16)]
class Events(C.Structure):
    _fields_=[('player',PlayerEvents),('continuation',C.c_uint32),('fault_entry',C.c_uint32)]+[(k,C.c_uint8) for k in ('yielded','finished','claimed','shadow')]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/aerial/validation.json')
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/aerial-standing-001')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));atan=(C.c_uint8*513).from_buffer_copy(rom[0x2bcc2:0x2bec3])
    base=(ROOT/'captures/ai-lob-action-001/before0000-workram.bin').read_bytes()
    rng=random.Random(0x953225e);counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter();chains=[];overflow_fixtures=0
    writes=[];bad=[];events=[];stops=set()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    for pc in (0x1886,0x179d0,0x177fa):u.mem_write(pc,bytes.fromhex('4e75'))
    allowed=[(ACTOR,ACTOR+256),(BALL,BALL+256),(STACK-256,STACK+8),(0x410836,0x410838),
             (0x41009c,0x41011c),(0x411b84,0x411b92),(0x412dc9,0x412dca),(0x4138c9,0x4138ca),
             (0x412eb8,0x412eba),(0x4139b8,0x4139ba)]
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def code(uc,pc,size,user):
        if pc in stops:uc.emu_stop();return
        if pc in (0x322c4,0x32320,0x32362,0x32396,0x323ce,0x323f4,0x32f6c,0x32f72,0x32f82,0x32fbc,0x32fc2,0x32fd2):branches[hex(pc)]+=1
        a=reg('A2')
        if pc==0x1886:events.append(('sound',gw(reg('A7')+4)))
        elif pc==0x179d0:events.append(('body',reg('A3'),reg('D5')&65535,gw(a+6),gw(a+8),gw(a+0x5e)))
        elif pc==0x177fa:events.append(('shadow',reg('D5')&65535,gw(a+6),gw(a+8)))
        elif pc==0x31bdc:events.append(('claim',a))
    def memory(uc,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def setup(b,registers=None):
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'));u.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x9876abcd)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        for k,v in dict(A2=ACTOR,A5=0x410000,A6=STACK,A7=STACK,**(registers or {})).items():u.reg_write(getattr(K,'UC_M68K_REG_'+k),v&0xffffffff)
    def clear(stopset):writes.clear();bad.clear();events.clear();stops.clear();stops.update(stopset)
    def expected(out):
        e=[('sound',v) for v in out.player.sound_commands[:out.player.sound_count]]
        if out.player.rendering:e.append(('body',out.player.render_table,out.player.pose_offset,out.player.render_x,out.player.render_y,out.player.render_facing))
        if out.shadow:e.append(('shadow',0,out.player.render_x,out.player.render_y))
        if out.claimed:e.append(('claim',ACTOR))
        return e
    def compare(group,native,expected_events):
        assert not bad,(group,'unexpected original writes',bad,hex(reg('PC')))
        actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(native)
        wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
        if wanted!=actual:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((group,counts[group],'RAM',diff[:24]))
        assert list(expected_events)==events,(group,counts[group],'events',expected_events,events)
        counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(events)
    def run(group,entry,b,native,out,registers=None):
        setup(b,registers);end=out.fault_entry or RETURN;clear({end});u.emu_start(entry,RETURN,count=20000)
        assert reg('PC')==end,(group,'end',hex(reg('PC')),hex(end),bad)
        compare(group,native,expected(out))
    def initial():
        b=bytearray(base);b[ACTOR-RAM:ACTOR-RAM+256]=bytes(256);b[ACTOR-RAM]=2;b[ACTOR+1-RAM]=5
        w16(b,ACTOR+6,2000);w16(b,ACTOR+8,4096);w16(b,ACTOR+0x5c,0x80);w16(b,ACTOR+0x5e,0x80)
        w16(b,ACTOR+0x72,64);w32(b,ACTOR+0x66,0x4139c8);w32(b,ACTOR+0x28,0xffefff00)
        w16(b,0x410090,0);b[BALL-RAM]=0x20;w16(b,BALL+10,192);w16(b,BALL+0x22,40)
        w32(b,0x411b8a,0x412fc8);w16(b,0x40e860,0x1234)
        return b
    names=('recovered_aerial','recovered_player','recovered_ball_launch','recovered_ball_control','recovered_geometry','recovered_movement','recovered_sound_commands')
    sources=[ROOT/f'logic/{name}.c' for name in names]
    source_hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_player.py',ROOT/'scripts/validate_sound_commands.py'])
    with tempfile.TemporaryDirectory(prefix='powergoal-aerial-') as td:
        so=Path(td)/'aerial.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_aerial_begin.argtypes=[C.POINTER(State),C.c_uint32]
        lib.powergoal_aerial_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,tab,ptr];lib.powergoal_aerial_tick.restype=Events
        lib.powergoal_aerial_contact.argtypes=[ptr,C.c_uint32];lib.powergoal_aerial_contact.restype=C.c_uint16
        lib.powergoal_aerial_attack_return.argtypes=[ptr,C.c_uint32];lib.powergoal_aerial_attack_return.restype=None
        lib.powergoal_aerial_pass.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint16,ptr,tab];lib.powergoal_aerial_pass.restype=Events
        lib.powergoal_aerial_shot.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint32,ptr,tab];lib.powergoal_aerial_shot.restype=Events
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        for possessed in (0,1):
            for distance in (0,0xef,0xf0,0xf1,0x8000,0xffff):
                for height in (0x8000,0xffff,0,0x21f,0x220,0x221,0x7fff):
                    for match in (0,1,3):
                        b=initial();b[BALL-RAM]|=possessed*128;w16(b,ACTOR+0x72,distance);w16(b,BALL+10,height);w16(b,0x410090,match)
                        n=buf(b);claimed=lib.powergoal_aerial_contact(n,ACTOR);out=Events();out.claimed=claimed
                        run('standing_contact_window',0x32416,b,n,out)
        for angle in range(256):
            for nibble in range(16):
                b=initial();b[ACTOR+0x29-RAM]=0xf0|nibble;b[ACTOR+1-RAM]|=0x40;b[BALL-RAM]|=0x80;w32(b,0x411b8a,ACTOR)
                w16(b,ACTOR+6,rng.getrandbits(16));w16(b,ACTOR+8,rng.getrandbits(16));w16(b,BALL+10,rng.choice((0,1,192,544,32768,65535)))
                w16(b,0x40e860,rng.getrandbits(16));b[ACTOR+0x4a-RAM]=rng.randrange(256)
                fullangle=angle|(0xab00 if nibble&1 else 0)
                speed=rng.choice((1,16,34,42,64,100));distance=rng.choice((speed,0x580,0x980,32767,65535))
                # Unicorn2.1.4 host SIGFPE on INT32_MIN/-1 is a known engine
                # limit, already checked in the original MAME launch overflow capture.
                if distance==65535 and speed==1 and r16(b,BALL+10)==32768:
                    w16(b,BALL+10,32767);overflow_fixtures+=1
                n=buf(b);out=lib.powergoal_aerial_pass(n,ACTOR,fullangle,distance,speed,program,q14);assert not out.fault_entry
                run('aerial_pass_curve_and_height',0x32f42,b,n,out,dict(D0=fullangle,D1=distance,D2=speed))
                speed=rng.choice((0,1,16,64,66,32768,65535));vertical=rng.choice((0x10000,0x1c0000,0xffdf0000,rng.getrandbits(32)))
                n=buf(b);out=lib.powergoal_aerial_shot(n,ACTOR,fullangle,speed,vertical,program,q14)
                run('aerial_shot_curve',0x32f92,b,n,out,dict(D0=fullangle,D1=speed,D2=vertical))
        for nibble in (0,5,7,10,15):
            for distance,speed in ((0x580,0),(0,34),(33,34)):
                b=initial();b[ACTOR+0x29-RAM]=0xf0|nibble;n=buf(b)
                out=lib.powergoal_aerial_pass(n,ACTOR,128,distance,speed,program,q14);assert out.fault_entry in (0x2b11c,0x2b12c)
                run('aerial_pass_original_divide_fault_prefix',0x32f42,b,n,out,dict(D0=128,D1=distance,D2=speed))
        for tail in (0x3110e,0x3125e):
            for case in range(128):
                b=initial();w32(b,ACTOR+0x28,rng.getrandbits(32));w16(b,ACTOR+0xc2,rng.getrandbits(16))
                b[ACTOR+1-RAM]=rng.randrange(256);w16(b,ACTOR+0xbc,rng.getrandbits(16));w32(b,ACTOR+0xbe,rng.getrandbits(32))
                n=buf(b);lib.powergoal_aerial_attack_return(n,ACTOR);run('attacking_special_return',tail,b,n,Events())
        print('Aerial helpers:',sum(counts.values()),flush=True)

        def chain(entry,b,mode,keep):
            setup(b);n=buf(b);s=State();lib.powergoal_aerial_begin(C.byref(s),entry);pc=entry
            poses=Counter();release=[];claim=[];sound=[];mutations=[]
            for tick in range(64):
                if mode=='late_contact' and tick==4:
                    value=96;w16(n,ACTOR+0x72,value);u.mem_write(ACTOR+0x72,value.to_bytes(2,'big'));mutations.append({'before_interval':tick+1,'address':hex(ACTOR+0x72),'word':value})
                if tick==2:
                    value=(0xdf if b[ACTOR+0x29-RAM]&0x10 else 0xef)|((b[ACTOR+0x29-RAM]+3)&15)
                    n[ACTOR+0x29-RAM]=value;u.mem_write(ACTOR+0x29,bytes([value]));mutations.append({'before_interval':tick+1,'address':hex(ACTOR+0x29),'byte':value})
                out=lib.powergoal_aerial_tick(n,ACTOR,C.byref(s),program,q14,atan)
                assert not out.fault_entry and not out.player.external_entry,(hex(entry),mode,tick,hex(out.fault_entry),hex(out.player.external_entry))
                clear({0x974,RETURN});u.emu_start(pc,RETURN,count=20000)
                endpoint=0x974 if out.yielded else RETURN
                assert reg('PC')==endpoint,(hex(entry),mode,tick,hex(reg('PC')),hex(endpoint),bad)
                compare('standing_action_coroutine',n,expected(out))
                if out.claimed:claim.append(tick+1)
                if out.player.kicked:release.append(tick+1)
                sound.extend(out.player.sound_commands[:out.player.sound_count])
                if out.player.rendering:
                    poses[out.player.pose_offset//8]+=1
                    assert out.player.pose_offset==(r16(n,ACTOR+0x5a)<<3)&65535
                    assert out.player.render_facing==r16(n,ACTOR+0x5e)
                    assert out.player.render_x==r16(n,ACTOR+6) and out.player.render_y==r16(n,ACTOR+8)
                if not out.yielded:
                    assert out.finished and out.continuation==0x323f4 and reg('A7')==STACK+4
                    if keep:chains.append({'entry':hex(entry),'scenario':mode,'intervals':tick+1,'yield_intervals':sum(poses.values()),'pose_intervals':dict(poses),'claimed_intervals':claim,'release_intervals':release,'sound_commands':[hex(v) for v in sound],'external_stimuli':mutations,'finished_at_original_rts':True,'completed_rts_marker':'0x323f4'})
                    return
                sp=reg('A7');assert gw(sp+4)==1
                pc=int.from_bytes(u.mem_read(sp,4),'big');u.reg_write(K.UC_M68K_REG_A7,sp+4)
            raise AssertionError(('action did not finish',hex(entry),mode))
        for entry in ENTRIES:
            for case in range(16):
                for mode in ('claim_now','miss_distance','miss_height','already_owned','other_owner','late_contact'):
                    b=initial();w16(b,ACTOR+0x5c,(case*17)&255);b[ACTOR+0x29-RAM]=(0xdf if case&1 else 0xef)|case
                    w16(b,ACTOR+6,rng.choice((-32768,-7200,-1,0,7200,32767)));w16(b,ACTOR+8,rng.choice((0,256,4096,8128,65535)))
                    b[ACTOR-RAM]=rng.randrange(128);b[ACTOR+0x8b-RAM]=rng.randrange(256)
                    if mode in ('miss_distance','late_contact'):w16(b,ACTOR+0x72,241)
                    if mode=='miss_height':w16(b,BALL+10,545)
                    if mode in ('already_owned','other_owner'):b[BALL-RAM]|=128
                    if mode=='already_owned':b[ACTOR+1-RAM]|=0x40;w32(b,0x411b8a,ACTOR)
                    chain(entry,b,mode,case==0)
        print('Aerial coroutines:',sum(counts.values()),flush=True)

        # Actual MAME executes renderer, sound producer and scheduler contexts.
        # Per-interval before snapshots supply intervening game task updates.
        directory=args.capture.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete']
        entry=int(capture['entry'],16);s=State();lib.powergoal_aerial_begin(C.byref(s),entry)
        releases=[];claims=[];poses=Counter();body=[];sounds=[]
        log=(directory/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:]
        for index,row in enumerate(capture['intervals']):
            def captured(name):
                p=directory/name;value=p.read_bytes();assert hashlib.sha256(value).hexdigest()==capture['sha256'][name];return value
            before=captured(f'before{index:04d}-workram.bin');after=captured(f'after{index:04d}-workram.bin')
            shared=captured(f'before{index:04d}-shared.bin');after_shared=captured(f'after{index:04d}-shared.bin')
            actor=row['before_registers']['A2'];n=buf(before);out=lib.powergoal_aerial_tick(n,actor,C.byref(s),program,q14,atan)
            assert not out.fault_entry and not out.player.external_entry
            wanted=bytearray(n);sound=SoundContext();load_sound(sound,wanted,shared)
            for command in out.player.sound_commands[:out.player.sound_count]:assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),command)>=0
            save_sound(sound,wanted);assert bytes(sound.shared)==after_shared,('MAME shared sound RAM',index+1)
            spans=[(actor,actor+0x4c),(actor+0x58,actor+256),(BALL,BALL+256),(0x41009c,0x41011c),
                   (0x410836,0x410838),(0x411b84,0x411b92),(0x412dc9,0x412dca),(0x4138c9,0x4138ca),
                   (0x412eb8,0x412eba),(0x4139b8,0x4139ba),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
            for lo,hi in spans:
                if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                    diff=[(hex(i+RAM),before[i],wanted[i],after[i]) for i in range(lo-RAM,hi-RAM) if wanted[i]!=after[i]]
                    raise AssertionError(('MAME action RAM',index+1,diff[:25]))
            segment=segments[index]
            observed_sounds=[int(v,16) for v in re.findall(r'^SOUND ID=([0-9A-Fa-f]+)',segment,re.M)]
            assert list(out.player.sound_commands[:out.player.sound_count])==observed_sounds,('MAME sounds',index+1)
            render_rows=[tuple(int(v,16) for v in m) for m in re.findall(r'^BODY TABLE=([0-9A-Fa-f]+) POSE=([0-9A-Fa-f]+) X=([0-9A-Fa-f]+) Y=([0-9A-Fa-f]+) FACING=([0-9A-Fa-f]+)',segment,re.M)]
            shadow_rows=[tuple(int(v,16) for v in m) for m in re.findall(r'^SHADOW OFFSET=([0-9A-Fa-f]+) X=([0-9A-Fa-f]+) Y=([0-9A-Fa-f]+)',segment,re.M)]
            expected_body=[] if not out.player.rendering else [(out.player.render_table,out.player.pose_offset,out.player.render_x,out.player.render_y,out.player.render_facing)]
            expected_shadow=[] if not out.shadow else [(0,out.player.render_x,out.player.render_y)]
            assert render_rows==expected_body,('MAME render arguments',index+1,render_rows,expected_body)
            assert shadow_rows==expected_shadow,('MAME shadow arguments',index+1)
            if out.player.kicked:releases.append(index+1)
            if out.claimed:claims.append(index+1)
            sounds.extend(observed_sounds);body.extend(render_rows)
            if out.yielded:
                assert row['after_registers']['PC']==0x974
                poses[out.player.pose_offset//8]+=1
            else:assert out.finished and row['after_registers']['PC']==int(capture['return_pc'],16) and index==len(capture['intervals'])-1
        mame={'passed':True,'capture':str(directory.relative_to(ROOT)),'entry':capture['entry'],'return_pc':capture['return_pc'],
              'intervals':len(capture['intervals']),'yield_intervals':sum(poses.values()),'pose_intervals':dict(poses),
              'release_intervals':releases,'claimed_intervals':claims,'sound_commands':[hex(v) for v in sounds],
              'body_and_shadow_calls':len(body),'compared_workram_spans':[[hex(lo),hex(hi)] for lo,hi in spans],
              'action_and_sound_workram_bytes_per_interval':sum(hi-lo for lo,hi in spans),'shared_sound_bytes_per_interval':2048,
              'render_arguments_and_timing_equal':True,'capture_run_sha256':sha(directory/'run.json'),
              'excluded':'Original projection-cache actor+4c..57, sprite queues/allocation state and scheduler stack; these are not action logic.'}
    verify_source_snapshot(ROOT,source_hashes)
    report={'passed':True,'program_sha256':SHA,'random_seed':'0x953225e','total_cases_passed':sum(counts.values()),
            'original_instruction_cases':dict(counts),'memory_write_events':dict(writecounts),'unexpected_write_events':0,
            'event_argument_comparisons':dict(eventcounts),'branches':dict(branches),'coroutine_scenarios':chains,
            'comparison':'All128KiB Work RAM except256 bounded call-stack scratch bytes and8 synthetic stack/return bytes, exact sound/body/shadow/claim events, yield waitword and original RTS/SP. Actual MAME has separately listed comparison spans.',
            'independent_mame':mame,'boundaries':{'0x1886':'Record sound ID and return; actual MAME comparison uses recovered sound producer and checks full shared sound RAM.',
                '0x179d0,0x177fa':'Record separate body/shadow arguments; only renderer body replaced by RTS in isolated original-instruction tests.',
                '0x974':'Actual yield entry with waitword1; the isolated oracle resumes its original return PC without executing other tasks.',
                '0x323f4':'Actual RTS, no universal reset. Selector caller branches2fe7e and producesD0=-1. Outer2f79a resets choices; attacking31100/3125c take their separately tested input-clear/c2 tail. Attract150a8 can return directly to14bfe.',
                '0x2b11c,0x2b12c':'Zero-speed/zero-flight-time divide-fault prefixes are preserved and reported, not assigned an invented substitute.'},
            'limitations':['Only the four named standing aerial actions and shared helpers are ported; other jump/header/tackle families remain distinct.',
                'Directed integer fixtures prove branch/arithmetic correspondence, not reachability of every fixture in normal play.',
                'No full scheduler, F3 renderer, sound hardware mixing or cycle-exact execution is claimed.'],
            'oracle_limits':{'unicorn_signed_long_division_overflow':'INT32_MIN/-1 crashes the Unicorn2.1.4 host. Current fixtures replace height32768 with32767 when distance65535/speed1; the underlying original overflow behavior is separately checked by existing captures/ball-launch-overflow-001 and build/pwrgoal/ball-launch/validation.json.',
                             'fixtures_adjusted_before_execution':overflow_fixtures},
            'sources_sha256':source_hashes,'sources_unchanged_during_run':True}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'independent_mame':mame,'report':str(args.out)},indent=2))
if __name__=='__main__':main()
