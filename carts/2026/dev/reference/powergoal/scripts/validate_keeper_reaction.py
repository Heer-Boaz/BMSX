#!/usr/bin/env python3
"""Compare keeper1cc36, dive contact, catch/deflect, get-up and real returns."""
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
from validate_keeper import ROOT,RAM,SIZE,ACTOR,CONTEXT,BALL,STACK,RETURN,SHA,Result,w16,w32,r16,r32,event_tuple
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper-reaction/validation.json')
    ap.add_argument('--capture',type=Path,action='append')
    ap.add_argument('--skip-capture',action='store_true',help='Development only; report explicitly records missing independent capture')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    rng=random.Random(0x951cc36);base=(ROOT/'captures/keeper-reaction-001/before-workram.bin').read_bytes()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    boundaries={0x1886:1,0x9e4:2,0xaee:3,0x52be:4,0x31a0:5,0x3220:9,0xa36:6,0x1a4e:7,0xa8a:8}
    for pc in boundaries:u.mem_write(pc,b'\x4e\x75')
    counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter();observed=[];writes=[];bad=[];external_stop=0;allowed=[]
    def reg(name):return u.reg_read(getattr(K,'UC_M68K_REG_'+name))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def code(uc,pc,size,user):
        if pc==external_stop:uc.emu_stop();return
        if pc in (0x1cc3e,0x1cc5a,0x1cc7c,0x1ccd8,0x1cf08,0x1cd4a,0x1cd7e,0x1cd8c,0x1ce08,
                  0x1ce38,0x1ce5e,0x1ce64,0x1ceb0,0x1cee4,0x1cace,0x1cbbc,0x1cf6e,0x1cfa0,
                  0x22b52,0x22b7e,0x22b9a):branches[hex(pc)]+=1
        kind=boundaries.get(pc)
        if kind is None:return
        if kind in (1,2,3,6,7):observed.append((kind,gw(reg('A7')+4),0,0,0,0,0))
        elif kind==4:observed.append((kind,reg('D0')&65535,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,0,0))
        elif kind==8:observed.append((kind,gw(reg('A7')+4),0,0,0,0,int.from_bytes(u.mem_read(reg('A7')+6,4),'big')))
        elif kind==9:observed.append((kind,reg('D0')&65535,gw(reg('A2')+6),gw(reg('A2')+8),0,0,0))
        else:observed.append((kind,reg('D0')&65535,reg('D0')>>16,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,reg('A0')&65535))
    def written(uc,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,written)
    def initial(side=1,human=0):
        b=bytearray(base);a=ACTOR;c=CONTEXT;team=0x413a48 if side else 0x4139c8
        b[a-RAM]=side|0x80;b[a+1-RAM]=0x21;w16(b,a+6,-6656 if side else 6656);w16(b,a+8,4096);w16(b,a+10,0)
        w16(b,a+0x40,26);w16(b,a+0xfa,31);b[a+0x47-RAM]=88;b[a+0xfc-RAM]=72
        w16(b,a+0x5e,64);w16(b,a+0xf0,0 if side else 128);w16(b,a+0x58,0xffff);w16(b,a+0x5a,0)
        w16(b,a+0x4c,0);w16(b,a+0x4e,0);w16(b,a+0x50,0x1234);w16(b,a+0x52,4096)
        w32(b,a+0xe6,0x218cc);w32(b,a+0xf6,0x226f0);w16(b,a+0xec,4)
        w16(b,a+0xe2,2);w16(b,a+0xe4,2);w32(b,a+0xde,0x1cc36);w32(b,a+0x66,team);b[team+0x16-RAM]=human
        b[c-RAM:c-RAM+58]=bytes(58);b[c+3-RAM]=0x44;w16(b,c+0x18,4096);w16(b,c+0x26,31);w16(b,c+0x24,4);w16(b,c+10,128)
        b[BALL-RAM]=0x10|((1-side)<<6);w16(b,BALL+6,2000 if side else -2000);w16(b,BALL+8,4096);w16(b,BALL+10,100)
        w16(b,BALL+0x20,0 if side else 128);w16(b,BALL+0x22,64);w16(b,BALL+0x3e,100)
        w32(b,0x411b8a,0x4123c8);w32(b,0x411b8e,0x4123c8);b[0x4123c9-RAM]=0x21
        w16(b,0x410090,0);b[0x410126-RAM]=0;b[0x40f7b5-RAM]&=0xbf;w16(b,0x40e860,0);w16(b,0x408114,0)
        w16(b,0x40fc48,2);w16(b,0x411b9c,6);b[0x4139de-RAM]=human if not side else 0;b[0x413a5e-RAM]=human if side else 0
        return b
    def compare(group,entry,b,n,result,dispatch=False,actor=ACTOR,context=CONTEXT):
        nonlocal external_stop,allowed
        external_stop=result.external_entry;observed.clear();writes.clear();bad.clear();u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        allowed=[(STACK-256,STACK+4),(actor,actor+256),(context,context+58),(BALL,BALL+256),
            (0x4123c8,0x4139c8),(0x40fc94,0x40fc95),(0x410090,0x41011c),(0x41015d,0x41015e),
            (0x41033b,0x41033c),(0x4106ea,0x4106ec),(0x410770,0x4107a4),(0x410836,0x410838),(0x410870,0x410872),(0x411b84,0x411b92)]
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91a23456)
        for i in (0,1,3,4):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0x1234abcd)
        u.reg_write(K.UC_M68K_REG_A2,actor);u.reg_write(K.UC_M68K_REG_A6,context);u.reg_write(K.UC_M68K_REG_A5,0x410000)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        stop=0x1bed0 if dispatch else RETURN
        try:u.emu_start(entry,stop,count=2000000)
        except U.UcError as error:raise AssertionError((group,counts[group],hex(entry),hex(reg('PC')),str(error))) from error
        assert not bad,(group,counts[group],'write bounds',bad,hex(reg('PC')))
        assert reg('PC')==(external_stop or stop),(group,counts[group],'PC',hex(reg('PC')),hex(external_stop or stop))
        actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(n)
        wanted[STACK-RAM-256:STACK-RAM+4]=actual[STACK-RAM-256:STACK-RAM+4]
        if actual!=wanted:
            diff=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if actual[i]!=wanted[i]]
            raise AssertionError((group,counts[group],hex(entry),'RAM',diff[:25]))
        expected=[event_tuple(e) for e in result.events[:result.event_count]]
        assert observed==expected,(group,counts[group],hex(entry),'events',observed,expected)
        if not external_stop:
            assert reg('A7')==STACK+(0 if dispatch else 4),(group,'SP')
            if entry==0x213ce:assert reg('D0')&65535==result.original_result,(group,'D0',reg('D0'),result.original_result)
        counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(observed)
    names=('recovered_keeper','recovered_keeper_animation','recovered_contact','recovered_ball_launch','recovered_ball_control',
           'recovered_movement','recovered_player','recovered_geometry','recovered_walk_animation','recovered_sound_commands')
    sources=[ROOT/'logic'/f'{name}.c' for name in names]
    hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_keeper.py',ROOT/'scripts/validate_sound_commands.py'])
    flows=[];captures=[]
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-reaction-') as tmp:
        so=Path(tmp)/'keeper.so';bridge=Path(tmp)/'probe.c'
        bridge.write_text('#include "'+str(ROOT/'logic/recovered_keeper.c')+'"\n'
            'powergoal_keeper_result dive_contact_probe(uint8_t *ram,uint32_t a,uint32_t c,const uint8_t *rom){return contact_window(ram,a,c,rom+0x2150c,0x200);}\n')
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',str(bridge),*map(str,sources[1:]),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.dive_contact_probe.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr];lib.dive_contact_probe.restype=Result
        lib.powergoal_keeper_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_continue.restype=Result
        lib.powergoal_keeper_tick.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_tick.restype=Result
        lib.powergoal_keeper_select_animation.argtypes=[ptr,C.c_uint32,C.c_uint16];lib.powergoal_keeper_select_animation.restype=C.c_int
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        def case(group,entry,b,dispatch=False,actor=ACTOR,context=CONTEXT):
            n=(C.c_uint8*SIZE).from_buffer_copy(b)
            if entry==0x213ce:r=lib.dive_contact_probe(n,actor,context,program)
            elif dispatch:r=lib.powergoal_keeper_tick(n,actor,context,program,q15)
            else:r=lib.powergoal_keeper_continue(n,actor,context,entry,program,q15)
            compare(group,0x1be9a if dispatch else entry,b,n,r,dispatch,actor,context);return bytearray(n),r
        def set_selector(b,entry):
            a=(C.c_uint8*256).from_buffer_copy(b[ACTOR-RAM:ACTOR-RAM+256]);assert lib.powergoal_keeper_select_animation(a,entry,r16(b,0x40fc48))
            b[ACTOR-RAM:ACTOR-RAM+256]=bytes(a)
        for side in (0,1):
            for dx in (-97,-96,-1,0,1,96,97):
                for dy in (-273,-272,-1,0,1,272,273):
                    for height in (0,1,511,512,513,0x7fff,0x8000,0xffff):
                        b=initial(side);w16(b,BALL+6,r16(b,ACTOR+6)+dx);w16(b,BALL+8,r16(b,ACTOR+8)+dy);w16(b,BALL+10,height)
                        case('dive_contact_rectangle_and_height',0x213ce,b)
        for index in range(2048):
            side=index&1;b=initial(side);w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8))
            w16(b,BALL+10,(0,96,97,511,512,0xffff)[index%6]);w16(b,BALL+0x22,(0,40,55,56,0x7fff,0x8000)[(index//6)%6])
            guard=index%8
            if guard==0:w16(b,0x410090,5)
            elif guard==1:b[BALL-RAM]|=1
            elif guard==2:b[ACTOR-RAM]|=32
            elif guard==3:b[0x410126-RAM]=255
            elif guard==4:b[BALL-RAM]|=128
            elif guard==5:b[ACTOR+1-RAM]|=64
            else:b[BALL-RAM]=(b[BALL-RAM]&~64)|(side<<6)
            case('dive_contact_guards_and_same_team_boundaries',0x213ce,b)
        for side in (0,1):
            for y in (0,0xb7f,0xb80,0x1000,0x1480,0x1481,0x7fff,0x8000,0xffff):
                for same in (0,1):
                    b=initial(side);w16(b,CONTEXT+0x18,y)
                    if same:b[BALL-RAM]=(b[BALL-RAM]&~64)|(side<<6)
                    case('reaction_prefix_y_and_team_guards',0x1cc36,b)
        for side in (0,1):
            for human in (0,1):
                for difficulty in (0,9,10,31):
                    for global_mode in (0,64):
                        for angle in (0,32,64,96,128,160,192,224,0x1234,0xffff):
                            for speed in (0,8,31,42,0x7fff,0x8000,0xffff):
                                b=initial(side,human);w16(b,ACTOR+0x5e,angle);w16(b,ACTOR+0xfa,speed);w16(b,CONTEXT+0x26,speed)
                                b[CONTEXT+3-RAM]=0x42 if speed&1 else 0x44;w16(b,0x411b9c,difficulty);b[0x40f7b5-RAM]=(b[0x40f7b5-RAM]&~64)|global_mode
                                b[0x40e860-RAM]=(0,72,73,255)[(angle+speed+side)%4];w16(b,0x40fc48,(angle+side)%3)
                                case('predicted33_step_position_and_catch_choice',0x1cc90,b)
        print('Keeper dive contact/entry comparisons:',sum(counts.values()),flush=True)
        scenarios=('catch','miss','deflect_hit','deflect_miss','ground_catch','ground_deflect','other_owner','interrupted_match')
        for side in (0,1):
            for lod in (0,1,2):
                for angle in range(0,256,32):
                    for scenario in scenarios:
                        b=initial(side);b[CONTEXT+3-RAM]=0x42;w16(b,CONTEXT+0x26,8);w16(b,ACTOR+0x5e,angle);w16(b,0x40fc48,lod)
                        b[0x40e860-RAM]=255 if 'deflect' in scenario else 0
                        b[CONTEXT+0x36-RAM]=int(scenario.startswith('ground'));w16(b,0x408114,1)
                        b,r=case('complete_dive_catch_deflect_and_recovery',0x1cc36,b);trace=[]
                        for update in range(1,180):
                            if update==6 and scenario in ('catch','deflect_hit','ground_catch','ground_deflect','interrupted_match'):
                                w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8));w16(b,BALL+10,128)
                            if update==8 and scenario=='other_owner':b[BALL-RAM]|=128
                            if update==9 and scenario=='interrupted_match':w16(b,0x410090,2)
                            b,r=case('complete_dive_catch_deflect_and_recovery',0,b,True)
                            assert not r.external_entry,(side,lod,angle,scenario,update,hex(r.external_entry))
                            trace.append((update+1,hex(r.next_entry),r16(b,ACTOR+0xe2),r16(b,CONTEXT+0x12)))
                            if r16(b,ACTOR+0xe4) in (9,13):break
                        else:raise AssertionError(('no original final dispatch',side,lod,angle,scenario,trace[-3:]))
                        flows.append({'team':side,'LOD':lod,'angle':angle,'scenario':scenario,'intervals':len(trace)+1,
                            'final_state':r16(b,ACTOR+0xe4),'final_entry':hex(r.next_entry),'tail':trace[-3:]})
        for entry in (0x1ce72,0x1cddc):
            for counter in (0,1,28,29,30,31,0x7fff,0x8000,0xffff):
                for owned in (0,1):
                    for match in (0,2,5):
                        for waiting in (0,4):
                            b=initial();w16(b,CONTEXT+0x12,counter);w16(b,CONTEXT+0x24,waiting);w16(b,0x410090,match)
                            if owned:b[ACTOR+1-RAM]|=64;b[BALL-RAM]|=128
                            set_selector(b,0x20312);case('held_ball_and_counter_tail_edges',entry,b)
        for side in (0,1):
            for lod in (0,1,2):
                for x in (0x1aff,0x1b00,0x1b01,0x1c00,0x7fff,0x8000,0xffff):
                    b=initial(side);w16(b,ACTOR+6,x if side==0 else -x);w16(b,0x40fc48,lod);b[ACTOR+1-RAM]|=64;b[BALL-RAM]|=128
                    set_selector(b,0x20d2c);b,r=case('held_getup_end_and_carrying_reposition',0x1cee4,b)
                    for update in range(24):
                        if r.next_entry==0x0d01e60a:break
                        b,r=case('held_getup_end_and_carrying_reposition',0,b,True)
                        assert not r.external_entry,('carrying boundary',hex(r.external_entry))
                    assert r.next_entry==0x0d01e60a,('carrying did not finish',side,lod,x,hex(r.next_entry))
        native=ROOT/'captures/keeper-reaction-native-m8-001'
        fixture=json.loads((native/'run.json').read_text());b=(native/'held-boundary-workram.bin').read_bytes()
        assert fixture['kind']=='native_M8_host_fixture_not_original_MAME_evidence'
        for name,value in fixture['sha256'].items():assert sha(native/name)==value
        b,r=case('actual_m8_native_boundary_input',0x1cc36,b,False,0x412dc8,0x40a73c)
        assert r.next_entry==0x1cce6 and not r.external_entry
        print('Keeper reaction original comparisons:',sum(counts.values()),flush=True)
        if not args.skip_capture:
            directories=args.capture or [ROOT/'captures/keeper-reaction-dive-001',ROOT/'captures/keeper-reaction-dive-002',ROOT/'captures/keeper-reaction-dive-003']
            for directory in directories:
                directory=directory.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete']
                def captured(name):
                    p=directory/name;value=p.read_bytes();assert hashlib.sha256(value).hexdigest()==capture['sha256'][name];return value
                for name in capture['sha256']:captured(name)
                log=(directory/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:]
                body_count=shadow_count=effect_count=raw_body_count=0;sounds=[];owned_intervals=0;consumer_changes=[];render_words=Counter();multiple_render_intervals=[]
                for index,row in enumerate(capture['intervals']):
                    registers=row['before_registers'];actor=registers['A2'];ctx=registers['A6'];label=f'{index:04d}'
                    before=captured('before'+label+'-workram.bin');after=captured('after'+label+'-workram.bin');shared=captured('before'+label+'-shared.bin');after_shared=captured('after'+label+'-shared.bin')
                    n=(C.c_uint8*SIZE).from_buffer_copy(before)
                    r=(lib.powergoal_keeper_tick(n,actor,ctx,program,q15) if registers['PC']==0x1be9a else
                       lib.powergoal_keeper_continue(n,actor,ctx,registers['PC'],program,q15))
                    assert not r.external_entry,(directory.name,label,hex(r.external_entry))
                    want=bytearray(n);sound=SoundContext();load_sound(sound,want,shared)
                    commands=[e.id for e in r.events[:r.event_count] if e.kind==1]
                    for command in commands:assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),command)>=0
                    save_sound(sound,want);produced=bytearray(sound.shared)
                    # The independent audio CPU owns this two-byte consumer
                    # cursor; the original main-CPU producer does not read it.
                    assert produced[0x482:0x484]==shared[0x482:0x484]
                    if shared[0x482:0x484]!=after_shared[0x482:0x484]:
                        consumer_changes.append({'interval':index+1,'before':int.from_bytes(shared[0x482:0x484],'big'),'after':int.from_bytes(after_shared[0x482:0x484],'big')})
                    produced[0x482:0x484]=after_shared[0x482:0x484]
                    assert produced==after_shared,('MAME shared sound producer RAM',directory.name,label)
                    spans=[(actor,actor+256),(ctx,ctx+58),(BALL,BALL+256),(0x40fc94,0x40fc95),(0x410090,0x41011c),
                        (0x41015d,0x41015e),(0x41033b,0x41033c),(0x4106ea,0x4106ec),(0x410770,0x4107a4),(0x410836,0x410838),
                        (0x410870,0x410872),(0x411b84,0x411b92),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
                    previous=r32(before,0x411b8a)
                    if previous!=actor and 0x4123c8<=previous<0x4139c8:spans.append((previous,previous+256))
                    for lo,hi in spans:
                        if want[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                            diff=[(hex(i+RAM),before[i],want[i],after[i]) for i in range(lo-RAM,hi-RAM) if want[i]!=after[i]]
                            raise AssertionError(('MAME scoped RAM',directory.name,label,diff[:25]))
                    segment=segments[index]
                    assert commands==[int(v,16) for v in re.findall(r'^SOUND ID=([0-9A-Fa-f]+)',segment,re.M)],('MAME sound order',directory.name,label)
                    raw_bodies=[tuple(int(v,16) for v in row) for row in re.findall(r'^BODY ID=(\w+) WORD=(\w+) X=\w+ Y=\w+ Z=\w+ PX=(\w+) PY=(\w+) DRAW=(\w+) SORT=(\w+)',segment,re.M)]
                    bodies=[tuple(int(v,16) for v in row) for row in re.findall(r'^BODY ID=(\w+) WORD=(\w+)',segment,re.M)]
                    expected_body=[(e.id,e.p1) for e in r.events[:r.event_count] if e.kind==5]
                    assert bodies==expected_body,('MAME body IDs/words',directory.name,label,bodies,expected_body)
                    if raw_bodies:
                        expected_raw=[(e.id,e.p1,e.p2,e.p3,e.p4,e.address) for e in r.events[:r.event_count] if e.kind==5]
                        assert raw_bodies==expected_raw,('MAME full render arguments',directory.name,label,raw_bodies,expected_raw)
                    shadows=[tuple(int(v,16) for v in row) for row in re.findall(r'^SHADOW ID=(\w+) X=(\w+) Y=(\w+)',segment,re.M)]
                    assert shadows==[(e.id,e.p1,e.p2) for e in r.events[:r.event_count] if e.kind==9],('MAME shadows',directory.name,label)
                    effects=[tuple(int(v,16) for v in row) for row in re.findall(r'^EFFECT ID=(\w+) X=(\w+) Y=(\w+) Z=(\w+)',segment,re.M)]
                    assert effects==[(e.id,e.p1,e.p2,e.p3) for e in r.events[:r.event_count] if e.kind==4],('MAME effects',directory.name,label)
                    recorded_order=[]
                    for line in segment.splitlines():
                        if not line.startswith(('BODY ','SHADOW ','SOUND ','EFFECT ')):continue
                        values=[int(v,16) for v in re.findall(r'=(\w+)',line)]
                        if line.startswith('BODY '):recorded_order.append(('render',*values[:2]))
                        elif line.startswith('SHADOW '):recorded_order.append(('shadow',*values))
                        elif line.startswith('SOUND '):recorded_order.append(('sound',*values))
                        elif line.startswith('EFFECT '):recorded_order.append(('effect',*values))
                    expected_order=[]
                    for e in r.events[:r.event_count]:
                        if e.kind==5:expected_order.append(('render',e.id,e.p1))
                        elif e.kind==9:expected_order.append(('shadow',e.id,e.p1,e.p2))
                        elif e.kind==1:expected_order.append(('sound',e.id))
                        elif e.kind==4:expected_order.append(('effect',e.id,e.p1,e.p2,e.p3))
                    assert recorded_order==expected_order,('MAME ordered render/sound/effect events',directory.name,label,recorded_order,expected_order)
                    body_count+=len(bodies);raw_body_count+=len(raw_bodies);shadow_count+=len(shadows);effect_count+=len(effects);sounds.extend(commands);owned_intervals+=int(bool(after[actor-RAM+1]&64))
                    render_words.update(hex(word) for _,word in bodies)
                    if len(bodies)>2:multiple_render_intervals.append({'interval':index+1,'ordered_events':recorded_order})
                captures.append({'passed':True,'capture':str(directory.relative_to(ROOT)),'capture_run_sha256':sha(directory/'run.json'),
                    'intervals':len(capture['intervals']),'sprite_queue_calls':body_count,'sprite_calls_by_render_word':dict(render_words),
                    'multiple_sprite_pair_intervals':multiple_render_intervals,'ground_shadow_calls':shadow_count,'effect_calls':effect_count,
                    'owned_ball_intervals':owned_intervals,'sound_commands':[hex(x) for x in sounds],
                    'workram_spans_last_interval':[[hex(lo),hex(hi)] for lo,hi in spans],
                    'workram_bytes_last_interval':sum(hi-lo for lo,hi in spans),'shared_sound_producer_bytes_per_interval':2046,
                    'external_audio_consumer_pointer':{'offset':'0x482..0x484','changes':consumer_changes,'native_preserves_input':True},
                    'render_argument_scope':'graphic, render word, projected XY, draw and sort words' if raw_body_count==body_count else 'graphic and render word; world coordinates are diagnostic logs',
                    'ordered_render_sound_effect_events_equal':True,'scope':'Natural unchanged MAME. Full saved RAM is retained; comparison covers keeper/context/ball/previous owner, listed shared state and sound packet RAM. Scheduler stacks, render/effect allocators and unrelated global scratch remain external.'})
    verify_source_snapshot(ROOT,hashes)
    report={'passed':True,'program_sha256':SHA,'total_cases_passed':sum(counts.values()),'original_instruction_cases':dict(counts),
        'memory_write_events':dict(writecounts),'unexpected_write_events':0,'event_argument_comparisons':dict(eventcounts),
        'branches':dict(branches),'complete_action_scenarios':flows,'independent_mame':captures,
        'native_boundary_fixture':{'capture':'captures/keeper-reaction-native-m8-001','run_sha256':sha(native/'run.json'),
            'provenance':'Actual M8 native host boundary, not original MAME capture; exact saved input is compared to original instructions.'},
        'sources_sha256':hashes,'sources_unchanged_during_run':True,
        'comparison':'All128KiB Work RAM except256 bounded stack scratch bytes and synthetic return word; original RTS/SP and ordered sound/render/shadow/effect arguments; direct213ce D0.w.',
        'boundaries':{'event_bodies':'Only sound/task/effect/sprite allocator bodies are RTS event boundaries. Original movement, contact, ball arithmetic, frame interpreters, camera4580/4716 and caller instructions execute unchanged.',
            'reaction10':'Original prefix guards request state10; its separate routine1e006 remains an external continuation.',
            'same_team_contact':'Original2b0f0/2b01e entries retain explicit argument-bearing boundaries.',
            'renderer':'Body/held-ball and groundshadow are distinct ordered layers. Existing event API is unchanged; effect allocation remains external.'},
        'limitations':['Raw integer fixtures prove stated arithmetic/branches, not game reachability.','Native M8 boundary input is labeled native fixture; it is not original MAME capture evidence.','No complete game, scheduler, F3 scene renderer or audio mix is claimed.']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'independent_mame':captures,'report':str(args.out)},indent=2))
if __name__=='__main__':main()
