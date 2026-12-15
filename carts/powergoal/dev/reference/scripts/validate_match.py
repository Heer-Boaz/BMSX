#!/usr/bin/env python3
"""Compare match continuations, formation and kickoff with original MC68020 code.

Every game-state byte is compared. Scheduling, presentation allocation and
camera rendering are explicit boundaries; external readiness is varied, never
claimed as a complete scheduler. Independent MAME kickoff preparation is also
compared. Repeated host polling is not counted as original instruction work.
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
from validate_sound_commands import SoundContext,load_state as load_sound_state,save_state as save_sound_state
from validation_provenance import source_snapshot,verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
ACTORS=[0x4123c8+t*0xb00+i*256 for t in range(2) for i in range(11)]
class Event(C.Structure):
    _fields_=[('kind',C.c_uint16),('id',C.c_uint16)]+[(n,C.c_uint32) for n in ('entry','arg0','arg1','arg2')]
class Result(C.Structure):
    _fields_=[('count',C.c_uint16),('wait_ticks',C.c_uint16),('external_entry',C.c_uint32),('fault_entry',C.c_uint32),('finished',C.c_uint8),('reserved',C.c_uint8*3),('events',Event*64)]
class State(C.Structure):
    _fields_=[(n,C.c_uint32) for n in ('entry','actor','scoring_pool','other_pool','after_announcement')]+[(n,C.c_uint16) for n in ('announcement','own_goal','ready_target','formation_d0','formation_d1')]+[('registered_skip',C.c_uint8),('finished',C.c_uint8)]
class Kickoff(C.Structure):
    _fields_=[(n,C.c_uint16) for n in ('phase','sequence_index','remaining','render_word')]+[('actor',C.c_uint32)]
class Point(C.Structure):_fields_=[('x',C.c_uint16),('y',C.c_uint16)]
class Award(C.Structure):
    _fields_=[(n,C.c_uint32) for n in ('actor_address','team_address','continuation')]+[('own_goal',C.c_uint8)]
def w16(b,a,v):struct.pack_into('>H',b,(a-RAM)&0x1ffff,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,(a-RAM)&0x1ffff,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,(a-RAM)&0x1ffff)[0]
def r32(b,a):return struct.unpack_from('>I',b,(a-RAM)&0x1ffff)[0]
def evs(result):return [tuple(getattr(e,n) for n,_ in Event._fields_) for e in result.events[:result.count]]

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/match/validation.json');args=parser.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a));q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    rng=random.Random(0x952c6fe);counts=Counter();writecounts=Counter();eventcounts=Counter();captures={}
    backing=(C.c_uint8*SIZE)();uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom)
    uc.mem_map_ptr(RAM,SIZE,U.UC_PROT_ALL,C.addressof(backing));uc.mem_map_ptr(RAM+SIZE,SIZE,U.UC_PROT_ALL,C.addressof(backing))
    boundary={0x1886:1,0x1a4e:2,0xa80:3,0xaee:4,0xa8a:5,0xb8a:6,0xb7e:7,0x3664:8,0x1be2:9,0x9a2:10}
    presentation={0x2cde,0x2cfe,0x2d66,0x2dbe,0x2c76a,0x8204}
    for pc in set(boundary)|presentation:uc.mem_write(pc,b'\x4e\x75')
    events=[];writes=[];unexpected=[];allowed=[];stops=set();accepted=0xffffffffffffffff;callback_actors={}
    def hook(u,pc,size,user):
        if pc in stops:u.emu_stop();return
        sp=u.reg_read(K.UC_M68K_REG_A7)
        if pc in presentation:events.append((9,0,pc,0,0,0));return
        if pc not in boundary:return
        kind=boundary[pc]
        if pc==0x3664:events.append((8,u.reg_read(K.UC_M68K_REG_D0)&65535,pc,u.reg_read(K.UC_M68K_REG_A0),u.reg_read(K.UC_M68K_REG_A1),0));return
        if pc==0xb7e:events.append((7,0,pc,int.from_bytes(u.mem_read(sp+4,4),'big'),0,0));return
        ident=int.from_bytes(u.mem_read(sp+4,2),'big');a=b=c=0
        if pc==0xb8a:
            a=callback_actors.get(ident,0);b=int(ident<64 and bool(accepted&(1<<ident)))
            u.reg_write(K.UC_M68K_REG_SR,(u.reg_read(K.UC_M68K_REG_SR)&~1)|(1-b))
        elif pc==0x1be2:a,b,c=struct.unpack('>3H',u.mem_read(sp+6,6))
        elif pc==0xa8a or (pc==0xaee and ident==0x2c) or (pc==0xa80 and ident==4):a=int.from_bytes(u.mem_read(sp+6,4),'big')
        events.append((kind,ident,pc,a,b,c))
    def memory(u,access,a,n,value,user):
        a=RAM+((a-RAM)&0x1ffff);writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):unexpected.append((a,n));u.emu_stop()
    uc.hook_add(U.UC_HOOK_CODE,hook);uc.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    stack=[(STACK-256,STACK+8)]
    def setup(before,entry,regs=None):
        uc.mem_write(RAM,bytes(before));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for n in range(8):uc.reg_write(getattr(K,'UC_M68K_REG_D'+str(n)),0x1234abcd)
        for n in range(7):uc.reg_write(getattr(K,'UC_M68K_REG_A'+str(n)),0x1234abcd)
        uc.reg_write(K.UC_M68K_REG_SR,0x2000);uc.reg_write(K.UC_M68K_REG_A5,0x410000);uc.reg_write(K.UC_M68K_REG_A7,STACK);uc.reg_write(K.UC_M68K_REG_PC,entry)
        for key,value in (regs or {}).items():uc.reg_write(key,value)
        callback_actors.clear();callback_actors.update({r16(before,a+0x22):a for a in ACTORS});callback_actors[0x24]=0x413ac8
    def compare(name,native,expected_events=(),stack_base=STACK):
        actual=bytearray(uc.mem_read(RAM,SIZE));wanted=bytearray(bytes(native))
        wanted[stack_base-RAM-256:stack_base-RAM+8]=actual[stack_base-RAM-256:stack_base-RAM+8]
        assert not unexpected,(name,'unexpected writes',unexpected[:20])
        if wanted!=actual:
            diffs=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((name,counts[name],'RAM',diffs[:25]))
        assert events==list(expected_events),(name,counts[name],'events',events,expected_events)
        counts[name]+=1;writecounts[name]+=len(writes);eventcounts[name]+=len(events)
    def execute(entry,end=RETURN):
        events.clear();writes.clear();unexpected.clear();uc.emu_start(entry,end,count=1000000)
        pc=uc.reg_read(K.UC_M68K_REG_PC);assert pc==end or pc in stops,('original endpoint',hex(pc),hex(end))
        return pc
    base=(ROOT/'captures/scenario-player-right-early-001/frame-002580-workram.bin').read_bytes()
    def initial():
        b=bytearray(base)
        for i,a in enumerate(ACTORS):
            w16(b,a,1 if i<11 else 0x101);w16(b,a+0x22,10+i);w16(b,a+0x24,i%11)
            w16(b,a+6,(i%11)*128-640);w16(b,a+8,4096+(i%3)*96);w16(b,a+10,0);w16(b,a+0x3c,0);w16(b,a+0x3e,0);w16(b,a+0x20,6)
            w32(b,a+0x66,0x4139c8+(i//11)*128);w32(b,a+0x6a,0)
        for t in range(2):
            a=0x4139c8+t*128;w16(b,a,t);w16(b,a+2,2+t);b[a-RAM+0x16]=0;b[a-RAM+0x17]=255 if t else 0;w32(b,a+0x4c,ACTORS[t*11])
        w32(b,0x411b8a,ACTORS[0]);w32(b,0x411b8e,ACTORS[0]);w16(b,0x410090,2);b[0x1011d]=1
        w16(b,0x410126,0);w16(b,0x410162,0);w16(b,0x4106c4,0);w16(b,0x4106d2,21);w16(b,0x4106de,0);w16(b,0x40f546,0)
        w16(b,0x411b88,0xffff);w16(b,BALL+0x3e,0xffff);b[BALL-RAM]=0;w16(b,BALL+6,-7169);w16(b,BALL+8,4096);w16(b,BALL+10,0)
        w16(b,0x40fc48,2);b[0x10841]=0;return b
    names=('recovered_match','recovered_field','recovered_ball_launch','recovered_keeper','recovered_keeper_animation','recovered_player','recovered_walk_animation','recovered_ball_control','recovered_geometry','recovered_movement','recovered_sound_commands','recovered_contact')
    sources=[ROOT/f'logic/{n}.c' for n in names]
    source_hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'scripts/probe_match.py',ROOT/'scripts/validate_sound_commands.py'])
    with tempfile.TemporaryDirectory() as td:
        so=Path(td)/'match.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_match_score_draw.argtypes=[ptr,C.c_uint32,ptr];lib.powergoal_match_score_draw.restype=Result
        lib.powergoal_match_formation_position.argtypes=[ptr,C.c_uint32,ptr,C.c_uint16,C.c_uint16];lib.powergoal_match_formation_position.restype=Point
        lib.powergoal_match_kickoff_prepare.argtypes=[ptr,C.c_uint32,ptr,tab]
        lib.powergoal_match_kickoff_register.argtypes=[ptr,C.c_uint32];lib.powergoal_match_kickoff_register.restype=Result
        lib.powergoal_match_dispatch_reaction.argtypes=[ptr,C.c_uint32,ptr];lib.powergoal_match_dispatch_reaction.restype=Result
        lib.powergoal_match_player_reset.argtypes=[ptr,C.c_uint32];lib.powergoal_match_player_reset.restype=Result
        lib.powergoal_match_keeper_possession.restype=Result
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        lib.powergoal_match_inspect_replay.argtypes=[ptr];lib.powergoal_match_inspect_replay.restype=C.c_int
        lib.powergoal_begin_goal_award.argtypes=[ptr];lib.powergoal_begin_goal_award.restype=Award
        lib.powergoal_match_goal_begin.argtypes=[C.POINTER(State),ptr,C.POINTER(Award)]
        lib.powergoal_match_resume.argtypes=[ptr,C.POINTER(State),ptr,C.c_uint64];lib.powergoal_match_resume.restype=Result
        lib.powergoal_match_request_goal_skip.argtypes=[C.POINTER(State)];lib.powergoal_match_request_goal_skip.restype=C.c_int
        lib.powergoal_match_kickoff_begin.argtypes=[C.POINTER(Kickoff),ptr,C.c_uint32]
        lib.powergoal_match_kickoff_tick.argtypes=[ptr,C.POINTER(Kickoff),ptr,tab,tab];lib.powergoal_match_kickoff_tick.restype=Result
        allowed[:]=stack
        for hidden in (0,1,0xffff):
            for side in (0,1):
                for score in (0,1,9,10,11,19,20,98,99,100,255,65535):
                    b=initial();team=0x4139c8+side*128;w16(b,team+2,score);w16(b,0x410126,hidden)
                    n=(C.c_uint8*SIZE).from_buffer_copy(b);out=lib.powergoal_match_score_draw(n,team,program)
                    setup(b,0x2c6fe,{K.UC_M68K_REG_A0:team});stops.clear();execute(0x2c6fe);compare('score_vram_preparation',n,evs(out))
        allowed[:]=stack+[(a+1,a+2) for a in ACTORS]+[(BALL,BALL+1),(BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),(0x411b88,0x411b92),(0x41009c,0x41011c)]
        for side in (0,1):
            for team_number in range(25):
                for index in (0,1,2,5,9):
                    b=initial();actor=ACTORS[side*11+index];w16(b,0x4139c8+side*128,team_number);b[0x11b9e]=255 if team_number&1 else 0
                    if team_number%3==0:b[ACTORS[side*11]-RAM+1]&=254
                    d0=rng.getrandbits(16);d1=rng.getrandbits(16);n=(C.c_uint8*SIZE).from_buffer_copy(b)
                    out=lib.powergoal_match_formation_position(n,actor,program,d0,d1)
                    setup(b,0x2d662,{K.UC_M68K_REG_A2:actor,K.UC_M68K_REG_D0:d0,K.UC_M68K_REG_D1:d1});execute(0x2d662);compare('formation_position_and_ball_claim',n)
                    assert (uc.reg_read(K.UC_M68K_REG_D0)&65535,uc.reg_read(K.UC_M68K_REG_D1)&65535)==(out.x,out.y)
        allowed[:]=stack+[(a+0x86,a+0x88) for a in ACTORS]+[(a+8,a+10) for a in ACTORS]+[(0x40fc94,0x40fc95),(0x410782,0x410786),(0x410788,0x41078e)]
        for side in (0,1):
            for index in (0,1,4,8,9):
                for direction in range(16):
                    b=initial();actor=ACTORS[side*11+index];w16(b,actor,r16(b,actor)|0xc000)
                    for i,a in enumerate(ACTORS[side*11:side*11+10]):
                        w16(b,a+6,((i*149+direction*197)%4000)-2000);w16(b,a+8,((i*227+direction*383)%6000)+1000)
                    n=(C.c_uint8*SIZE).from_buffer_copy(b);lib.powergoal_match_kickoff_prepare(n,actor,program,q15)
                    setup(b,0x10754,{K.UC_M68K_REG_A2:actor});execute(0x10754,0x107a2);compare('kickoff_target_geometry',n)
        capture=ROOT/'captures/match-kickoff-001';receipt=json.loads((capture/'run.json').read_text());before=(capture/'before-workram.bin').read_bytes();after=(capture/'after-workram.bin').read_bytes()
        regs=receipt['before_registers'];n=(C.c_uint8*SIZE).from_buffer_copy(before);lib.powergoal_match_kickoff_prepare(n,regs['A2'],program,q15)
        wanted=bytearray(n);sp=regs['SP'];wanted[sp-RAM-256:sp-RAM]=after[sp-RAM-256:sp-RAM]
        assert wanted==after,'Independent MAME kickoff preparation differs'
        captures['kickoff_preparation']={'passed':True,'capture':str(capture.relative_to(ROOT)),'entry':'0x10754','end':'0x107a2','full_workram_except256_bounded_stack_bytes':True,'target_angle':r16(after,0x410788),'target_distance':r16(after,0x41078a),'speed':r16(after,0x41078c)}
        # Actor dispatcher/reset and actor14 registration. Stops are the actual
        # next original handler; no implicit completion of that handler.
        allowed[:]=stack+[(a,a+0x100) for a in ACTORS]+[(0x4106ea,0x4106ec)]
        for side in (0,1):
            actor=ACTORS[side*11]
            for flags in (1,0x2001,0x4001,0x8001,0xc001,0xffff):
                for pending in (0,1,2,3,4,0x100,0x8000,0x8001,0xffff):
                    for action in (0,14):
                        b=initial();w16(b,actor,flags|(side<<8));w16(b,actor+0x3c,pending);w16(b,actor+0x3e,action)
                        n=(C.c_uint8*SIZE).from_buffer_copy(b);out=lib.powergoal_match_dispatch_reaction(n,actor,program)
                        setup(b,0x168d6,{K.UC_M68K_REG_A2:actor});stops.clear()
                        if out.external_entry:stops.add(out.external_entry)
                        pc=execute(0x168d6);compare('reaction_dispatch_to_real_handler',n,evs(out));assert pc==(out.external_entry or RETURN)
                    n=(C.c_uint8*SIZE).from_buffer_copy(b);out=lib.powergoal_match_player_reset(n,actor)
                    setup(b,0x14ba8,{K.UC_M68K_REG_A2:actor,K.UC_M68K_REG_A6:STACK});stops.clear();stops.add(out.external_entry)
                    pc=execute(0x14ba8);compare('player_reset_after_restart',n,evs(out));assert pc==out.external_entry
                b=initial();w16(b,actor,flags|(side<<8));b[actor-RAM+0x5f]=0xfd;w16(b,0x4106ea,0x7788)
                n=(C.c_uint8*SIZE).from_buffer_copy(b);out=lib.powergoal_match_kickoff_register(n,actor)
                setup(b,0x106be,{K.UC_M68K_REG_A2:actor});stops.clear();execute(0x106be,0x106f8);compare('kickoff_callback_registration',n,evs(out))
        # The recorded stream lives in real mirrored RAM. SUBQ.W preserves
        # the upper offset word at wraparound; positive records are skipped,
        # control records consume an additional eight bytes.
        replay_outcomes=Counter();replay_capture=None
        for mode in (0,1,0xff):
            for human in (0,1):
                for offset in (0,8,0x200,0xfff8,0x10000):
                    for durations in ((),(0,),(17,),(79,),(80,),(81,),(17,17,50),(0x7fff,0x7fff,2),(0x8000,),(12,0xff00)):
                        b=initial();b[0x1011d]=mode;b[0x139de]=human;w32(b,0x410832,offset)
                        cursor=offset;w32(b,0x418000+cursor,0x1234)
                        for i,duration in enumerate(durations):
                            cursor=(cursor&0xffff0000)|((cursor-8)&65535)
                            # One positive record proves the original BGT loop.
                            w32(b,0x418000+cursor,0x00001000)
                            cursor=(cursor&0xffff0000)|((cursor-8)&65535);w32(b,0x418000+cursor,0x80000000|duration)
                            cursor=(cursor&0xffff0000)|((cursor-8)&65535)
                        cursor=(cursor&0xffff0000)|((cursor-8)&65535);w32(b,0x418000+cursor,0)
                        n=(C.c_uint8*SIZE).from_buffer_copy(b);expected=lib.powergoal_match_inspect_replay(n)
                        setup(b,0x14604);stops.clear();stops.add(0x14664)
                        # The ring covers0x408000..0x417fff or0x418000..0x41ffff
                        # and their aliases depending on its original highword.
                        allowed[:]=stack+[(RAM,SIZE+RAM)]
                        pc=execute(0x14604);compare('replay_marker_inspection',n);assert int(pc==0x14664)==expected
                        replay_outcomes['requires_replay' if expected else 'returns_without_replay']+=1
        n=(C.c_uint8*SIZE).from_buffer_copy(base);expected=lib.powergoal_match_inspect_replay(n)
        setup(base,0x14604);stops.clear();stops.add(0x14664);pc=execute(0x14604);compare('replay_marker_original_capture',n);assert int(pc==0x14664)==expected
        replay_capture={'capture':'captures/scenario-player-right-early-001/frame-002580-workram.bin','mode':base[0x1011d],'original_result_requires_replay':bool(expected),'sum_D0':uc.reg_read(K.UC_M68K_REG_D0)&65535,'end_offset_D2':hex(uc.reg_read(K.UC_M68K_REG_D2))}
        # Isolated keeper-possession match task: both direct table target and
        # actual557c state5 dispatch terminate without game RAM writes.
        for entry in (0xd3f2,0x557c):
            b=initial();w16(b,0x410090,5);n=(C.c_uint8*SIZE).from_buffer_copy(b);out=lib.powergoal_match_keeper_possession()
            setup(b,entry);allowed[:]=stack;stops.clear();stops.add(0xb18);execute(entry);events.append((11,0,0xb18,0,0,0));compare('keeper_matchstate5',n,evs(out))
        # Complete controller intervals, with the original presentation and
        # callback functions represented by ordered boundary events. Delayed
        # external completions are applied identically to both memories.
        match_bounds=stack+[(0x4123c8,0x413b48),(BALL,BALL+0xb0),(0x410000,0x410850),(0x411b88,0x411ba2),
            (0x40f546,0x40f548),(0x40f748,0x40f74a),(0x40813c,0x40813e),(0x408144,0x408146),(0x40fc2a,0x40fc2e),(0x40fc54,0x40fc58)]
        flow_receipts=[];skip_fixtures=[]
        for own in (0,1):
            for side in (0,1):
                for variant in range(12):
                    b=initial();actor=ACTORS[side*11+(variant%4)*2];team=0x4139c8+side*128
                    w32(b,0x411b8a,actor);w16(b,actor+0x2c,(0,3,6,9,10,1)[variant%6]);b[BALL-RAM]=variant%4;b[0x11b9e]=0 if side else 255
                    w16(b,0x4139ca,(1,2,3,4,7,0)[variant%6]);w16(b,0x413a4a,(3,2,2,2,4,0)[variant%6])
                    b[team-RAM+0x16]=variant&1;b[0x106e0]=variant&1;b[0x106e1]=(variant>>1)&1
                    # Actor readiness includes both negative flags and airborne
                    # actors, and callbacks include zero/one/many failures.
                    if variant%3==0:b[actor-RAM]|=128
                    if variant%3==1:w16(b,actor+10,1)
                    for j,a in enumerate(ACTORS):
                        if a!=actor and j%7==variant%7:w16(b,a+10,2)
                    n=(C.c_uint8*SIZE).from_buffer_copy(b);state=State();award=Award(actor,team,0xcc30 if own else 0xca22,own)
                    lib.powergoal_match_goal_begin(C.byref(state),n,C.byref(award));assert lib.powergoal_match_request_goal_skip(C.byref(state))==0
                    setup(b,award.continuation,{K.UC_M68K_REG_A0:(0x4139c8+(1-side)*128) if own else team,K.UC_M68K_REG_A2:actor,
                        K.UC_M68K_REG_A3:ACTORS[(1-side)*11],K.UC_M68K_REG_A4:ACTORS[side*11]})
                    allowed[:]=match_bounds;stops.clear();stops.update((0x974,0xb18));pc=award.continuation
                    blocked=Counter();waits=[];callbacks=0;done=False
                    for interval in range(80):
                        accepted=0xffffffffffffffff
                        if state.entry==0xcab0:
                            if variant%3==0:accepted=0
                            elif variant%3==1:accepted&=~(1<<r16(n,ACTORS[(side*11+1)%22]+0x22))
                        if state.entry in (0xcb16,0xc9aa) and blocked[state.entry]==0:
                            accepted&=~(1<<r16(n,state.actor+0x22));blocked[state.entry]+=1
                        out=lib.powergoal_match_resume(n,C.byref(state),program,accepted)
                        pc=execute(pc)
                        if pc==0xb18:events.append((11,0,pc,0,0,0));assert out.finished
                        else:
                            assert out.wait_ticks==r16(uc.mem_read(uc.reg_read(K.UC_M68K_REG_A7),6),RAM+4),(own,side,variant,interval,'wait',out.wait_ticks)
                        compare('own_goal_coroutine' if own else 'goal_coroutine',n,evs(out));waits.append(out.wait_ticks);callbacks+=sum(e.kind==6 for e in out.events[:out.count])
                        if not own and state.registered_skip and variant<6 and not blocked['skip_saved']:
                            skip_fixtures.append((side,variant,bytes(n),bytes(state)));blocked['skip_saved']=1
                        if out.finished:done=True;break
                        # The fixture producer represents completion by the
                        # still external actors/announcement/result tasks.
                        changes=[]
                        if state.entry==0xcb04:
                            blocked['actor']+=1
                            if blocked['actor']>=2:changes.extend([(actor,bytes([n[actor-RAM]&127])),(actor+10,b'\0\0')])
                        if state.entry==0x8256:
                            blocked['announcement']+=1
                            if blocked['announcement']%2==0:changes.append((0x410162,b'\0\0'))
                        if state.entry==0xc916:
                            blocked['arrivals']+=1
                            if blocked['arrivals']>=2:changes.append((0x4106de,bytes(n[0x106d2:0x106d2+2])))
                        if state.entry==0xc926:
                            blocked['result']+=1
                            if blocked['result']>=2:changes.append((0x4106c4,b'\0\0'))
                        for address,data in changes:
                            for j,v in enumerate(data):n[address-RAM+j]=v
                            uc.mem_write(address,data)
                        sp=uc.reg_read(K.UC_M68K_REG_A7);pc=int.from_bytes(uc.mem_read(sp,4),'big');uc.reg_write(K.UC_M68K_REG_A7,sp+4)
                    assert done,(own,side,variant,'did not terminate',hex(state.entry))
                    flow_receipts.append({'own_goal':bool(own),'side':side,'variant':variant,'intervals':interval+1,'waits':waits,'callback_requests':callbacks,'final_matchstate':r16(n,0x410090)})
        skip_receipts=[]
        for side,variant,b,state_bytes in skip_fixtures:
            b=bytearray(b);state=State.from_buffer_copy(state_bytes)
            if variant&1:w16(b,ACTORS[11],0x100) # first entry in second pool preservesD0/D1
            if variant&2:w16(b,ACTORS[0],2) # first pool preserves3790'sffff/39
            if variant&4:w16(b,ACTORS[4],0x8000) # strippedflag becomeszero; no placement
            n=(C.c_uint8*SIZE).from_buffer_copy(b);assert lib.powergoal_match_request_goal_skip(C.byref(state))==1
            setup(b,0xc636,{K.UC_M68K_REG_A2:state.actor,K.UC_M68K_REG_A3:state.other_pool,K.UC_M68K_REG_A4:state.scoring_pool})
            allowed[:]=match_bounds;stops.clear();stops.update((0x974,0xb18));pc=0xc636;blocked=Counter();waits=[];done=False
            for interval in range(40):
                accepted=0 if variant&1 and interval==1 else 0xffffffffffffffff
                out=lib.powergoal_match_resume(n,C.byref(state),program,accepted);pc=execute(pc)
                if pc==0xb18:events.append((11,0,pc,0,0,0));assert out.finished
                else:assert out.wait_ticks==r16(uc.mem_read(uc.reg_read(K.UC_M68K_REG_A7),6),RAM+4)
                compare('registered_goal_skip',n,evs(out));waits.append(out.wait_ticks)
                if out.finished:done=True;break
                changes=[]
                if state.entry==0x3b74:
                    blocked['fade']+=1
                    if blocked['fade']>=2:changes.append((0x40f546,b'\0\0'))
                if state.entry==0x8256:
                    blocked['announcement']+=1
                    if blocked['announcement']>=2:changes.append((0x410162,b'\0\0'))
                for address,data in changes:
                    for j,v in enumerate(data):n[address-RAM+j]=v
                    uc.mem_write(address,data)
                sp=uc.reg_read(K.UC_M68K_REG_A7);pc=int.from_bytes(uc.mem_read(sp,4),'big');uc.reg_write(K.UC_M68K_REG_A7,sp+4)
            assert done,('skip did not terminate',side,variant,hex(state.entry))
            owner=r32(n,0x411b8a);assert (owner-ACTORS[0])//0xb00==1-side;assert r16(n,owner+0x3e)==14
            skip_receipts.append({'side':side,'variant':variant,'intervals':interval+1,'waits':waits,'new_owner':hex(owner),'owner_action':r16(n,owner+0x3e),'ball_center':[r16(n,BALL+o) for o in (6,8,10)]})
        replay_flows=[]
        for side in (0,1):
            for ineligible_first in (0,1):
                b=initial();actor=ACTORS[side*11];team=0x4139c8+side*128;w32(b,0x411b8a,actor);b[0x1011d]=255;b[team-RAM+0x16]=1;b[0x11b9e]=0 if side else 255
                w32(b,0x410832,0xfff8);w32(b,0x427ff0,0x80000050);w32(b,0x427fe0,0)
                if ineligible_first:w16(b,ACTORS[0],2)
                n=(C.c_uint8*SIZE).from_buffer_copy(b);state=State();award=Award(actor,team,0xcb34,0);lib.powergoal_match_goal_begin(C.byref(state),n,C.byref(award))
                setup(b,0xcb34,{K.UC_M68K_REG_A2:actor,K.UC_M68K_REG_A3:state.other_pool,K.UC_M68K_REG_A4:state.scoring_pool})
                allowed[:]=match_bounds+[(0x407fe0,0x407ffc)];stops.clear();stops.update((0x974,0xb18));pc=0xcb34;blocked=Counter();done=False;waits=[]
                for interval in range(40):
                    accepted=0xffffffffffffffff;out=lib.powergoal_match_resume(n,C.byref(state),program,accepted);pc=execute(pc)
                    if pc==0xb18:events.append((11,0,pc,0,0,0));assert out.finished
                    else:assert out.wait_ticks==r16(uc.mem_read(uc.reg_read(K.UC_M68K_REG_A7),6),RAM+4)
                    compare('replay_wait_to_restart',n,evs(out));waits.append(out.wait_ticks)
                    if out.finished:done=True;break
                    changes=[]
                    if state.entry==0x14678:
                        blocked['replay']+=1
                        if blocked['replay']>=2:changes.append((0x410841,b'\0'))
                    if state.entry==0x3b74:
                        blocked['fade']+=1
                        if blocked['fade']>=2:changes.append((0x40f546,b'\0\0'))
                    if state.entry==0x8256:
                        blocked['announcement']+=1
                        if blocked['announcement']>=2:changes.append((0x410162,b'\0\0'))
                    for address,data in changes:
                        for j,v in enumerate(data):n[address-RAM+j]=v
                        uc.mem_write(address,data)
                    sp=uc.reg_read(K.UC_M68K_REG_A7);pc=int.from_bytes(uc.mem_read(sp,4),'big');uc.reg_write(K.UC_M68K_REG_A7,sp+4)
                assert done and blocked['replay']==2 and state.registered_skip==0
                replay_flows.append({'side':side,'ineligible_first':bool(ineligible_first),'intervals':interval+1,'waits':waits})
        # Complete39-update kickoff pose/release intervals. The entire camera
        # block107e6..1081a is the explicit render boundary: its original
        # graphic/word/world-position inputs are checked, and no camera writes
        # are fabricated. Resume directly at107a4 after each render/yield.
        kickoff_receipts=[]
        for side in (0,1):
            for lod in range(3):
                for direction,(dx,dy) in enumerate(((400,0),(300,300),(0,400),(-300,300),(-400,0),(-300,-300),(0,-400),(300,-300))):
                    b=initial();actor=ACTORS[side*11];target=ACTORS[side*11+1]
                    for a in ACTORS[side*11:side*11+10]:w16(b,a,0)
                    w16(b,actor,0xc041|(side<<8));w16(b,actor+0x3e,14);w16(b,target,1|(side<<8));w16(b,actor+6,0);w16(b,actor+8,4096)
                    w16(b,target+6,dx);w16(b,target+8,4096+dy);w16(b,BALL,0x8800);w16(b,BALL+6,0);w16(b,BALL+8,4096);w16(b,BALL+10,0)
                    w32(b,0x411b8a,actor);w16(b,0x40fc48,lod);w16(b,0x41015d,0xffff);w16(b,0x410090,2)
                    n=(C.c_uint8*SIZE).from_buffer_copy(b);state=Kickoff();lib.powergoal_match_kickoff_begin(C.byref(state),n,actor)
                    setup(b,0x10748,{K.UC_M68K_REG_A2:actor,K.UC_M68K_REG_D7:(state.render_word<<16)|0x11b8})
                    allowed[:]=match_bounds+[(0x40fc94,0x40fc95),(0x411b84,0x411b88)];stops.clear();stops.update((0x107e6,0x14ba8));pc=0x10748
                    graphics=[];release=[];done=False
                    for update in range(1,42):
                        out=lib.powergoal_match_kickoff_tick(n,C.byref(state),program,q14,q15);assert not out.fault_entry;pc=execute(pc)
                        if pc==0x107e6:
                            render_word=(uc.reg_read(K.UC_M68K_REG_D7)>>16)&65535
                            pose=int.from_bytes(uc.mem_read(uc.reg_read(K.UC_M68K_REG_A3),2),'big');table=r32(n,0x410782)
                            graphic=(int.from_bytes(rom[table+lod*2:table+lod*2+2],'big')+pose)&65535
                            events.append((12,graphic,0x107e6,render_word,(r16(n,actor+6)<<16)|r16(n,actor+8),r16(n,actor+10)))
                            assert (uc.reg_read(K.UC_M68K_REG_D7)&65535)==state.remaining;assert out.wait_ticks==1;graphics.append(graphic)
                        else:assert out.finished and out.external_entry==0x14ba8
                        compare('kickoff_pose_release_sequence',n,evs(out))
                        if any(e.kind==1 and e.id==0x52 for e in out.events[:out.count]):release.append(update)
                        if out.finished:done=True;break
                        pc=0x107a4
                    assert done and update==40 and len(graphics)==39 and release==[16],(side,lod,direction,update,release)
                    assert r16(n,0x410090)==0 and not (n[BALL-RAM]&128) and r16(n,BALL+0x22)==32
                    kickoff_receipts.append({'side':side,'lod':lod,'recipient_delta':[dx,dy],'draw_updates':39,'completion_call':40,'release_update':16,'graphic_runs':[[g,sum(1 for x in graphics if x==g)] for g in dict.fromkeys(graphics)],'angle':r16(n,0x410788),'distance':r16(n,0x41078a)})
        sequence_capture=ROOT/'captures/match-kickoff-sequence-002';sequence_receipt=json.loads((sequence_capture/'run.json').read_text());assert sequence_receipt['complete']
        state=Kickoff();mame_graphics=[];mame_release=[];register_effects=[]
        for update,interval in enumerate(sequence_receipt['intervals']):
            before=(sequence_capture/f'before-{update:04d}-workram.bin').read_bytes();after=(sequence_capture/f'after-{update:04d}-workram.bin').read_bytes()
            before_shared=(sequence_capture/f'before-{update:04d}-shared.bin').read_bytes();after_shared=(sequence_capture/f'after-{update:04d}-shared.bin').read_bytes()
            assert hashlib.sha256(before).hexdigest()==interval['before_sha256'] and hashlib.sha256(after).hexdigest()==interval['after_sha256']
            assert hashlib.sha256(before_shared).hexdigest()==interval['before_shared_sha256'] and hashlib.sha256(after_shared).hexdigest()==interval['after_shared_sha256']
            regs=interval['before_registers'];endregs=interval['after_registers'];actor=regs['A2'];n=(C.c_uint8*SIZE).from_buffer_copy(before)
            if update==0:lib.powergoal_match_kickoff_begin(C.byref(state),n,actor)
            out=lib.powergoal_match_kickoff_tick(n,C.byref(state),program,q14,q15);wanted=bytearray(n);sound=SoundContext();load_sound_state(sound,wanted,before_shared)
            for e in out.events[:out.count]:
                if e.kind==7:
                    # Originalb7e's complete one-long task-context effect.
                    address=r32(before,0x40e776)+6;assert r32(after,address)==e.arg0;w32(wanted,address,e.arg0)
                    register_effects.append({'update':update+1,'address':hex(address),'value':hex(e.arg0),'source':'0xb7e'})
                elif e.kind==1:
                    assert e.id==0x52;mame_release.append(update+1)
                    assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),e.id)>=0
                elif e.kind==12:
                    pose=int.from_bytes(rom[endregs['A3']:endregs['A3']+2],'big');table=r32(after,0x410782);lod=r16(after,0x40fc48)
                    actual_graphic=(int.from_bytes(rom[table+lod*2:table+lod*2+2],'big')+pose)&65535
                    assert (e.id,e.arg0,e.arg1,e.arg2)==(actual_graphic,(endregs['D7']>>16)&65535,(r16(after,actor+6)<<16)|r16(after,actor+8),r16(after,actor+10))
                    mame_graphics.append(actual_graphic)
            save_sound_state(sound,wanted);assert bytes(sound.shared)==after_shared,('MAME kickoff sharedsoundRAM',update+1)
            if out.finished:assert update==39 and endregs['PC']==0x14ba8
            else:assert endregs['PC']==0x107e6 and state.remaining==(endregs['D7']&65535)
            sp=regs['SP'];wanted[sp-RAM-256:sp-RAM]=after[sp-RAM-256:sp-RAM]
            if wanted!=after:
                diffs=[(hex(i+RAM),before[i],wanted[i],after[i]) for i in range(SIZE) if wanted[i]!=after[i]]
                raise AssertionError(('independent MAME kickoff sequence',update+1,diffs[:25]))
        assert len(mame_graphics)==39 and mame_release==[16]
        captures['kickoff_pose_release_sequence']={'passed':True,'capture':str(sequence_capture.relative_to(ROOT)),'updates_compared':40,'draw_updates':39,'release_update':16,
            'full_workram_except256_bounded_stack_bytes':True,'sound_shared_bytes_compared':2048,'sound_boundary':'Each original sound event is executed through the separately recovered main-CPU sound dispatcher; full Work RAM and shared sound RAM match.',
            'original_task_register_effects':register_effects,'render_inputs':'GraphicID,renderword,worldXY,height,remaining pose duration exact at each107e6 boundary.',
            'camera_and_scheduler':'Real MAME runs the complete game between intervals; comparison starts at107a4 after each original yield. Projection/render block itself remains external.',
            'run_json_sha256':hashlib.sha256((sequence_capture/'run.json').read_bytes()).hexdigest()}
        # Original task-resume evidence is deliberately kept separate from
        # native C comparisons: no complete scheduler is claimed or linked.
        resume_evidence=[]
        scheduler_base=(ROOT/'captures/keeper-native-setup-001/before-workram.bin').read_bytes()
        for fixture in range(4):
            b=bytearray(scheduler_base);ident=0x1f if fixture!=2 else 0x5432
            if fixture in (1,3):
                for i,a in enumerate(range(0x408776,0x40e776,0x200)):
                    w16(b,a,0 if fixture==3 else (0,1,0xff,0x100,0x7fff,0x8000,0xff00,0xff01)[i%8]);w16(b,a+6,0x1f if i%3 else 0x20)
            expected=bytearray(b);changed=[]
            for a in range(0x408776,0x40e776,0x200):
                status=r16(b,a)
                if 0<status<0x8000 and r16(b,a+6)==ident:
                    expected[a-RAM]=(expected[a-RAM]-1)&255;changed.append({'slot':hex(a),'before':hex(status),'after':hex(r16(expected,a))})
            setup(b,0xa36);uc.mem_write(STACK+4,ident.to_bytes(2,'big'));allowed[:]=stack+[(a,a+1) for a in range(0x408776,0x40e776,0x200)];stops.clear();execute(0xa36)
            actual=bytearray(uc.mem_read(RAM,SIZE));expected[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
            assert expected==actual and not unexpected and not events
            resume_evidence.append({'fixture':('captured_scheduler','mixed_signed_status','no_matching_id','inactive_slots')[fixture],'task_id':ident,'changed_slots':changed,'memory_write_events':len(writes)})
        reminder_evidence=[]
        for flag in (0,0x10,0xef,0xff):
            for entry in (0xd438,0xd44c):
                b=initial();b[0xf7b5]=flag;setup(b,entry);allowed[:]=stack;stops.clear();execute(entry)
                expected=[(1 if entry==0xd438 else 2,0xa8,0x1886 if entry==0xd438 else 0x1a4e,0,0,0)] if entry==0xd44c or flag&0x10 else []
                actual=bytearray(uc.mem_read(RAM,SIZE));b[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
                assert b==actual and events==expected and not unexpected
                reminder_evidence.append({'entry':hex(entry),'flag':flag,'events':events.copy(),'memory_write_events':len(writes)})
        verify_source_snapshot(ROOT,source_hashes)
        report={'passed':True,'program_sha256':SHA,'original_instruction_cases':dict(counts),'total_cases_passed':sum(counts.values()),'memory_write_events':dict(writecounts),'unexpected_writes':0,'boundary_event_counts':dict(eventcounts),'independent_mame':captures,
                'sources_sha256':source_hashes,'sources_unchanged_during_run':True,
                'scope':'All128KiB Work RAM, exact events, bounded stack; presentation/callback/camera boundaries explicit.'}
        report['replay_inspection']={'outcomes':dict(replay_outcomes),'original_capture':replay_capture,'memory_map':'128KiB physical RAM mirrored at420000; original16bit offset decrement preserved'}
        report['keeper_matchstate5']={'passed':True,'dispatcher':'0x557c','table_target':'0xd3f2','termination':'0xb18','game_ram_writes':0}
        report['goal_controller_flows']={'passed':True,'count':len(flow_receipts),'fixtures':flow_receipts,'external_completions':'Explicit equal fixture inputs for announcements, actor readiness/arrival and result-presentation completion; callback acceptance does not execute actors.'}
        report['registered_skip_flows']={'passed':True,'count':len(skip_receipts),'fixtures':skip_receipts,'external_completions':'Fade counter and announcement completion are explicit equal fixture inputs; host uses separately reconstructed presentation tasks.'}
        report['replay_completion_flows']={'passed':True,'count':len(replay_flows),'fixtures':replay_flows,'scope':'Original14604→1466a/14678→c6bc; replay playback is external and the test supplies its completion flag equally.'}
        report['kickoff_flows']={'passed':True,'count':len(kickoff_receipts),'fixtures':kickoff_receipts,'scope':'Original registration/target geometry/pose timing/sound/release/game-state; camera block107e6..1081a is an explicit input-checked event boundary.'}
        report['scheduler_resume_evidence']={'passed':True,'entry':'0xa36','exit':'0xa60/rts','original_instruction_intervals':len(resume_evidence),'included_in_native_C_case_total':False,'fixtures':resume_evidence,'rule':'Only matching task slots with signed statusword>0 have their high byte decremented. A stopped00ff becomes runnableffff.'}
        report['keeper_reminder_sound_evidence']={'passed':True,'original_instruction_intervals':len(reminder_evidence),'included_in_native_C_case_total':False,'fixtures':reminder_evidence}
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main()
