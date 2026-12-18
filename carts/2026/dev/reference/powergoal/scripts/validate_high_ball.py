#!/usr/bin/env python3
"""Original MC68020 interval/leaf proof for the four reached high-ball entries.

The original action bytes execute unchanged. Named body/shadow and sound
bodies are explicit requests; all action decisions, claims, launch arithmetic,
word counters, live-register recovery and real RTS instructions remain original.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib,json,random,re,struct,subprocess,tempfile
from pathlib import Path
from validate_player import Events as PlayerEvents
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot
ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x4132c8;BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
ENTRIES=(0x31c52,0x31c5a,0x31f16,0x31f1e)
class State(C.Structure):
    _fields_=[(n,C.c_uint32) for n in ('entry','continuation','sequence')]+[(n,C.c_uint16) for n in ('impulse','pose')]+[('finished',C.c_uint8),('reserved',C.c_uint8*3)]
class Event(C.Structure):_fields_=[('kind',C.c_uint16),('id',C.c_uint16),('entry',C.c_uint32)]
class Result(C.Structure):
    _fields_=[('player',PlayerEvents)]+[(n,C.c_uint32) for n in ('continuation','fault_entry','render_helper')]+[(n,C.c_uint16) for n in ('render_base','render_height','event_count','reserved')]+[(n,C.c_uint8) for n in ('yielded','finished','claimed','shadow_requested')]+[('events',Event*8)]
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/high-ball/validation.json');ap.add_argument('--quick',action='store_true');ap.add_argument('--capture',type=Path,action='append');args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes();assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));atan=(C.c_uint8*513).from_buffer_copy(rom[0x2bcc2:0x2bec3])
    fixture=ROOT/'captures/high-ball-native-m11-boundaries';provenance=json.loads((fixture/'provenance.json').read_text());assert 'native_M11' in str(provenance)
    for name,digest in provenance['sha256'].items():assert sha(fixture/name)==digest,('fixture',name)
    base=(fixture/'neutral-workram.bin').read_bytes();rng=random.Random(0x951231c52);counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter();footprints=Counter();chains=[];native_chains=[]
    names=('recovered_high_ball','recovered_aerial','recovered_player','recovered_ball_launch','recovered_ball_control','recovered_geometry','recovered_movement','recovered_sound_commands')
    sources=[ROOT/f'logic/{n}.c' for n in names];source_hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'scripts/validate_player.py',ROOT/'scripts/validate_sound_commands.py',ROOT/'scripts/capture_high_ball.py'])
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    for pc in (0x1886,0x31e82,0x321d0,0x1796e):u.mem_write(pc,b'\x4e\x75')
    events=[];writes=[];stops=set();selected=ACTOR
    allowed=[(STACK-512,STACK+32),(0x410836,0x410838),(0x41009c,0x41011c),(0x411b84,0x411b92),(0x4123c8,0x4139c8),(BALL,BALL+256)]
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def hook(uc,pc,size,user):
        if pc in (0x31cae,0x31cde,0x31d34,0x31d74,0x31dac,0x31dcc,0x31e42,0x31f70,0x31fa0,0x31fd0,0x32056,0x320c0,0x32128,0x32148,0x3219e,0x32e9a,0x32ee8):branches[hex(pc)]+=1
        if pc in stops:uc.emu_stop();return
        a=reg('A2')
        if pc in (0x31e82,0x321d0):
            events.append(('body',pc,0x31ef2 if pc==0x31e82 else 0x32252,gw(a+0x5a),0,gw(a+6),gw(a+8),gw(a+10),gw(a+0x5e)))
            events.append(('shadow',0x177fa,gw(a+6),gw(a+8)))
        elif pc==0x1796e:events.append(('body',pc,0,reg('D5')&65535,reg('D0')&65535,gw(a+6),gw(a+8),0,gw(a+0x5e)))
        elif pc==0x1886:events.append(('sound',gw(reg('A7')+4)))
        elif pc==0x2b22a:events.append(('claim',a))
        elif pc in (0x2afb4,0x2b0f0):events.append(('release',pc))
    def memory(uc,access,a,n,v,user):
        writes.append((a,n));assert any(lo<=a and a+n<=hi for lo,hi in allowed),('unexpected original write',hex(reg('PC')),hex(a),n)
    u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def setup(b,entry,actor=ACTOR,registers=None):
        nonlocal selected
        selected=actor;u.mem_write(RAM,bytes(b));u.mem_write(STACK,struct.pack('>IIII',RETURN,RETURN,RETURN,RETURN));u.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91ab4321)
        for i in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        for k,v in dict(A2=actor,A5=0x410000,A7=STACK,PC=entry,**(registers or {})).items():u.reg_write(getattr(K,'UC_M68K_REG_'+k),v&0xffffffff)
    def run(stopset):
        events.clear();writes.clear();stops.clear();stops.update(stopset)
        try:u.emu_start(reg('PC'),RETURN,count=1000000)
        except Exception as e:raise AssertionError(('original exception',hex(reg('PC')),hex(reg('A7')),str(e)))
        pc=reg('PC');assert pc in stopset or pc==RETURN,('unexpected endpoint',hex(pc));return pc
    def expected(out,actor=ACTOR):
        result=[];e=out.player
        for item in out.events[:out.event_count]:
            if item.kind==1:result.append(('body',out.render_helper,e.render_table,e.pose_offset,out.render_base,e.render_x,e.render_y,out.render_height,e.render_facing))
            elif item.kind==2:result.append(('shadow',0x177fa,e.render_x,e.render_y))
            elif item.kind==3:result.append(('claim',actor))
            elif item.kind==4:result.append(('sound',item.id))
            elif item.kind==5:result.append(('release',item.entry))
            else:raise AssertionError(('unknown native event',item.kind))
        assert [x[1] for x in result if x[0]=='sound']==list(e.sound_commands[:e.sound_count])
        return result
    def compare(group,native,wanted_events):
        actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(native);wanted[STACK-RAM-512:STACK-RAM+32]=actual[STACK-RAM-512:STACK-RAM+32]
        if wanted!=actual:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]];raise AssertionError((group,counts[group],'RAM',diff[:22],hex(reg('PC'))))
        assert list(wanted_events)==events,(group,counts[group],'events',wanted_events,events,hex(reg('PC')))
        counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(events)
        for a,n in writes:
            if not STACK-512<=a<STACK+32:footprints[(hex(a),n)]+=1
    def live(s,pc):
        assert s.impulse==(reg('D7')&65535),('D7',hex(s.continuation),s.impulse,reg('D7')&65535)
        if s.continuation in (0x31de6,0x32ea4,0x32ef2,0x32ed4,0x32f2e):assert s.sequence==reg('A3'),('A3',hex(s.continuation),hex(s.sequence),hex(reg('A3')))
        if s.continuation in (0x32ea4,0x32ef2,0x32ed4,0x32f2e):assert s.pose==(reg('D5')&65535),('D5',s.pose,reg('D5')&65535)
        if pc==0x974:assert gw(reg('A7')+4)==1
        else:assert pc in (0x32ed4,0x32f2e)
    def resume():
        sp=reg('A7');u.reg_write(K.UC_M68K_REG_PC,gl(sp));u.reg_write(K.UC_M68K_REG_A7,sp+4)
    def initial(actor=ACTOR):
        b=bytearray(base);b[actor-RAM:actor-RAM+256]=bytes(256);w16(b,actor,0x101);w16(b,actor+6,2000);w16(b,actor+8,4096);w16(b,actor+0x5c,0x80);w16(b,actor+0x5e,0x80);w16(b,actor+0x72,64);w16(b,actor+0x6e,65535);w32(b,actor+0x66,0x413a48);w32(b,actor+0x28,0xffefff00)
        w16(b,0x410090,0);b[BALL-RAM]=0x20;w16(b,BALL+10,256);w16(b,BALL+0x22,40);w32(b,0x411b8a,0x412fc8);w16(b,0x40e860,0x1234);return b
    with tempfile.TemporaryDirectory(prefix='powergoal-high-ball-') as td:
        wrapper=Path(td)/'wrapper.c';wrapper.write_text('#include "'+str(ROOT/'logic/recovered_high_ball.c')+'"\nvoid proof_integrate(uint8_t*r,uint32_t a,powergoal_high_ball_state*s){integrate(r+a-0x400000u,s);}\npowergoal_high_ball_events proof_contact(uint8_t*r,uint32_t a,int second){powergoal_high_ball_events out={0};contact(r,r+a-0x400000u,a,second,&out);return out;}\nvoid proof_hold(uint8_t*r,uint32_t a,const uint8_t*p,int second,int release){hold_position(r,r+a-0x400000u,p,second,release);}\npowergoal_high_ball_events proof_launch(uint8_t*r,uint32_t a,const uint8_t*p,const int16_t*q,const uint8_t*t){powergoal_high_ball_events out={0};launch(r,r+a-0x400000u,a,p,q,t,&out);return out;}\n')
        so=Path(td)/'high-ball.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),str(wrapper),*map(str,sources[1:]),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_high_ball_begin.argtypes=[C.POINTER(State),C.c_uint32];lib.powergoal_high_ball_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,tab,ptr];lib.powergoal_high_ball_tick.restype=Result
        lib.proof_integrate.argtypes=[ptr,C.c_uint32,C.POINTER(State)];lib.proof_contact.argtypes=[ptr,C.c_uint32,C.c_int];lib.proof_contact.restype=Result;lib.proof_hold.argtypes=[ptr,C.c_uint32,ptr,C.c_int,C.c_int];lib.proof_launch.argtypes=[ptr,C.c_uint32,ptr,tab,ptr];lib.proof_launch.restype=Result
        lib.powergoal_aerial_attack_return.argtypes=[ptr,C.c_uint32]
        for name in ('powergoal_sound_start','powergoal_sound_stop'):
            getattr(lib,name).argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];getattr(lib,name).restype=C.c_int
        for entry in ENTRIES:
            for case in range(16 if args.quick else 1024):
                b=initial();w16(b,ACTOR+0x5c,(case&255)|[0,0x100,0x8000,0xff00][(case>>8)%4]);w16(b,ACTOR+0x8a,rng.randrange(65536));b[ACTOR-RAM]|=rng.randrange(256);n=buf(b);s=State();lib.powergoal_high_ball_begin(C.byref(s),entry);setup(b,entry)
                out=lib.powergoal_high_ball_tick(n,ACTOR,C.byref(s),program,q14,atan);pc=run({0x974});compare('four_entries_byte_rounding_and_initialization',n,expected(out));live(s,pc)
        edges=[0,1,2,3,41,42,43,0x7fff,0x8000,0x8001,0xfffd,0xffff]
        for case in range(32 if args.quick else 4096):
            b=initial();h=edges[case%len(edges)] if case<144 else rng.randrange(65536);imp=edges[(case//len(edges))%len(edges)] if case<144 else rng.randrange(65536);w16(b,ACTOR+0x9a,h);n=buf(b);s=State(impulse=imp);lib.proof_integrate(n,ACTOR,C.byref(s));setup(b,0x31e70,registers={'D7':0x77880000|imp});run({RETURN});compare('live_D7_word_accumulator_ASR_and_overflow',n,[]);assert s.impulse==(reg('D7')&65535)
        for second in (0,1):
            for height in (0,1,0x7d9f,0x7fe0,0x7fff,0x8000,0xffe0,0xffff):
                low=(height+(0x20 if second else 0))&65535;high=(low+(0x220 if second else 0x260))&65535
                for distance in (0,0xef,0xf0,0xf1,0xffff):
                    for owned in (0,128):
                        for match in (0,4):
                            for bh in ((low-1)&65535,low,(low+1)&65535,(high-1)&65535,high,(high+1)&65535):
                                b=initial();w16(b,ACTOR+10,height);w16(b,ACTOR+0x72,distance);w16(b,BALL+10,bh);b[BALL-RAM]=owned;w16(b,0x410090,match);n=buf(b);out=lib.proof_contact(n,ACTOR,second);setup(b,0x3219e if second else 0x31e42);run({RETURN});compare('contact_signed_height_window_and_real_claim',n,expected(out))
        for kind,entry,end in ((0,0x31d00,0x31d28),(1,0x31ff2,0x3201a),(2,0x3206c,0x32090)):
            for case in range(16 if args.quick else 1024):
                b=initial();w16(b,ACTOR+0x5e,(case&255)|[0,0x100,0x8000,0xff00][(case>>8)%4]);w16(b,ACTOR+6,rng.randrange(65536));w16(b,ACTOR+8,rng.randrange(65536));w16(b,ACTOR+10,rng.randrange(65536));n=buf(b);lib.proof_hold(n,ACTOR,program,kind!=0,kind==2);setup(b,entry);run({end});compare('held_ball_original_tables_byte_and_word_indices',n,[])
        for case in range(16 if args.quick else 1024):
            b=initial();w16(b,ACTOR+0x8a,0 if case&1 else 65535);b[ACTOR-RAM+1]|=64;b[BALL-RAM]|=128;w32(b,0x411b8a,ACTOR);w16(b,ACTOR+0x5c,rng.randrange(65536));w16(b,ACTOR+6,rng.randrange(65536));w16(b,ACTOR+8,rng.randrange(65536));w16(b,BALL+10,[0,1,0x180,0x260,0x8000,0xffff][case%6]);b[ACTOR-RAM+0x29]=case&255;w16(b,0x40e860,rng.randrange(65536));n=buf(b);out=lib.proof_launch(n,ACTOR,program,q14,atan);setup(b,0x31d44);run({0x31d92});compare('actual_shot_pass_profiles_curve_sound_and_launch',n,expected(out))
        # Counter tests are run at real loop entries, including the original
        # SUBQ.W/BMI result8000->7fff. These use N, not the signed overflow-aware
        # BGT condition from unrelated animation families.
        loops=[(0x31c52,0x31c98),(0x31f16,0x31f5a),(0x31c52,0x31cba),(0x31f16,0x31f7c),(0x31f16,0x31fac),(0x31c52,0x31cea),(0x31f16,0x31fdc),(0x31c52,0x31d92),(0x31f16,0x320de),(0x31c52,0x31de6),(0x31f16,0x32166),(0x31c52,0x32ea4),(0x31f16,0x32ef2)]
        for entry,pc0 in loops:
            for count in (0,1,2,6,0x7fff,0x8000,0x8001,0xffff):
                b=initial();w16(b,ACTOR+0x58,count);w16(b,ACTOR+0x5a,2);w16(b,ACTOR+0x72,0xf1);w16(b,ACTOR+0x9a,300);w16(b,ACTOR+10,150);w16(b,ACTOR+0x8a,0xffff)
                seq=0x31e08 if pc0==0x31de6 else 0x32f34 if pc0==0x32ef2 else 0x32eda;impulse=0xffd0 if pc0 in (0x31de6,0x32166,0x32ea4,0x32ef2) else 42
                n=buf(b);st=State(entry=entry,continuation=pc0,sequence=seq,impulse=impulse,pose=0);setup(b,pc0,registers={'A3':seq,'D5':0,'D7':impulse});out=lib.powergoal_high_ball_tick(n,ACTOR,C.byref(st),program,q14,atan);pc=run({0x974,0x32ed4,0x32f2e});compare('actual_loop_counter_zero_sign_and_wrapping_edges',n,expected(out));live(st,pc)
        def chain(entry,b,actor,scenario,group,directed=False):
            n=buf(b);s=State();lib.powergoal_high_ball_begin(C.byref(s),entry);setup(b,entry,actor);rows=[]
            for step in range(800):
                before=bytearray(n)
                if directed:
                    mode=scenario%8
                    if mode in (2,3,4):
                        w16(before,actor+0x72,0 if step>=([0,5,12][mode-2]) else 0xf1);w16(before,BALL+10,(r16(before,actor+10)+0x100)&65535)
                    if mode==5:w16(before,0x410090,4)
                    if mode==6 and step>=7:before[actor-RAM+1]&=191;before[BALL-RAM]&=127
                    if mode==7:before[actor-RAM+0x29]=(step*17)&255
                    C.memmove(n,bytes(before),SIZE);stackbytes=bytes(u.mem_read(STACK-512,544));u.mem_write(RAM,bytes(before));u.mem_write(STACK-512,stackbytes)
                out=lib.powergoal_high_ball_tick(n,actor,C.byref(s),program,q14,atan);pc=run({0x974,0x32ed4,0x32f2e});compare(group,n,expected(out,actor));live(s,pc)
                rows.append({'interval':step+1,'entry':hex(entry),'continuation':hex(s.continuation),'impulse':s.impulse,'height':r16(bytes(n),actor+10),'render_helper':hex(out.render_helper),'render_table':hex(out.player.render_table),'pose':out.player.pose_offset,'render_base':out.render_base,'render_x':out.player.render_x,'render_y':out.player.render_y,'render_height':out.render_height,'render_facing':out.player.render_facing,'render_word':r16(bytes(n),actor+0x20),'shadow_candidate':bool(out.shadow_requested),'claimed':bool(out.claimed),'released':bool(out.player.kicked),'sounds':list(out.player.sound_commands[:out.player.sound_count]),'event_order':[list(x) for x in expected(out,actor)],'finished':bool(out.finished)})
                if pc!=0x974:break
                resume()
            else:raise AssertionError(('incomplete chain',hex(entry),scenario,hex(s.continuation)))
            assert out.finished and out.continuation==(0x32ed4 if entry in (0x31c52,0x31c5a) else 0x32f2e)
            return {'entry':hex(entry),'actor':hex(actor),'scenario':scenario,'intervals':len(rows),'finish_pc':hex(pc),'claimed_intervals':[x['interval'] for x in rows if x['claimed']],'release_intervals':[x['interval'] for x in rows if x['released']],'timeline':rows}
        for entry in ENTRIES:
            for scenario in range(4 if args.quick else 32):
                b=initial();w16(b,ACTOR+0x5c,(scenario*19)&255);b[ACTOR-RAM+0x29]=(scenario*13)&255
                if scenario%8==1:b[BALL-RAM]|=128
                if scenario%8==0:w16(b,ACTOR+0x72,0xf1)
                chains.append(chain(entry,b,ACTOR,scenario,'complete_action_coroutines_all_four_entries',True))
        for row in provenance['scenarios']:
            b=(fixture/row['workram']).read_bytes();assert sha(fixture/row['workram'])==row['workram_sha256'];native_chains.append(chain(int(row['entry'],16),b,int(row['actor'],16),row['name'],'native_M11_inputs_original_action_replay'))
        # Execute both real RTS instructions, all four selector return branches,
        # and both nested attacking caller tails. Outer selector reset remains
        # the caller's own explicit2f79a boundary, never an action-side reset.
        caller_rows=[]
        returns={0x31c52:0x2fcdc,0x31c5a:0x2fcc2,0x31f16:0x2fd40,0x31f1e:0x2fd36}
        for entry in ENTRIES:
            for outer in (0x2f79a,0x31100,0x3125c):
                b=initial();w32(b,ACTOR+0x28,0x12345678);w16(b,ACTOR+0xc2,0x1357);w32(b,ACTOR+0xbc,0x9876abcd);w32(b,ACTOR+0xc6,0x2468ace0)
                n=buf(b)
                if outer!=0x2f79a:lib.powergoal_aerial_attack_return(n,ACTOR)
                real_rts=0x32ed4 if entry in (0x31c52,0x31c5a) else 0x32f2e
                setup(b,real_rts);u.mem_write(STACK,struct.pack('>III',returns[entry],outer,0x2f7b0));run({returns[entry]});assert reg('A7')==STACK+4
                endpoint=0x2f79a if outer==0x2f79a else 0x2f77e
                run({endpoint});compare('actual_RTS_selector_and_nested_caller_tails',n,[]);assert reg('D0')==0xffffffff and reg('A7')==STACK+(8 if outer==0x2f79a else 12)
                caller_rows.append({'entry':hex(entry),'actual_rts':hex(real_rts),'selector_return':hex(returns[entry]),'outer_caller':hex(outer),'endpoint':hex(endpoint),'D0':'0xffffffff','stack_bytes_consumed':reg('A7')-STACK,'action_calls_reset':False,'nested_attacking_tail_executed':outer!=0x2f79a})

        def merge(spans):
            result=[]
            for lo,hi in sorted(spans):
                if result and lo<=result[-1][1]:result[-1]=(result[-1][0],max(result[-1][1],hi))
                else:result.append((lo,hi))
            return result
        def natural(directory):
            directory=directory if directory.is_absolute() else ROOT/directory
            capture=json.loads((directory/'run.json').read_text());assert capture['complete'] and capture['program_sha256']==SHA
            for name,digest in capture['sha256'].items():assert sha(directory/name)==digest,('capture artifact changed',directory.name,name)
            actor=int(capture['actor'],16);entry=int(capture['entry'],16);s=State();lib.powergoal_high_ball_begin(C.byref(s),entry);timeline=[];consumer=[];original_event_counts=Counter()
            spans=[(actor,actor+0x4c),(actor+0x58,actor+256),(BALL,BALL+256),(0x410836,0x410838),(0x41009c,0x41011c),(0x411b84,0x411b92),(0x412eb8,0x412eba),(0x4139b8,0x4139ba),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
            spans += [(0x4123c9+side*0xb00+i*256,0x4123ca+side*0xb00+i*256) for side in range(2) for i in range(11)]
            spans=merge(spans)
            first=(directory/'before0000-workram.bin').read_bytes();assert r32(first,capture['intervals'][0]['before_registers']['SP'])==returns[entry]
            previous_frame=None
            for index,it in enumerate(capture['intervals']):
                before=(directory/f'before{index:04d}-workram.bin').read_bytes();after=(directory/f'after{index:04d}-workram.bin').read_bytes();shared=(directory/f'before{index:04d}-shared.bin').read_bytes();after_shared=(directory/f'after{index:04d}-shared.bin').read_bytes();n=buf(before)
                frame=r16(before,0x408114)
                if previous_frame is not None:assert ((frame-previous_frame)&65535)==1,('nonconsecutive original frames',directory.name,index+1)
                previous_frame=frame
                out=lib.powergoal_high_ball_tick(n,actor,C.byref(s),program,q14,atan);wanted=bytearray(n)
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
                    if e['kind']=='BODY':actual.append(('body',e['entry'],0x31ef2 if e['entry']==0x31e82 else 0x32252,e['pose'],0,e['x'],e['y'],e['z'],e['facing']))
                    elif e['kind']=='DIRECT':
                        assert s.pose==(it['after_registers']['D5']&65535)
                        actual.append(('body',e['entry'],0,s.pose,e['base'],e['x'],e['y'],0,e['facing']))
                    elif e['kind']=='SHADOW':assert e['offset']==0;actual.append(('shadow',0x177fa,e['x'],e['y']))
                    elif e['kind']=='SOUND':actual.append(('sound',e['id']))
                    elif e['kind']=='CLAIM':actual.append(('claim',actor))
                    elif e['kind']=='RELEASE':actual.append(('release',e['entry']))
                    elif e['kind'] not in ('PROJECT','SPRITE','LAUNCH'):raise AssertionError(('unmodelled original event',e))
                expected_events=expected(out,actor)
                if out.shadow_requested:
                    visible=((r16(after,actor+0x4c)+224)&65535)<448 and ((r16(after,actor+0x4e)+128)&65535)<384
                    if not visible:expected_events=[e for e in expected_events if e[0]!='shadow']
                assert expected_events==actual,('natural ordered events',directory.name,index+1,expected_events,actual)
                regs=it['after_registers'];assert s.impulse==(regs['D7']&65535)
                if s.continuation in (0x31de6,0x32ea4,0x32ef2,0x32ed4,0x32f2e):assert s.sequence==regs['A3']
                if out.yielded:assert regs['PC']==0x974 and r16(after,regs['SP']+4)==1
                else:assert out.finished and out.continuation==capture['original_rts_registers']['PC'] and regs['PC']==returns[entry]
                timeline.append({'interval':index+1,'frame':hex(frame),'continuation':hex(s.continuation),'impulse':s.impulse,'height':r16(wanted,actor+10),'render_helper':hex(out.render_helper),'render_table':hex(out.player.render_table),'pose':out.player.pose_offset,'render_base':out.render_base,'render_x':out.player.render_x,'render_y':out.player.render_y,'render_height':out.render_height,'render_facing':out.player.render_facing,'render_word':r16(after,actor+0x20),'shadow_candidate':bool(out.shadow_requested),'claimed':bool(out.claimed),'released':bool(out.player.kicked),'sounds':list(out.player.sound_commands[:out.player.sound_count]),'event_order':[list(e) for e in actual],'visible_graphics':[{'id':e['id'],'render_word':e['word'],'queue_entry':hex(e['entry'])} for e in it['events'] if e['kind']=='SPRITE'],'finished':bool(out.finished)})
            rts=(directory/'action_rts-workram.bin').read_bytes();finished=(directory/'finished-workram.bin').read_bytes();caller=(directory/'callerafter-workram.bin').read_bytes()
            assert rts==finished==caller,('RTS/selector mutated WorkRAM',directory.name)
            sp=capture['original_rts_registers']['SP'];assert capture['intervals'][-1]['after_registers']['SP']==sp+4 and capture['caller_after_registers']['SP']==sp+8 and capture['caller_after_registers']['D0']==0xffffffff
            return {'passed':True,'capture':str(directory.relative_to(ROOT)),'capture_run_sha256':sha(directory/'run.json'),'capture_hashes_verified':len(capture['sha256']),'entry':hex(entry),'actor':hex(actor),'intervals':len(timeline),'consecutive_original_frames':True,'compared_workram_bytes':sum(hi-lo for lo,hi in spans),'compared_workram_ranges':[[hex(a),hex(b)] for a,b in spans],'shared_sound_producer_bytes_per_interval':2046,'external_audio_consumer_pointer':{'maincpu_address':'0xc00482','bytes':2,'owner':'independent original audio CPU','changes':consumer},'original_event_counts':dict(original_event_counts),'actual_rts':{'pc':hex(capture['original_rts_registers']['PC']),'selector_return':capture['caller_return_pc'],'following_caller':hex(capture['caller_after_registers']['PC']),'D0':'0xffffffff','full_workram_bytes_equal':SIZE,'stack_bytes_consumed':8},'timeline':timeline,'scope':'Natural unchanged MAME. Compared action/ball/ownership state and sound packet RAM; preserved helper-entry candidate order and original conditional shadow requests. Actual sprite events are retained for the separate original selector/atlas proof. Original renderer queues/projection cache and scheduler stack remain external.'}
        capture_paths=args.capture or [Path('captures/high-ball-31f16-001'),Path('captures/high-ball-31c52-002'),Path('captures/high-ball-31f16-002')]
        independent=[natural(d) for d in capture_paths]
        verify_source_snapshot(ROOT,source_hashes)
        report={'passed':True,'program_sha256':SHA,'total_cases_passed':sum(counts.values()),'case_counts':dict(counts),'original_write_counts':dict(writecounts),'event_counts':dict(eventcounts),'branches':dict(branches),'complete_action_scenarios':chains,'native_boundary_replays':native_chains,'actual_caller_contracts':caller_rows,'independent_mame':independent,'native_fixture_provenance':str((fixture/'provenance.json').relative_to(ROOT)),'sources_sha256':source_hashes,'sources_unchanged_during_run':True,'original_write_scope':{'ranges':[[hex(a),hex(b)] for a,b in allowed],'checked_accesses':sum(writecounts.values()),'address_width_counts':[{'address':a,'width':n,'count':v} for (a,n),v in sorted(footprints.items())]},'quick_development_run':args.quick,'comparison':'Full128KiB WorkRAM except bounded synthetic stack; exact ordered body/shadow candidates, claims, sound calls and possession-clear events; liveD7/A3/D5 and actual974/RTS endpoints. Renderer/camera-cache and sound producer are explicit boundaries.'}
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'cases':sum(counts.values()),'groups':dict(counts),'chains':len(chains),'native':[(x['entry'],x['intervals'],x['finish_pc']) for x in native_chains],'natural':[(x['entry'],x['intervals']) for x in independent],'out':str(args.out)},indent=2))
if __name__=='__main__':main()
