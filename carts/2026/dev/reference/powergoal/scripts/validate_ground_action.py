#!/usr/bin/env python3
"""Compare complete original15b18 ground action and contact helpers with C.

Every action, movement, hitbox, opponent decision and ball-launch instruction
executes unchanged. Sound/render/callback/effect allocation are named output
boundaries; real974 yields retain live original registers across intervals.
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
RAM=0x400000;SIZE=0x20000;ACTOR=0x4124c8;OWNER=0x412fc8;NEAR=0x4130c8
BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class State(C.Structure):
    _fields_=[('entry',C.c_uint32),('continuation',C.c_uint32)]+[(k,C.c_uint16) for k in ('phase','index','remaining','hit_kind')]
class Callback(C.Structure):_fields_=[('actor',C.c_uint32),('id',C.c_uint16),('reserved',C.c_uint16)]
class Events(C.Structure):
    _fields_=[('player',PlayerEvents),('continuation',C.c_uint32),('fault_entry',C.c_uint32),('callbacks',Callback*2)]+[(k,C.c_uint8) for k in ('yielded','finished','claimed','callback_count')]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/ground-action/validation.json')
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/ground-action-001')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    base=(ROOT/'captures/ai-lob-action-001/before0000-workram.bin').read_bytes()
    rng=random.Random(0x9515b18);counts=Counter();writes_count=Counter();events_count=Counter();branches=Counter();chains=[]
    writes=[];bad=[];events=[];stops=set()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    for pc in (0x1886,0x179d0,0x17368,0xb8a):u.mem_write(pc,bytes.fromhex('4e75'))
    #15c92 intentionally tests BEQ after allocator52be. A successful slot
    #returnsZ=1 and skips the direction write; failure returnsZ=0 and15ca2
    #writes the returned end-slot+a. Both outcomes are checked below.
    u.mem_write(0x52be,bytes.fromhex('72004e75'))
    allocation_failure=False
    allowed=[(STACK-256,STACK+8),(0x4123c8,0x413ac8),(BALL,BALL+256),
             (0x41009c,0x41011c),(0x410836,0x410838),(0x411b84,0x411b92),(0x40e860,0x40e862),(0x40fc94,0x40fc95),(0x40fea0,0x40fea2)]
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def hook(uc,pc,size,user):
        if pc in stops:uc.emu_stop();return
        if pc in (0x15c52,0x15c5a,0x15c6c,0x15c78,0x176de,0x17716,0x17732,0x17756,0x17760,0x177e2,0x177f0,0x15b94,0x14ba8):branches[hex(pc)]+=1
        a=reg('A2')
        if pc==0x1886:events.append(('sound',gw(reg('A7')+4)))
        elif pc==0x52be:events.append(('effect',reg('D0')&65535,reg('D2')&65535,reg('D3')&65535,reg('D4')&65535,gw(a+0x5e)))
        elif pc==0xb8a:events.append(('callback',reg('A0'),gw(reg('A7')+4)))
        elif pc==0x2b22a:events.append(('claim',a))
        elif pc in (0x179d0,0x17368):
            x,y=(gw(a+6),gw(a+8)) if pc==0x179d0 else (reg('D2')&65535,reg('D3')&65535)
            events.append(('render',reg('A3'),reg('D5')&65535,x,y,gw(a+0x5e)))
    def memory(uc,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def setup(b,registers=None):
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'));u.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x9876abcd)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        for k,v in dict(A2=ACTOR,A5=0x410000,A6=STACK,A7=STACK,**(registers or {})).items():u.reg_write(getattr(K,'UC_M68K_REG_'+k),v&0xffffffff)
    def clear(stopset):writes.clear();bad.clear();events.clear();stops.clear();stops.update(stopset)
    def expected(out):
        e=[('callback',out.callbacks[i].actor,out.callbacks[i].id) for i in range(out.callback_count)]
        if out.claimed:e.append(('claim',ACTOR))
        e.extend(('sound',int(v)) for v in out.player.sound_commands[:out.player.sound_count])
        if out.player.effect.requested:
            eff=out.player.effect;e.append(('effect',eff.kind,eff.x,eff.y,eff.height,eff.angle))
        if out.player.rendering:e.append(('render',out.player.render_table,out.player.pose_offset,out.player.render_x,out.player.render_y,out.player.render_facing))
        return e
    def compare(group,native,expected_events=()):
        assert not bad,(group,'unexpected writes',bad,hex(reg('PC')))
        actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(native)
        wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
        if allocation_failure:
            effects=[e for e in expected_events if e[0]=='effect']
            if effects:assert int.from_bytes(actual[0xfea0:0xfea2],'big')==effects[-1][-1],('original failure direction payload',group,counts[group],actual[0xfea0:0xfea2].hex(),effects,hex(reg('A0')),[(hex(a),n) for a,n in writes if a==0x40fea0])
            wanted[0xfea0:0xfea2]=actual[0xfea0:0xfea2]
        if actual!=wanted:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((group,counts[group],'RAM',diff[:30]))
        assert list(expected_events)==events,(group,counts[group],'events',expected_events,events)
        counts[group]+=1;writes_count[group]+=len(writes);events_count[group]+=len(events)
    def run(group,entry,b,native,expected_events=(),registers=None):
        setup(b,registers);clear({RETURN});u.emu_start(entry,RETURN,count=50000)
        assert reg('PC')==RETURN,(group,'end',hex(reg('PC')),bad)
        compare(group,native,expected_events)
    def initial():
        b=bytearray(base)
        for actor,team in ((ACTOR,0x4139c8),(OWNER,0x413a48),(NEAR,0x413a48)):
            b[actor-RAM:actor-RAM+256]=bytes(256);b[actor-RAM]=2 if actor==ACTOR else 3
            w16(b,actor+6,2000+(1000 if actor!=ACTOR else 0));w16(b,actor+8,4096);w16(b,actor+0x5c,0);w16(b,actor+0x5e,0)
            w16(b,actor+0x22,10 if actor==ACTOR else (11 if actor==OWNER else 12));w16(b,actor+0x6e,0xffff);w32(b,actor+0x66,team)
            w16(b,actor+0x40,30);w16(b,actor+0x44,12);w16(b,actor+0x88,16)
            b[actor+0x47-RAM]=20;b[actor+0x48-RAM]=20;b[actor+0x4b-RAM]=20
        w16(b,ACTOR+0x70,0);w16(b,ACTOR+0x72,1000);w16(b,ACTOR+0x78,0xffff);w32(b,ACTOR+0x7a,NEAR);w16(b,ACTOR+0x80,1000)
        w32(b,0x411b8a,OWNER);w16(b,0x410090,0);w16(b,0x410126,0);b[0x123c4]=0;w16(b,0x411ff6,0)
        w16(b,0x40e860,0x1234);b[BALL-RAM]=0x20;w16(b,BALL+10,0);w16(b,BALL+0x22,40)
        b[0x139de]=0;b[0x13a5e]=0;w16(b,0x40fc48,0);w16(b,0x40fc4a,0)
        w16(b,0x408144,0);w16(b,0x40813c,240)
        for a,v in ((0x40fc4c,0),(0x40fc4e,0),(0x40fc20,512),(0x40fc24,0),(0x40fc28,0),(0x40fc2c,32)):w16(b,a,v)
        for row in range(224):w32(b,0x40f820+row*4,65536)
        return b

    names=('recovered_ground_action','recovered_keeper','recovered_keeper_animation','recovered_player','recovered_ball_launch','recovered_ball_control','recovered_contact','recovered_geometry','recovered_movement','recovered_sound_commands')
    sources=[ROOT/f'logic/{name}.c' for name in names]
    source_hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_player.py',ROOT/'scripts/validate_sound_commands.py',ROOT/'scripts/capture_ground_action.py'])
    with tempfile.TemporaryDirectory(prefix='powergoal-ground-action-') as td:
        so=Path(td)/'ground.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_ground_action_begin.argtypes=[C.POINTER(State),C.c_uint32]
        lib.powergoal_ground_action_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,tab,tab];lib.powergoal_ground_action_tick.restype=Events
        lib.powergoal_ground_action_opponent.argtypes=[ptr,C.c_uint32,ptr,tab]
        lib.powergoal_ground_action_ball_window.argtypes=[ptr,C.c_uint32,*([C.c_uint16]*4),tab];lib.powergoal_ground_action_ball_window.restype=C.c_uint16
        lib.powergoal_ground_action_nearest.argtypes=[ptr,C.c_uint32,*([C.c_uint16]*4),tab];lib.powergoal_ground_action_nearest.restype=Events
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int

        for angle in range(256):
            for case in range(12):
                b=initial();forward,half_x,half_y,height=rng.choice(((0x80,0xa0,0x90,0xa0),(0x70,0x80,0x60,0x80),(0,0,0,0),(65535,32768,32768,65535)))
                w16(b,ACTOR+0x5e,angle);w16(b,ACTOR+0x70,rng.randrange(65536));w16(b,ACTOR+0x72,rng.choice((0,1,16,128,255,256,384,65535)))
                actor_height=rng.choice((0,1,127,128,160,32768,65535));w16(b,ACTOR+10,actor_height);w16(b,BALL+10,actor_height+rng.choice((-1,0,1,height-1,height,height+1,32767,32768)))
                n=buf(b);result=lib.powergoal_ground_action_ball_window(n,ACTOR,forward,half_x,half_y,height,q14)
                run('ball_contact_rectangle',0x5250,b,n,registers=dict(D1=forward,D2=half_x,D3=half_y,D4=height));assert (reg('D0')&65535)==result
        for case in range(2048):
            b=initial();kind=rng.choice((0,2,6,15,16,31,0x8002,0x8006,0x8010,0xffff));forward,half_x,half_y=rng.choice(((128,160,160),(0,160,160),(65535,32768,32768)))
            w16(b,ACTOR+0x78,rng.choice((0,1,65535,32768)));w16(b,ACTOR+0x5e,rng.randrange(65536));w16(b,ACTOR+0x7e,rng.randrange(65536));w16(b,ACTOR+0x80,rng.choice((0,1,64,128,255,320,65535)))
            w16(b,NEAR+10,rng.choice((0,0,0,1,65535)));b[NEAR+1-RAM]=rng.choice((0,0x20,0x40,0x60));w16(b,NEAR+0x3c,rng.getrandbits(16))
            n=buf(b);out=lib.powergoal_ground_action_nearest(n,ACTOR,kind,forward,half_x,half_y,q14)
            run('nearest_player_reaction',0x51b6,b,n,expected(out),dict(D0=kind,D1=forward,D2=half_x,D3=half_y));assert (reg('D0')&65535)==(0xffff if out.callback_count else 0)
        for case in range(2048):
            b=initial();angle=rng.randrange(256);w16(b,ACTOR+0x5e,angle)
            w16(b,OWNER+6,2000+rng.choice((-385,-384,-1,0,1,64,128,383,384,385)));w16(b,OWNER+8,4096+rng.choice((-385,-100,-1,0,1,100,385)))
            w16(b,ACTOR+0x96,rng.choice((0,0,0,0,0,1)));b[OWNER-RAM]=rng.choice((2,3,3,3));w16(b,OWNER+0x88,rng.choice((0,1,40,65535)))
            w16(b,OWNER+0x6e,rng.choice((0xffff,0,1,2,3)));w16(b,0x411ff6+rng.randrange(4)*2,3)
            for a in (ACTOR,OWNER):
                for off in (0x47,0x48,0x4b):b[a+off-RAM]=rng.randrange(256)
            b[0x139de]=rng.randrange(2);b[0x13a5e]=rng.randrange(2);w16(b,OWNER+0x5e,rng.randrange(256));w16(b,0x40e860,rng.getrandbits(16))
            n=buf(b);lib.powergoal_ground_action_opponent(n,ACTOR,program,q15);run('opponent_request_and_byte_stats',0x15ba4,b,n)
        print('Ground-action helpers:',sum(counts.values()),flush=True)

        def chain(b,label,keep,failure=False):
            nonlocal allocation_failure
            allocation_failure=failure
            u.mem_write(0x52be,bytes.fromhex('207c0040fe9672ff4e75' if failure else '72004e75'))
            u.ctl_remove_cache(0x52be,0x52e4)
            setup(b);n=buf(b);s=State();lib.powergoal_ground_action_begin(C.byref(s),0x15b18);pc=0x15b18
            poses=Counter();sounds=[];effects=[];callbacks=[];claims=[];body_tables=[]
            for tick in range(64):
                # Exercise a real selection/ball-state change between yields.
                if label=='late_ball' and tick==9:
                    w16(n,ACTOR+0x72,96);u.mem_write(ACTOR+0x72,(96).to_bytes(2,'big'))
                out=lib.powergoal_ground_action_tick(n,ACTOR,C.byref(s),program,q14,q15)
                assert not out.fault_entry and not out.player.external_entry,(label,tick,hex(out.fault_entry))
                clear({0x974,RETURN,0x14ba8});u.emu_start(pc,RETURN,count=50000)
                endpoint=0x974 if out.yielded else (0x14ba8 if out.continuation==0x14ba8 else RETURN)
                assert reg('PC')==endpoint,(label,tick,'endpoint',hex(reg('PC')),hex(endpoint),bad)
                compare('complete_ground_action_intervals',n,expected(out))
                sounds.extend(out.player.sound_commands[:out.player.sound_count])
                if out.player.effect.requested:effects.append(tick+1)
                if out.callback_count:callbacks.append({'interval':tick+1,'targets':[hex(out.callbacks[i].actor) for i in range(out.callback_count)]})
                if out.claimed:claims.append(tick+1)
                if out.player.rendering:poses[f'{out.player.render_table:x}:{out.player.pose_offset:x}']+=1;body_tables.append(out.player.render_table)
                if not out.yielded:
                    assert out.finished and tick==53,(label,tick,'must keep53 real yields')
                    assert out.continuation==(0x14ba8 if b[ACTOR+0x9e-RAM] else 0x15b94)
                    if out.continuation==0x15b94:assert reg('A7')==STACK+4
                    if keep:chains.append({'scenario':label,'effect_allocator_failure':failure,'intervals':tick+1,'yield_intervals':sum(poses.values()),'poses':dict(poses),'effect_intervals':effects,'callback_intervals':callbacks,'claim_intervals':claims,'sounds':[hex(v) for v in sounds],'continuation':hex(out.continuation)})
                    return
                sp=reg('A7');assert gw(sp+4)==1;pc=int.from_bytes(u.mem_read(sp,4),'big');u.reg_write(K.UC_M68K_REG_A7,sp+4)
            raise AssertionError(('action did not finish',label))
        for face in range(0,256,32):
            for ability in (0,1):
                for reset in (0,1):
                    for mode in ('miss','free_ball','owned_ball','nearest_owner','blocked_match','late_ball'):
                        b=initial();w16(b,ACTOR+0x5c,face);w16(b,ACTOR+0x70,face);w16(b,ACTOR+0x7e,face)
                        b[ACTOR+0x9e-RAM]=reset;b[0x123c4]=ability
                        if mode in ('free_ball','owned_ball','blocked_match'):w16(b,ACTOR+0x72,96)
                        if mode in ('owned_ball','nearest_owner','blocked_match'):
                            b[OWNER+1-RAM]|=0x40;b[BALL-RAM]|=0x80
                        if mode=='nearest_owner':
                            w16(b,ACTOR+0x78,0);w16(b,ACTOR+0x80,96);w32(b,ACTOR+0x7a,OWNER)
                        if mode=='blocked_match':w16(b,0x410090,1)
                        w16(b,OWNER+0x5e,(face+(128 if ability else 0))&255)
                        chain(b,mode,face==0 and reset==0,failure=bool(ability))
        for controller in range(4):
            for ability in (0,4):
                b=initial();w16(b,ACTOR+0x6e,controller);w16(b,0x411ff6+controller*2,ability)
                chain(b,f'controller{controller}_ability{ability}',True)
        print('Ground-action coroutines:',sum(counts.values()),flush=True)

        #Independently execute the real allocator/caller, with no52be stub.
        #These17 original-only cases establish its exactZ/slot contract and
        #are not added to the C-equivalence total above.
        allocation_failure=False;u.mem_write(0x52be,rom[0x52be:0x52e4]);u.ctl_remove_cache(0x52be,0x52e4)
        allowed.append((0x40fc96,0x40fe96));allocator_cases=[]
        for free in range(17):
            b=initial();facing=(free*17)&255;w16(b,ACTOR+0x5e,facing)
            for slot in range(16):w32(b,0x40fc96+slot*32,0x66dc)
            if free<16:w32(b,0x40fc96+free*32,0)
            setup(b);clear({RETURN});u.emu_start(0x15c92,RETURN,count=10000)
            assert reg('PC')==RETURN and not bad
            actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(b);slot=0x40fc96+free*32
            if free<16:
                w32(wanted,slot,int.from_bytes(rom[0x52e4:0x52e8],'big'))
                for off in (0,2,4):w16(wanted,slot+4+off,r16(b,ACTOR+6+off))
            else:w16(wanted,slot+10,facing)
            wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
            assert wanted==actual,('real effect allocator contract',free)
            assert reg('A0')==slot
            assert events==[('effect',0,2000,4096,0,facing)]
            allocator_cases.append({'first_free_slot':free if free<16 else None,'returned_address':hex(slot),'caller_direction_write':free==16,'complete_nonstack_RAM_equal':True})

        directory=args.capture.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete']
        s=State();lib.powergoal_ground_action_begin(C.byref(s),0x15b18)
        log=(directory/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:]
        poses=Counter();effects=[];sounds=[];claims=[];callback_total=0;spans=[];consumer_changes=[]
        for index,row in enumerate(capture['intervals']):
            def captured(name):
                p=directory/name;value=p.read_bytes();assert hashlib.sha256(value).hexdigest()==capture['sha256'][name];return value
            before=captured(f'before{index:04d}-workram.bin');after=captured(f'after{index:04d}-workram.bin')
            shared=captured(f'before{index:04d}-shared.bin');after_shared=captured(f'after{index:04d}-shared.bin')
            actor=row['before_registers']['A2'];n=buf(before);out=lib.powergoal_ground_action_tick(n,actor,C.byref(s),program,q14,q15)
            wanted=bytearray(n);sound=SoundContext();load_sound(sound,wanted,shared)
            for command in out.player.sound_commands[:out.player.sound_count]:assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),command)>=0
            save_sound(sound,wanted)
            produced=bytearray(sound.shared)
            if shared[0x482:0x484]!=after_shared[0x482:0x484]:
                consumer_changes.append({'interval':index+1,'before':int.from_bytes(shared[0x482:0x484],'big'),'after':int.from_bytes(after_shared[0x482:0x484],'big')})
            #The independently running audio CPU owns this pointer. Main-CPU
            #producer17d8 does not read it; preserve its measured external move.
            assert produced[0x482:0x484]==shared[0x482:0x484]
            produced[0x482:0x484]=after_shared[0x482:0x484]
            assert produced==after_shared,('MAME shared sound producer RAM',index+1)
            spans=[(actor,actor+0x4c),(actor+0x58,actor+256),(BALL,BALL+256),(0x41009c,0x41011c),(0x410836,0x410838),
                   (0x411b84,0x411b92),(0x412dc9,0x412dca),(0x4138c9,0x4138ca),(0x412eb8,0x412eba),(0x4139b8,0x4139ba),
                   (0x40e7c8,0x40e856),(0x40e860,0x40e862),(0x417c00,0x417c40),(0x413a34,0x413a35),(0x413ab4,0x413ab5)]
            for target in {r32(before,0x411b8a),r32(before,actor+0x7a)}:
                if RAM<=target<RAM+SIZE-256 and target!=actor:spans.extend(((target,target+0x4c),(target+0x58,target+256)))
            for lo,hi in spans:
                if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                    diff=[(hex(i+RAM),before[i],wanted[i],after[i]) for i in range(lo-RAM,hi-RAM) if wanted[i]!=after[i]]
                    raise AssertionError(('MAME action RAM',index+1,diff[:25]))
            observed=[]
            for line in segments[index].splitlines():
                if line.startswith(('BODY ','RECOVERY ')):
                    values=[int(v,16) for v in re.findall(r'=(\w+)',line)];observed.append(('render',*values))
                elif line.startswith('SOUND '):observed.append(('sound',int(line.split('=')[1],16)))
                elif line.startswith('EFFECT '):observed.append(('effect',*(int(v,16) for v in re.findall(r'=(\w+)',line))))
                elif line.startswith('CALLBACK '):
                    values=[int(v,16) for v in re.findall(r'=(\w+)',line)];observed.append(('callback',values[1],values[0]))
            wanted_events=expected(out)
            assert not out.claimed,'This natural capture has no claim; contact has separate instruction fixtures'
            assert observed==wanted_events,('MAME events',index+1,observed,wanted_events)
            sounds.extend(out.player.sound_commands[:out.player.sound_count]);callback_total+=out.callback_count
            if out.player.effect.requested:effects.append(index+1)
            if out.yielded:
                assert row['after_registers']['PC']==0x974;poses[f'{out.player.render_table:x}:{out.player.pose_offset:x}']+=1
            else:assert out.finished and out.continuation==0x15b94 and row['after_registers']['PC']==int(capture['return_pc'],16) and index==len(capture['intervals'])-1
        mame={'passed':True,'capture':str(directory.relative_to(ROOT)),'entry':'0x15b18','return_pc':capture['return_pc'],
              'intervals':len(capture['intervals']),'yield_intervals':sum(poses.values()),'poses':dict(poses),'effect_intervals':effects,
              'sound_commands':[hex(v) for v in sounds],'callback_events':callback_total,'claims':claims,
              'action_and_sound_workram_bytes_last_interval':sum(hi-lo for lo,hi in spans),'shared_sound_bytes_per_interval':2046,
              'external_audio_consumer_pointer':{'maincpu_address':'0xc00482','bytes':2,'owner':'independent original audio CPU','changes':consumer_changes,'reference':'docs/audio.md and docs/sound-commands.md'},
              'compared_workram_spans_last_interval':[[hex(lo),hex(hi)] for lo,hi in spans],
              'dynamic_actor_spans':'Each interval compares both current owner411b8a and nearestactor actor+7a where valid, excluding their projection cache+4c..57.',
              'body_recovery_effect_and_sound_arguments_equal':True,'capture_run_sha256':sha(directory/'run.json'),
              'scope':'Natural attract action,39main body draws,14recovery draws,7effect requests and actualRTS. No contact occurs in this capture; contact/callback branches have separate complete original-instruction fixtures.',
              'excluded':'Projection cache actor+4c..57, original sprite/effect allocation pools and scheduler/callback internals;these output bodies remain external.'}
    verify_source_snapshot(ROOT,source_hashes)
    report={'passed':True,'program_sha256':SHA,'random_seed':'0x9515b18','total_cases_passed':sum(counts.values()),
            'original_instruction_cases':dict(counts),'memory_write_events':dict(writes_count),'unexpected_write_events':0,
            'event_argument_comparisons':dict(events_count),'branches':dict(branches),'coroutine_scenarios':chains,'independent_mame':mame,
            'original_effect_allocator_contract':{'passed':True,'entry':'0x15c92','allocator':'0x52be','unmodified_instructions':True,'cases':allocator_cases,'included_in_C_equivalence_total':False},
            'comparison':'All128KiB WorkRAM except256bounded original stack scratch bytes and8synthetic return/argument bytes. In allocator-failure fixtures the2-byte output-slotdirection40fea0 is separately compared to effect.angle. Exact original sound/effect/callback/body events,53real yields,waitword1 and trueRTS/reset endpoints.',
            'boundaries':{'0x1886':'Sound ID recorded;output body returns. Actual MAME proof also executes recovered sound producer and compares shared sound RAM.',
                '0x52be':'Effect kind/XYZ/facing recorded;both allocatorZ outcomes tested. SuccessZ=1 skips15ca2;failureZ=0 returns40fe96 and the original15ca2 direction write atslot+a is separately verified against effect.angle. No allocator,FX lifetime or effect pixels are claimed.',
                '0xb8a':'Original ordered callback actorID and target recorded;registered actor reaction/scheduler internals are separate.',
                '0x179d0,0x17368':'Main body usespost-moveXY,recoveryusespre-moveD2/D3;onlyrendererbodiesreturn.',
                '0x974':'Real yield waitword1;oracle retains original liveD6/D7/A4 across intervals.',
                '0x15b94':'Actual RTS whenactor+9e=0. Defensive316fa tail-JMP returns via2f7b8→2f77e withoutchoice-reset;naturalattractcapture returns14bfe.',
                '0x14ba8':'Nonzeroactor+9e chooses original outer reset entry;reset isnotexecutedbythismodule.'},
            'limitations':['Only15b18ground action andits sharedhitbox/opponenthelpersareported;otherduel/reactionfamiliesremainexplicit.',
                'Directedfixturescheckoriginalinteger/controlflowbehavior,notnormalreachabilityofeveryrandomstate.',
                'No complete scheduler,F3 renderer,effectworker,audiomixorfullmatchequivalenceisclaimed.'],
            'sources_sha256':source_hashes,'sources_unchanged_during_run':True}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'independent_mame':mame,'report':str(args.out)},indent=2))
if __name__=='__main__':main()
