#!/usr/bin/env python3
"""Original MC68020 proof for front-ball31810/31818/319ce/319d6.

Complete action intervals execute supplied original bytes. Only named rendering,
sound-publication and scheduler boundaries are isolated. Natural MAME captures
are an independent source and are never counted twice as synthetic cases.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib,json,random,struct,subprocess,tempfile
from pathlib import Path
from validate_player import Events as PlayerEvents
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot
ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x4132c8;BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
ENTRIES=(0x31810,0x31818,0x319ce,0x319d6)
RETURNS={0x31810:0x2fc2e,0x31818:0x2fc24,0x319ce:0x2fc7a,0x319d6:0x2fc70}
def rts(entry):return 0x3198c if entry<0x319ce else 0x31bae
class State(C.Structure):
    _fields_=[(n,C.c_uint32) for n in ('entry','continuation')]+[(n,C.c_uint16) for n in ('speed','impulse')]+[('finished',C.c_uint8),('reserved',C.c_uint8*3)]
class Event(C.Structure):_fields_=[('kind',C.c_uint16),('id',C.c_uint16),('entry',C.c_uint32)]
class Result(C.Structure):
    _fields_=[('player',PlayerEvents)]+[(n,C.c_uint32) for n in ('continuation','fault_entry','render_helper')]+[(n,C.c_uint16) for n in ('render_height','event_count')]+[(n,C.c_uint8) for n in ('yielded','finished','claimed','shadow_requested')]+[('events',Event*8)]
class Image(C.Structure):
    _fields_=[(n,C.c_uint32) for n in ('external_entry','scale_for_conversion')]+[(n,C.c_uint16) for n in ('body_graphic_id','body_render_word','shadow_graphic_id','shadow_render_word')]+[(n,C.c_uint8) for n in ('body_visible','shadow_requested')]
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def buf(b):return (C.c_uint8*len(b)).from_buffer_copy(b)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def expected(out,actor=ACTOR):
    result=[];e=out.player
    for item in out.events[:out.event_count]:
        if item.kind==1:result.append(('body',out.render_helper,e.render_table,e.pose_offset,e.render_x,e.render_y,out.render_height,e.render_facing))
        elif item.kind==2:result.append(('shadow',0x177fa,e.render_x,e.render_y))
        elif item.kind==3:result.append(('claim',actor))
        elif item.kind==4:result.append(('sound',item.id))
        elif item.kind==5:result.append(('release',item.entry))
        else:raise AssertionError(('unknown native event',item.kind))
    assert [x[1] for x in result if x[0]=='sound']==list(e.sound_commands[:e.sound_count])
    return result

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/front-ball/validation.json')
    ap.add_argument('--quick',action='store_true');ap.add_argument('--capture',type=Path,action='append')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes();assert hashlib.sha256(rom).hexdigest()==SHA
    program=buf(rom);q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));atan=buf(rom[0x2bcc2:0x2bec3])
    fixture=ROOT/'captures/native-m15-boundaries';provenance=json.loads((fixture/'run.json').read_text())
    assert provenance['kind']=='native_M15_public_API_boundary_fixtures' and provenance['original_MAME_evidence'] is False
    for name,digest in provenance['sha256'].items():assert sha(fixture/name)==digest,('fixture',name)
    base=(fixture/'held8-at-boundary-workram.bin').read_bytes();rng=random.Random(0x951631810)
    counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter();footprints=Counter();chains=[];native_chains=[]
    names=('recovered_front_ball','recovered_aerial','recovered_ai','recovered_player','recovered_ball_launch','recovered_ball_control','recovered_geometry','recovered_movement','recovered_sound_commands')
    sources=[ROOT/f'logic/{n}.c' for n in names]
    source_hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'scripts/validate_player.py',ROOT/'scripts/validate_sound_commands.py',ROOT/'scripts/capture_front_ball.py'])
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    for pc in (0x1886,0x31c1a,0x31c32):u.mem_write(pc,b'\x4e\x75')
    events=[];writes=[];stops=set()
    allowed=[(STACK-512,STACK+32),(0x40e860,0x40e862),(0x410836,0x410838),(0x41009c,0x41011c),(0x411b84,0x411b92),(0x4123c8,0x4139c8),(BALL,BALL+256)]
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def hook(uc,pc,size,user):
        if pc in (0x31862,0x318b2,0x318f0,0x31924,0x31944,0x31966,0x31a28,0x31a52,0x31aaa,0x31af0,0x31b24,0x31b44,0x31b76):branches[hex(pc)]+=1
        if pc in stops:uc.emu_stop();return
        a=reg('A2')
        if pc in (0x31c1a,0x31c32):
            events.append(('body',pc,0x31c4a,(gw(a+0x5a)<<3)&65535,gw(a+6),gw(a+8),gw(a+10) if pc==0x31c32 else 0,gw(a+0x5e)))
            events.append(('shadow',0x177fa,gw(a+6),gw(a+8)))
        elif pc==0x1886:events.append(('sound',gw(reg('A7')+4)))
        elif pc==0x2b22a:events.append(('claim',a))
        elif pc in (0x2afb4,0x2b0f0):events.append(('release',pc))
    def memory(uc,access,a,n,v,user):
        writes.append((a,n));assert any(lo<=a and a+n<=hi for lo,hi in allowed),('unexpected original write',hex(reg('PC')),hex(a),n)
    u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def setup(b,entry,actor=ACTOR,registers=None):
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,struct.pack('>IIII',RETURN,RETURN,RETURN,RETURN));u.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91ab4321)
        for i in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        for k,v in dict(A2=actor,A5=0x410000,A7=STACK,PC=entry,**(registers or {})).items():u.reg_write(getattr(K,'UC_M68K_REG_'+k),v&0xffffffff)
    def run(stopset):
        events.clear();writes.clear();stops.clear();stops.update(stopset)
        try:u.emu_start(reg('PC'),RETURN,count=1000000)
        except Exception as e:raise AssertionError(('original exception',hex(reg('PC')),hex(reg('A7')),str(e)))
        pc=reg('PC');assert pc in stopset or pc==RETURN,('unexpected endpoint',hex(pc));return pc
    def compare(group,native,wanted_events):
        actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(native);wanted[STACK-RAM-512:STACK-RAM+32]=actual[STACK-RAM-512:STACK-RAM+32]
        if wanted!=actual:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]];raise AssertionError((group,counts[group],'RAM',diff[:22],hex(reg('PC'))))
        assert list(wanted_events)==events,(group,counts[group],'events',wanted_events,events,hex(reg('PC')))
        counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(events)
        for a,n in writes:
            if not STACK-512<=a<STACK+32:footprints[(hex(a),n)]+=1
    def live(s,pc):
        assert s.speed==(reg('D6')&65535),('D6',hex(s.continuation),s.speed,reg('D6')&65535)
        assert s.impulse==(reg('D7')&65535),('D7',hex(s.continuation),s.impulse,reg('D7')&65535)
        if pc==0x974:assert gw(reg('A7')+4)==1
        else:assert pc==rts(s.entry)
    def resume():
        sp=reg('A7');u.reg_write(K.UC_M68K_REG_PC,gl(sp));u.reg_write(K.UC_M68K_REG_A7,sp+4)
    def initial(actor=ACTOR):
        b=bytearray(base);b[actor-RAM:actor-RAM+256]=bytes(256);w16(b,actor,0x101);w16(b,actor+6,2000);w16(b,actor+8,4096);w16(b,actor+0x5c,0x80);w16(b,actor+0x5e,0x80);w16(b,actor+0x70,0x80);w16(b,actor+0x72,64);w16(b,actor+0x6e,65535);w32(b,actor+0x66,0x413a48);w32(b,actor+0x28,0xffefff00)
        w16(b,0x410090,0);b[BALL-RAM]=0x20;w16(b,BALL+10,256);w16(b,BALL+0x22,40);w32(b,0x411b8a,0x412fc8);w16(b,0x40e860,0x1234);return b
    with tempfile.TemporaryDirectory(prefix='powergoal-front-ball-') as td:
        wrapper=Path(td)/'wrapper.c';wrapper.write_text('#include "'+str(ROOT/'logic/recovered_front_ball.c')+'"\nvoid proof_move(uint8_t*r,uint32_t a,powergoal_front_ball_state*s,const int16_t*q){move(r+a-0x400000u,s,q);}\npowergoal_front_ball_events proof_contact(uint8_t*r,uint32_t a){powergoal_front_ball_events out={0};contact(r,r+a-0x400000u,a,&out);return out;}\nvoid proof_hold(uint8_t*r,uint32_t a,const uint8_t*p,int second,int air){hold_position(r,r+a-0x400000u,p,second,air);}\npowergoal_front_ball_events proof_launch(uint8_t*r,uint32_t a,const int16_t*q,const uint8_t*t,int air){powergoal_front_ball_events out={0};launch(r,r+a-0x400000u,a,q,t,&out,air);return out;}\n')
        so=Path(td)/'front-ball.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),str(wrapper),*map(str,sources[1:]),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_front_ball_begin.argtypes=[C.POINTER(State),C.c_uint32,C.c_uint16,C.c_uint16];lib.powergoal_front_ball_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,tab,ptr];lib.powergoal_front_ball_tick.restype=Result
        lib.powergoal_front_ball_images.argtypes=[ptr,ptr,C.c_uint16,C.c_uint32,C.c_uint16,C.c_uint16];lib.powergoal_front_ball_images.restype=Image
        lib.proof_move.argtypes=[ptr,C.c_uint32,C.POINTER(State),tab];lib.proof_contact.argtypes=[ptr,C.c_uint32];lib.proof_contact.restype=Result
        lib.proof_hold.argtypes=[ptr,C.c_uint32,ptr,C.c_int,C.c_int];lib.proof_launch.argtypes=[ptr,C.c_uint32,tab,ptr,C.c_int];lib.proof_launch.restype=Result
        lib.powergoal_aerial_attack_return.argtypes=[ptr,C.c_uint32]
        lib.powergoal_ai_reset_choices.argtypes=[ptr,C.c_uint32]
        for name in ('powergoal_sound_start','powergoal_sound_stop'):
            getattr(lib,name).argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];getattr(lib,name).restype=C.c_int
        for entry in ENTRIES:
            for case in range(16 if args.quick else 128):
                b=initial();w16(b,ACTOR+0x70,rng.getrandbits(16));w16(b,ACTOR+0x72,rng.getrandbits(16));w16(b,ACTOR+0x8a,rng.getrandbits(16));b[ACTOR-RAM]|=rng.randrange(256);n=buf(b);s=State();lib.powergoal_front_ball_begin(C.byref(s),entry,0x4321,0x4321);setup(b,entry)
                out=lib.powergoal_front_ball_tick(n,ACTOR,C.byref(s),program,q14,atan);pc=run({0x974,rts(entry)});compare('four_entries_initialization_and_full_word_facing',n,expected(out));live(s,pc)
        for speed in (0,1,2,19,20,21,0x7fff,0x8000,0xffff):
            for impulse in (0,1,2,3,56,0x7fff,0x8000,0xffff):
                for angle in range(0,256,64 if args.quick else 16):
                    b=initial();w16(b,ACTOR+0x5e,angle);w16(b,ACTOR+6,rng.getrandbits(16));w16(b,ACTOR+8,rng.getrandbits(16));w16(b,ACTOR+0x9a,rng.getrandbits(16));n=buf(b);s=State(speed=speed,impulse=impulse)
                    lib.proof_move(n,ACTOR,C.byref(s),q14);setup(b,0x31bf2,registers={'D6':0x12340000|speed,'D7':0x56780000|impulse});run(set());compare('live_D6_D7_wrapped_Q14_movement_height_ASR_and_sub3',n,[]);assert s.speed==(reg('D6')&65535) and s.impulse==(reg('D7')&65535);assert reg('D6')>>16==0x1234 and reg('D7')>>16==0x5678
        for height in (0,1,0x7dbf,0x7dc0,0x7fbf,0x7fc0,0x8000,0xffbf,0xffc0,0xffff):
            for delta in (-1,0,1,0x1df,0x1e0,0x1e1):
                for distance in (0,0xef,0xf0,0xf1,0x8000,0xffff):
                    b=initial();w16(b,ACTOR+10,height);w16(b,ACTOR+0x72,distance);w16(b,BALL+10,height+0x40+delta);n=buf(b);out=lib.proof_contact(n,ACTOR);setup(b,0x31bb0);run(set());compare('contact_separately_wrapped_signed_height_unsigned_distance',n,expected(out))
        for state in (1,2,5,0xffff):
            b=initial();w16(b,0x410090,state);n=buf(b);out=lib.proof_contact(n,ACTOR);setup(b,0x31bb0);run(set());compare('contact_matchstate_gate',n,expected(out))
        for flag in (0x80,0xff):
            b=initial();b[BALL-RAM]=flag;n=buf(b);out=lib.proof_contact(n,ACTOR);setup(b,0x31bb0);run(set());compare('contact_existing_ball_owner_gate',n,expected(out))
        holds=((0,0,0x31882,0x318a6),(1,0,0x318c2,0x318e6),(0,1,0x31a76,0x31a9e),(1,1,0x31abe,0x31ae6))
        for second,air,pc,end in holds:
            for facing in [0,15,16,31,32,239,240,255,0x100,0x10f,0x8000,0x8010,0xffef,0xffff]+[rng.getrandbits(16) for _ in range(8 if args.quick else 128)]:
                b=initial();w16(b,ACTOR+0x5e,facing);w16(b,ACTOR+6,rng.getrandbits(16));w16(b,ACTOR+8,rng.getrandbits(16));w16(b,ACTOR+10,rng.getrandbits(16));n=buf(b)
                lib.proof_hold(n,ACTOR,program,second,air);setup(b,pc);run({end});compare('four_hold_sites_byte_rounding_signed_index_height_wrap',n,[])
        for air in (0,1):
            for shot in (0,1):
                for buttons in range(0,256,16 if args.quick else 4):
                    b=initial();w16(b,ACTOR+0x8a,0xffff if shot else 0);b[ACTOR-RAM+0x29]=buttons;w16(b,ACTOR+0x5c,(buttons*13)&255);b[ACTOR-RAM+1]|=64;b[BALL-RAM]|=128;b[BALL-RAM+0x82]=0xff;w16(b,BALL+10,rng.randrange(768));n=buf(b)
                    out=lib.proof_launch(n,ACTOR,q14,atan,air);setup(b,(0x31af8 if air else 0x318f8) if shot else (0x31b24 if air else 0x31924),registers={'D6':0x1234001d,'D7':0x56780027});run({0x31b44 if air else 0x31944});compare('direct_uncurved_launch_two_heights_single_sound_input_branches',n,expected(out));assert reg('D6')==0x1234001d and reg('D7')==0x56780027 and out.player.sound_count==1 and n[BALL-RAM+0x82]==0
        for pc in (0x31840,0x3186e,0x31950,0x31976,0x31a12,0x31a5e,0x31b98):
            for count in (0,1,2,0x7fff,0x8000,0x8001,0xfffe,0xffff):
                b=initial();w16(b,ACTOR+0x58,count);w16(b,ACTOR+0x5a,1);w16(b,ACTOR+0x72,65535)
                if pc in (0x3186e,0x31a5e):b[ACTOR-RAM+1]|=64;b[BALL-RAM]|=128
                entry=0x31818 if pc<0x319ce else 0x319d6;n=buf(b);s=State(entry=entry,continuation=pc,speed=20,impulse=56)
                setup(b,pc,registers={'D6':20,'D7':56});out=lib.powergoal_front_ball_tick(n,ACTOR,C.byref(s),program,q14,atan);end=run({0x974,rts(entry)});compare('signed_word_counters_and_real_phase_transitions',n,expected(out));live(s,end)
        for pc in (0x31af0,0x31aaa,0x31b44,0x31b5c):
            for speed in (0,1,3,4,20,0x7fff,0x8000,0xffff):
                b=initial();b[ACTOR-RAM+1]|=64;b[BALL-RAM]|=128;w16(b,ACTOR+0x8a,0xffff if pc==0x31af0 else 0);w16(b,ACTOR+0x9a,0);w16(b,ACTOR+10,0)
                n=buf(b);s=State(entry=0x319ce if pc==0x31af0 else 0x319d6,continuation=pc,speed=speed,impulse=0xffff)
                setup(b,pc,registers={'D6':speed,'D7':0xffff});out=lib.powergoal_front_ball_tick(n,ACTOR,C.byref(s),program,q14,atan);end=run({0x974,0x31bae});compare('unsigned_quarter_deceleration_same_interval_release_landing_two_sounds',n,expected(out));live(s,end)
                assert r16(bytes(n),ACTOR+4)==0 and out.player.sound_commands[out.player.sound_count-1]==0x74
                if pc in (0x31af0,0x31aaa):assert out.player.sound_count==2
        def chain(entry,b,scenario,group,directed=False):
            n=buf(b);s=State();lib.powergoal_front_ball_begin(C.byref(s),entry,80,0x4321);setup(b,entry,registers={'D6':80});rows=[]
            for step in range(180):
                before=bytearray(n)
                if directed:
                    mode=scenario%8
                    if mode in (0,1,2):w16(before,ACTOR+0x72,0 if step>=([0,5,12][mode]) else 0xffff)
                    if mode==3:w16(before,0x410090,4)
                    if mode==4 and step>=2:before[ACTOR-RAM+1]&=191;before[BALL-RAM]|=128
                    if mode==5 and step>=3:before[ACTOR-RAM+1]&=191;before[BALL-RAM]&=127
                    if mode==6:before[ACTOR-RAM+0x29]=(step*17)&255
                    if mode==7:w16(before,ACTOR+0x72,65535)
                    if scenario>=8 and mode==0 and s.continuation in (0x318f0,0x31af0):before[ACTOR-RAM+1]&=191;before[BALL-RAM]|=128
                    C.memmove(n,bytes(before),SIZE);stackbytes=bytes(u.mem_read(STACK-512,544));u.mem_write(RAM,bytes(before));u.mem_write(STACK-512,stackbytes)
                out=lib.powergoal_front_ball_tick(n,ACTOR,C.byref(s),program,q14,atan);end=run({0x974,rts(entry)});compare(group,n,expected(out));live(s,end)
                rows.append({'interval':step+1,'continuation':hex(s.continuation),'speed':s.speed,'impulse':s.impulse,'render_helper':hex(out.render_helper),'render_table':hex(out.player.render_table),'pose_offset':out.player.pose_offset,'render_x':out.player.render_x,'render_y':out.player.render_y,'render_height':out.render_height,'render_facing':out.player.render_facing,'render_word':r16(bytes(n),ACTOR+0x20),'shadow_candidate':bool(out.shadow_requested),'claimed':bool(out.claimed),'released':bool(out.player.kicked),'sounds':list(out.player.sound_commands[:out.player.sound_count]),'event_order':[list(x) for x in expected(out)],'finished':bool(out.finished)})
                if out.finished:break
                assert end==0x974 and out.yielded;resume()
            assert out.finished and out.continuation==rts(entry)
            return {'entry':hex(entry),'actor':hex(ACTOR),'scenario':scenario,'intervals':len(rows),'finish_pc':hex(end),'claimed_intervals':[x['interval'] for x in rows if x['claimed']],'release_intervals':[x['interval'] for x in rows if x['released']],'timeline':rows}
        for entry in ENTRIES:
            for scenario in range(8 if args.quick else 24):
                b=initial();w16(b,ACTOR+0x5c,(scenario*19)&255);b[ACTOR-RAM+0x29]=(scenario*13)&255
                chains.append(chain(entry,b,scenario,'complete_action_coroutines_all_four_entries',True))
        # Real saved native boundary, with other task/ball updates deliberately
        # absent. This proves one actor continuation, not a natural whole match.
        native_chains.append(chain(0x31810,base,'held8_M15_actual_boundary','native_M15_boundary_original_action_replay'))
        setup(base,0x2f794,registers={'D6':80,'A3':r32(base,ACTOR+0x66)});selector_pc=run(set(ENTRIES));assert selector_pc==0x31810 and gl(reg('A7'))==0x2fc2e and gl(reg('A7')+4)==0x3125c and gl(reg('A7')+8)==0x2f7b0,(hex(selector_pc),hex(gl(reg('A7'))),hex(gl(reg('A7')+4)))
        counts['native_M15_actual_selector_and_live_stack']+=1
        selector={'entry':'0x2f794','selected':hex(selector_pc),'actor':hex(ACTOR),'D6':reg('D6'),'selector_return':hex(gl(reg('A7'))),'outer_return':hex(gl(reg('A7')+4)),'ai_loop_return':hex(gl(reg('A7')+8)),'registers_at_entry':{k:reg(k) for k in ('D0','D1','D2','D3','D4','D5','D6','D7','A2','A3','A5','A7')},'register_scope':'D6=80 is known from native snapshot; incoming D7=0x91ab4321 is a declared synthetic seed, unused by standing; original return addresses are executed on a synthetic stack at417000, not a recovered native68020stack','source':'retained native_M15 held8-at-boundary fullRAM; original2f794 outer selector declines; original30c48 attack calls2fb6a and2fc28, creating real stack2fc2e/3125c/2f7b0; A3 restored from actor+66 as2f77e specifies'}
        caller_rows=[]
        for entry in ENTRIES:
            for outer in (0x2f798,0x31100,0x3125c):
                b=initial();w32(b,ACTOR+0x28,0x12345678);w16(b,ACTOR+0xc2,0x1357);w32(b,ACTOR+0xbc,0x9876abcd);w32(b,ACTOR+0xc6,0x2468ace0);n=buf(b)
                if outer!=0x2f798:lib.powergoal_aerial_attack_return(n,ACTOR)
                setup(b,rts(entry));u.mem_write(STACK,struct.pack('>III',RETURNS[entry],outer,0x2f7b0));run({RETURNS[entry]});assert reg('A7')==STACK+4
                endpoint=0x2f798 if outer==0x2f798 else 0x2f77e
                run({endpoint});compare('actual_RTS_selector_and_nested_caller_tails',n,[]);assert reg('D0')==0xffffffff and reg('A7')==STACK+(8 if outer==0x2f798 else 12)
                caller_rows.append({'entry':hex(entry),'actual_rts':hex(rts(entry)),'selector_return':hex(RETURNS[entry]),'outer_caller':hex(outer),'endpoint':hex(endpoint),'D0':'0xffffffff','stack_bytes_consumed':reg('A7')-STACK,'action_calls_reset':False,'nested_attacking_tail_executed':outer!=0x2f798})
                if outer==0x2f798:
                    lib.powergoal_ai_reset_choices(n,ACTOR);run({0x2f77e});compare('outer2f798_NOP_BNE_and_real2f98a_reset_choices',n,[])
        # Both genuine rendering helpers and179da image/cache logic execute;
        # only projection/conversion and queue publication are output boundaries.
        v=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);v.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);v.mem_map(0,0x100000);v.mem_write(0,rom);v.mem_map(RAM,SIZE)
        for pc in (0x4580,0x45fa,0x4730,0x31a0,0x177fa):v.mem_write(pc,b'\x4e\x75')
        observed=[];projected={}
        def vreg(n):return v.reg_read(getattr(K,'UC_M68K_REG_'+n))
        def image_hook(uc,pc,size,user):
            if pc in (0x4580,0x45fa):
                for n,value in (('D0',projected['scale']),('D2',projected['x']),('D3',projected['y']),('D4',0x1234),('A0',0x5678)):v.reg_write(getattr(K,'UC_M68K_REG_'+n),value)
            elif pc==0x4730:observed.append(('scale',vreg('D0')))
            elif pc==0x31a0:observed.append(('body',vreg('D0')&65535,(vreg('D0')>>16)&65535))
            elif pc==0x177fa:observed.append(('shadow',0x3d5,vreg('D5')&65535))
        v.hook_add(U.UC_HOOK_CODE,image_hook)
        image_cases=[]
        for lod in range(3):
            for scale in (0,0x1ffff,0x20000,0x20001,0xffffffff):
                for facing in range(0,256,32):
                    for pose in range(4):image_cases.append((lod,scale,facing,pose,0,0))
        for x,y in ((-225,0),(-224,0),(223,0),(224,0),(0,-129),(0,-128),(0,255),(0,256),(65535,65535)):
            image_cases.append((2,0x10000,128,2,x&65535,y&65535))
        for facing in (0x100,0x8000,0xff00,0xffff):image_cases.append((2,0x20000,facing,2,0,0))
        if args.quick:image_cases=image_cases[::12]+image_cases[-13:]
        for helper in (0x31c1a,0x31c32):
            for lod,scale,facing,pose,x,y in image_cases:
                b=initial();w16(b,ACTOR+0x5e,facing);w16(b,ACTOR+0x5a,pose);w16(b,ACTOR+0x20,rng.choice((3,6,0x8003,0x8006,0xabcd)));w16(b,0x40fc48,lod)
                a=buf(b[ACTOR-RAM:ACTOR-RAM+256]);before=bytes(a);out=lib.powergoal_front_ball_images(a,program,lod,scale,x,y);assert bytes(a)==before
                observed.clear();projected.update(scale=scale,x=x,y=y);v.mem_write(RAM,bytes(b));v.mem_write(STACK,struct.pack('>I',RETURN));v.reg_write(K.UC_M68K_REG_SR,0x2000)
                for n,value in (('A2',ACTOR),('A5',0x410000),('A7',STACK),('D6',0x12340020),('D7',0x56780038)):v.reg_write(getattr(K,'UC_M68K_REG_'+n),value)
                v.emu_start(helper,RETURN,count=10000);assert vreg('PC')==RETURN and vreg('D6')==0x12340020 and vreg('D7')==0x56780038
                wanted=[]
                if out.body_visible:wanted=[('scale',out.scale_for_conversion),('body',out.body_graphic_id,out.body_render_word)]
                wanted.append(('shadow',out.shadow_graphic_id,out.shadow_render_word))
                assert observed==wanted,('image',hex(helper),lod,scale,facing,pose,x,y,observed,wanted)
                actual=bytearray(v.mem_read(RAM,SIZE));expected_ram=bytearray(b);w16(expected_ram,ACTOR+0x4c,x);w16(expected_ram,ACTOR+0x4e,y);w16(expected_ram,ACTOR+0x50,0x1234)
                if out.body_visible:w32(expected_ram,ACTOR+0x54,scale);w16(expected_ram,ACTOR+0x52,0x5678)
                expected_ram[STACK-RAM-512:STACK-RAM+32]=actual[STACK-RAM-512:STACK-RAM+32];assert expected_ram==actual,('image cache',lod,scale,x,y)
                counts['original_ground_and_height_images_clip_LOD_scale_cache_shadow']+=1
        independent=[]
        for path in args.capture or []:independent.append(validate_natural(path,lib,program,q14,atan,rom))
        verify_source_snapshot(ROOT,source_hashes)
        report={'passed':True,'program_sha256':SHA,'total_cases_passed':sum(counts.values()),'case_counts':dict(counts),'original_write_counts':dict(writecounts),'event_counts':dict(eventcounts),'branches':dict(branches),'complete_action_scenarios':chains,'native_boundary_replays':native_chains,'native_actual_selection':selector,'actual_caller_contracts':caller_rows,'independent_mame':independent,'native_fixture_provenance':str((fixture/'run.json').relative_to(ROOT)),'sources_sha256':source_hashes,'sources_unchanged_during_run':True,'original_write_scope':{'ranges':[[hex(a),hex(b)] for a,b in allowed],'checked_accesses':sum(writecounts.values()),'address_width_counts':[{'address':a,'width':n,'count':value} for (a,n),value in sorted(footprints.items())]},'quick_development_run':args.quick,'comparison':'Full128KiB WorkRAM except bounded synthetic stack; exact ordered body/shadow candidates, claims, sound calls and possession-clear events; liveD6/D7 and actual974/RTS endpoints. Separate genuine31c1a/31c32 images/cache proof. Natural capture intervals are not counted again as original-instruction cases.'}
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps({'cases':sum(counts.values()),'groups':dict(counts),'chains':len(chains),'native':[(x['entry'],x['intervals'],x['finish_pc']) for x in native_chains],'natural':[(x['entry'],x['intervals']) for x in independent],'out':str(args.out)},indent=2))

def validate_natural(path,lib,program,q14,atan,rom):
    directory=path if path.is_absolute() else ROOT/path
    capture=json.loads((directory/'run.json').read_text());assert capture['complete'] and capture['program_sha256']==SHA
    for name,digest in capture['sha256'].items():assert sha(directory/name)==digest,('capture artifact changed',directory.name,name)
    actor=int(capture['actor'],16);entry=int(capture['entry'],16);firstregs=capture['intervals'][0]['before_registers'];s=State();lib.powergoal_front_ball_begin(C.byref(s),entry,firstregs['D6']&65535,firstregs['D7']&65535);timeline=[];consumer=[];original_event_counts=Counter()
    spans=[(actor,actor+0x4c),(actor+0x58,actor+256),(BALL,BALL+256),(0x410836,0x410838),(0x41009c,0x41011c),(0x411b84,0x411b92),(0x412eb8,0x412eba),(0x4139b8,0x4139ba),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
    spans += [(0x4123c9+side*0xb00+i*256,0x4123ca+side*0xb00+i*256) for side in range(2) for i in range(11)]
    first=(directory/'before0000-workram.bin').read_bytes();assert r32(first,firstregs['SP'])==RETURNS[entry]
    previous_frame=None;body_images_checked=0;shadow_queue_images_checked=0
    for index,it in enumerate(capture['intervals']):
        before=(directory/f'before{index:04d}-workram.bin').read_bytes();after=(directory/f'after{index:04d}-workram.bin').read_bytes();shared=(directory/f'before{index:04d}-shared.bin').read_bytes();after_shared=(directory/f'after{index:04d}-shared.bin').read_bytes();n=buf(before)
        frame=r16(before,0x408114)
        if previous_frame is not None:assert ((frame-previous_frame)&65535)==1,('nonconsecutive original frames',directory.name,index+1)
        previous_frame=frame
        out=lib.powergoal_front_ball_tick(n,actor,C.byref(s),program,q14,atan);wanted=bytearray(n)
        sound_context=SoundContext();load_sound(sound_context,wanted,shared)
        for item in out.events[:out.event_count]:
            if item.kind==4:assert lib.powergoal_sound_start(C.byref(sound_context),program,len(rom),item.id)>=0
        save_sound(sound_context,wanted);produced=bytearray(sound_context.shared)
        assert produced[0x482:0x484]==shared[0x482:0x484]
        if shared[0x482:0x484]!=after_shared[0x482:0x484]:consumer.append({'interval':index+1,'before':int.from_bytes(shared[0x482:0x484],'big'),'after':int.from_bytes(after_shared[0x482:0x484],'big')})
        produced[0x482:0x484]=after_shared[0x482:0x484];assert produced==after_shared,('MAME sound RAM',directory.name,index+1)
        for lo,hi in spans:
            if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                diff=[(hex(a),before[a-RAM],wanted[a-RAM],after[a-RAM]) for a in range(lo,hi) if wanted[a-RAM]!=after[a-RAM]];raise AssertionError(('natural RAM',directory.name,index+1,diff[:25]))
        actual=[]
        for e in it['events']:
            original_event_counts[e['kind']]+=1
            if e['kind']=='BODY':actual.append(('body',e['entry'],0x31c4a,(e['pose']<<3)&65535,e['x'],e['y'],e['z'] if e['entry']==0x31c32 else 0,e['facing']))
            elif e['kind']=='SHADOW':assert e['offset']==0;actual.append(('shadow',0x177fa,e['x'],e['y']))
            elif e['kind']=='SOUND':actual.append(('sound',e['id']))
            elif e['kind']=='CLAIM':actual.append(('claim',actor))
            elif e['kind']=='RELEASE':actual.append(('release',e['entry']))
            elif e['kind'] not in ('PROJECT','SPRITE','LAUNCH'):raise AssertionError(('unmodelled original event',e))
        assert actual==expected(out,actor),('natural events',directory.name,index+1,actual,expected(out,actor))
        body_sprites=[e for e in it['events'] if e['kind']=='SPRITE' and e['entry']==0x31a0]
        if out.player.rendering:
            image=lib.powergoal_front_ball_images(buf(after[actor-RAM:actor-RAM+256]),program,r16(after,0x40fc48),r32(after,actor+0x54),r16(after,actor+0x4c),r16(after,actor+0x4e))
            assert bool(body_sprites)==bool(image.body_visible),('natural body clip',index+1)
            if body_sprites:assert len(body_sprites)==1 and (body_sprites[0]['id'],body_sprites[0]['word'])==(image.body_graphic_id,image.body_render_word),('natural body image',index+1)
        body_images_checked+=len(body_sprites)
        for image in it['events']:
            if image['kind']=='SPRITE' and image['entry']==0x3220:
                assert (image['id'],image['word'])==(0x3d5,0),('natural shadow image',index+1);shadow_queue_images_checked+=1
        assert s.speed==(it['after_registers']['D6']&65535) and s.impulse==(it['after_registers']['D7']&65535),('natural D6/D7',index+1)
        if out.yielded:assert it['after_registers']['PC']==0x974 and r16(after,it['after_registers']['SP']+4)==1
        else:assert out.finished and out.continuation==capture['original_rts_registers']['PC'] and it['after_registers']['PC']==int(capture['caller_return_pc'],16)
        timeline.append({'interval':index+1,'frame':frame,'continuation':hex(s.continuation),'speed':s.speed,'impulse':s.impulse,'render_helper':hex(out.render_helper),'pose_offset':out.player.pose_offset,'render_x':out.player.render_x,'render_y':out.player.render_y,'render_height':out.render_height,'render_facing':out.player.render_facing,'render_word':r16(after,actor+0x20),'claimed':bool(out.claimed),'released':bool(out.player.kicked),'sounds':list(out.player.sound_commands[:out.player.sound_count]),'event_order':[list(e) for e in actual],'visible_graphics':[{'id':e['id'],'render_word':e['word'],'queue_entry':hex(e['entry'])} for e in it['events'] if e['kind']=='SPRITE'],'finished':bool(out.finished)})
    assert s.finished and capture['original_rts_registers']['PC']==rts(entry)
    final=(directory/'action_rts-workram.bin').read_bytes();finished=(directory/'finished-workram.bin').read_bytes();callername='callerafter' if capture['caller_after_label']=='CALLERAFTER' else 'callernextyield';caller=(directory/f'{callername}-workram.bin').read_bytes()
    assert final==finished,('RTS mutated WorkRAM',directory.name)
    sp=capture['original_rts_registers']['SP'];assert capture['intervals'][-1]['after_registers']['SP']==sp+4
    if capture['caller_after_label']=='CALLERAFTER':
        assert capture['caller_after_registers']['SP']==sp+8 and capture['caller_after_registers']['D0']==0xffffffff and caller==finished
        assert capture['caller_after_registers']['PC']==r32(first,firstregs['SP']+4)
    caller_contract={'pc':hex(rts(entry)),'selector_return':capture['caller_return_pc'],'following_caller':hex(capture['caller_after_registers']['PC']),'stack_bytes_consumed':capture['caller_after_registers']['SP']-sp,'action_RTS_full_workram_bytes_equal':SIZE,'following_caller_RAM_equal':caller==finished,'following_caller_D0':hex(capture['caller_after_registers']['D0'])}
    return {'passed':True,'capture':str(directory.relative_to(ROOT)),'entry':hex(entry),'actor':hex(actor),'intervals':len(timeline),'caller_return_pc':capture['caller_return_pc'],'consecutive_original_frames':True,'full_action_RTS_observed':True,'original_event_counts':dict(original_event_counts),'body_images_checked':body_images_checked,'shadow_queue_images_checked':shadow_queue_images_checked,'sound_consumer_changes':consumer,'timeline':timeline,'capture_run_sha256':sha(directory/'run.json'),'capture_hashes_verified':len(capture['sha256']),'compared_workram_ranges':[[hex(a),hex(b)] for a,b in spans],'actual_rts':caller_contract,'scope':'Original action RAM footprint excluding renderer cache, ordered helper/claim/release/sound events, D6/D7, exact sound producer RAM and shared bytes except observed asynchronous consumer word. Body/shadow imageIDs and full renderwords match actual queue requests. Original scheduler/camera/queue allocation writes remain separate.'}
if __name__=='__main__':main()
