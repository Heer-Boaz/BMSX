#!/usr/bin/env python3
"""Compare keeper state5/state7 against unchanged original MC68020 instructions.

Only external allocation/audio/task service bodies are intercepted. The new
route, its called geometry/contact/animation/movement instructions and actual
outer dispatch are executed from the supplied original ROM.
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
from validate_keeper import ROOT,RAM,SIZE,BALL,STACK,RETURN,SHA,Result,w16,w32,r16,r32,event_tuple
from validate_keeper_state6 import State,StateResult
from validation_provenance import source_snapshot,verify_source_snapshot

ACTOR=0x412dc8
CONTEXT=0x40a73c
OWNER=0x4130c8

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper-route/validation.json')
    ap.add_argument('--capture',type=Path,action='append',default=[])
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()
    assert hashlib.sha256(rom).hexdigest()==SHA
    base=(ROOT/'captures/native-m14-boundaries/neutral-at-boundary-workram.bin').read_bytes()
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    counts=Counter();eventcounts=Counter();writecounts=Counter();visited=Counter();externalcounts=Counter()
    events=[];writes=[];bad=[];allowed=[];external_stop=0
    boundaries={0x1886:1,0x9e4:2,0xaee:3,0x52be:4,0x31a0:5,0xa36:6,0x1a4e:7,0xa8a:8,0x3220:9,0xb8a:10}
    def reg(name):return u.reg_read(getattr(K,'UC_M68K_REG_'+name))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def code(uc,pc,size,user):
        if pc==external_stop:uc.emu_stop();return
        if pc in (0x1d85e,0x1d870,0x1d894,0x1d8be,0x1d8d8,0x1d8de,0x1d8ea,0x1d8f0,0x1d900,0x1d90a,
                  0x1da62,0x1da6e,0x1da7e,0x1da86,0x1da96,0x22b32,0x22b52,0x22b74,0x22b9a,
                  0x1dd96,0x1dda0,0x1ddd6,0x1de06,0x1de14,0x1de24):visited[hex(pc)]+=1
        kind=boundaries.get(pc)
        if kind is None:return
        sp=reg('A7');ret=gl(sp)
        if kind in (1,2,3,6,7):events.append((kind,gw(sp+4),0,0,0,0,0))
        elif kind==4:events.append((kind,reg('D0')&65535,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,0,0))
        elif kind==8:events.append((kind,gw(sp+4),0,0,0,0,gl(sp+6)))
        elif kind==9:events.append((kind,reg('D0')&65535,gw(reg('A2')+6),gw(reg('A2')+8),0,0,0))
        elif kind==10:raise AssertionError('New keeper route unexpectedly calls callback service')
        else:events.append((kind,reg('D0')&65535,reg('D0')>>16,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,reg('A0')&65535))
        uc.reg_write(K.UC_M68K_REG_A7,sp+4);uc.reg_write(K.UC_M68K_REG_PC,ret)
    def written(uc,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,written)
    names=('recovered_keeper_route','recovered_keeper_state6','recovered_keeper','recovered_keeper_animation',
           'recovered_contact','recovered_ball_launch','recovered_ball_control','recovered_movement','recovered_player','recovered_geometry','recovered_walk_animation')
    sources=[ROOT/'logic'/f'{name}.c' for name in names]
    hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_keeper.py',ROOT/'scripts/validate_keeper_state6.py',ROOT/'scripts/capture_keeper_route.py'])
    chains=[];captured=[];rng=random.Random(0x1d85e)
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-route-') as tmp:
        so=Path(tmp)/'keeper.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        for name in ('powergoal_keeper_route_continue','powergoal_keeper_state10_continue','powergoal_keeper_continue'):
            f=getattr(lib,name);f.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];f.restype=Result
        lib.powergoal_keeper_tick.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_tick.restype=Result
        lib.powergoal_keeper_state6_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,C.POINTER(State),C.c_uint32,ptr,tab]
        lib.powergoal_keeper_state6_continue.restype=StateResult
        def execute(b,entry,dispatch=False,actor=ACTOR,context=CONTEXT):
            n=(C.c_uint8*SIZE).from_buffer_copy(b)
            if dispatch:r=lib.powergoal_keeper_tick(n,actor,context,program,q15);entry=r.external_entry
            else:r=Result();r.external_entry=entry
            if entry:
                prefix=list(r.events[:r.event_count])
                r=lib.powergoal_keeper_route_continue(n,actor,context,entry,program,q15)
                if r.external_entry==entry:
                    r=lib.powergoal_keeper_state6_continue(n,actor,context,entry,C.byref(State(OWNER)),0,program,q15).keeper
                if r.external_entry==entry:r=lib.powergoal_keeper_state10_continue(n,actor,context,entry,program,q15)
                if r.external_entry==entry:r=lib.powergoal_keeper_continue(n,actor,context,entry,program,q15)
                if prefix:
                    existing=list(r.events[:r.event_count]);r.event_count=len(prefix)+len(existing)
                    for i,e in enumerate(prefix+existing):r.events[i]=e
            return bytearray(n),r
        def case(group,entry,b,dispatch=False,actor=ACTOR,context=CONTEXT):
            nonlocal external_stop,allowed
            n,r=execute(b,entry,dispatch,actor,context);external_stop=r.external_entry
            events.clear();writes.clear();bad.clear();u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
            allowed=[(STACK-256,STACK+4),(actor,actor+256),(context,context+58),(BALL,BALL+256),
              (0x4123c8,0x4139c8),(0x40fc94,0x40fc95),(0x410090,0x41011c),(0x41015d,0x41015e),
              (0x41033b,0x41033c),(0x4106ea,0x4106ec),(0x410770,0x4107a4),(0x410836,0x410838),(0x410870,0x410872),(0x411b84,0x411b92)]
            for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91a23456 ^ (i*0x1234))
            for i in (0,1,3,4):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),OWNER if i==3 else 0x1234abcd)
            u.reg_write(K.UC_M68K_REG_A2,actor);u.reg_write(K.UC_M68K_REG_A6,context);u.reg_write(K.UC_M68K_REG_A5,0x410000)
            u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
            stop=0x1bed0 if dispatch else RETURN
            try:u.emu_start(0x1be9a if dispatch else entry,stop,count=2000000)
            except U.UcError as error:raise AssertionError((group,counts[group],hex(entry),hex(reg('PC')),str(error))) from error
            assert not bad,(group,counts[group],'write bounds',bad,hex(reg('PC')))
            assert reg('PC')==(external_stop or stop),(group,counts[group],'PC',hex(reg('PC')),hex(external_stop or stop))
            actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(n)
            wanted[STACK-RAM-256:STACK-RAM+4]=actual[STACK-RAM-256:STACK-RAM+4]
            if actual!=wanted:
                diff=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if actual[i]!=wanted[i]]
                raise AssertionError((group,counts[group],hex(entry),'RAM',diff[:24]))
            expected=[event_tuple(e) for e in r.events[:r.event_count]]
            assert events==expected,(group,counts[group],'ordered original events',events,expected)
            if external_stop:
                externalcounts[hex(external_stop)]+=1
                if external_stop in (0x2b0f0,0x2b01e):
                    assert tuple(reg(k)&65535 for k in ('D0','D1','D2'))==(r.external_d0,r.external_d1,r.external_d2),(group,'launch registers')
            else:assert reg('A7')==STACK+(0 if dispatch else 4),(group,'SP')
            for name,value in [('A2',actor),('A5',0x410000),('A6',context)]:assert reg(name)==value,(group,name)
            counts[group]+=1;eventcounts[group]+=len(events);writecounts[group]+=len(writes)
            return n,r
        def initial(side=0):
            b=bytearray(base);a=ACTOR;c=CONTEXT;team=0x413a48 if side else 0x4139c8
            b[a-RAM]=0xa0|side;b[a+1-RAM]=0x21;w16(b,a+6,-0x1a00 if side else 0x1a00);w16(b,a+8,0x1000);w16(b,a+10,0)
            w16(b,a+0x40,26);w16(b,a+0x58,0xffff);w16(b,a+0x5a,0);w16(b,a+0x5e,128 if side else 0)
            w16(b,a+0xec,4 if side else 0);w16(b,a+0xe2,5);w16(b,a+0xe4,5);w32(b,a+0xde,0x1d85e);w32(b,a+0x66,team)
            b[team+0x16-RAM]=0;b[c-RAM:c-RAM+58]=bytes(58);b[c+3-RAM]=1
            w16(b,a+0x4c,0);w16(b,a+0x4e,0);w16(b,a+0x50,0x1234);w16(b,a+0x52,0x1000);w32(b,a+0xe6,0x21988)
            w16(b,0x40fc48,2);w16(b,0x410090,0);w16(b,0x411b9c,6);b[0x410126-RAM]=0;b[0x40f7b5-RAM]&=0xbf
            b[OWNER-RAM]=1-side;b[OWNER+1-RAM]=0x21;w32(b,0x411b8a,OWNER);w32(b,0x411b8e,OWNER)
            b[BALL-RAM]=(1-side)<<6;w16(b,BALL+6,(-0x1900 if side else 0x1900));w16(b,BALL+8,0x1100)
            w16(b,BALL+10,0);w16(b,BALL+0x20,0);w16(b,BALL+0x22,25);w16(b,BALL+0x3e,0xffff)
            return b
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for dx,dy in [(0,0),(1,0),(0,1),(16,16),(17,16),(16,17),(-17,16),(16,-17),(-17,-16),
                              (0x7fff,0x7fff),(0x8000,0),(0x8000,0x8000),(0xffff,0x8000)]:
                    for flags in (0,0x20,0x80,0xa0):
                        b=initial(side);w16(b,0x40fc48,lod);b[ACTOR-RAM]=side|flags
                        w16(b,BALL+6,r16(b,ACTOR+6)+dx);w16(b,BALL+8,r16(b,ACTOR+8)+dy)
                        # Contact disabled so direction word-wrap is the only changed input.
                        b[0x410126-RAM]=1;case('entry_flags_LOD_direction_wordwrap',0x1d85e,b)
        for match in (0,1,2,3,5,0x7fff,0x8000,0xffff):
            for flags in (0,1,0x40,0x80,0xc0):
                for pending in (0,1,255):
                    b=initial();w16(b,0x410090,match);b[ACTOR+1-RAM]=flags;b[CONTEXT+0x35-RAM]=pending
                    case('match_gate_before_contact_and_genuine_RTS',0x1d85e,b)
        for difficulty in (0,9,10,11,0x7fff,0x8000,0xffff):
            for human in (0,1,255):
                for bit6 in (0,0x40):
                    for x in (0,0x16ff,0x1700,0x17ff,0x1800,0x1bff,0x1c00,0x1c01,0x8000,0xe400,0xe401,0xe800,0xe801,0xe900,0xffff):
                        for y in (0x6ff,0x700,0x1900,0x1901,0x8000):
                            b=initial();w16(b,0x411b9c,difficulty);b[0x4139de-RAM]=human;b[0x40f7b5-RAM]=bit6
                            w16(b,BALL+6,x);w16(b,BALL+8,y);case('area_signed_difficulty_human_bit6_inclusive_XY',0x1da62,b)
        for side in (0,1):
            for team in (0,1):
                for height in (0,0x60,0x61,0x21f,0x220,0x8000,0xffff):
                    for speed in (0,0x27,0x28,0x29,0x37,0x38,0xffff):
                        b=initial(side);b[BALL-RAM]=team<<6;w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8));w16(b,BALL+10,height);w16(b,BALL+0x22,speed)
                        b[ACTOR-RAM]&=0xdf;case('original_contact_claim_or_explicit_clearance_launch',0x1d8d8,b)
        for pending in (0,1,255):
            for actorowns in (0,0x40):
                for ballowns in (0,0x80):
                    b=initial();b[CONTEXT+0x35-RAM]=pending;b[ACTOR+1-RAM]=actorowns;b[BALL-RAM]=ballowns
                    case('ordered_pending_possession_other_owner_returns',0x1d8ea,b)
        for angle in range(256):
            for speed in (0,1,26,0x7fff,0x8000,0xffff):
                b=initial();w16(b,ACTOR+0x5e,angle);w16(b,ACTOR+0x40,speed);case('chase_movement_full_angle_signed_speed',0x1da96,b)
        for i in range(512):
            b=initial(i&1)
            for a in (ACTOR+6,ACTOR+8,BALL+6,BALL+8,ACTOR+0x40,0x411b9c):w16(b,a,rng.randrange(65536))
            b[0x410126-RAM]=1;case('direction_and_area_random_word_inputs',0x1d85e,b)
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                b=initial(side);w16(b,0x40fc48,lod);w16(b,ACTOR+0xe2,7);w16(b,ACTOR+0xe4,5)
                records=[]
                for step in range(200):
                    b,r=case('state7_full_original_dispatch_animation',0x1be9a,b,True)
                    records.append({'step':step+1,'entry':hex(r32(b,ACTOR+0xde)),'state':r16(b,ACTOR+0xe2),
                                    'frame_index':r16(b,ACTOR+0x58),'countdown':r16(b,ACTOR+0x5a),
                                    'graphics':[e.id for e in r.events[:r.event_count] if e.kind==5]})
                    if r16(b,ACTOR+0xe2)==1:break
                assert step<199
                chains.append({'name':'state7_animation','side':side,'lod':lod,'intervals':records})
        # Exact native fixture proves the old boundary's caller/dispatch and
        # does not relabel this host RAM as natural MAME execution.
        original_before=(ROOT/'captures/native-m14-boundaries/neutral-before-next-attempt-workram.bin').read_bytes()
        assert (r32(original_before,ACTOR+0xde),r16(original_before,ACTOR+0xe2),r16(original_before,ACTOR+0xe4))==(0x1c29c,5,1)
        n,r=case('retained_native_boundary_real_dispatch',0x1be9a,base,True)
        n2,r2=case('retained_native_state_request_before_dispatch',0x1be9a,original_before,True)
        caller,cr=case('original_caller_requests_state5',0x1c23a,original_before)
        assert (r16(caller,ACTOR+0xe2),r32(caller,ACTOR+0xde),r16(caller,ACTOR+0xe4))==(5,0x1c29c,1)
        assert not r.external_entry and not r2.external_entry
        native_evidence={'classification':'Native fixture, not original MAME capture','actor':hex(ACTOR),'context':hex(CONTEXT),
          'caller':'0x1c28c','caller_return':'0x1c29a','dispatch_entry':'0x1be9a','table':'0x1bef0','state':5,
          'before_entry':'0x1c29c','before_e4':1,'resolved_entry':'0x1d85e','after_entry':hex(r.next_entry),
          'fixture_sha256':sha(ROOT/'captures/native-m14-boundaries/neutral-at-boundary-workram.bin'),
          'first_interval_actor_hex':bytes(n[ACTOR-RAM:ACTOR-RAM+256]).hex()}
        # Consecutive state5 claim -> genuine state5 recovery -> held entry13.
        for side in (0,1):
            for lod in (0,1,2):
                b=initial(side);w16(b,0x40fc48,lod);w16(b,BALL+6,r16(b,ACTOR+6));w16(b,BALL+8,r16(b,ACTOR+8));w16(b,ACTOR+0xe4,1)
                records=[]
                for step in range(160):
                    b,r=case('state5_claim_recovery_to_held_dispatch',0x1be9a,b,True)
                    assert not r.external_entry
                    records.append({'step':step+1,'entry':hex(r.next_entry),'state':r16(b,ACTOR+0xe2),
                                    'match':r16(b,0x410090),'events':[event_tuple(e) for e in r.events[:r.event_count]]})
                    if r.next_entry==0x0d01e60a:break
                assert step<159
                chains.append({'name':'state5_claim_to_held','side':side,'lod':lod,'intervals':records})
        for path in (args.capture or [ROOT/'captures/keeper-route-002']):
            path=path.resolve()
            run=json.loads((path/'run.json').read_text());assert run['complete'] and run['program_sha256']==SHA
            for rel,digest in run['sha256'].items():assert sha(path/rel)==digest,(path,rel)
            caller_before=(path/'caller-workram.bin').read_bytes();caller_after=(path/'callerafter-workram.bin').read_bytes()
            caller_expected=bytearray(caller_before);ca=run['caller_before_registers']['A2']
            w16(caller_expected,ca+0xe2,5);w32(caller_expected,ca+0xde,0x1c29c)
            assert caller_expected==caller_after,('Natural caller footprint',path)
            assert run['caller_before_registers']['PC']==0x1c28c and run['caller_after_registers']['PC']==0x1bed0
            checks=0
            for index,row in enumerate(run['intervals']):
                before=(path/f'before{index:04d}-workram.bin').read_bytes();after=(path/f'after{index:04d}-workram.bin').read_bytes()
                a=row['before_registers']['A2'];c=row['before_registers']['A6'];pc=row['before_registers']['PC']
                n,r=case('natural_MAME_state5_intervals',pc,before,pc==0x1be9a,a,c)
                wanted=bytearray(n);actual=bytearray(after)
                # Actual task/audio/sprite service bodies are represented as
                # calls, not emulated scheduler/video allocations. Compare the
                # complete actor/context/ball/global core footprint explicitly.
                spans=[(a,a+256),(c,c+58),(BALL,BALL+256),(0x4123c8,0x4139c8),
                       (0x40fc94,0x40fc95),(0x410090,0x41011c),(0x41015d,0x41015e),(0x411b84,0x411b92)]
                for lo,hi in spans:assert wanted[lo-RAM:hi-RAM]==actual[lo-RAM:hi-RAM],('MAME',index,hex(lo))
                got=[event_tuple(e) for e in r.events[:r.event_count]]
                kinds={'BODY':5,'SOUND':1,'TASKSTOP':2,'MATCHWAKE':3,'TASKRESUME':6,'SOUNDSTOP':7,'TASKCREATE':8}
                observed=[((5,e['id'],e['word'],e['px'],e['py'],e['draw'],e['sort']) if e['kind']=='BODY' else (kinds[e['kind']],e['id'],0,0,0,0,e.get('target',0))) for e in row['events'] if e['kind'] in kinds]
                assert got==observed,('MAME events',index,got,observed)
                checks+=1
            captured.append({'capture':str(path.relative_to(ROOT)),'intervals':checks,'run_sha256':sha(path/'run.json'),
              'first_frame':r16((path/'before0000-workram.bin').read_bytes(),0x408114),
              'last_frame':r16((path/f'after{checks-1:04d}-workram.bin').read_bytes(),0x408114),
              'caller_PC':'0x1c28c','caller_return':'0x1bed0','caller_only_state_and_continuation_writes':True,
              'events':run['event_counts'],'verified_capture_files':len(run['sha256']),
              'comparison':'Each interval independently compared with unchanged original ROM instructions and natural MAME core RAM footprint; every31a0 queue argument and ordered task/audio call compared.'})
    verify_source_snapshot(ROOT,hashes)
    report={'passed':True,'program_sha256':SHA,'source_hashes':hashes,'cases':sum(counts.values()),'groups':dict(counts),
      'method':'Unmodified MC68020 ROM execution; exact full128KiB RAM outside private oracle stack, ordered events, true entry/RTS/dispatch and external argument comparison.',
      'stack_exclusion':[hex(STACK-256),hex(STACK+4)],'write_events':dict(writecounts),'events':dict(eventcounts),
      'visited_blocks':dict(visited),'external_boundaries':dict(externalcounts),'native_boundary':native_evidence,
      'chains':chains,'natural_captures':captured,'scope':['state5 loose-ball direction/contact/area/movement','original state7 clearance animation',
          'genuine deferred state changes and shared state5 recovery','no source-ROM patches','no full-scheduler or F3 pixel equality claim'],
      'not_recovered_here':['same-team original contact ball-launch calls2b0f0/2b01e remain explicit boundaries','other keeper state families']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':report['cases'],'groups':dict(counts),'natural_captures':captured,'output':str(args.out)},indent=2))

if __name__=='__main__':main()
