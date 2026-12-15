#!/usr/bin/env python3
"""Original MC68020 oracle for keeper state6 and its reached state5 recovery.

The ROM is never patched. External task/audio/sprite bodies are intercepted at
their real call entry; all recovered instruction bytes execute unchanged.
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
from validate_keeper import ROOT,RAM,SIZE,ACTOR,CONTEXT,BALL,STACK,RETURN,SHA,Result,w16,w32,r16,r32,event_tuple
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot

VICTIM=0x4125c8
class State(C.Structure):
    _fields_=[('a3',C.c_uint32)]
class Draw(C.Structure):
    _fields_=[('actor',C.c_uint32)]+[(k,C.c_uint16) for k in ('x','y','height','reserved')]
class StateResult(C.Structure):
    _fields_=[('keeper',Result),('handled',C.c_uint16),('finished',C.c_uint16),('draw_sources',Draw*16)]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/keeper-state6/validation.json')
    ap.add_argument('--capture',type=Path,action='append')
    ap.add_argument('--skip-capture',action='store_true',help='Development only; explicitly unproved natural execution')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    native=ROOT/'captures/goal-keeper-native-m12-boundaries'
    base=(native/'held8-boundary-workram.bin').read_bytes()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    boundaries={0x1886:1,0x9e4:2,0xaee:3,0x52be:4,0x31a0:5,0x3220:9,0xa36:6,0x1a4e:7,0xa8a:8,0xb8a:10}
    counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter()
    observed=[];draws=[];writes=[];bad=[];external_stop=0;allowed=[];callback_mask=0
    def reg(name):return u.reg_read(getattr(K,'UC_M68K_REG_'+name))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def code(uc,pc,size,user):
        if pc==external_stop:uc.emu_stop();return
        if pc in (0x1daac,0x1dae2,0x1db0c,0x1db50,0x1db68,0x1db98,0x1dba8,0x1dbc4,0x1dbda,
                  0x1dc02,0x1dc18,0x1dc46,0x1dc62,0x1dc96,0x1dcce,0x1dcf8,0x1dd26,0x1dd62,0x1dd7e,
                  0x1d914,0x1d96e,0x1d9ec,0x1da04,0x1da12,0x1da52,0x21380,0x21098,0x1c2d6,
                  0x1e006,0x1e018,0x1e066,0x1e07c,0x1e0c0,0x1e0e0,0x1e0fa,0x1e134,0x1e176):branches[hex(pc)]+=1
        kind=boundaries.get(pc)
        if kind is None:return
        sp=reg('A7');ret=gl(sp)
        if kind in (1,2,3,6,7):observed.append((kind,gw(sp+4),0,0,0,0,0))
        elif kind==10:
            task=gw(sp+4);observed.append((kind,task,(callback_mask>>task)&1 if task<32 else 0,0,0,0,reg('A3')))
        elif kind==4:observed.append((kind,reg('D0')&65535,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,0,0))
        elif kind==8:observed.append((kind,gw(sp+4),0,0,0,0,gl(sp+6)))
        elif kind==9:observed.append((kind,reg('D0')&65535,gw(reg('A2')+6),gw(reg('A2')+8),0,0,0))
        else:
            observed.append((kind,reg('D0')&65535,reg('D0')>>16,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,reg('A0')&65535))
            source=reg('A3') if ret==0x213a8 else reg('A2')
            draws.append((len(observed)-1,source,gw(source+6),gw(source+8),gw(source+10)))
        # Skip this external service's body by its real return address.
        # No ROM byte is replaced and no recovered instruction is omitted.
        uc.reg_write(K.UC_M68K_REG_A7,sp+4);uc.reg_write(K.UC_M68K_REG_PC,ret)
    def written(uc,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,written)

    def initial(side=1):
        b=bytearray(base);a=ACTOR;c=CONTEXT;v=VICTIM;team=0x413a48 if side else 0x4139c8
        b[a-RAM]=side|0xa0;b[a+1-RAM]=0x21
        w16(b,a+6,-6656 if side else 6656);w16(b,a+8,4096);w16(b,a+10,0)
        w16(b,a+0x40,26);w16(b,a+0xfa,31);b[a+0x47-RAM]=88;b[a+0xfc-RAM]=72
        w16(b,a+0x5e,0 if side else 128);w16(b,a+0xf0,0 if side else 128)
        w16(b,a+0x58,0xffff);w16(b,a+0x5a,0);w16(b,a+0x4c,0);w16(b,a+0x4e,0)
        w16(b,a+0x50,0x1234);w16(b,a+0x52,4096);w32(b,a+0xe6,0x21f14);w32(b,a+0xf6,0x226f0);w16(b,a+0xec,4)
        w16(b,a+0xe2,6);w16(b,a+0xe4,6);w32(b,a+0xde,0x1daac);w32(b,a+0x66,team);b[team+0x16-RAM]=0
        b[c-RAM:c-RAM+58]=bytes(58);b[c+3-RAM]=1;w16(b,c+0x18,4096);w16(b,c+0x26,31);w16(b,c+0x24,4)
        b[v-RAM]=1-side;b[v+1-RAM]=0xc1;w16(b,v+6,r16(b,a+6)+64);w16(b,v+8,4096);w16(b,v+10,0)
        w16(b,v+0x22,11);w16(b,v+0x42,27);w16(b,v+0x5e,128);w16(b,v+0x20,0x1234);w32(b,v+0x54,0x76543210)
        b[BALL-RAM]=0x88|((1-side)<<6);w16(b,BALL+6,r16(b,v+6));w16(b,BALL+8,4096);w16(b,BALL+10,0)
        w16(b,BALL+0x20,0 if side else 128);w16(b,BALL+0x22,0);w16(b,BALL+0x3e,0xffff)
        w32(b,0x411b8a,v);w32(b,0x411b8e,v);w16(b,0x410090,0);w16(b,0x410122,0)
        b[0x410126-RAM]=0;b[0x40f7b5-RAM]&=0xbf;w16(b,0x40e860,0);w16(b,0x408114,1)
        w16(b,0x40fc48,2);w16(b,0x411b9c,6)
        return b

    def compare(group,entry,b,n,out,state_before,state_after,mask,dispatch=False,actor=ACTOR,context=CONTEXT,scale=None):
        nonlocal external_stop,allowed,callback_mask
        r=out.keeper;external_stop=r.external_entry;callback_mask=mask
        observed.clear();draws.clear();writes.clear();bad.clear();u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        allowed=[(STACK-256,STACK+4),(actor,actor+256),(context,context+58),(BALL,BALL+256),
            (0x4123c8,0x4139c8),(0x40fc94,0x40fc95),(0x410090,0x41011c),(0x41015d,0x41015e),
            (0x41033b,0x41033c),(0x4106ea,0x4106ec),(0x410770,0x4107a4),(0x410836,0x410838),(0x410870,0x410872),(0x411b84,0x411b92)]
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91a23456)
        for i in (0,1,4):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0x1234abcd)
        u.reg_write(K.UC_M68K_REG_A3,state_before);u.reg_write(K.UC_M68K_REG_A2,actor)
        u.reg_write(K.UC_M68K_REG_A6,context);u.reg_write(K.UC_M68K_REG_A5,0x410000)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        if scale is not None:u.reg_write(K.UC_M68K_REG_D0,scale)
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
        expected=[event_tuple(e) for e in r.events[:r.event_count]]
        assert observed==expected,(group,counts[group],hex(entry),'events',observed,expected)
        if out.handled:
            expected_draws=[(i,d.actor,d.x,d.y,d.height) for i,d in enumerate(out.draw_sources[:r.event_count]) if r.events[i].kind==5]
            assert draws==expected_draws,(group,counts[group],'world draw sources',draws,expected_draws)
            if not out.finished:assert reg('A3')==state_after,(group,counts[group],'live A3',hex(reg('A3')),hex(state_after))
        if not external_stop:assert reg('A7')==STACK+(0 if dispatch else 4),(group,'SP')
        if external_stop in (0x2b0f0,0x2b01e):
            assert tuple(reg(k)&65535 for k in ('D0','D1','D2'))==(r.external_d0,r.external_d1,r.external_d2),(group,'external launch registers')
        for name,value in [('A2',actor),('A5',0x410000),('A6',context)]:assert reg(name)==value,(group,name)
        if scale is not None:assert reg('D4')&65535==r.original_result,(group,'draw word',hex(reg('D4')),hex(r.original_result))
        counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(observed)

    names=('recovered_keeper_state6','recovered_keeper','recovered_keeper_animation','recovered_contact','recovered_ball_launch','recovered_ball_control',
           'recovered_movement','recovered_player','recovered_geometry','recovered_walk_animation','recovered_sound_commands')
    sources=[ROOT/'logic'/f'{name}.c' for name in names]
    hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_keeper.py',ROOT/'scripts/validate_sound_commands.py',ROOT/'scripts/capture_keeper_state6.py',ROOT/'scripts/capture_keeper_state10.py'])
    flows=[];outside_flows=[];captures=[];state10_captures=[];rng=random.Random(0x1daac)
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-state6-') as tmp:
        so=Path(tmp)/'keeper.so';bridge=Path(tmp)/'probe.c'
        bridge.write_text('#include "'+str(ROOT/'logic/recovered_keeper_state6.c')+'"\n'
            'powergoal_keeper_state6_result opponent_probe(uint8_t *ram,uint32_t a){powergoal_keeper_state6_result r={0};r.handled=1;opponent_render(ram,a,&r);return r;}\n'
            'powergoal_keeper_state6_result draw_probe(uint8_t *ram,uint32_t scale){powergoal_keeper_state6_result r={0};r.keeper.original_result=draw_word(ram,scale);return r;}\n')
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',str(bridge),*map(str,sources[1:]),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_keeper_state6_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,C.POINTER(State),C.c_uint32,ptr,tab]
        lib.powergoal_keeper_state6_continue.restype=StateResult
        lib.powergoal_keeper_state10_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab]
        lib.powergoal_keeper_state10_continue.restype=Result
        lib.opponent_probe.argtypes=[ptr,C.c_uint32];lib.opponent_probe.restype=StateResult
        lib.draw_probe.argtypes=[ptr,C.c_uint32];lib.draw_probe.restype=StateResult
        lib.powergoal_keeper_continue.argtypes=[ptr,C.c_uint32,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_continue.restype=Result
        lib.powergoal_keeper_tick.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr,tab];lib.powergoal_keeper_tick.restype=Result
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        def execute(b,entry,state,mask,dispatch=False,actor=ACTOR,context=CONTEXT,scale=None):
            n=(C.c_uint8*SIZE).from_buffer_copy(b)
            if entry==0x21380:out=lib.opponent_probe(n,state.a3)
            elif entry==0x4730:out=lib.draw_probe(n,scale)
            elif dispatch:
                first=lib.powergoal_keeper_tick(n,actor,context,program,q15)
                if first.external_entry:
                    out=lib.powergoal_keeper_state6_continue(n,actor,context,first.external_entry,C.byref(state),mask,program,q15)
                    assert first.event_count==0,('unexpected preceding dispatch events',hex(first.external_entry),first.event_count)
                    if not out.handled:out.keeper=lib.powergoal_keeper_state10_continue(n,actor,context,first.external_entry,program,q15)
                else:out=StateResult();out.keeper=first
            else:
                out=lib.powergoal_keeper_state6_continue(n,actor,context,entry,C.byref(state),mask,program,q15)
                if not out.handled:
                    out.keeper=lib.powergoal_keeper_state10_continue(n,actor,context,entry,program,q15)
                    if out.keeper.external_entry==entry:out.keeper=lib.powergoal_keeper_continue(n,actor,context,entry,program,q15)
            return bytearray(n),out
        def case(group,entry,b,dispatch=False,actor=ACTOR,context=CONTEXT,state=None,mask=0,scale=None):
            state=state if state is not None else State(VICTIM);before=state.a3
            n,out=execute(b,entry,state,mask,dispatch,actor,context,scale)
            compare(group,0x1be9a if dispatch else entry,b,n,out,before,state.a3,mask,dispatch,actor,context,scale)
            return n,out

        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for frame in range(256):
                    b=initial(side);w16(b,0x40fc48,lod);w16(b,0x408114,frame)
                    w16(b,BALL+6,r16(b,ACTOR+6)+192);w16(b,BALL+8,4096+(frame-128))
                    case('initial_flags_direction_framebyte_LOD',0x1daac,b)
        for match in (0,1,2,5,0xffff):
            for ballflags in (0,8,0x10,0x20,0x30,0x80,0x88,0x90,0xa0,0xff):
                for owns in (0,1):
                    for x in (0,0x1bff,0x1c00,0x1c01,0x8000,0xe400):
                        b=initial();w16(b,0x410090,match);b[BALL-RAM]=ballflags
                        b[VICTIM+1-RAM]=(b[VICTIM+1-RAM]&0xbf)|(0x40 if owns else 0);w16(b,BALL+6,x)
                        w16(b,BALL+0x22,64);w16(b,BALL+0x24,64);w16(b,BALL+0x28,0)
                        case('ordered_match_lofted_shot_owner_guards',0x1db0c,b)
        for dx,dy in [(x,y) for x in (0,1,126,127,128,129,-127,-128,-129,0x7fff,0x8000,0xffff) for y in (0,1,90,-90,0x7fff,0x8000)]:
            for side in (0,1):
                b=initial(side);w16(b,BALL+6,r16(b,ACTOR+6)+dx);w16(b,BALL+8,r16(b,ACTOR+8)+dy)
                case('signed_distance_word_overflow_and_threshold',0x1dbda,b)
        for x in (0,0x1863,0x1864,0x1bff,0x1c00,0x1c01,0x8000,0xe400,0xe79c,0xe79d):
            for y in (0,0xc9b,0xc9c,0x1364,0x1365,0x7fff,0x8000,0xffff):
                b=initial();w16(b,BALL+6,x);w16(b,BALL+8,y);case('goal_rectangle_inclusive_boundaries',0x1dd62,b)
        for speed in (0,1,27,0x7fff,0x8000,0xfff7,0xfff8,0xffff):
            for angle in range(256):
                b=initial();w16(b,VICTIM+0x42,speed);w16(b,ACTOR+0x5e,angle)
                case('approach_owner_speed_plus8_wordwrap',0x1dd7e,b)
        for side in (0,1):
            for owner in (ACTOR,VICTIM):
                for same in (0,1):
                    for match in (0,1,5,0xffff):
                        b=initial(side);w32(b,0x411b8a,owner);b[VICTIM-RAM]=side if same else 1-side;w16(b,0x410090,match)
                        case('close_owner_team_match_guard_and_claim',0x1dc02,b)
        for index in (0xffff,0,1,2):
            for count in (0,1,2,3,16,17,0x7fff,0x8000,0xffff):
                for latched in (0,1,255):
                    for accepted in (0,1):
                        b=initial();w16(b,ACTOR+0x58,index);w16(b,ACTOR+0x5a,count);b[CONTEXT+0x34-RAM]=latched
                        case('contact_animation_N_counter_latch_callback',0x1dcce,b,mask=(1<<11) if accepted else 0)
        for height in (0,1,255,256,0x7fff,0x8000,0xffff):
            for facing in (0,1,31,32,128,224,255,0x1200,0x12ff,0xffe0,0xffff):
                for word in (0,4,8,0x1234,0x8000,0xffff):
                    b=initial();w16(b,VICTIM+10,height);w16(b,VICTIM+0x5e,facing);w16(b,VICTIM+0x20,word)
                    n,out=case('opponent_projection_height_cache_fullfacing_renderword',0x21380,b)
                    assert r32(n,VICTIM+0x54)==(height if height<0x8000 else height+0xffff0000)
        for angle in (0,1,39,40,79,80,127,0x7fff,0x8000,0xffff):
            for height in (0,111,112,159,160,0x7fff,0x8000,0xffff):
                for scale in (0,1,0x3ffff,0x40000,0x40001,0x7fffff,0x800000,0x7fffffff,0x80000000,0xffffffff):
                    b=initial();w16(b,0x40fc2a,angle);w16(b,0x40fc2c,height)
                    case('projection_drawword_signed_camera_and_ASRbyte',0x4730,b,scale=scale)
        for i in range(1024):
            b=initial();w16(b,0x40fc2a,rng.randrange(65536));w16(b,0x40fc2c,rng.randrange(65536))
            case('projection_drawword_random_long_wrap',0x4730,b,scale=rng.randrange(1<<32))
        for i in range(512):
            b=initial()
            for offset in (6,8,10):w16(b,VICTIM+offset,0 if offset==10 and i%2 else rng.randrange(65536))
            for address in (0x408144,0x40813c,0x40fc4c,0x40fc4e,0x40fc20,0x40fc24,0x40fc26,0x40fc28,0x40fc2a,0x40fc2c,0x40fc2e,0x40fc30):
                w16(b,address,rng.randrange(65536))
            case('opponent_projection_random_signed_camera_and_sentinels',0x21380,b)
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for ec in range(8):
                    for x in (0x1bff,0x1c00,0x1c01,0xe401,0xe400,0xe3ff,0x8000):
                        for match in (0,1):
                            b=initial(side);w16(b,0x40fc48,lod);w16(b,ACTOR+0xec,ec);w16(b,ACTOR+6,x);w16(b,0x410090,match)
                            b[ACTOR+1-RAM]|=64;w32(b,0x411b8a,ACTOR)
                            case('reached_state5_match_inside_outside_LOD_EC',0x1d914,b)
        print('Keeper state6 leaf/branch comparisons:',sum(counts.values()),flush=True)
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for ec in range(8):
                    for accepted in (0,1):
                        b=initial(side);w16(b,0x40fc48,lod);w16(b,ACTOR+0xec,ec);state=State(0xdeadbeef);mask=(1<<11) if accepted else 0
                        b,out=case('complete_state6_contact_recovery_held_dispatch',0x1daac,b,state=state,mask=mask)
                        timeline=[];own_events=Counter();victim_draws=0
                        for update in range(2,110):
                            old=r32(b,ACTOR+0xde)
                            # Keep the desired direction as a genuine input to the
                            # reached selector; original code reads all eight values.
                            if old==0x0501d914:w16(b,ACTOR+0xec,ec)
                            b,out=case('complete_state6_contact_recovery_held_dispatch',0,b,True,state=state,mask=mask)
                            for i,e in enumerate(out.keeper.events[:out.keeper.event_count]):
                                own_events[str(e.kind)]+=1
                                if e.kind==5 and out.draw_sources[i].actor==VICTIM:victim_draws+=1
                            timeline.append({'interval':update,'entry':hex(old),'next':hex(out.keeper.next_entry),'events':[event_tuple(e) for e in out.keeper.events[:out.keeper.event_count]]})
                            assert not out.keeper.external_entry,(side,lod,ec,accepted,update,hex(out.keeper.external_entry))
                            if old==0x0d01e60a:break
                        else:raise AssertionError(('no original held dispatch',side,lod,ec,accepted,timeline[-3:]))
                        assert own_events['10']==1 and own_events['6']==1 and victim_draws==6,(own_events,victim_draws)
                        assert r16(b,ACTOR+0xe4)==13 and r16(b,0x410090)==5
                        flows.append({'team':side,'LOD':lod,'recovery_EC':ec,'callback_registered':accepted,'intervals':update,
                            'opponent_draw_calls':victim_draws,'events':dict(own_events),'timeline':timeline})
        for side in (0,1):
            for lod in (0,1,2):
                for magnitude in (0x1c01,0x1d00):
                    b=initial(side);w16(b,ACTOR+6,-magnitude if side else magnitude);w16(b,ACTOR+0xe2,5);w16(b,ACTOR+0xe4,5)
                    b[ACTOR+1-RAM]|=64;w32(b,0x411b8a,ACTOR);w16(b,0x40fc48,lod);state=State(VICTIM)
                    b,out=case('outside_recovery_carrying_and_true_held_dispatch',0x1d914,b,state=state)
                    assert out.finished and out.keeper.next_entry==0x0201cace
                    entries=[]
                    for update in range(2,400):
                        old=r32(b,ACTOR+0xde);entries.append(hex(old))
                        b,out=case('outside_recovery_carrying_and_true_held_dispatch',0,b,True,state=state)
                        assert not out.keeper.external_entry,('outside carry',side,lod,magnitude,hex(out.keeper.external_entry))
                        if r16(b,ACTOR+0xe4)==13:break
                    else:raise AssertionError(('outside carry did not finish',side,lod,magnitude,entries[-5:]))
                    outside_flows.append({'team':side,'LOD':lod,'initial_magnitude':magnitude,'intervals':update,'entry_sequence':entries,'final_entry':hex(out.keeper.next_entry)})
        provenance=json.loads((native/'provenance.json').read_text())
        assert provenance['kind']=='native_M12_host_boundary_fixture_not_original_MAME'
        for name,digest in provenance['sha256'].items():assert sha(native/name)==digest
        case('actual_m12_native_boundary_input',0x1daac,base,state=State(0))
        for side in (0,1):
            b=initial(side);w16(b,ACTOR+0xe2,1);w16(b,ACTOR+0xe4,1);w32(b,ACTOR+0xde,0x1c29c)
            b,out=case('original_caller_requests_state6',0x1c29c,b)
            assert r16(b,ACTOR+0xe2)==6 and r32(b,ACTOR+0xde)==0x1c2e6
            b,out=case('following_state6_table_dispatch',0,b,True,state=State(0))
            assert r16(b,ACTOR+0xe4)==6 and out.handled
        def state10_input(side=1):
            b=initial(side);w16(b,ACTOR+0xe2,10);w16(b,ACTOR+0xe4,10);w32(b,ACTOR+0xde,0x1e006)
            w16(b,0x410090,2);b[BALL-RAM]=0;w16(b,ACTOR+0x70,0x12f8)
            return b
        for side in (0,1):
            for lod in (0,1,2,0xffff):
                for direction in (0,1,15,16,127,128,239,240,255,0x1200,0x12f0,0xffff):
                    b=state10_input(side);w16(b,0x40fc48,lod);w16(b,ACTOR+0x70,direction)
                    n,out=case('state10_entry_reset_byte_direction_LOD',0x1e006,b)
                    assert out.keeper.next_entry==0x1e018
        for side in (0,1):
            for match in (0,1,2,5,0xffff):
                for flags in (0,1,8,0x10,0x20,0x30,0x80,0x88,0xff):
                    for owns in (0,1):
                        b=state10_input(side);w16(b,0x410090,match);b[BALL-RAM]=flags
                        b[ACTOR+1-RAM]=(b[ACTOR+1-RAM]&0xbf)|(0x40 if owns else 0)
                        w16(b,BALL+0x22,64);w16(b,BALL+0x24,64);w16(b,BALL+0x28,0)
                        case('state10_contact_flags_match_and_possession_guards',0x1e006,b)
        for latched in (0,1,0x80,0xff):
            b=state10_input();b[CONTEXT+0x35-RAM]=latched
            case('state10_pending_callback_priority',0x1e066,b)
        for side in (0,1):
            for x in (0,0x13ff,0x1400,0x1401,0x1bff,0x1c00,0x1c01,0x8000,0xe400,0xe3ff,0xec00,0xec01):
                for speed in (1,31,32,40,64,0x7fff):
                    b=state10_input(side);b[BALL-RAM]=0x10;w16(b,BALL+6,x);w16(b,BALL+0x22,speed)
                    w16(b,BALL+0x24,speed);w16(b,BALL+0x28,0)
                    case('state10_shot_rectangle_and_original_plan_modes',0x1e07c,b)
        for side in (0,1):
            for speed in (0,1,31,32,64,0x7fff,0x8000,0xffff):
                for timer in (0,1,0x7fff,0x8000,0xffff):
                    for distance in (0,0x5ff,0x600,0x601,0x7fff,0x8000):
                        b=state10_input(side);w16(b,BALL+0x22,speed);w16(b,0x411b88,timer)
                        w16(b,ACTOR+6,r16(b,BALL+6)+distance)
                        case('state10_slow_lofted_signed_timer_speed_distance',0x1e134,b)
        for side in (0,1):
            for height in (0,1,0x80,0x220,0x7fff):
                for speed in (16,32,64):
                    for timer in (0,1,16,0xffff):
                        b=state10_input(side);b[BALL-RAM]=0x20;w16(b,BALL+10,height);w16(b,BALL+0x22,speed)
                        w16(b,BALL+0x24,speed);w16(b,BALL+0x28,0);w16(b,0x411b88,timer)
                        case('state10_original_lofted_plan_and_intercept_handoff',0x1e0fa,b)
        for side in (0,1):
            for lod in (0,1,2):
                b=state10_input(side);w16(b,0x40fc48,lod)
                b,out=case('state10_goal_wait_preserves_real_resume_then_guard_exit',0x1e006,b)
                for tick in range(180):
                    b,out=case('state10_goal_wait_preserves_real_resume_then_guard_exit',0,b,True)
                    assert out.keeper.next_entry==0x1e018 and r16(b,ACTOR+0xe4)==10 and r16(b,ACTOR+0xe2)==10
                w16(b,0x410090,0)
                w16(b,BALL+6,0)
                b,out=case('state10_goal_wait_preserves_real_resume_then_guard_exit',0,b,True)
                assert r16(b,ACTOR+0xe2)==1 and out.keeper.next_entry==0x1e0fa
        # Unknown entry does not accidentally mutate state or guest memory.
        b=initial();n=(C.c_uint8*SIZE).from_buffer_copy(b);state=State(VICTIM)
        out=lib.powergoal_keeper_state6_continue(n,ACTOR,CONTEXT,0x1dd96,C.byref(state),0,program,q15)
        assert not out.handled and out.keeper.external_entry==0x1dd96 and bytes(n)==b and state.a3==VICTIM
        print('Keeper state6 complete oracle comparisons:',sum(counts.values()),flush=True)
        if not args.skip_capture:
            directories=args.capture or [ROOT/'captures/keeper-state6-002']
            for directory in directories:
                directory=directory.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete']
                def captured(name):
                    p=directory/name;value=p.read_bytes();assert hashlib.sha256(value).hexdigest()==capture['sha256'][name];return value
                for name in capture['sha256']:captured(name)
                cr=capture['caller_before_registers'];ar=capture['caller_after_registers'];a=cr['A2'];ctx=cr['A6']
                assert cr['PC']==0x1c2d6 and ar['PC']==0x1bed0 and ar['SP']==cr['SP']+4
                cb=bytearray(captured('caller-workram.bin'));ca=captured('callerafter-workram.bin')
                w16(cb,a+0xe2,6);w32(cb,a+0xde,0x1c2e6)
                assert bytes(cb)==ca,('natural caller exact two writes',directory.name)
                timeline=[];event_totals=Counter();consumer=[];all_spans=set();callback_proofs=[]
                for index,row in enumerate(capture['intervals']):
                    regs=row['before_registers'];a=regs['A2'];ctx=regs['A6'];label=f'{index:04d}'
                    before=captured('before'+label+'-workram.bin');after=captured('after'+label+'-workram.bin')
                    shared=captured('before'+label+'-shared.bin');shared_after=captured('after'+label+'-shared.bin')
                    state=State(regs['A3']);events=row['events'];mask=0
                    # b8a's original callback result is CCR; acceptance follows
                    # the actual registered task slot, independent of keeper RAM.
                    for event in events:
                        if event['kind']=='CALLBACK':
                            task=event['id']
                            slots=range(0x408776,0x40e776,0x200)
                            found=[s for s in slots if r16(before,s)!=0 and r16(before,s+6)==task and r32(before,s+8)!=0 and s!=r32(before,0x40e776)-2]
                            if found:mask|=1<<task
                            returned=[e for e in events if e['kind']=='CALLBACK_RETURN'];assert len(returned)==1
                            # b8a leaves C set on no match (0-1), clear after
                            # its accepted stack-copy loop (ffff-1). Keeper
                            # does not branch on this service result.
                            accepted=not bool(returned[0]['sr']&1)
                            assert accepted==bool(found),('natural callback registration/result',label,found,returned)
                            callback_proofs.append({'interval':index+1,'task_id':task,'accepted':accepted,
                                'registered_slots':[hex(s) for s in found],'original_targets':[hex(r32(before,s+8)) for s in found],
                                'return_SR':hex(returned[0]['sr']),'keeper_does_not_branch_on_result':True})
                    n,out=execute(before,regs['PC'],state,mask,regs['PC']==0x1be9a,a,ctx)
                    assert not out.keeper.external_entry,(directory.name,label,hex(out.keeper.external_entry))
                    sound=SoundContext();load_sound(sound,n,shared)
                    for e in out.keeper.events[:out.keeper.event_count]:
                        if e.kind==1:assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),e.id)>=0
                    save_sound(sound,n);produced=bytearray(sound.shared)
                    if shared[0x482:0x484]!=shared_after[0x482:0x484]:consumer.append(index+1)
                    produced[0x482:0x484]=shared_after[0x482:0x484]
                    assert produced==shared_after,('natural sound producer',directory.name,label)
                    spans=[(a,a+256),(ctx,ctx+58),(BALL,BALL+256),(0x40fc94,0x40fc95),(0x410090,0x41011c),
                        (0x41015d,0x41015e),(0x41033b,0x41033c),(0x4106ea,0x4106ec),(0x410770,0x4107a4),
                        (0x410836,0x410838),(0x410870,0x410872),(0x411b84,0x411b92),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
                    for v in (regs['A3'],state.a3,r32(before,0x411b8a)):
                        if 0x4123c8<=v<0x4139c8 and v!=a:spans.append((v,v+256))
                    spans=sorted(set(spans));all_spans.update(spans)
                    for lo,hi in spans:
                        if n[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                            diff=[(hex(i+RAM),before[i],n[i],after[i]) for i in range(lo-RAM,hi-RAM) if n[i]!=after[i]]
                            raise AssertionError(('natural scoped RAM',directory.name,label,diff[:30]))
                    names={1:'SOUND',2:'TASKSTOP',3:'MATCHWAKE',5:'BODY',6:'TASKRESUME',7:'SOUNDSTOP',8:'TASKCREATE',10:'CALLBACK'}
                    expected=[];got=[];expected_sources=[];got_sources=[]
                    for i,e in enumerate(out.keeper.events[:out.keeper.event_count]):
                        name=names[e.kind]
                        values=(e.id,e.p1,e.p2,e.p3,e.p4,e.address) if e.kind==5 else ((e.id,e.address) if e.kind==8 else (e.id,))
                        expected.append((name,*values));event_totals[name]+=1
                        if e.kind==5 and out.handled:
                            d=out.draw_sources[i];expected_sources.append((d.actor,d.x,d.y,d.height))
                    for e in events:
                        if e['kind'] not in names.values():continue
                        values=tuple(e[k] for k in ('id','word','px','py','draw','sort')) if e['kind']=='BODY' else ((e['id'],e['target']) if e['kind']=='TASKCREATE' else (e['id'],))
                        got.append((e['kind'],*values))
                        if e['kind']=='BODY' and out.handled:got_sources.append(tuple(e[k] for k in ('source','x','y','z')))
                    assert expected==got,('natural ordered events',directory.name,label,expected,got)
                    assert expected_sources==got_sources,('natural render owners/XYZ',directory.name,label,expected_sources,got_sources)
                    if out.handled and not out.finished:assert state.a3==row['after_registers']['A3'],('natural live A3',index)
                    assert row['after_registers']['SP']==regs['SP']+(4 if regs['PC']==0x1daac else 0),('natural inner RTS',index)
                    timeline.append({'interval':index+1,'entry':hex(regs['PC']),'next':hex(r32(after,a+0xde)),
                        'state':r16(after,a+0xe4),'requested':r16(after,a+0xe2),'owner':hex(r32(after,0x411b8a)),
                        'A3':hex(row['after_registers']['A3']),'events':got})
                captures.append({'passed':True,'capture':str(directory.relative_to(ROOT)),'capture_run_sha256':sha(directory/'run.json'),
                    'intervals':len(capture['intervals']),'all_leaf_hashes_verified':len(capture['sha256']),
                    'caller':{'entry':'0x1c2d6','return':'0x1bed0','stack_delta':4,'full_workram_equal':SIZE,'requested_state':6,'saved_entry':'0x1c2e6'},
                    'events':dict(event_totals),'full_render_arguments_and_world_sources_equal':True,'live_A3_equal':True,
                    'callback_registration_and_original_result':callback_proofs,'inner_RTS_stack_deltas_equal':True,
                    'workram_spans':[[hex(lo),hex(hi)] for lo,hi in sorted(all_spans)],
                    'shared_sound_producer_bytes_per_interval':2046,'external_audio_consumer_changed_intervals':consumer,'timeline':timeline,
                    'scope':'Natural unchanged original execution; listed keeper/opponent/context/ball/shared state and ordered render/task/sound requests. Original scheduler stacks, sprite allocator and unrelated scratch remain external.'})
            directory=ROOT/'captures/keeper-state10-001';capture=json.loads((directory/'run.json').read_text());assert capture['complete']
            def captured10(name):
                data=(directory/name).read_bytes();assert hashlib.sha256(data).hexdigest()==capture['sha256'][name];return data
            for name in capture['sha256']:captured10(name)
            a=int(capture['actor'],16);ctx=int(capture['context'],16);timeline=[];events_total=Counter();previous=None;consumer=[]
            spans=[(a,a+256),(ctx,ctx+58),(BALL,BALL+256),(0x40fc94,0x40fc95),(0x410090,0x41011c),
                (0x41015d,0x41015e),(0x4106ea,0x4106ec),(0x411b84,0x411b92),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
            for index,row in enumerate(capture['intervals']):
                regs=row['before_registers'];label=f'{index:04d}'
                before=captured10('before'+label+'-workram.bin');after=captured10('after'+label+'-workram.bin')
                shared=captured10('before'+label+'-shared.bin');after_shared=captured10('after'+label+'-shared.bin')
                frame=r16(before,0x408114)
                if previous is not None:assert frame==(previous+1)&65535,('state10 natural frame continuity',index)
                previous=frame
                n,out=execute(before,regs['PC'],State(regs['A3']),0,regs['PC']==0x1be9a,a,ctx)
                assert not out.keeper.external_entry and out.keeper.next_entry==0x1e018
                assert r16(n,a+0xe2)==10 and r16(n,a+0xe4)==10 and r16(n,0x410090)==2
                for lo,hi in spans:
                    if n[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                        diff=[(hex(i+RAM),before[i],n[i],after[i]) for i in range(lo-RAM,hi-RAM) if n[i]!=after[i]]
                        raise AssertionError(('natural state10 scoped RAM',label,diff[:30]))
                expected=[]
                for e in out.keeper.events[:out.keeper.event_count]:
                    assert e.kind==5,('state10 capture has only actual render requests',label,e.kind)
                    expected.append(('BODY',e.id,e.p1,e.p2,e.p3,e.p4,e.address))
                actual=[(e['kind'],*(e[k] for k in ('id','word','px','py','draw','sort'))) for e in row['events']]
                assert actual==expected,('natural state10 full ordered render args',label,actual,expected)
                for e in row['events']:
                    assert (e['source'],e['x'],e['y'],e['z'])==(a,r16(before,a+6),r16(before,a+8),r16(before,a+10))
                    events_total[e['kind']]+=1
                produced=bytearray(shared)
                if shared[0x482:0x484]!=after_shared[0x482:0x484]:consumer.append(index+1)
                produced[0x482:0x484]=after_shared[0x482:0x484]
                assert produced==after_shared,('natural state10 sound producer preserved',label)
                assert row['after_registers']['SP']==regs['SP']+(4 if regs['PC']==0x1e006 else 0)
                timeline.append({'interval':index+1,'frame':frame,'entry':hex(regs['PC']),'next':'0x1e018','events':actual})
            end=captured10('finished-workram.bin');final=capture['callback_registers'];first=captured10('before0000-workram.bin')
            slot=r32(first,0x40e776)-2
            assert r32(first,slot+8)==0x1bedc and r32(end,slot+8)==0
            assert final['PC']==0x1bedc and final['A2']==a and final['A6']==ctx
            assert not end[a+0x3d-RAM]&1 and r16(end,0x408114)==previous+1
            state10_captures.append({'passed':True,'capture':str(directory.relative_to(ROOT)),'capture_run_sha256':sha(directory/'run.json'),
                'intervals':len(capture['intervals']),'all_leaf_hashes_verified':len(capture['sha256']),'events':dict(events_total),
                'first_frame':r16(first,0x408114),'last_inner_frame':previous,'callback_frame':r16(end,0x408114),
                'registered_callback':'0x1bedc','registration_consumed':True,'callback_actor_pending_bit0':False,'original_callback_branch':'0x1bdf8',
                'workram_spans':[[hex(lo),hex(hi)] for lo,hi in spans],'workram_bytes_per_interval':sum(hi-lo for lo,hi in spans),
                'shared_sound_producer_bytes_per_interval':2046,'external_audio_consumer_changed_intervals':consumer,
                'ordered_render_arguments_and_source_XYZ_equal':True,'inner_RTS_stack_deltas_equal':True,'timeline':timeline,
                'scope':'Original1e006 goal-time state10 runs to its actual registered1bedc callback. No assumed timeout or synthetic match-state change. Callback body/reset and global scheduler remain separately reconstructed boundaries.'})
    assert bytes(u.mem_read(0,len(rom)))==rom,'Oracle unexpectedly changed original ROM bytes'
    verify_source_snapshot(ROOT,hashes)
    report={'passed':True,'program_sha256':SHA,'total_cases_passed':sum(counts.values()),'original_instruction_cases':dict(counts),
        'memory_write_events':dict(writecounts),'unexpected_write_events':0,'event_argument_comparisons':dict(eventcounts),'branches':dict(branches),
        'complete_action_scenarios':flows,'outside_recovery_scenarios':outside_flows,'independent_mame':captures,'independent_mame_state10':state10_captures,'native_boundary_fixture':{'capture':str(native.relative_to(ROOT)),
            'provenance_sha256':sha(native/'provenance.json'),'kind':provenance['kind'],'input_sha256':sha(native/'held8-boundary-workram.bin')},
        'sources_sha256':hashes,'sources_unchanged_during_run':True,'original_ROM_unchanged':True,
        'comparison':'Full 128KiB Work RAM except bounded synthetic stack scratch/return; real RTS stack delta; ordered external requests, six sprite arguments and world source actor/XYZ; live A3 while this coroutine owns it.',
        'boundaries':{'external_service_bodies':[hex(x) for x in boundaries],'ROM_patch_count':0,
            'state6':'1daac..1dd96; true per-interval inner RTS to1bed0, followed by outer974 yield.',
            'reached_recovery':'1d914..1da62 and selector21098; packed0501d914 stays in this family; packed0d01e60a/0d01e600 and outside0201cace hand off only at the following dispatch.',
            'opponent':'Live A3 survives claim2b22a and yield; STOP→body poses→pendingbit2/+82→RESUME→CALLBACK→sound6c. Registered callback body is a scheduler boundary.',
            'projection':'21380 writes sign-extended original height D4.L to opponent+54, requests graphic146e+(facingWORD>>5), full renderword, no helper clip.',
            'state10':'Complete1e006..1e180 body/contact/shot/lofted guards. Match2 preserves original1e018 wait until real controller callback1bedc; original inner RTS and following974 yield remain exact.',
            'unknown':'Different requested states and nonowned program entries remain explicit original dispatches; no invented reset or football-rule semantics.'},
        'limitations':['Synthetic raw integer cases establish instruction equivalence, not reachability.','Native M12 input is independently reproduced C-host data, not natural MAME evidence.','Complete scheduler callback bodies, scene renderer and mixed audio remain external.']}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'natural_intervals':sum(c['intervals'] for c in captures+state10_captures),'report':str(args.out)},indent=2))
if __name__=='__main__':main()
