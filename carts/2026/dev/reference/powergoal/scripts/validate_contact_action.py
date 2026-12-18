#!/usr/bin/env python3
"""Compare32bd8 and its directly requested16ab2 reaction with original code.

Original control flow, movement, ownership and counters execute unchanged.
Only named callback/render/sound bodies are recording boundaries. Complete
coroutines retain registers and stacks over974 yields. Separate natural MAME
captures include the actual renderer, scheduler and sound-command producer.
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
from validate_contact import ReceiveState,ReceiveEvents
from validate_player_reaction import State as ReactionState,Events as ReactionEvents
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x4133c8;VICTIM=0x4125c8;THIRD=0x4128c8
BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class State(C.Structure):
    _fields_=[('entry',C.c_uint32),('continuation',C.c_uint32)]+[(k,C.c_uint16) for k in ('phase','velocity','impulse','reserved')]
class Callback(C.Structure):_fields_=[('actor',C.c_uint32),('id',C.c_uint16),('reserved',C.c_uint16)]
class Events(C.Structure):
    _fields_=[('player',PlayerEvents),('continuation',C.c_uint32),('render_helper',C.c_uint32),('callback',Callback),
              ('render_base',C.c_uint16),('render_height',C.c_uint16)]+[(k,C.c_uint8) for k in ('yielded','finished','callback_requested','claim_called','shadow_requested')]+[('reserved',C.c_uint8*3)]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/contact-action/validation.json')
    ap.add_argument('--action-capture',type=Path,default=ROOT/'captures/contact-action-002')
    ap.add_argument('--victim-capture',type=Path,default=ROOT/'captures/contact-victim-001')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    fixture=ROOT/'captures/contact-action-native-m9-boundary';provenance=json.loads((fixture/'provenance.json').read_text())
    assert provenance['kind']=='native_M9_host_fixture_not_original_MAME_evidence'
    for name,digest in provenance['sha256'].items():assert sha(fixture/name)==digest
    base=(fixture/'workram.bin').read_bytes();assert len(base)==SIZE
    rng=random.Random(0x9532bd8);counts=Counter();write_counts=Counter();event_counts=Counter();branches=Counter();write_footprints=Counter()
    writes=[];events=[];bad=[];stops=set();chains=[];reaction_chains=[];stack_ranges=[(STACK-256,STACK+8)]
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    boundaries=(0xb8a,0x1886,0x17960,0x1796e,0x179c4,0x17368,0x17a3a,0x177fa)
    for pc in boundaries:u.mem_write(pc,bytes.fromhex('4e75'))
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def code(uc,pc,size,user):
        if pc in stops:uc.emu_stop();return
        if pc in (0x32bfc,0x32c02,0x32c32,0x32c3a,0x32c52,0x32c74,0x32c9a,0x32cc8,0x32cd0,0x32cd6,
                  0x16ae6,0x16af2,0x16afe,0x16b44,0x16c2a,0x16c48,0x16c5a):branches[hex(pc)]+=1
        actor=reg('A2')
        if pc==0xb8a:events.append(('callback',reg('A0'),gw(reg('A7')+4)))
        elif pc==0x1886:events.append(('sound',gw(reg('A7')+4)))
        elif pc==0x2b22a:events.append(('claim',actor))
        elif pc==0x2b288:events.append(('release',actor))
        elif pc==0x177fa:events.append(('shadow',reg('D5')&65535,gw(actor+6),gw(actor+8)))
        elif pc in (0x17960,0x1796e):events.append(('direct',pc,reg('D0')&65535,gw(actor+6),gw(actor+8),gw(actor+10) if pc==0x17960 else 0,gw(actor+0x5e)))
        elif pc in (0x179c4,0x17a3a,0x17368):
            x,y=(reg('D2')&65535,reg('D3')&65535) if pc==0x17368 else (gw(actor+6),gw(actor+8))
            events.append(('render',pc,reg('A3'),reg('D5')&65535,x,y,gw(actor+10) if pc==0x179c4 else 0,gw(actor+0x5e)))
    def memory(uc,access,a,n,value,user):
        writes.append((a,n))
        allowed=[*stack_ranges,(0x4123c8,0x413ac8),(BALL,BALL+256),
                 (0x41009c,0x41011c),(0x410836,0x410838),(0x411b88,0x411b92)]
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def registers(actor=ACTOR,stack=STACK,extra=None):
        u.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x9876abcd)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        values=dict(A2=actor,A5=0x410000,A6=stack,A7=stack);values.update(extra or {})
        for k,v in values.items():u.reg_write(getattr(K,'UC_M68K_REG_'+k),v&0xffffffff)
    def setup(b,actor=ACTOR,extra=None):
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'));registers(actor,extra=extra)
    def expected(out,actor,kind):
        result=[]
        if kind=='action':
            if out.callback_requested:result.append(('callback',out.callback.actor,out.callback.id))
        elif out.release_called:result.append(('release',actor))
        result.extend(('sound',int(v)) for v in out.player.sound_commands[:out.player.sound_count])
        if kind=='action' and out.claim_called:result.append(('claim',actor))
        if out.player.rendering:
            if kind=='action':result.append(('direct',out.render_helper,out.render_base,out.player.render_x,out.player.render_y,out.render_height,out.player.render_facing))
            else:result.append(('render',out.render_helper,out.player.render_table,out.player.pose_offset,out.player.render_x,out.player.render_y,out.render_height,out.player.render_facing))
        if out.shadow_requested:result.append(('shadow',0,out.player.render_x,out.player.render_y))
        return result
    def run_interval(pc,ends=(0x974,0x14ba8,RETURN)):
        writes.clear();events.clear();bad.clear();stops.clear();stops.update(ends)
        u.emu_start(pc,RETURN,count=50000)
        assert reg('PC') in stops,('unexplained original endpoint',hex(reg('PC')),bad)
    def compare(group,native,wanted_events):
        assert not bad,(group,'unexpected writes',bad,hex(reg('PC')))
        actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(native)
        for lo,hi in stack_ranges:wanted[lo-RAM:hi-RAM]=actual[lo-RAM:hi-RAM]
        if actual!=wanted:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((group,counts[group],'RAM',diff[:30]))
        assert wanted_events==events,(group,counts[group],'events',wanted_events,events)
        counts[group]+=1;write_counts[group]+=len(writes);event_counts[group]+=len(events)
        for address,width in writes:
            if not any(lo<=address<hi for lo,hi in stack_ranges):write_footprints[f'{address:x}:{width}']+=1
    def resume():
        assert reg('PC')==0x974
        sp=reg('A7');assert gw(sp+4)==1
        pc=gl(sp);u.reg_write(K.UC_M68K_REG_A7,sp+4);return pc
    def initial():
        b=bytearray(base)
        for actor in (ACTOR,VICTIM,THIRD):
            b[actor-RAM:actor-RAM+256]=bytes(256);b[actor-RAM]=1 if actor==ACTOR else 0
            w16(b,actor+6,2000);w16(b,actor+8,4096);w16(b,actor+0x22,10 if actor==ACTOR else 11)
            w32(b,actor+0x66,0x413a48 if actor==ACTOR else 0x4139c8);w16(b,actor+0x6e,65535)
            w16(b,actor+0x5c,0x80);w16(b,actor+0x5e,0x80);b[actor+0x46-RAM]=17
        b[VICTIM+1-RAM]=0x40;w32(b,ACTOR+0x7a,VICTIM);w32(b,0x411b8a,VICTIM)
        b[BALL-RAM]=0xc8;w16(b,0x410090,0);w16(b,0x410126,0);w16(b,0x40fc4a,0)
        w16(b,0x408144,0);w16(b,0x40813c,240)
        for a,v in ((0x40fc4c,0),(0x40fc4e,0),(0x40fc20,512),(0x40fc24,0),(0x40fc28,0),(0x40fc2c,32)):w16(b,a,v)
        for row in range(224):w32(b,0x40f820+row*4,65536)
        return b
    names=('recovered_contact_action','recovered_player_reaction','recovered_player','recovered_geometry',
           'recovered_ball_control','recovered_movement','recovered_contact','recovered_sound_commands')
    sources=[ROOT/f'logic/{name}.c' for name in names]
    additional=[ROOT/f'scripts/{name}' for name in ('validate_player.py','validate_contact.py','validate_player_reaction.py','validate_sound_commands.py','capture_contact_action.py')]
    source_hashes=source_snapshot(ROOT,sources,Path(__file__),additional=additional)
    with tempfile.TemporaryDirectory(prefix='powergoal-contact-action-') as td:
        so=Path(td)/'contact-action.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_contact_action_begin.argtypes=[C.POINTER(State),C.c_uint32]
        lib.powergoal_contact_action_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),tab];lib.powergoal_contact_action_tick.restype=Events
        lib.powergoal_player_reaction_begin.argtypes=[C.POINTER(ReactionState),C.c_uint32]
        lib.powergoal_player_reaction_tick.argtypes=[ptr,C.c_uint32,C.POINTER(ReactionState),ptr,tab];lib.powergoal_player_reaction_tick.restype=ReactionEvents
        lib.powergoal_receive_player_tick.argtypes=[ptr,C.c_uint32,C.POINTER(ReceiveState),ptr,tab];lib.powergoal_receive_player_tick.restype=ReceiveEvents
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        def action_tick(n,s,actor=ACTOR):return lib.powergoal_contact_action_tick(n,actor,C.byref(s),q14)
        def reaction_tick(n,s,actor=VICTIM):return lib.powergoal_player_reaction_tick(n,actor,C.byref(s),program,q14)
        def assert_endpoint(out,s,kind):
            if out.yielded:
                assert reg('PC')==0x974 and gw(reg('A7')+4)==1
                if kind=='action':assert (reg('D6')&65535,reg('D7')&65535)==(s.velocity,s.impulse)
                elif out.render_helper==0x179c4:assert reg('D4')&65535==s.height
            elif kind=='action':assert out.finished and out.continuation==0x32cd6 and reg('PC')==RETURN
            else:assert out.finished and out.continuation==reg('PC')==0x14ba8
        for case in range(2048):
            b=initial();facing=(case&255)|((0xab00,0,0xff00,0x3100)[(case>>8)&3]);w16(b,ACTOR+0x5c,facing)
            b[ACTOR-RAM]=rng.randrange(256);b[ACTOR+1-RAM]=rng.randrange(256)
            b[VICTIM+1-RAM]=(rng.randrange(256)&0x9f)|(((case>>8)&3)<<5)
            w16(b,VICTIM+0x3c,rng.randrange(65536));w32(b,VICTIM+0x82,rng.getrandbits(32))
            w16(b,0x410090,0 if case%4<2 else (1,3,65535)[case%3])
            b[BALL-RAM]=rng.randrange(256);w32(b,0x411b8a,(VICTIM,ACTOR,THIRD)[case%3])
            w16(b,ACTOR+6,rng.randrange(65536));w16(b,ACTOR+8,rng.randrange(65536))
            n=buf(b);s=State();lib.powergoal_contact_action_begin(C.byref(s),0x32bd8);out=action_tick(n,s)
            setup(b);run_interval(0x32bd8);compare('contact_entry_guards_callback_claim',n,expected(out,ACTOR,'action'));assert_endpoint(out,s,'action')
        # Exact32cd8 word arithmetic, including signed velocities and wrapped
        # accumulators, checked through the real landing branch and draw.
        velocities=(0,1,2,20,127,32767,32768,65535)
        for angle in range(256):
            for case in range(16):
                b=initial();w16(b,ACTOR+0x5e,angle|(0xab00 if case&1 else 0));w16(b,ACTOR+0x5a,0)
                w16(b,ACTOR+6,rng.choice((0,1,32767,32768,65535)));w16(b,ACTOR+8,rng.choice((0,1,32767,32768,65535)))
                accumulator=(0,1,2,0x7fff,0x8000,0xfff5,0xffff,rng.getrandbits(16))[case%8]
                impulse=(14,11,0,65535,32767,32768,rng.getrandbits(16),65520)[case%8]
                w16(b,ACTOR+0x9a,accumulator);s=State(0x32bd8,0,2,velocities[case%8],impulse,0);n=buf(b)
                out=action_tick(n,s);setup(b,extra=dict(D6=velocities[case%8],D7=impulse));run_interval(0x32c80)
                compare('leap_word_velocity_height_and_landing',n,expected(out,ACTOR,'action'));assert_endpoint(out,s,'action')
        for phase,pc in ((1,0x32c5e),(3,0x32cb2)):
            for counter in (0,1,4,6,32767,32768,32769,65535):
                for owner in (0,1):
                    b=initial();w16(b,ACTOR+0x58,counter);w16(b,ACTOR+0x5a,3)
                    b[ACTOR+1-RAM]=(b[ACTOR+1-RAM]&0xbf)|(owner*0x40)
                    n=buf(b);s=State(0x32bd8,0,phase,20,14,0);out=action_tick(n,s)
                    setup(b,extra=dict(D6=20,D7=14));run_interval(pc)
                    compare('signed_countdown_and_return_ownership',n,expected(out,ACTOR,'action'));assert_endpoint(out,s,'action')
        print('Contact entry/arithmetic:',sum(counts.values()),flush=True)
        for case in range(192):
            b=initial();w16(b,ACTOR+0x5c,rng.randrange(65536));w16(b,ACTOR+6,rng.randrange(65536));w16(b,ACTOR+8,rng.randrange(65536))
            variant=case%6
            if variant==1:b[VICTIM+1-RAM]|=0x20
            if variant==2:w16(b,0x410090,3)
            if variant==3:b[VICTIM+1-RAM]&=0xbf
            if variant==4:b[BALL-RAM]=0x28
            n=buf(b);s=State();lib.powergoal_contact_action_begin(C.byref(s),0x32bd8);setup(b);pc=0x32bd8;timeline=[]
            for interval in range(30):
                if variant==5 and interval==18:
                    n[ACTOR+1-RAM]&=0xbf;u.mem_write(ACTOR+1,bytes([n[ACTOR+1-RAM]]))
                out=action_tick(n,s);run_interval(pc);compare('complete_contact_action_intervals',n,expected(out,ACTOR,'action'));assert_endpoint(out,s,'action')
                timeline.append({'interval':interval+1,'phase':s.phase,'helper':hex(out.render_helper),'base':hex(out.render_base),'height':out.render_height,
                                 'velocity':s.velocity,'impulse':s.impulse,'shadow':bool(out.shadow_requested),'callback':bool(out.callback_requested),'claim':bool(out.claim_called)})
                if out.finished:break
                pc=resume()
            assert len(timeline)==21 and sum(t['shadow'] for t in timeline)==10
            if case<6:chains.append({'case':case,'scenario':('owner_contact','protected_victim','match_guard','victim_without_ball','free_ball_with_victim_flag','ownership_lost_during_recovery')[variant],'intervals':len(timeline),'timeline':timeline})
        # Original returned stack targets: the action has no universal reset.
        caller_paths=[]
        for caller,endpoint in ((0x2f7b8,0x2f77e),(0x2f7b0,0x2f77e),(0x14c10,0x14bf0)):
            for owner in (0,1):
                b=initial();b[ACTOR+1-RAM]=(b[ACTOR+1-RAM]&0xbf)|(owner*0x40)
                w16(b,ACTOR+0x58,0);n=buf(b);s=State(0x32bd8,0,3,65534,65517,0);out=action_tick(n,s)
                setup(b);u.mem_write(STACK,caller.to_bytes(4,'big'));run_interval(0x32cb2,(endpoint,))
                compare('actual_RTS_and_caller_branch',n,expected(out,ACTOR,'action'))
                assert out.finished and reg('A7')==STACK+4
                caller_paths.append({'return':hex(caller),'next':hex(endpoint),'owner':bool(owner),'reset_executed':False})
        # Highest pending-bit dispatcher hands16ab2 the original16948 return.
        dispatch_receipts=[]
        for flags in (0x40,0x41,0x44,0x7f):
            b=initial();w16(b,VICTIM,0x0540);w16(b,VICTIM+0x3c,flags)
            n=buf(b);receive=ReceiveState();out=lib.powergoal_receive_player_tick(n,VICTIM,C.byref(receive),program,q14)
            assert out.external_entry==0x16ab2 and receive.phase==3
            setup(b,VICTIM);run_interval(0x168d6,(0x16ab2,));compare('forward_reaction_callback_dispatch',n,[])
            assert reg('D1')&65535==6 and gl(reg('A7'))==0x16948
            dispatch_receipts.append({'pending_flags':hex(flags),'entry':'0x16ab2','selected_bit':6,'stacked_return':'0x16948'})
        for facing in range(256):
            for variant in range(4):
                b=initial();w16(b,VICTIM+0x5e,(variant*0x3100)|facing);w16(b,VICTIM+0x5c,rng.randrange(65536))
                b[BALL-RAM]=(0x80,0x7f,0xff,0)[variant];w32(b,0x411b8a,VICTIM if variant<2 else ACTOR)
                n=buf(b);s=ReactionState();lib.powergoal_player_reaction_begin(C.byref(s),0x16ab2);out=reaction_tick(n,s)
                setup(b,VICTIM);run_interval(0x16ab2);compare('forward_entry_direction_move_and_release',n,expected(out,VICTIM,'victim'));assert_endpoint(out,s,'victim')
        for height in (0,1,2,127,255,32767,32768,65534,65535):
            for impulse in (0,1,4,32,32767,32768,65532,65535):
                for pose in (0,1):
                    for direction in (0,31,128,255):
                        b=initial();w16(b,VICTIM+0x58,pose);w16(b,VICTIM+0x9a,impulse)
                        w16(b,VICTIM+10,0x1234);w16(b,VICTIM+0x5c,direction);w16(b,VICTIM+0x5e,(direction+32)&255)
                        s=ReactionState(0x16ab2,0,1,pose,2,height);n=buf(b);out=reaction_tick(n,s)
                        setup(b,VICTIM,dict(D4=height,D6=1,A1=0x16c78+pose*2,A3=0x16aaa,A4=0x16b50+(pose+1)*2))
                        run_interval(0x16adc);compare('forward_live_height_and_facing_arithmetic',n,expected(out,VICTIM,'victim'));assert_endpoint(out,s,'victim')
        for case in range(48):
            b=initial();w16(b,VICTIM+0x5e,rng.randrange(65536));w16(b,VICTIM+0x3c,rng.randrange(65536))
            w16(b,VICTIM+6,rng.choice((0,2000,0x1bff,0x1c00,0x1d00,0xe300,0xe400)))
            w16(b,VICTIM+8,rng.choice((0x100,0x220,0x230,0x1000,0x1dd0,0x1e00)))
            b[VICTIM+0x46-RAM]=(0,1,7,17,60,127,255)[case%7];w16(b,0x410090,3 if case%7==0 else 0)
            n=buf(b);s=ReactionState();lib.powergoal_player_reaction_begin(C.byref(s),0x16ab2);setup(b,VICTIM);pc=0x16ab2
            for interval in range(400):
                if interval in (4,35,80) and case%3==0:
                    for address,value in ((VICTIM+10,rng.randrange(65536)),(VICTIM+0x5e,rng.randrange(65536)),(VICTIM+0x3c,rng.randrange(65536))):
                        w16(n,address,value);u.mem_write(address,(value&65535).to_bytes(2,'big'))
                    if s.phase==3:
                        for address,value in ((VICTIM+0x88,0xfff0),(VICTIM+0x5c,128)):
                            w16(n,address,value);u.mem_write(address,value.to_bytes(2,'big'))
                out=reaction_tick(n,s);run_interval(pc);compare('complete_forward_reaction_intervals',n,expected(out,VICTIM,'victim'));assert_endpoint(out,s,'victim')
                if out.finished:break
                pc=resume()
            else:raise AssertionError(('forward reaction did not finish',case))
            pause=121 if r16(b,0x410090)==3 else b[VICTIM+0x46-RAM]+1
            assert interval+1==33+pause+35+1
            reaction_chains.append({'case':case,'intervals':interval+1,'lying_updates':pause,'final_continuation':hex(out.continuation)})
        print('Contact and forward-reaction coroutines:',sum(counts.values()),flush=True)
        # Actual M9 boundary, with the two actor continuations interleaved in
        # roster order on shared RAM. Callback changes only the victim task;
        # no invented ball step or other actor update is inserted here.
        n=buf(base);setup(base);attacker_state=State();victim_state=ReactionState();lib.powergoal_contact_action_begin(C.byref(attacker_state),0x32bd8)
        attacker_context=u.context_save();attacker_pc=0x32bd8;attacker_done=False;victim_done=False;victim_context=None;victim_pc=0x168d6
        pair_timeline=[];stack_ranges.append((STACK+0x200-256,STACK+0x200+8))
        for tick in range(400):
            if victim_context is not None and not victim_done:
                u.context_restore(victim_context)
                if victim_pc==0x168d6:
                    receive=ReceiveState();dispatch=lib.powergoal_receive_player_tick(n,VICTIM,C.byref(receive),program,q14)
                    assert dispatch.external_entry==0x16ab2
                    run_interval(victim_pc,(0x16ab2,));compare('M9_native_boundary_pair_replay',n,[])
                    victim_pc=0x16ab2;lib.powergoal_player_reaction_begin(C.byref(victim_state),victim_pc)
                out=reaction_tick(n,victim_state);run_interval(victim_pc);compare('M9_native_boundary_pair_replay',n,expected(out,VICTIM,'victim'));assert_endpoint(out,victim_state,'victim')
                pair_timeline.append({'update':tick+1,'actor':hex(VICTIM),'kind':'victim','phase':victim_state.phase,'height':out.render_height,'finished':bool(out.finished)})
                victim_done=bool(out.finished)
                if not victim_done:victim_pc=resume();victim_context=u.context_save()
            if not attacker_done:
                u.context_restore(attacker_context);out=action_tick(n,attacker_state);run_interval(attacker_pc)
                compare('M9_native_boundary_pair_replay',n,expected(out,ACTOR,'action'));assert_endpoint(out,attacker_state,'action')
                pair_timeline.append({'update':tick+1,'actor':hex(ACTOR),'kind':'action','phase':attacker_state.phase,'height':out.render_height,'finished':bool(out.finished),'callback':bool(out.callback_requested),'claim':bool(out.claim_called)})
                attacker_done=bool(out.finished)
                if not attacker_done:attacker_pc=resume();attacker_context=u.context_save()
                if out.callback_requested:
                    assert victim_context is None and out.callback.actor==VICTIM
                    u.mem_write(STACK+0x200,RETURN.to_bytes(4,'big'));registers(VICTIM,STACK+0x200);victim_context=u.context_save()
            if attacker_done and victim_done:break
        else:raise AssertionError('paired M9 boundary did not finish')
        stack_ranges.pop()
        pair_report={'input':str((fixture/'workram.bin').relative_to(ROOT)),'provenance':str((fixture/'provenance.json').relative_to(ROOT)),
                     'kind':'native_M9_host_input_replayed_by_original_instructions_not_MAME',
                     'roster_order':['victim','attacker'],'scope':'Only these two actor continuations; other actor/ball updates deliberately remain external inputs.',
                     'timeline':pair_timeline,'outer_updates':tick+1,'final_owner':hex(r32(n,0x411b8a))}
        # Independent natural snapshots supply real intervening task updates.
        def validate_capture(directory,kind):
            directory=directory.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete'] and capture['kind']==kind
            assert capture['program_sha256']==SHA
            for name,digest in capture['sha256'].items():assert sha(directory/name)==digest,('capture artifact changed',name)
            s=State() if kind=='action' else ReactionState()
            if kind=='action':lib.powergoal_contact_action_begin(C.byref(s),0x32bd8)
            else:lib.powergoal_player_reaction_begin(C.byref(s),0x16ab2)
            log=(directory/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:]
            sounds=[];consumer_changes=[];timeline=[];poses=Counter()
            for index,row in enumerate(capture['intervals']):
                before=(directory/f'before{index:04d}-workram.bin').read_bytes();after=(directory/f'after{index:04d}-workram.bin').read_bytes()
                shared=(directory/f'before{index:04d}-shared.bin').read_bytes();after_shared=(directory/f'after{index:04d}-shared.bin').read_bytes()
                actor=row['before_registers']['A2'];n=buf(before)
                out=action_tick(n,s,actor) if kind=='action' else reaction_tick(n,s,actor)
                wanted=bytearray(n);sound=SoundContext();load_sound(sound,wanted,shared)
                for command in out.player.sound_commands[:out.player.sound_count]:assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),command)>=0
                save_sound(sound,wanted);produced=bytearray(sound.shared)
                if shared[0x482:0x484]!=after_shared[0x482:0x484]:consumer_changes.append({'interval':index+1,'before':int.from_bytes(shared[0x482:0x484],'big'),'after':int.from_bytes(after_shared[0x482:0x484],'big')})
                assert produced[0x482:0x484]==shared[0x482:0x484]
                produced[0x482:0x484]=after_shared[0x482:0x484]
                assert produced==after_shared,('MAME shared sound RAM',kind,index+1)
                spans=[(actor,actor+0x4c),(actor+0x58,actor+256),(BALL,BALL+256),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
                if kind=='action':
                    victim=int(capture['contact_victim'],16)
                    spans.extend(((victim,victim+256),(0x41009c,0x41011c),(0x410836,0x410838),(0x411b88,0x411b92)))
                for lo,hi in spans:
                    if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                        diff=[(hex(i+RAM),before[i],wanted[i],after[i]) for i in range(lo-RAM,hi-RAM) if wanted[i]!=after[i]]
                        raise AssertionError(('MAME WorkRAM',kind,index+1,diff[:25]))
                observed=[]
                for line in segments[index].splitlines():
                    if not line.startswith(('DIRECT ','BODY ','SHADOW ','SOUND ','CLAIM ','CALLBACK ','RELEASE ')):continue
                    values=[int(v,16) for v in re.findall(r'=(\w+)',line)]
                    if line.startswith('DIRECT '):observed.append(('direct',*values))
                    elif line.startswith('BODY '):observed.append(('render',*values))
                    elif line.startswith('SHADOW '):observed.append(('shadow',*values))
                    elif line.startswith('SOUND '):observed.append(('sound',*values))
                    elif line.startswith('CLAIM '):observed.append(('claim',*values))
                    elif line.startswith('CALLBACK '):observed.append(('callback',*values[:2]))
                    elif line.startswith('RELEASE '):observed.append(('release',*values))
                assert observed==expected(out,actor,kind),('MAME events',kind,index+1,observed,expected(out,actor,kind))
                sounds.extend(out.player.sound_commands[:out.player.sound_count])
                timeline.append({'interval':index+1,'phase':s.phase,'render_helper':hex(out.render_helper),
                                 'render_table':hex(out.player.render_table),'render_base':hex(out.render_base) if kind=='action' else None,
                                 'pose_offset':out.player.pose_offset,'render_height':out.render_height,'render_x':out.player.render_x,'render_y':out.player.render_y,
                                 'render_facing':out.player.render_facing,'shadow_requested':bool(out.shadow_requested),'sound_commands':list(out.player.sound_commands[:out.player.sound_count]),
                                 'velocity':s.velocity if kind=='action' else None,'impulse':s.impulse if kind=='action' else None,
                                 'callback':bool(out.callback_requested) if kind=='action' else False,'claim':bool(out.claim_called) if kind=='action' else False})
                if out.yielded:
                    assert row['after_registers']['PC']==0x974
                    assert r16(after,row['after_registers']['SP']+4)==1
                    poses[f'{out.render_helper:x}:{out.render_base if kind=="action" else out.player.render_table:x}:{out.player.pose_offset:x}']+=1
                    if kind=='action':assert (row['after_registers']['D6']&65535,row['after_registers']['D7']&65535)==(s.velocity,s.impulse)
                    elif out.render_helper==0x179c4:assert row['after_registers']['D4']&65535==s.height
                else:
                    assert out.finished and index==len(capture['intervals'])-1
                    assert out.continuation==(0x32cd6 if kind=='action' else 0x14ba8)
                    assert row['after_registers']['PC']==(int(capture['caller_return_pc'],16) if kind=='action' else 0x14ba8)
            return {'passed':True,'kind':kind,'capture':str(directory.relative_to(ROOT)),'actor':hex(actor),'entry':capture['entry'],
                    'caller_return_pc':capture['caller_return_pc'],'finish_pc':capture['finish_pc'],'intervals':len(capture['intervals']),
                    'yield_intervals':sum(poses.values()),'poses':dict(poses),'timeline':timeline,
                    'sound_commands':[hex(v) for v in sounds],'compared_workram_spans':[[hex(lo),hex(hi)] for lo,hi in spans],
                    'compared_workram_bytes':sum(hi-lo for lo,hi in spans),'shared_sound_bytes_per_interval':2046,
                    'external_audio_consumer_pointer':{'maincpu_address':'0xc00482','bytes':2,'owner':'independent original audio CPU','changes':consumer_changes},
                    'body_shadow_sound_callback_claim_arguments_equal':True,'capture_run_sha256':sha(directory/'run.json'),
                    'excluded':'Actor projection cache+4c..57, scheduler stack/task writes, sprite/render pools; full F3 pixels and mixed audio are not claimed.'}
        natural=[validate_capture(args.action_capture,'action'),validate_capture(args.victim_capture,'victim')]
        origins=[sha(directory/'contact_origin-workram.bin') for directory in (args.action_capture,args.victim_capture)]
        assert origins[0]==origins[1],'Natural action/victim runs did not begin at the same original contact state'
        natural_pair={'same_original_contact_state':True,'contact_origin_workram_sha256':origins[0],
                      'action_actor':natural[0]['actor'],'victim_actor':natural[1]['actor'],
                      'captures':[r['capture'] for r in natural]}
    verify_source_snapshot(ROOT,source_hashes)
    inputs=[fixture/'workram.bin',fixture/'provenance.json',fixture/'source-baseline.json']
    for directory in (args.action_capture,args.victim_capture):inputs.extend(directory/name for name in ('run.json','debug.log','capture-source.py'))
    report={'passed':True,'program_sha256':SHA,'random_seed':'0x9532bd8','total_cases_passed':sum(counts.values()),
            'original_instruction_cases':dict(counts),'memory_write_events':dict(write_counts),'nonstack_write_address_width_counts':dict(write_footprints),
            'write_scope':'Every original write is checked against explicitly bounded actor/ball/global/stack ranges. All128KiB WorkRAM is compared outside synthetic original call-stack scratch. This does not claim matching machine-store order for compiled C.',
            'event_argument_comparisons':dict(event_counts),'unexpected_write_events':0,'branches':dict(branches),
            'contact_action_scenarios':chains,'forward_reaction_scenarios':reaction_chains,'callback_dispatch_handoffs':dispatch_receipts,
            'caller_returns':caller_paths,'native_host_boundary_replay':pair_report,'independent_mame':natural,'natural_capture_pair':natural_pair,
            'comparison':'Original instruction execution at every real974 waitword1, exact callback/sound/claim/release/body/shadow arguments, signed-word velocity/height/counters and live D4/D6/D7. Genuine32cd6 RTS or14ba8 reset jump; caller resumes in same outer update.',
            'boundaries':{'0xb8a':'Callback target and ID retained; original task-stack replacement is external to the coroutine.',
                          '0x17960':'Direct-base XYZ body after movement.','0x1796e':'Direct-base ground body without shadow.',
                          '0x179c4':'Forward-reaction XYZ body after movement, with original LOD table16aaa.',
                          '0x177fa':'Separate ground shadow offset0 after airborne body.',
                          '0x17a3a':'Ground lying image with4716.','0x17368':'Ground get-up image consumes pre-moveXY.',
                          '0x1886':'Sound-command event; natural comparison additionally executes the recovered producer.',
                          '0x974':'True scheduler yield, original waitword1 and live registers preserved.',
                          '0x32cd6':'Original action RTS; retained AI or human caller determines continuation.',
                          '0x14ba8':'Forward victim reset entry before executing outer reset/dispatch.'},
            'limitations':['Only32bd8 and its directly requested16ab2 victim plus existing16c16 tail are new here; other pending reactions remain explicit.',
                           'Directed arithmetic/interleaving fixtures test original widths/control flow, not reachability of arbitrary RAM states.',
                           'Native M9 fixture is labelled input provenance, not an original-MAME capture.'],
            'sources_sha256':source_hashes,'sources_unchanged_during_run':True,
            'input_artifacts_sha256':{str(p.resolve().relative_to(ROOT)):sha(p) for p in inputs},'capture_inventory_verified':True}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'mame_intervals':[r['intervals'] for r in natural],'report':str(args.out)},indent=2))
if __name__=='__main__':main()
