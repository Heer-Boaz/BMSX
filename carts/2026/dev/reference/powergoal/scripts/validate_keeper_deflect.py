#!/usr/bin/env python3
"""Compare keeper deflection, caller timing, recoil and state9 with the ROM."""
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
from validate_keeper import ROOT,RAM,SIZE,ACTOR,CONTEXT,BALL,STACK,RETURN,SHA,Result,BallEffect,w16,w32,r16,r32,s16,event_tuple
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper-deflect/validation.json')
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/keeper-deflect-001')
    ap.add_argument('--skip-capture',action='store_true',help='Development only; report explicitly records missing independent capture')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a));q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    rng=random.Random(0x952162e);base=(ROOT/'captures/keeper-reaction-001/before-workram.bin').read_bytes()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    boundaries={0x1886:1,0x9e4:2,0xaee:3,0x52be:4,0x31a0:5,0x3220:9}
    for pc in boundaries:u.mem_write(pc,b'\x4e\x75')
    counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter();observed=[];writes=[];bad=[];external_stop=0
    allowed=[(STACK-256,STACK+4),(ACTOR,ACTOR+256),(CONTEXT,CONTEXT+58),(BALL,BALL+256),
        (0x4123c8,0x4124c8),(0x40fc94,0x40fc95),(0x410090,0x41011c),(0x41015d,0x41015e),
        (0x4106ea,0x4106ec),(0x410836,0x410838),(0x410870,0x410872),(0x411b84,0x411b92)]
    def reg(name):return u.reg_read(getattr(K,'UC_M68K_REG_'+name))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def code(uc,pc,size,user):
        if pc==external_stop:uc.emu_stop();return
        if pc in (0x2164c,0x21694,0x21716,0x216ca,0x216d8,0x216ec,0x216fa,0x21740,0x21746,
                  0x1c478,0x1c4ac,0x1c5fe,0x1c62c,0x1c858,0x1c97c,0x1cd94,0x1cdc8,0x2188e,0x1dfbc,0x1dfd4):branches[hex(pc)]+=1
        kind=boundaries.get(pc)
        if kind is None:return
        if kind<=3:observed.append((kind,gw(reg('A7')+4),0,0,0,0,0))
        elif kind==4:observed.append((kind,reg('D0')&65535,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,0,0))
        elif kind==9:observed.append((kind,reg('D0')&65535,gw(reg('A2')+6),gw(reg('A2')+8),0,0,0))
        else:observed.append((kind,reg('D0')&65535,reg('D0')>>16,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,reg('A0')&65535))
    def written(uc,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,written)
    def initial(side=1,human=0):
        b=bytearray(base);a=ACTOR;c=CONTEXT;team=0x413a48 if side else 0x4139c8
        b[a-RAM]=side;b[a+1-RAM]=0x21;w16(b,a+6,-6600 if side else 6600);w16(b,a+8,4096);w16(b,a+10,0)
        w16(b,a+0x40,26);w16(b,a+0xfa,31);w16(b,a+0x5e,128 if side else 0);w16(b,a+0xf0,0 if side else 128)
        w16(b,a+0x58,0xffff);w16(b,a+0x5a,0);w16(b,a+0x4c,0);w16(b,a+0x4e,0)
        w32(b,a+0xe6,0x218cc);w32(b,a+0xf6,0x226f0);w16(b,a+0xec,4)
        w16(b,a+0xe2,2);w16(b,a+0xe4,2);w32(b,a+0xde,0x1c45a);w32(b,a+0x66,team);b[team+0x16-RAM]=human
        b[c-RAM:c-RAM+58]=bytes(58);b[c+3-RAM]=0x40;w16(b,c+0x12,2);w16(b,c+0x26,26)
        b[BALL-RAM]=0x10|((1-side)<<6);w16(b,BALL+6,r16(b,a+6));w16(b,BALL+8,4096);w16(b,BALL+10,100)
        w16(b,BALL+0x20,128);w16(b,BALL+0x22,64);w16(b,BALL+0x3e,100)
        w32(b,0x411b8a,0x4123c8);w32(b,0x411b8e,0x4123c8)
        w16(b,0x410090,0);b[0x410126-RAM]=0;b[0x40f7b5-RAM]&=0xbf;w16(b,0x40e860,0);w16(b,0x408114,0);w16(b,0x40fc48,2)
        return b
    def compare(group,entry,b,n,result,dispatch=False):
        nonlocal external_stop
        external_stop=result.external_entry;observed.clear();writes.clear();bad.clear();u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91a23456)
        for i in (0,1,3,4):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0x1234abcd)
        u.reg_write(K.UC_M68K_REG_A2,ACTOR);u.reg_write(K.UC_M68K_REG_A6,CONTEXT);u.reg_write(K.UC_M68K_REG_A5,0x410000)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        stop=0x1bed0 if dispatch else RETURN
        try:u.emu_start(entry,stop,count=2000000)
        except U.UcError as error:raise AssertionError((group,counts[group],hex(entry),hex(reg('PC')),str(error))) from error
        assert reg('PC')==(external_stop or stop),(group,counts[group],'PC',hex(reg('PC')),hex(external_stop or stop))
        assert not bad,(group,counts[group],'write bounds',bad)
        actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(n)
        wanted[STACK-RAM-256:STACK-RAM+4]=actual[STACK-RAM-256:STACK-RAM+4]
        if actual!=wanted:
            differences=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if actual[i]!=wanted[i]]
            raise AssertionError((group,counts[group],hex(entry),'RAM',differences[:25]))
        expected=[event_tuple(e) for e in result.events[:result.event_count]]
        assert observed==expected,(group,counts[group],hex(entry),'events',observed,expected)
        if not external_stop:assert reg('A7')==STACK+(0 if dispatch else 4),(group,'SP')
        counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(observed)
    names=('recovered_keeper','recovered_keeper_animation','recovered_contact','recovered_ball_launch','recovered_ball_control',
           'recovered_movement','recovered_player','recovered_geometry','recovered_walk_animation','recovered_sound_commands')
    sources=[ROOT/'logic'/f'{name}.c' for name in names]
    hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_keeper.py',ROOT/'scripts/validate_sound_commands.py'])
    flows=[];mame={'passed':False,'not_run':True}
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-deflect-') as tmp:
        so=Path(tmp)/'keeper.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_keeper_deflect.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr];lib.powergoal_keeper_deflect.restype=Result
        lib.powergoal_keeper_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_continue.restype=Result
        lib.powergoal_keeper_tick.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_tick.restype=Result
        lib.powergoal_tick_ball_core.argtypes=[ptr,tab];lib.powergoal_tick_ball_core.restype=BallEffect
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        def case(group,entry,b,dispatch=False):
            n=(C.c_uint8*SIZE).from_buffer_copy(b)
            if entry==0x2162e:r=lib.powergoal_keeper_deflect(n,ACTOR,CONTEXT,program)
            elif dispatch:r=lib.powergoal_keeper_tick(n,ACTOR,CONTEXT,program,q15)
            else:r=lib.powergoal_keeper_continue(n,ACTOR,CONTEXT,entry,program,q15)
            compare(group,0x1be9a if dispatch else entry,b,n,r,dispatch);return bytearray(n),r
        for side in (0,1):
            for mode in (0,0x40,0x41,0x44,0xff):
                for seed in range(256):
                    b=initial(side);b[CONTEXT+3-RAM]=mode;b[0x408115-RAM]=seed
                    w16(b,BALL+0x22,(0,23,24,25,0x7fff,0x8000,0xffff)[seed%7]);w16(b,BALL+10,rng.randrange(65536))
                    w16(b,ACTOR+10,rng.randrange(65536));case('deflection_all_seed_bytes',0x2162e,b)
        for seed in range(256):
            for angle in (0,0x7f,0x80,0xff,0x1234,0x8000,0xffff):
                b=initial(seed&1);b[CONTEXT+0x32-RAM]=1 if seed&1 else 255;b[0x408115-RAM]=seed
                w16(b,ACTOR+0xf0,angle);w16(b,BALL+10,rng.randrange(65536));case('redirected_deflection_angle_word',0x2162e,b)
        for entry,immediate in ((0x1c45a,False),(0x1c598,True),(0x1c82a,False),(0x1c964,True)):
            for side in (0,1):
                for forced in (0,1):
                    for seed in range(16):
                        if entry in (0x1c82a,0x1c964) and not forced:continue
                        b=initial(side);b[CONTEXT+0x37-RAM]=forced;b[0x408115-RAM]=seed
                        n,r=case('original_caller_deflection_timing',entry,b)
                        assert not r.external_entry and r.next_entry==(0x1cbea if immediate else 0x1cbd0)
                        assert r16(n,CONTEXT+0x12)==(1 if immediate else 2)
        print('Deflection leaf/callers passed:',sum(counts.values()),flush=True)
        for side in (0,1):
            for lod in (0,1,2):
                for facing in range(0,256,32):
                    b=initial(side);w16(b,ACTOR+0x5e,facing);w16(b,0x40fc48,lod);b[CONTEXT+0x37-RAM]=1
                    b,r=case('complete_recoil_and_getup',0x1c45a,b);trace=[]
                    for update in range(120):
                        b,r=case('complete_recoil_and_getup',0,b,True)
                        trace.append({'update':update+1,'entry':hex(r.next_entry),'state':r16(b,ACTOR+0xe2),
                            'counter':r16(b,CONTEXT+0x12),'table':hex(r32(b,ACTOR+0xe6)),
                            'events':[event_tuple(e) for e in r.events[:r.event_count]]})
                        assert not r.external_entry,(side,lod,facing,trace[-1])
                        if r16(b,ACTOR+0xe2)==9:break
                    else:raise AssertionError(('recoil never reached state9',side,lod,facing))
                    assert sum(sum(e[0]==9 for e in row['events']) for row in trace)==30
                    if lod==2 and facing in (0,128):flows.append({'team':side,'lod':lod,'facing':facing,'trace':trace})
        for i in range(420):
            b=initial(i&1);w32(b,ACTOR+0xde,0x1cbea);w16(b,ACTOR+0x58,0);w16(b,ACTOR+0x5a,2);w32(b,ACTOR+0xe6,0x21fcc)
            w16(b,CONTEXT+0x12,(0,1,28,29,30,31,0x7fff,0x8000,0xffff)[i%9]);w16(b,CONTEXT+0x26,(0,3,4,5,0x7fff,0x8000,0xffff)[i%7])
            b[BALL-RAM]=(0x80,0x20)[i&1];w32(b,0x411b8a,ACTOR if i%3==0 else 0x4123c8)
            case('recoil_takeover_timer_boundaries',0x1cbea,b)
        for i in range(1200):
            b=initial(i&1,(i>>1)&1);b[ACTOR-RAM]|=rng.choice((0,0x20,0x80,0xa0));b[BALL-RAM]=rng.choice((0,0x10,0x20,0x40,0x60,0x80,0xc0))
            w16(b,BALL+6,rng.choice((-7200,-7100,-6600,-4000,0,4000,6600,7100,7200)));w16(b,BALL+8,rng.randrange(2500,5700))
            w16(b,BALL+0x22,rng.choice((0,16,24,31,32,64,100)));w16(b,0x411b88,rng.choice((0,1,10,0xffff)))
            w16(b,0x411b84,rng.choice((-7000,-6600,-3000,0,3000,6600,7000)));w16(b,0x411b86,rng.randrange(3300,4900))
            b[0x40f7b5-RAM]=(b[0x40f7b5-RAM]&0xbf)|(64 if i%5==0 else 0)
            entry=(0x1de34,0x1de46,0x1deaa,0x1deda,0x1df32,0x1df4a,0x1df94,0x1dfcc,0x1dfe4)[i%9]
            case('state9_original_decisions',entry,b)
        # Autonomous recovery is allowed to see the moving ball; every keeper
        # interval is compared again to the original on that exact input RAM.
        for side in (0,1):
            b=initial(side);w16(b,ACTOR+0x5e,0 if side else 128);b[CONTEXT+0x37-RAM]=1
            b,r=case('deflection_to_normal',0x1c45a,b);trace=[]
            for update in range(240):
                b,r=case('deflection_to_normal',0,b,True)
                trace.append({'update':update+1,'entry':hex(r.next_entry),'state':r16(b,ACTOR+0xe2),'external':hex(r.external_entry)})
                if r.external_entry:break
                if r16(b,ACTOR+0xe4)==1:break
                n=(C.c_uint8*SIZE).from_buffer_copy(b);lib.powergoal_tick_ball_core(n,q14);b=bytearray(n)
            assert not r.external_entry and r16(b,ACTOR+0xe4)==1,('did not reenter normal dispatch',side,trace[-5:])
            flows.append({'team':side,'scenario':'ball advances between independently compared keeper intervals','trace':trace})
        print('Keeper deflection/recovery original comparisons passed:',sum(counts.values()),flush=True)
        if not args.skip_capture:
            directory=args.capture.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete']
            def captured(name):
                p=directory/name;value=p.read_bytes();assert hashlib.sha256(value).hexdigest()==capture['sha256'][name];return value
            rows=[('leaf',capture['leaf_before_registers'],capture['leaf_after_registers'])]+[(f'{i:04d}',row['before_registers'],row['after_registers']) for i,row in enumerate(capture['intervals'])]
            log=(directory/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:]
            body_count=shadow_count=0;sounds=[]
            for index,(label,registers,after_registers) in enumerate(rows):
                bef='leafbefore' if label=='leaf' else 'before'+label;aft='leafafter' if label=='leaf' else 'after'+label
                before=captured(bef+'-workram.bin');after=captured(aft+'-workram.bin');shared=captured(bef+'-shared.bin');after_shared=captured(aft+'-shared.bin')
                actor=registers['A2'];ctx=registers['A6'];n=(C.c_uint8*SIZE).from_buffer_copy(before)
                if label=='leaf':r=lib.powergoal_keeper_deflect(n,actor,ctx,program)
                elif registers['PC']==0x1be9a:r=lib.powergoal_keeper_tick(n,actor,ctx,program,q15)
                else:r=lib.powergoal_keeper_continue(n,actor,ctx,registers['PC'],program,q15)
                assert not r.external_entry,(label,hex(r.external_entry))
                want=bytearray(n);sound=SoundContext();load_sound(sound,want,shared)
                commands=[e.id for e in r.events[:r.event_count] if e.kind==1]
                for command in commands:assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),command)>=0
                save_sound(sound,want);assert bytes(sound.shared)==after_shared,('MAME shared sound RAM',label)
                spans=[(actor,actor+256),(ctx,ctx+58),(BALL,BALL+256),(0x40fc94,0x40fc95),(0x41009c,0x41011c),
                       (0x41015d,0x41015e),(0x410836,0x410838),(0x411b84,0x411b92),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
                for lo,hi in spans:
                    if want[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                        diff=[(hex(i+RAM),before[i],want[i],after[i]) for i in range(lo-RAM,hi-RAM) if want[i]!=after[i]]
                        raise AssertionError(('MAME scoped RAM',label,diff[:25]))
                if label!='leaf':
                    segment=segments[index-1]
                    assert commands==[int(v,16) for v in re.findall(r'^SOUND ID=([0-9A-Fa-f]+)',segment,re.M)],('MAME sound order',label)
                    bodies=[tuple(int(v,16) for v in row) for row in re.findall(r'^BODY ID=(\w+) WORD=(\w+) X=(\w+) Y=(\w+)',segment,re.M)]
                    shadows=[tuple(int(v,16) for v in row) for row in re.findall(r'^SHADOW ID=(\w+) X=(\w+) Y=(\w+)',segment,re.M)]
                    # These routines draw before moving; recovery body/shadow
                    # world positions are both the input actor coordinates.
                    expected_body=[(e.id,e.p1,r16(before,actor+6),r16(before,actor+8)) for e in r.events[:r.event_count] if e.kind==5]
                    expected_shadow=[(e.id,e.p1,e.p2) for e in r.events[:r.event_count] if e.kind==9]
                    assert bodies==expected_body,('MAME body arguments',label,bodies,expected_body)
                    assert shadows==expected_shadow,('MAME shadow arguments',label,shadows,expected_shadow)
                    body_count+=len(bodies);shadow_count+=len(shadows)
                sounds.extend(commands)
            mame={'passed':True,'capture':str(directory.relative_to(ROOT)),'capture_run_sha256':sha(directory/'run.json'),
                'leaf_return_pc':hex(capture['leaf_after_registers']['PC']),'intervals':len(capture['intervals']),
                'body_calls':body_count,'ground_shadow_calls':shadow_count,'sound_commands':[hex(x) for x in sounds],
                'compared_workram_spans':[[hex(lo),hex(hi)] for lo,hi in spans],
                'workram_bytes_per_interval':sum(hi-lo for lo,hi in spans),'shared_sound_bytes_per_interval':2048,
                'render_arguments_and_timing_equal':True,
                'excluded':'Original scheduler stack, sprite queues/background VRAM allocator and unrelated global scratch; full F3 rendering is not asserted.'}
    verify_source_snapshot(ROOT,hashes)
    report={'passed':True,'program_sha256':SHA,'total_cases_passed':sum(counts.values()),'original_instruction_cases':dict(counts),
        'memory_write_events':dict(writecounts),'unexpected_write_events':0,'event_argument_comparisons':dict(eventcounts),
        'branches':dict(branches),'flows':flows,'independent_mame':mame,'sources_sha256':hashes,'sources_unchanged_during_run':True,
        'comparison':'All128KiB Work RAM except256 bounded stack scratch bytes and synthetic return word; original RTS/SP and ordered sound/render/shadow arguments.',
        'boundaries':{'1886,9e4,aee,52be,31a0,3220':'External sound/task/effect/renderer bodies replaced by RTS. Original decisions, movement, ball arithmetic, body interpreter, camera4580/4716 and caller instructions execute unchanged.',
          'ground_shadow':'C returns original graphic3d5 and pre-move worldXY; camera projection and background queue writes stay renderer-owned. The original projection still executes in the instruction oracle.',
          'state9':'Returns through original next-state dispatch. Unknown loose-ball/dive/control states remain explicit original addresses.'},
        'limitations':['No full goalkeeper reconstruction, full F3 renderer, scheduler or audio mixing is claimed.','Directed raw integer fixtures prove arithmetic and branching, not gameplay reachability.']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'independent_mame':mame,'report':str(args.out)},indent=2))

if __name__=='__main__':main()
