#!/usr/bin/env python3
"""Check original AI turn, pass/lob and ground-shot action continuations.

Original decision/movement/launch bytes execute unchanged. Only the documented
sound/render boundaries return as event stubs; every coroutine stops at the
real 0x974 yield. Actual MAME intervals independently check the live pass.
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

from validate_player import Input, State as PlayerState, Events as PlayerEvents
from validate_sound_commands import SoundContext, load_state as load_sound, save_state as save_sound

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000; SIZE=0x20000; ACTOR=0x4124c8; BALL=0x413b48
STACK=0x417000; RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class State(C.Structure):
    _fields_=[(n,C.c_uint32) for n in ('entry','table','counts')]+[(n,C.c_uint16) for n in ('phase','index','remaining','kind')]
class Events(C.Structure):
    _fields_=[('player',PlayerEvents),('continuation',C.c_uint32),('fault_entry',C.c_uint32),('yielded',C.c_uint8),('finished',C.c_uint8),('reserved',C.c_uint8*2)]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/ai-actions/validation.json')
    args=p.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    atan=(C.c_uint8*513).from_buffer_copy(rom[0x2bcc2:0x2bec3])
    base=(ROOT/'captures/ai-lob-action-001/before0000-workram.bin').read_bytes()
    rng=random.Random(0x95157b8);counts=Counter();writecounts=Counter();eventcounts=Counter()
    writes=[];bad=[];events=[];stops=set();chains=[];boundary_counts=Counter()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    # These are output boundaries; no action, table, movement or launch patch.
    for pc in (0x1886,0x17368,0x172e2,0x17188,0x179d0):u.mem_write(pc,bytes.fromhex('4e75'))
    allowed=[(STACK-256,STACK+8),(ACTOR,ACTOR+256),(BALL,BALL+256),
             (0x410836,0x410838),(0x411b84,0x411b8a),(0x412eb8,0x412eba),(0x4139b8,0x4139ba)]
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def code(uc,pc,size,user):
        if pc in stops:uc.emu_stop();return
        a=reg('A2')
        if pc==0x1886:events.append(('sound',gw(reg('A7')+4)))
        elif pc==0x17368:events.append(('render',reg('A3'),reg('D5')&65535,reg('D2')&65535,reg('D3')&65535,gw(a+0x5e)))
        elif pc==0x172e2:events.append(('render',0x15332,reg('D7')&65535,reg('D2')&65535,reg('D3')&65535,gw(a+0x98)))
        elif pc==0x17188:events.append(('render',reg('A3'),0,gw(a+6),gw(a+8),gw(a+0x5e)))
        elif pc==0x179d0:events.append(('render',reg('A3'),reg('D5')&65535,gw(a+6),gw(a+8),gw(a+0x5e)))
    def memory(uc,access,a,size,value,user):
        writes.append((a,size))
        if not any(lo<=a and a+size<=hi for lo,hi in allowed):bad.append((a,size));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def setup(b,registers=None):
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        u.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        for key,value in dict(A2=ACTOR,A5=0x410000,A6=STACK,A7=STACK,**(registers or {})).items():
            u.reg_write(getattr(K,'UC_M68K_REG_'+key),value&0xffffffff)
    def clear(stopset):
        writes.clear();events.clear();bad.clear();stops.clear();stops.update(stopset)
    def event_list(out):
        e=[('sound',v) for v in out.sound_commands[:out.sound_count]]
        assert not out.effect.requested
        if out.rendering:e.append(('render',out.render_table,out.pose_offset,out.render_x,out.render_y,out.render_facing))
        return e
    def compare(name,native,expected_events=()):
        assert not bad,(name,'unexpected original writes',bad,hex(reg('PC')))
        actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(native)
        wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
        if wanted!=actual:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((name,counts[name],'RAM',diff[:24]))
        assert list(expected_events)==events,(name,counts[name],'events',expected_events,events)
        counts[name]+=1;writecounts[name]+=len(writes);eventcounts[name]+=len(events)
    def run(name,entry,b,native,expected_events=(),end=RETURN,registers=None):
        setup(b,registers);clear({end});u.emu_start(entry,RETURN,count=10000)
        assert reg('PC')==end,(name,'endpoint',hex(reg('PC')),hex(end),bad)
        compare(name,native,expected_events)
    def initial():
        b=bytearray(base);b[ACTOR-RAM:ACTOR-RAM+256]=bytes(256)
        b[ACTOR-RAM]=2;b[ACTOR+1-RAM]=0x41
        for off,val in ((6,0),(8,4096),(0x20,0),(0x40,30),(0x42,28),(0x44,12),(0x5c,128),(0x5e,128),(0x6e,0),(0x78,0xffff),(0x80,0xffff),(0x8a,38),(0x8c,3584),(0xb0,512)):
            w16(b,ACTOR+off,val)
        w32(b,ACTOR+0x28,0xffffff00);w32(b,ACTOR+0x66,0x4139c8)
        w16(b,0x411ff6,5);w16(b,0x410090,0);w16(b,0x410126,0);b[0xf7b5]=0
        w16(b,0x40fc48,0);w16(b,0x40fc4a,0)
        # Defined actual projection coefficients, not a bypass of bounds.
        w16(b,0x408144,0);w16(b,0x40813c,240)
        for a,v in ((0x40fc4c,0),(0x40fc4e,0),(0x40fc20,512),(0x40fc24,0),(0x40fc28,0),(0x40fc2c,32)):w16(b,a,v)
        for row in range(224):w32(b,0x40f820+row*4,65536)
        return b

    names=('recovered_ai_actions','recovered_player','recovered_ball_launch','recovered_ball_control','recovered_geometry','recovered_movement','recovered_sound_commands')
    sources=[ROOT/f'logic/{name}.c' for name in names]
    with tempfile.TemporaryDirectory(prefix='powergoal-ai-actions-') as td:
        so=Path(td)/'actions.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_ai_actions_begin.argtypes=[C.POINTER(State),C.c_uint32];lib.powergoal_ai_actions_begin.restype=None
        lib.powergoal_ai_actions_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,tab,ptr];lib.powergoal_ai_actions_tick.restype=Events
        lib.powergoal_ai_launch_pass.argtypes=[ptr,C.c_uint32,tab];lib.powergoal_ai_launch_pass.restype=Events
        lib.powergoal_player_launch_ground_shot.argtypes=[ptr,C.c_uint32,tab,ptr];lib.powergoal_player_launch_ground_shot.restype=PlayerEvents
        lib.powergoal_curved_kick_to_distance.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint16,C.c_uint8,tab];lib.powergoal_curved_kick_to_distance.restype=C.c_uint32
        lib.powergoal_player_idle.argtypes=[ptr,C.c_uint32];lib.powergoal_player_idle.restype=PlayerEvents
        lib.powergoal_player_tick_to_dispatch.argtypes=[ptr,C.c_uint32,C.POINTER(Input),C.POINTER(PlayerState),tab,ptr];lib.powergoal_player_tick_to_dispatch.restype=PlayerEvents
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int

        for curve,entry in ((1,0x2b00c),(255,0x2b004)):
            for angle in range(256):
                b=initial();w16(b,BALL+6,rng.getrandbits(16));w16(b,BALL+8,rng.getrandbits(16));w16(b,0x40e860,rng.getrandbits(16))
                distance=rng.choice((0,1,63,64,255,1024,3584,32767,32768,65535));speed=rng.choice((1,16,30,38,64,32768,65535))
                n=buf(b);fault=lib.powergoal_curved_kick_to_distance(n,ACTOR,angle,distance,speed,curve,q14);assert not fault
                run('curved_distance_wrapper',entry,b,n,registers=dict(D0=angle,D1=distance,D2=speed))
            b=initial();n=buf(b);fault=lib.powergoal_curved_kick_to_distance(n,ACTOR,128,3584,0,curve,q14)
            assert fault==0x2b04a;run('curved_zero_speed_prefix',entry,b,n,end=fault,registers=dict(D0=128,D1=3584,D2=0))
        for angle in range(256):
            for nibble in (5,6,7,9,10,11,13,14,15):
                b=initial();w16(b,ACTOR+0x5e,angle);w16(b,ACTOR+0x5c,rng.randrange(256));b[ACTOR+0x29-RAM]=0xf0|nibble
                w16(b,ACTOR+6,rng.randrange(-7200,7201));w16(b,ACTOR+8,rng.randrange(0,8193));w16(b,0x40e860,rng.getrandbits(16))
                w32(b,ACTOR+0x8a,rng.choice((0x001e0400,0x00230900,0x00260e00,0x00301800)))
                n=buf(b);out=lib.powergoal_ai_launch_pass(n,ACTOR,q14);assert not out.fault_entry and out.player.kicked
                run('pass_launch_and_curve',0x15886,b,n,event_list(out.player))
                if angle%3==0:
                    w32(b,ACTOR+0x8a,rng.choice((0x0010003c,0x0020003e,0x002e0040)))
                    n=buf(b);out=lib.powergoal_player_launch_ground_shot(n,ACTOR,q14,atan);assert out.kicked
                    run('ground_launch_entry',0x15a54,b,n,event_list(out))
        print('Launch helpers:',sum(counts.values()),flush=True)

        def chain(entry,b,label,rebind_after_bonus=False):
            setup(b);n=buf(b);state=State();lib.powergoal_ai_actions_begin(C.byref(state),entry)
            pc=entry;yields=0;sounds=[];tables=set();release=[]
            for tick in range(70):
                out=lib.powergoal_ai_actions_tick(n,ACTOR,C.byref(state),program,q14,atan)
                assert not out.fault_entry,(label,'native fault',hex(out.fault_entry))
                stopset={0x974,0x14ba8,RETURN,0xaef6,0xaefe,0xaf12};clear(stopset)
                u.emu_start(pc,RETURN,count=20000);end=reg('PC')
                expected=0x974 if out.yielded else (out.player.external_entry or (RETURN if out.continuation==0x2f77e else out.continuation))
                assert end==expected,(label,tick,'boundary',hex(end),hex(expected),bad,state.phase)
                compare(label,n,event_list(out.player));boundary_counts[hex(end)]+=1
                if out.player.kicked:release.append(tick+1)
                sounds.extend(out.player.sound_commands[:out.player.sound_count])
                if not out.yielded:
                    assert out.finished or out.player.external_entry
                    chains.append({'name':label,'entry':hex(entry),'yield_intervals':yields,'release_intervals':release,'sounds':sounds,'render_tables':sorted(tables),'end':hex(end)})
                    return
                assert gw(reg('A7')+4)==1
                if state.phase in (1,5):assert state.remaining==(reg('D6')&65535),(label,'duration',state.remaining,reg('D6'))
                tables.add(hex(out.player.render_table));yields+=1
                sp=reg('A7');pc=int.from_bytes(u.mem_read(sp,4),'big');u.reg_write(K.UC_M68K_REG_A7,sp+4)
                if rebind_after_bonus and state.phase==4:
                    # Model an external selector changing actor ownership in
                    # the real gap between yields, while original A4 is live.
                    w16(n,ACTOR+0x6e,1);u.mem_write(ACTOR+0x6e,bytes.fromhex('0001'))
            raise AssertionError((label,'did not finish'))

        entries=(0x15442,0x15790,0x157a6,0x157b0,0x157b8,0x159d4,0x159ea,0x159f4)
        for entry in entries:
            for case in range(48):
                b=initial();angle=(case*37)&255
                w16(b,ACTOR+0x5c,angle);w16(b,ACTOR+0x5e,(angle+case*8)&255)
                w16(b,ACTOR+6,rng.choice((-7360,-7172,0,7172,7360)));w16(b,ACTOR+8,rng.choice((255,256,4096,8128,8129)))
                w16(b,ACTOR+0x40,rng.choice((0,1,12,30,32767,32768,65535)));w16(b,ACTOR+0x42,rng.choice((0,12,28,65535)));w16(b,ACTOR+0x44,rng.choice((0,2,12,40)))
                b[ACTOR+1-RAM]=1 if case%4==0 else 0x41;b[0x10126]=1 if case%4==1 else 0
                w16(b,ACTOR+0x90,0xff55 if case&1 else 0);w16(b,ACTOR+0x94,0xff55 if case&2 else 0)
                w16(b,ACTOR+0x8e,0);w16(b,ACTOR+0x92,rng.getrandbits(16));w16(b,0x40fc48,case%3)
                b[ACTOR+0x29-RAM]=rng.choice((0xff,0xf5,0xf6,0xf7,0xf9,0xfa,0xfb,0xfd,0xfe))
                chain(entry,b,'turn_coroutine' if entry==0x15442 else ('pass_coroutine' if entry<0x15900 else 'ground_coroutine'))
        # Original post-kick ability boundaries: report the true call instead
        # of inventing their result/CCR or clearing a controller ability.
        for entry in (0x15790,0x157a6,0x157b0,0x157b8):
            for mode in (0,1,2,5):
                for flags in (0,8):
                    for direction in (0xff,0xfe,0xfd):
                        b=initial();w16(b,ACTOR+0x8e,0x200);w16(b,ACTOR+0x90,0xff00)
                        w16(b,0x411ff6,mode);b[0xf7b5]=flags;b[ACTOR+0x29-RAM]=direction
                        chain(entry,b,'pass_bonus_boundary')
        for mode in (0,1,2,5):
            b=initial();w16(b,ACTOR+0x8e,0x200);w16(b,ACTOR+0x90,0xff00)
            w16(b,0x411ff6,mode);w16(b,0x411ff8,2 if mode!=2 else 1);b[0xf7b5]=8
            chain(0x157b0,b,'pass_bonus_preserves_live_A4',rebind_after_bonus=True)
        print('Action coroutines:',sum(counts.values()),flush=True)

        # Exact completion boundaries from existing human actions. The live
        # selected bit may already be clear; these APIs do not force human AI.
        for kind in ('ground','turn'):
            for case in range(128):
                b=initial();b[ACTOR+1-RAM]=rng.choice((1,0x41,0x81,0xc1))
                for off in (4,0xa,0x58,0x5c,0x5e,0x88,0x92,0x98,0x9e,0xa4):w16(b,ACTOR+off,rng.getrandbits(16))
                inp=Input.from_buffer_copy(b[ACTOR+0x28-RAM:ACTOR+0x2c-RAM]);n=buf(b)
                state=PlayerState(0,3 if kind=='ground' else 4,5 if kind=='ground' else 3,0,0)
                if kind=='turn':w16(b,ACTOR+0x58,3);n=buf(b)
                out=lib.powergoal_player_tick_to_dispatch(n,ACTOR,C.byref(inp),C.byref(state),q14,atan)
                expected=0x14ba8 if kind=='ground' else 0x14bf0
                assert out.external_entry==expected and not out.rendering
                setup(b,dict(D6=0,D7=24,A3=0x15332,A4=0x15b0e))
                u.mem_write(STACK,((0x15a48 if kind=='ground' else 0x14bf0)).to_bytes(4,'big'))
                u.mem_write(STACK-2,bytes.fromhex('0001'));u.reg_write(K.UC_M68K_REG_A7,STACK-2)
                clear({expected});u.emu_start(0x1734e if kind=='ground' else 0x1540c,RETURN,count=2000)
                assert reg('PC')==expected;compare('human_'+kind+'_dispatch_boundary',n)
        for case in range(512):
            b=initial();b[ACTOR+1-RAM]=rng.choice((1,0x41,0x81));w16(b,ACTOR+0x72,rng.choice((0,0x580,0x581,32768,65535)))
            w16(b,ACTOR+0xb0,rng.choice((0,0xdf,0xe0,0x15f,0x160,0x180,0x181,32768,65535)))
            w16(b,ACTOR+0x5c,rng.randrange(256));w16(b,ACTOR+0x5e,rng.randrange(256));w16(b,ACTOR+0x22,rng.choice((0,0x13,0x1e)))
            for off in (0xaa,0xab,0xac,0xad):b[ACTOR+off-RAM]=rng.randrange(256)
            n=buf(b);out=lib.powergoal_player_idle(n,ACTOR);run('idle_without_input_decode',0x14cd4,b,n,event_list(out),end=0x974)

        # Independent actual-MAME pass. Original rendering executes in the
        # capture, so compare every action-owned byte and all sound state;
        # projection caches, sprite queues and scheduler scratch are external.
        directory=ROOT/'captures/ai-lob-action-001';receipt=json.loads((directory/'run.json').read_text())
        state=State();lib.powergoal_ai_actions_begin(C.byref(state),0x157b8)
        releases=[];graphics=[];scoped_bytes=0
        for index,row in enumerate(receipt['intervals']):
            assert row['update']==index+1
            def captured(name):
                path=directory/name;data=path.read_bytes();assert hashlib.sha256(data).hexdigest()==receipt['sha256'][name];return data
            before=captured(f'before{index:04d}-workram.bin');after=captured(f'after{index:04d}-workram.bin')
            shared=captured(f'before{index:04d}-shared.bin');after_shared=captured(f'after{index:04d}-shared.bin')
            actor=row['before_registers']['A2'];n=buf(before)
            out=lib.powergoal_ai_actions_tick(n,actor,C.byref(state),program,q14,atan)
            assert not out.fault_entry and not out.player.external_entry
            endregs=row['after_registers'];wanted=bytearray(n);sound=SoundContext();load_sound(sound,wanted,shared)
            for command in out.player.sound_commands[:out.player.sound_count]:
                assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),command)>=0
            save_sound(sound,wanted);assert bytes(sound.shared)==after_shared,('MAME shared sound RAM',index+1)
            spans=[(actor,actor+0x4c),(actor+0x58,actor+256),(BALL,BALL+256),(0x410836,0x410838),
                   (0x411b84,0x411b8a),(0x412eb8,0x412eba),(0x4139b8,0x4139ba),
                   (0x40e7c8,0x40e856),(0x417c00,0x417c40)]
            for lo,hi in spans:
                if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                    diff=[(hex(i+RAM),before[i],wanted[i],after[i]) for i in range(lo-RAM,hi-RAM) if wanted[i]!=after[i]]
                    raise AssertionError(('actual MAME pass',index+1,diff[:25]))
            scoped_bytes=sum(hi-lo for lo,hi in spans)
            if out.player.kicked:releases.append(index+1)
            if out.yielded:
                assert endregs['PC']==0x974 and state.remaining==(endregs['D6']&65535)
                assert state.table==endregs['A3'] and state.counts+(state.index+1)*2==endregs['A4']
                lod=r16(after,0x40fc48)
                if lod and r32(after,actor+0x54)<0x20000:lod=3
                base_graphic=int.from_bytes(rom[out.player.render_table+lod*2:out.player.render_table+lod*2+2],'big')
                assert (endregs['D5']&65535)==(base_graphic+out.player.pose_offset)&65535
                graphics.append((base_graphic+out.player.pose_offset+(((out.player.render_facing+16)&255)>>5))&65535)
            else:assert out.finished and out.continuation==endregs['PC']==0x14ba8 and index==30
        assert releases==[8] and len(graphics)==30
        mame={'passed':True,'capture':str(directory.relative_to(ROOT)),'intervals':31,'yield_intervals':30,'release_interval':8,
              'final_entry':'0x14ba8','action_and_sound_workram_bytes_per_interval':scoped_bytes,
              'shared_sound_bytes_per_interval':2048,'render_table_pose_duration_and_graphic_ids_equal':True,
              'graphic_ids':graphics,'compared_workram_spans':[[hex(lo),hex(hi)] for lo,hi in spans],
              'excluded':'Original projection-cache actor+4c..57, sprite queue/allocation state and scheduler stack. These are not action logic.',
              'capture_run_sha256':hashlib.sha256((directory/'run.json').read_bytes()).hexdigest()}
    report={'passed':True,'program_sha256':SHA,'random_seed':'0x95157b8','original_instruction_cases':dict(counts),
            'total_cases_passed':sum(counts.values()),'memory_write_events':dict(writecounts),'unexpected_write_events':0,
            'event_argument_comparisons':dict(eventcounts),'coroutine_endpoints':dict(boundary_counts),'coroutine_scenarios':chains,
            'comparison':'All128KiB Work RAM except256 bounded stack scratch bytes plus8 synthetic stack/return bytes, and exact sound/render arguments; actual MAME comparison has the narrower documented scope.',
            'independent_mame':mame,'boundaries':{'0x1886':'Record sound ID; return without executing dispatcher in isolated tests. Actual MAME comparison uses the recovered sound dispatcher and compares full shared sound RAM.',
                '0x17368,0x172e2,0x17188,0x179d0':'Record original render arguments; replace only external renderer body with RTS.',
                '0x974':'Real yield boundary, waitword1 verified; resume caller without other game tasks.',
                '0xaef6,0xaefe,0xaf12':'Bonus ability bodies remain external; exact pre-call state and entry checked.',
                '0x2b04a':'Zero-speed division prefix stops before original arithmetic fault; no invented speed.'},
            'limitations':['No full scheduler, F3 sprite queue or bonus ability implementation is claimed.','Directed integer cases test branch/arithmetic correspondence, not reachability of every input state.'],
            'sources_sha256':{str(path.relative_to(ROOT)):hashlib.sha256(path.read_bytes()).hexdigest() for path in sources}}
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:v for k,v in report.items() if k not in ('coroutine_scenarios','independent_mame')},indent=2))

if __name__=='__main__':main()
