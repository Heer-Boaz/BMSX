#!/usr/bin/env python3
"""Compare keeper1e364 lofted approach, original byte turn1fa78 and exact catch/held yield."""
import argparse
from collections import Counter
import ctypes as C
import hashlib
import json
from pathlib import Path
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
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper-approach/validation.json')
    ap.add_argument('--capture',type=Path,action='append')
    ap.add_argument('--skip-capture',action='store_true',help='Development only; report explicitly records missing independent capture')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    base=(ROOT/'captures/keeper-reaction-001/before-workram.bin').read_bytes()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    boundaries={0x1886:1,0x9e4:2,0xaee:3,0x52be:4,0x31a0:5,0x3220:9,0xa36:6,0x1a4e:7,0xa8a:8}
    for pc in boundaries:u.mem_write(pc,b'\x4e\x75')
    counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter();observed=[];writes=[];bad=[];external_stop=0;allowed=[]
    def reg(name):return u.reg_read(getattr(K,'UC_M68K_REG_'+name))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def code(uc,pc,size,user):
        if pc==external_stop:uc.emu_stop();return
        if pc in (0x1e364,0x1e384,0x1e390,0x1e3a2,0x1e3ac,0x1e3bc,0x1e3ce,0x1e3d8,
                  0x1e3ea,0x1e3fc,0x1e41a,0x1e438,0x1e48c,0x1e4b0,0x1e4de,0x1e4fe,
                  0x1e520,0x1e5ac,0x1e5f6,0x1e60a,0x1fa78,0x1fa88,0x1fa90):branches[hex(pc)]+=1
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
        w16(b,a+0xe2,13);w16(b,a+0xe4,13);w32(b,a+0xde,0x1e364);w32(b,a+0x66,team);b[team+0x16-RAM]=human
        b[c-RAM:c-RAM+58]=bytes(58);b[c+3-RAM]=1;w16(b,c+6,r16(b,a+6)+256);w16(b,c+8,r16(b,a+8)+128);w16(b,c+0x18,4096);w16(b,c+0x26,31);w16(b,c+0x24,4);w16(b,c+10,128)
        b[BALL-RAM]=0x10|((1-side)<<6);w16(b,BALL+6,2000 if side else -2000);w16(b,BALL+8,4096);w16(b,BALL+10,100)
        w16(b,BALL+0x20,0 if side else 128);w16(b,BALL+0x22,64);w16(b,BALL+0x3e,100)
        w32(b,0x411b8a,0x4123c8);w32(b,0x411b8e,0x4123c8);b[0x4123c9-RAM]=0x21
        w16(b,0x410090,0);b[0x410126-RAM]=0;b[0x40f7b5-RAM]&=0xbf;w16(b,0x40e860,0);w16(b,0x408114,0)
        w16(b,0x40fc48,2);w16(b,0x411b9c,6);b[0x4139de-RAM]=human if not side else 0;b[0x413a5e-RAM]=human if side else 0
        return b
    def compare(group,entry,b,n,result,dispatch=False,actor=ACTOR,context=CONTEXT,d0=None):
        nonlocal external_stop,allowed
        external_stop=result.external_entry;observed.clear();writes.clear();bad.clear();u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        allowed=[(STACK-256,STACK+4),(actor,actor+256),(context,context+58),(BALL,BALL+256),
            (0x4123c8,0x4139c8),(0x40fc94,0x40fc95),(0x410090,0x41011c),(0x41015d,0x41015e),
            (0x41033b,0x41033c),(0x4106ea,0x4106ec),(0x410770,0x4107a4),(0x410836,0x410838),(0x410870,0x410872),(0x411b84,0x411b92)]
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91a23456)
        for i in (0,1,3,4):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0x1234abcd)
        u.reg_write(K.UC_M68K_REG_A2,actor);u.reg_write(K.UC_M68K_REG_A6,context);u.reg_write(K.UC_M68K_REG_A5,0x410000)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        if d0 is not None:u.reg_write(K.UC_M68K_REG_D0,d0)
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
        if external_stop in (0x2b0f0,0x2b01e):
            actual_args=tuple(reg(k)&65535 for k in ('D0','D1','D2'))
            expected_args=(result.external_d0,result.external_d1,result.external_d2)
            assert actual_args==expected_args,(group,counts[group],'external argument registers',actual_args,expected_args)
        if not external_stop:
            assert reg('A7')==STACK+(0 if dispatch else 4),(group,'SP')
        counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(observed)
    names=('recovered_keeper','recovered_keeper_animation','recovered_contact','recovered_ball_launch','recovered_ball_control',
           'recovered_movement','recovered_player','recovered_geometry','recovered_walk_animation','recovered_sound_commands')
    sources=[ROOT/'logic'/f'{name}.c' for name in names]
    hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_keeper.py',ROOT/'scripts/validate_sound_commands.py'])
    flows=[];captures=[];sequence_rows=[];turn_rows=[]
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-approach-') as tmp:
        so=Path(tmp)/'keeper.so';bridge=Path(tmp)/'probe.c'
        bridge.write_text('#include "'+str(ROOT/'logic/recovered_keeper.c')+'"\n'
            'powergoal_keeper_result turn_probe(uint8_t *ram,uint32_t a,uint8_t target){approach_turn(ptr(ram,a),target);powergoal_keeper_result out={0};return out;}\n')
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',str(bridge),*map(str,sources[1:]),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.turn_probe.argtypes=[ptr,C.c_uint32,C.c_uint8];lib.turn_probe.restype=Result
        lib.powergoal_keeper_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_continue.restype=Result
        lib.powergoal_keeper_tick.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_tick.restype=Result
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        def case(group,entry,b,dispatch=False,actor=ACTOR,context=CONTEXT,target=None):
            n=(C.c_uint8*SIZE).from_buffer_copy(b)
            if entry==0x1fa78:r=lib.turn_probe(n,actor,target)
            elif dispatch:r=lib.powergoal_keeper_tick(n,actor,context,program,q15)
            else:r=lib.powergoal_keeper_continue(n,actor,context,entry,program,q15)
            compare(group,0x1be9a if dispatch else entry,b,n,r,dispatch,actor,context,target);return bytearray(n),r
        for target in (0,128):
            for high in (0,1,127,255):
                for facing in range(256):
                    b=initial();w16(b,ACTOR+0x5e,(high<<8)|facing)
                    n,r=case('byte_turn_all_facings_and_preserved_highbytes',0x1fa78,b,target=target)
                    if not high:turn_rows.append({'target':target,'facing':facing,'next_facing':r16(n,ACTOR+0x5e)})
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for mode in range(256):
                    b=initial(side);w16(b,0x40fc48,lod);b[CONTEXT+3-RAM]=mode;b[ACTOR-RAM]|=0xa0
                    n,r=case('entry_modes_flags_and_LOD',0x1e364,b)
                    assert r.external_entry==(0x1ec66 if mode==2 else 0)
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for latched in (0,1,255):
                    b=initial(side);w16(b,0x40fc48,lod);b[CONTEXT+2-RAM]=latched
                    n,r=case('approach_animation_sequence_choices',0x1e384,b)
                    sequence_rows.append({'phase':'approach','team':side,'LOD':lod,'context2':latched,
                        'E6':hex(r32(n,ACTOR+0xe6)),'F6':hex(r32(n,ACTOR+0xf6)),
                        'ordered_render_calls':[[e.id,e.p1] for e in r.events[:r.event_count] if e.kind==5]})
        vectors=[(0,0),(1,0),(16,0),(17,0),(63,0),(64,0),(65,0),(-63,0),(-64,0),(-65,0),
                 (0,63),(0,64),(0,-64),(44,44),(45,45),(46,46),(-45,45),(45,-45),(-45,-45),
                 (0x7fff,0),(0x8000,0),(0xffff,0),(0x8000,0x7fff),(0x7fff,0x8000)]
        for side in (0,1):
            for latched in (0,1):
                for speed in (0,1,26,31,0x7fff,0x8000,0xffff):
                    for dx,dy in vectors:
                        b=initial(side);b[CONTEXT+2-RAM]=latched;w16(b,ACTOR+0x40,speed)
                        w16(b,CONTEXT+6,r16(b,ACTOR+6)+dx);w16(b,CONTEXT+8,r16(b,ACTOR+8)+dy)
                        w16(b,ACTOR+4,0x1234);w16(b,ACTOR+0x70,0x12f0)
                        case('target_geometry_threshold_latch_and_movement',0x1e4c0,b)
        for flag in (0,1,128,255):
            for possession in (0,1,2,3):
                for speed in (0,1,0x8000,0xffff):
                    for match in (0,1,2,5,0xffff):
                        b=initial();b[CONTEXT+0x35-RAM]=flag;w16(b,0x410090,match);w16(b,BALL+0x22,speed)
                        if possession&1:b[ACTOR+1-RAM]|=64
                        if possession&2:b[BALL-RAM]|=128
                        case('post_contact_guard_order_and_match_abort',0x1e3f6,b)
        for side in (0,1):
            for height in (0,95,96,97,543,544,545,0x7fff,0x8000,0xffff):
                for speed in (0,39,40,41,55,56,64):
                    for same in (0,1):
                        b=initial(side);w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8))
                        w16(b,BALL+10,height);w16(b,BALL+0x22,speed)
                        b[BALL-RAM]=(side if same else 1-side)<<6
                        case('actual_contact_height_speed_and_team_boundaries',0x1e364,b)
        print('Keeper approach prefix/geometry comparisons:',sum(counts.values()),flush=True)
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for angle in (0,1,15,16,31,32,63,64,127,128,239,240,255,0x1200,0x12f0,0xff7f,0xffff):
                    for height in (0,0xff,0xff80):
                        b=initial(side);w16(b,0x40fc48,lod);w16(b,BALL+0x20,angle);w16(b,ACTOR+10,height)
                        b[ACTOR+1-RAM]|=64;b[BALL-RAM]|=128;w16(b,0x410090,5)
                        n,r=case('catch_initialization_byte_angles_heights_LOD',0x1e520,b)
                        if angle==0 and height==0:
                            sequence_rows.append({'phase':'settlement','team':side,'LOD':lod,'E6':hex(r32(n,ACTOR+0xe6)),
                                'F6':hex(r32(n,ACTOR+0xf6)),'ordered_render_calls':[[e.id,e.p1] for e in r.events[:r.event_count] if e.kind==5]})
        for side in (0,1):
            for counter in (0,1,2,29,30,31,0x7fff,0x8000,0xffff):
                for angle in range(256):
                    b=initial(side);w16(b,CONTEXT+0x12,counter);w16(b,ACTOR+0x5e,0x1200|angle)
                    w32(b,ACTOR+0xe6,0x21f2c);w16(b,ACTOR+0xec,4)
                    n,r=case('settlement_predecrement_draw_yield_and_wrap',0x1e5ac,b)
                    if counter==1:assert r.next_entry==0x1e60a and r.event_count==0
        for side in (0,1):
            for human in (0,1):
                for lod in (0,1,2):
                    for facing in range(0,256,32):
                        for seed in (0,1,3):
                            b=initial(side,human);w16(b,0x40fc48,lod);w16(b,BALL+0x20,facing);w16(b,ACTOR+0x70,facing)
                            b[ACTOR+0x28-RAM]=255;b[0x408115-RAM]=seed
                            b,r=case('complete_approach_claim_settlement_held_dispatch',0x1e364,b);trace=[];settle_draws=0;zero_yields=0
                            for update in range(1,90):
                                if update==8:
                                    w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8));w16(b,BALL+10,100)
                                old_entry=r32(b,ACTOR+0xde)
                                b,r=case('complete_approach_claim_settlement_held_dispatch',0,b,True)
                                assert not r.external_entry,(side,human,lod,facing,seed,update,hex(r.external_entry))
                                if old_entry in (0x1e520,0x1e5ac) and r.event_count:settle_draws+=1
                                if old_entry==0x1e5ac and r.next_entry==0x1e60a:
                                    assert r.event_count==0 and r16(b,CONTEXT+0x12)==0;zero_yields+=1
                                trace.append((update+1,hex(old_entry),hex(r.next_entry),r16(b,CONTEXT+0x12),r.event_count))
                                if old_entry==0x1e60a:break
                            else:raise AssertionError(('no original held dispatch',side,human,lod,facing,seed,trace[-3:]))
                            assert settle_draws==29 and zero_yields==1
                            flows.append({'team':side,'human':human,'LOD':lod,'ball_angle':facing,'seed':seed,'intervals':len(trace)+1,
                                'settlement_draw_intervals':settle_draws,'drawing_free_handoff_intervals':zero_yields,
                                'final_state':r16(b,ACTOR+0xe4),'final_entry':hex(r.next_entry),'tail':trace[-3:]})
        for side in (0,1):
            for mode in (0,1,2):
                b=initial(side);b[CONTEXT+3-RAM]=mode;w16(b,ACTOR+0xe4,1);w32(b,ACTOR+0xde,0x1c1be)
                n,r=case('actual_state13_table_dispatch',0,b,True)
                assert r16(n,ACTOR+0xe4)==13
                b=initial(side);w16(b,ACTOR+0xe2,1);w16(b,ACTOR+0xe4,1);w32(b,ACTOR+0xde,0x0d01e60a)
                b[ACTOR+1-RAM]|=64;b[BALL-RAM]|=128;w16(b,0x410090,5)
                n,r=case('packed_held_entry_bypasses_approach',0,b,True)
                assert r16(n,ACTOR+0xe4)==13 and r.next_entry!=0x1e384
        native=ROOT/'captures/keeper-approach-native-m10-boundary'
        fixture=json.loads((native/'provenance.json').read_text());b=(native/'keeper-workram.bin').read_bytes()
        assert fixture['kind']=='native_M10_host_fixture_not_original_MAME_evidence'
        for name,value in fixture['sha256'].items():assert sha(native/name)==value
        b,r=case('actual_m10_native_boundary_input',0x1e364,b,False,0x412dc8,0x40a73c)
        assert r.next_entry==0x1e384 and not r.external_entry
        print('Keeper approach original comparisons:',sum(counts.values()),flush=True)
        if not args.skip_capture:
            directories=args.capture or [ROOT/'captures/keeper-approach-001',ROOT/'captures/keeper-approach-002']
            for directory in directories:
                directory=directory.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete']
                def captured(name):
                    p=directory/name;value=p.read_bytes();assert hashlib.sha256(value).hexdigest()==capture['sha256'][name];return value
                for name in capture['sha256']:captured(name)
                caller_evidence=None
                if 'caller' in capture:
                    registers=capture['caller']['before_registers'];returned=capture['caller']['after_registers']
                    assert registers['PC']==0x1c1ae and returned['PC']==0x1bed0
                    assert returned['SP']==registers['SP']+4
                    assert all(registers[k]==returned[k] for k in ('A2','A5','A6'))
                    actor=registers['A2'];ctx=registers['A6']
                    before=captured('caller-workram.bin');after=captured('callerafter-workram.bin')
                    n,r=case('natural_state13_request_caller_original_instructions',0x1c1ae,before,False,actor,ctx)
                    assert n==after and not r.event_count and not r.external_entry
                    assert r16(after,actor+0xe2)==13 and r32(after,actor+0xde)==0x1c1be
                    first=captured('before0000-workram.bin')
                    assert r16(first,actor+0xe4)==13 and r32(first,actor+0xde)==0x1e364
                    caller_evidence={'entry':'0x1c1ae','return':'0x1bed0','full_workram_bytes_equal':SIZE,
                        'return_stack_delta':4,'requested_state':13,'saved_fallthrough':'0x1c1be',
                        'following_dispatch_entry':'0x1e364','actor':hex(actor),'context':hex(ctx)}
                log=(directory/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:]
                body_count=shadow_count=effect_count=raw_body_count=0;sounds=[];owned_intervals=0;consumer_changes=[];render_words=Counter();multiple_render_intervals=[];timeline=[];last_state=None;task_calls=Counter()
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
                        if not line.startswith(('BODY ','SHADOW ','SOUND ','EFFECT ','TASKSTOP ','MATCHWAKE ','TASKRESUME ','SOUNDSTOP ','TASKCREATE ')):continue
                        values=[int(v,16) for v in re.findall(r'=(\w+)',line)]
                        if line.startswith('BODY '):recorded_order.append(('render',*values[:2]))
                        elif line.startswith('SHADOW '):recorded_order.append(('shadow',*values))
                        elif line.startswith('SOUND '):recorded_order.append(('sound',*values))
                        elif line.startswith('EFFECT '):recorded_order.append(('effect',*values))
                        else:
                            kind=line.split()[0];recorded_order.append((kind,*values));task_calls[kind]+=1
                    expected_order=[]
                    for e in r.events[:r.event_count]:
                        if e.kind==5:expected_order.append(('render',e.id,e.p1))
                        elif e.kind==9:expected_order.append(('shadow',e.id,e.p1,e.p2))
                        elif e.kind==1:expected_order.append(('sound',e.id))
                        elif e.kind==4:expected_order.append(('effect',e.id,e.p1,e.p2,e.p3))
                        elif capture.get('task_event_logs'):
                            names={2:'TASKSTOP',3:'MATCHWAKE',6:'TASKRESUME',7:'SOUNDSTOP',8:'TASKCREATE'}
                            if e.kind in names:expected_order.append((names[e.kind],e.id,*([e.address] if e.kind==8 else [])))
                    assert recorded_order==expected_order,('MAME ordered render/sound/effect events',directory.name,label,recorded_order,expected_order)
                    body_count+=len(bodies);raw_body_count+=len(raw_bodies);shadow_count+=len(shadows);effect_count+=len(effects);sounds.extend(commands);owned_intervals+=int(bool(after[actor-RAM+1]&64))
                    render_words.update(hex(word) for _,word in bodies)
                    if len(bodies)>2:multiple_render_intervals.append({'interval':index+1,'ordered_events':recorded_order})
                    state=(r32(after,actor+0xde),r16(after,actor+0xe2),r16(after,actor+0xe4),bool(after[actor-RAM+1]&64),r16(after,0x410090))
                    if state!=last_state or (registers['PC']==0x1be9a and r32(before,actor+0xde)==0x1e5ac and r16(after,ctx+0x12)<=1):
                        timeline.append({'interval':index+1,'next_entry':hex(state[0]),'requested_state':state[1],
                            'current_state':state[2],'possession':state[3],'match_state':state[4],
                            'counter12':r16(after,ctx+0x12),'ordered_events':recorded_order})
                    last_state=state
                captures.append({'passed':True,'capture':str(directory.relative_to(ROOT)),'capture_run_sha256':sha(directory/'run.json'),
                    'intervals':len(capture['intervals']),'sprite_queue_calls':body_count,'sprite_calls_by_render_word':dict(render_words),
                    'multiple_sprite_pair_intervals':multiple_render_intervals,'ground_shadow_calls':shadow_count,'effect_calls':effect_count,
                    'owned_ball_intervals':owned_intervals,'sound_commands':[hex(x) for x in sounds],
                    'workram_spans_last_interval':[[hex(lo),hex(hi)] for lo,hi in spans],
                    'workram_bytes_last_interval':sum(hi-lo for lo,hi in spans),'shared_sound_producer_bytes_per_interval':2046,
                    'external_audio_consumer_pointer':{'offset':'0x482..0x484','changes':consumer_changes,'native_preserves_input':True},
                    'render_argument_scope':'graphic, render word, projected XY, draw and sort words' if raw_body_count==body_count else 'graphic and render word; world coordinates are diagnostic logs',
                    'ordered_render_sound_effect_events_equal':True,'scope':'Natural unchanged MAME. Full saved RAM is retained; comparison covers keeper/context/ball/previous owner, listed shared state and sound packet RAM. Scheduler stacks, render/effect allocators and unrelated global scratch remain external.'})
                captures[-1].update(caller_evidence=caller_evidence,timeline=timeline,task_calls=dict(task_calls),
                    task_event_order_equal=True if capture.get('task_event_logs') else None)
    verify_source_snapshot(ROOT,hashes)
    report={'passed':True,'program_sha256':SHA,'total_cases_passed':sum(counts.values()),'original_instruction_cases':dict(counts),
        'memory_write_events':dict(writecounts),'unexpected_write_events':0,'event_argument_comparisons':dict(eventcounts),
        'branches':dict(branches),'complete_action_scenarios':flows,'independent_mame':captures,
        'animation_sequences':sequence_rows,'byte_turn_1fa78':{'cases_passed':counts['byte_turn_all_facings_and_preserved_highbytes'],'low_byte_mappings':turn_rows},
        'native_boundary_fixture':{'capture':'captures/keeper-approach-native-m10-boundary','provenance_sha256':sha(native/'provenance.json'),
            'provenance':'Actual M10 native host boundary, not original MAME capture; exact saved input is compared to original instructions.'},
        'sources_sha256':hashes,'sources_unchanged_during_run':True,
        'comparison':'All128KiB Work RAM except256 bounded stack scratch bytes and synthetic return word; original RTS/SP and ordered sound/render/shadow/effect arguments. Private1fa78 tests both actual team targets with every low byte and preserved high-byte classes; unused D-register clobbers are not claimed as C output.',
        'boundaries':{'event_bodies':'Only sound/task/effect/sprite allocator bodies are RTS event boundaries. Original movement, contact, ball claim, geometry, animation and caller instructions execute unchanged.',
            'end_of_action':'Catch count30 is decremented before drawing:29 overlay/body intervals, then one drawing-free RTS saving plain1e60a. Held-init runs only at the next original keeper dispatch.',
            'state13':'Ordinary state13 change selects1e364; packed0d01e60a directly enters held initialization with the same state number.',
            'mode2':'The initial mode2 branch stops at actual1ec66 after clearing actor flags5/7; its independent aerial action is not reconstructed here.',
            'same_team_contact':'Original2b0f0/2b01e entries retain explicit argument-bearing boundaries.',
            'renderer':'Approach body precedes contact and movement. A match-state conflict adds a second standingbody in the same interval. Catch submits directional balloverlay before body and no shadow; original cached projection fields are preserved.'},
        'limitations':['Raw integer fixtures prove stated arithmetic/branches, not game reachability.','Native M10 boundary input is labeled native fixture; it is not original MAME capture evidence.','No complete game, scheduler, F3 scene renderer or audio mix is claimed.']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'independent_mame':captures,'report':str(args.out)},indent=2))
if __name__=='__main__':main()
