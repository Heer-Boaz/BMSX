#!/usr/bin/env python3
"""Regression: compare16b66/16c16 with unchanged original instructions.

Renderer/shadow/sound bodies are named event boundaries. Original movement,
release, counters, height arithmetic, yields and reset branch execute in full.
Natural MAME intervals, where supplied, compare actor/ball and sound state.
The additional16ab2 forward reaction has its own validate_contact_action.py.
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
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x4128c8;BALL=0x413b48;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class State(C.Structure):
    _fields_=[('entry',C.c_uint32),('continuation',C.c_uint32)]+[(k,C.c_uint16) for k in ('phase','index','remaining','height')]
class Events(C.Structure):
    _fields_=[('player',PlayerEvents),('continuation',C.c_uint32),('render_helper',C.c_uint32),('render_height',C.c_uint16),('shadow_offset',C.c_uint16)]+[(k,C.c_uint8) for k in ('yielded','finished','shadow_requested','release_called')]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/player-reaction/validation.json')
    ap.add_argument('--capture',type=Path,default=ROOT/'captures/player-reaction-002')
    args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    base=(ROOT/'captures/ai-lob-action-001/before0000-workram.bin').read_bytes()
    native_fixture=ROOT/'captures/player-reaction-native-m8-boundary/workram.bin'
    rng=random.Random(0x9516b66);counts=Counter();write_counts=Counter();event_counts=Counter();branches=Counter();chains=[];write_footprints=Counter()
    writes=[];events=[];bad=[];stops=set()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    for pc in (0x1886,0x179c4,0x17a3a,0x17368,0x177fa):u.mem_write(pc,bytes.fromhex('4e75'))
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def hook(uc,pc,size,user):
        if pc in stops:uc.emu_stop();return
        if pc in (0x16b9c,0x16ba6,0x16bb2,0x16bfe,0x16c2a,0x16c48,0x16c5a,0x2b294):branches[hex(pc)]+=1
        actor=reg('A2')
        if pc==0x1886:events.append(('sound',gw(reg('A7')+4)))
        elif pc==0x2b288:events.append(('release',actor))
        elif pc==0x177fa:events.append(('shadow',reg('D5')&65535,gw(actor+6),gw(actor+8)))
        elif pc in (0x179c4,0x17a3a,0x17368):
            x,y=(reg('D2')&65535,reg('D3')&65535) if pc==0x17368 else (gw(actor+6),gw(actor+8))
            events.append(('render',pc,reg('A3'),reg('D5')&65535,x,y,gw(actor+10) if pc==0x179c4 else 0,gw(actor+0x5e)))
    def memory(uc,access,a,n,value,user):
        writes.append((a,n));actor=reg('A2')
        allowed=((STACK-256,STACK+8),(actor,actor+256),(BALL,BALL+256))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));uc.emu_stop()
    u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
    def setup(b,registers=None):
        u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'));u.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x9876abcd)
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        values=dict(A2=ACTOR,A5=0x410000,A6=STACK,A7=STACK);values.update(registers or {})
        for k,v in values.items():u.reg_write(getattr(K,'UC_M68K_REG_'+k),v&0xffffffff)
    def expected(out,actor=ACTOR):
        result=[]
        if out.release_called:result.append(('release',actor))
        result.extend(('sound',int(v)) for v in out.player.sound_commands[:out.player.sound_count])
        if out.player.rendering:result.append(('render',out.render_helper,out.player.render_table,out.player.pose_offset,out.player.render_x,out.player.render_y,out.render_height,out.player.render_facing))
        if out.shadow_requested:result.append(('shadow',out.shadow_offset,out.player.render_x,out.player.render_y))
        return result
    def run_interval(entry):
        writes.clear();events.clear();bad.clear();stops.clear();stops.update((0x974,0x14ba8,RETURN))
        u.emu_start(entry,RETURN,count=50000)
        assert reg('PC') in stops,('unexplained endpoint',hex(reg('PC')),bad)
    def compare(group,native,out,actor=ACTOR):
        assert not bad,(group,'unexpected writes',bad,hex(reg('PC')))
        actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(native)
        wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
        if actual!=wanted:
            diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
            raise AssertionError((group,counts[group],'RAM',diff[:30]))
        assert expected(out,actor)==events,(group,counts[group],'events',expected(out,actor),events)
        if out.yielded:assert reg('PC')==0x974 and gw(reg('A7')+4)==1
        else:assert out.finished and out.continuation==reg('PC')==0x14ba8
        counts[group]+=1;write_counts[group]+=len(writes);event_counts[group]+=len(events)
        for address,width in writes:
            if not STACK-256<=address<STACK+8:write_footprints[f'{address:x}:{width}']+=1
    def resume():
        assert reg('PC')==0x974
        sp=reg('A7');pc=gl(sp);u.reg_write(K.UC_M68K_REG_A7,sp+4);return pc
    def initial():
        b=bytearray(base);b[ACTOR-RAM:ACTOR-RAM+256]=bytes(256)
        b[ACTOR-RAM]=0xc2;b[ACTOR+1-RAM]=0x40;w16(b,ACTOR+0x3c,4)
        w16(b,ACTOR+6,2000);w16(b,ACTOR+8,4096);w16(b,ACTOR+10,0)
        w16(b,ACTOR+0x5c,0);w16(b,ACTOR+0x5e,0);b[ACTOR+0x46-RAM]=7
        w32(b,ACTOR+0x82,0x4130c8);w32(b,0x411b8a,ACTOR)
        b[BALL-RAM]=0xc8;w16(b,BALL+0x3c,99);b[BALL+0x82-RAM]=0xff
        w16(b,0x410090,0);w16(b,0x410126,0);w16(b,0x40fc48,0);w16(b,0x40fc4a,0)
        w16(b,0x408144,0);w16(b,0x40813c,240)
        for a,v in ((0x40fc4c,0),(0x40fc4e,0),(0x40fc20,512),(0x40fc24,0),(0x40fc28,0),(0x40fc2c,32)):w16(b,a,v)
        for row in range(224):w32(b,0x40f820+row*4,65536)
        return b
    names=('recovered_player_reaction','recovered_player','recovered_geometry','recovered_ball_control','recovered_movement','recovered_contact','recovered_sound_commands')
    sources=[ROOT/f'logic/{name}.c' for name in names]
    source_hashes=source_snapshot(ROOT,sources,Path(__file__),additional=[ROOT/'scripts/validate_player.py',ROOT/'scripts/validate_contact.py',ROOT/'scripts/validate_sound_commands.py',ROOT/'scripts/capture_player_reaction.py'])
    with tempfile.TemporaryDirectory(prefix='powergoal-player-reaction-') as td:
        so=Path(td)/'reaction.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_player_reaction_begin.argtypes=[C.POINTER(State),C.c_uint32]
        lib.powergoal_player_reaction_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,tab];lib.powergoal_player_reaction_tick.restype=Events
        lib.powergoal_receive_player_tick.argtypes=[ptr,C.c_uint32,C.POINTER(ReceiveState),ptr,tab];lib.powergoal_receive_player_tick.restype=ReceiveEvents
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int

        # The existing callback dispatcher selects bit2 ahead of pending bits0/1.
        # Verify the exact entry handoff and original stacked16948 return before
        # the new reaction takes over; the reaction eventually discards it by
        # tail-jumping14ba8, not by returning through16948.
        dispatch_receipts=[]
        for flags in (4,5,6,7):
            b=initial();w16(b,ACTOR,0x0540);w16(b,ACTOR+0x3c,flags)
            n=buf(b);receive=ReceiveState()
            e=lib.powergoal_receive_player_tick(n,ACTOR,C.byref(receive),program,q14)
            assert e.external_entry==0x16b66 and receive.phase==3 and not e.rendering
            setup(b);writes.clear();events.clear();bad.clear();stops.clear();stops.add(0x16b66)
            u.emu_start(0x168d6,RETURN,count=1000)
            assert reg('PC')==0x16b66 and not bad and not events
            actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(n)
            wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
            assert actual==wanted and reg('D1')&65535==2 and gl(reg('A7'))==0x16948
            counts['callback_dispatch_handoff']+=1;write_counts['callback_dispatch_handoff']+=len(writes)
            dispatch_receipts.append({'pending_flags':hex(flags),'entry':'0x16b66','selected_bit':2,'stacked_return':'0x16948','flags_word':hex(r16(n,ACTOR)),'complete_nonstack_RAM_equal':True})

        # All low facing bytes, high bytes, ownership and signed release guards.
        for facing in range(256):
            for variant in range(4):
                b=initial();w16(b,ACTOR+0x5e,(variant*0x3100)|facing)
                b[BALL-RAM]=(0x80,0x7f,0xff,0)[variant];w32(b,0x411b8a,ACTOR if variant<2 else 0x4124c8)
                n=buf(b);s=State();lib.powergoal_player_reaction_begin(C.byref(s),0x16b66)
                out=lib.powergoal_player_reaction_tick(n,ACTOR,C.byref(s),program,q14)
                setup(b);run_interval(0x16b66);compare('entry_direction_and_release',n,out)
                assert s.height==1 and s.remaining==2 and (reg('D4')&65535)==1

        # Live D4/actor+9a arithmetic, distinct actor height, reaction pose gate.
        heights=(0,1,2,127,255,32767,32768,65534,65535)
        impulses=(0,1,4,32,32767,32768,65532,65535)
        for height in heights:
            for impulse in impulses:
                for pose in (0,1):
                    for direction in (0,31,128,255):
                        b=initial();w16(b,ACTOR+0x58,pose);w16(b,ACTOR+0x9a,impulse)
                        w16(b,ACTOR+10,0x1234);w16(b,ACTOR+0x88,2);w16(b,ACTOR+0x5c,direction)
                        s=State(0x16b66,0,1,pose,2,height);n=buf(b)
                        out=lib.powergoal_player_reaction_tick(n,ACTOR,C.byref(s),program,q14)
                        setup(b,dict(D4=height,D6=1,A1=0x16c78+pose*2,A3=0x16b5e,A4=0x16c6a+(pose+1)*2))
                        run_interval(0x16b9c);compare('live_height_word_arithmetic',n,out)
                        assert s.height==(reg('D4')&65535)

        # Complete original coroutines, not isolated frames: retain registers,
        # original stack, A1/A4 pointers and DBRA counters across every yield.
        for case in range(96):
            b=initial();entry=0x16c16 if case%8==0 else 0x16b66
            w16(b,ACTOR+0x5e,rng.randrange(65536));w16(b,ACTOR+0x3c,rng.randrange(65536))
            w16(b,ACTOR+0x9a,rng.randrange(65536));w16(b,ACTOR+10,rng.randrange(65536))
            b[ACTOR-RAM]=rng.randrange(256);b[ACTOR+1-RAM]=rng.randrange(256)
            b[ACTOR+0x46-RAM]=(0,1,7,60,127,255)[case%6]
            w16(b,0x410090,3 if case%7==0 else rng.choice((0,1,2,4,65535)))
            w16(b,ACTOR+6,rng.choice((0,2000,0x1bff,0x1c00,0x1d00,0xe300,0xe400)))
            w16(b,ACTOR+8,rng.choice((0x100,0x220,0x230,0x1000,0x1dd0,0x1e00)))
            n=buf(b);s=State();lib.powergoal_player_reaction_begin(C.byref(s),entry);setup(b)
            pc=entry;timeline=[]
            for interval in range(400):
                # Interleaved caller state changes are real inputs at a yield.
                # They verify live D4 against actor+0a and pre-move get-upXY.
                if interval in (4,35,80) and case%3==0:
                    for address,value in ((ACTOR+10,rng.randrange(65536)),(ACTOR+0x3c,rng.randrange(65536)),(ACTOR+0x82,0xcafe)):
                        w16(n,address,value);u.mem_write(address,(value&65535).to_bytes(2,'big'))
                    if s.phase==3:
                        for address,value in ((ACTOR+0x88,0xfff0),(ACTOR+0x5c,128)):
                            w16(n,address,value);u.mem_write(address,value.to_bytes(2,'big'))
                out=lib.powergoal_player_reaction_tick(n,ACTOR,C.byref(s),program,q14)
                run_interval(pc);compare('complete_reaction_intervals',n,out)
                timeline.append({'phase':s.phase,'helper':hex(out.render_helper),'pose':out.player.pose_offset,'height':out.render_height,'sound':list(out.player.sound_commands[:out.player.sound_count])})
                if out.finished:break
                pc=resume()
            else:raise AssertionError(('unterminated reaction',case))
            pause=121 if r16(b,0x410090)==3 else b[ACTOR+0x46-RAM]+1
            assert len(timeline)==(33 if entry==0x16b66 else 0)+pause+35+1
            assert r16(n,ACTOR+0x3c)==0 and not (n[ACTOR-RAM]&0xc0)
            chains.append({'case':case,'entry':hex(entry),'intervals':len(timeline),'lying_updates':pause,'body_updates':sum(t['helper']=='0x179c4' for t in timeline),'getup_updates':sum(t['helper']=='0x17368' for t in timeline),'sound_commands':[v for t in timeline for v in t['sound']],'final_continuation':hex(out.continuation)})

        fixture_report=None
        assert native_fixture.exists(),'Required pinned M8 native input is missing'
        if native_fixture.exists():
            fixture_provenance=json.loads((native_fixture.parent/'provenance.json').read_text())
            for name,digest in fixture_provenance['files'].items():assert sha(native_fixture.parent/name)==digest
            b=native_fixture.read_bytes();assert len(b)==SIZE;n=buf(b);s=State();lib.powergoal_player_reaction_begin(C.byref(s),0x16b66);setup(b);pc=0x16b66
            timeline=[]
            for interval in range(400):
                out=lib.powergoal_player_reaction_tick(n,ACTOR,C.byref(s),program,q14)
                run_interval(pc);compare('M8_native_boundary_instruction_replay',n,out)
                timeline.append({'interval':interval+1,'phase':s.phase,'helper':hex(out.render_helper),'pose':out.player.pose_offset,'height':out.render_height,'sound':list(out.player.sound_commands[:out.player.sound_count])})
                if out.finished:break
                pc=resume()
            else:raise AssertionError('M8 native boundary did not finish')
            fixture_report={'input':str(native_fixture.relative_to(ROOT)),'sha256':sha(native_fixture),'provenance':'M8 native host boundary, not a MAME capture; unchanged original instructions replay this explicit native input.','timeline':timeline}

        mame=None
        if args.capture:
            directory=args.capture.resolve();capture=json.loads((directory/'run.json').read_text());assert capture['complete']
            for name,digest in capture['sha256'].items():assert sha(directory/name)==digest,('capture artifact changed',name)
            s=State();lib.powergoal_player_reaction_begin(C.byref(s),0x16b66)
            log=(directory/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:]
            assert sha(directory/'debug.log')==capture['sha256']['debug.log']
            poses=Counter();sounds=[];heights=[];consumer_changes=[];natural_timeline=[]
            for index,row in enumerate(capture['intervals']):
                def captured(name):
                    p=directory/name;value=p.read_bytes();assert hashlib.sha256(value).hexdigest()==capture['sha256'][name];return value
                before=captured(f'before{index:04d}-workram.bin');after=captured(f'after{index:04d}-workram.bin')
                shared=captured(f'before{index:04d}-shared.bin');after_shared=captured(f'after{index:04d}-shared.bin')
                actor=row['before_registers']['A2'];n=buf(before)
                out=lib.powergoal_player_reaction_tick(n,actor,C.byref(s),program,q14)
                wanted=bytearray(n);sound=SoundContext();load_sound(sound,wanted,shared)
                for command in out.player.sound_commands[:out.player.sound_count]:assert lib.powergoal_sound_start(C.byref(sound),program,len(rom),command)>=0
                save_sound(sound,wanted);produced=bytearray(sound.shared)
                if shared[0x482:0x484]!=after_shared[0x482:0x484]:consumer_changes.append({'interval':index+1,'before':int.from_bytes(shared[0x482:0x484],'big'),'after':int.from_bytes(after_shared[0x482:0x484],'big')})
                assert produced[0x482:0x484]==shared[0x482:0x484]
                produced[0x482:0x484]=after_shared[0x482:0x484]
                assert produced==after_shared,('MAME shared sound RAM',index+1)
                spans=[(actor,actor+0x4c),(actor+0x58,actor+256),(BALL,BALL+256),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
                for lo,hi in spans:
                    if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
                        diff=[(hex(i+RAM),before[i],wanted[i],after[i]) for i in range(lo-RAM,hi-RAM) if wanted[i]!=after[i]]
                        raise AssertionError(('MAME reaction RAM',index+1,diff[:25]))
                observed=[]
                for line in segments[index].splitlines():
                    if not line.startswith(('BODY ','SHADOW ','SOUND ','RELEASE ')):continue
                    values=[int(v,16) for v in re.findall(r'=(\w+)',line)]
                    if line.startswith('BODY '):observed.append(('render',*values))
                    elif line.startswith('SHADOW '):observed.append(('shadow',*values))
                    elif line.startswith('SOUND '):observed.append(('sound',*values))
                    elif line.startswith('RELEASE '):observed.append(('release',*values))
                assert observed==expected(out,actor),('MAME events',index+1,observed,expected(out,actor))
                sounds.extend(out.player.sound_commands[:out.player.sound_count]);heights.append(out.render_height)
                natural_timeline.append({'interval':index+1,'phase':s.phase,'render_helper':hex(out.render_helper),'render_table':hex(out.player.render_table),'pose_offset':out.player.pose_offset,'render_height':out.render_height,'render_x':out.player.render_x,'render_y':out.player.render_y,'render_facing':out.player.render_facing,'shadow_requested':bool(out.shadow_requested),'sound_commands':list(out.player.sound_commands[:out.player.sound_count])})
                if out.yielded:
                    assert row['after_registers']['PC']==0x974
                    poses[f'{out.render_helper:x}:{out.player.render_table:x}:{out.player.pose_offset:x}']+=1
                    if out.render_helper==0x179c4:assert row['after_registers']['D4']&65535==s.height
                else:assert out.finished and out.continuation==row['after_registers']['PC']==0x14ba8 and index==len(capture['intervals'])-1
            mame={'passed':True,'capture':str(directory.relative_to(ROOT)),'actor':hex(actor),'entry':'0x16b66','caller_return_pc':capture['caller_return_pc'],'finish_pc':'0x14ba8','intervals':len(capture['intervals']),'yield_intervals':sum(poses.values()),'poses':dict(poses),'heights':heights,'timeline':natural_timeline,'normal_fall_timeline':[t for t in natural_timeline if t['render_helper']=='0x179c4'],'sound_commands':[hex(v) for v in sounds],'compared_workram_spans':[[hex(lo),hex(hi)] for lo,hi in spans],'compared_workram_bytes':sum(hi-lo for lo,hi in spans),'shared_sound_bytes_per_interval':2046,'external_audio_consumer_pointer':{'maincpu_address':'0xc00482','bytes':2,'owner':'independent original audio CPU','changes':consumer_changes},'body_shadow_sound_arguments_equal':True,'capture_run_sha256':sha(directory/'run.json'),'excluded':'Actor projection cache+4c..57, scheduler stack/task writes, sprite/render pools; full F3 pixels and mixed audio are not claimed.'}
    verify_source_snapshot(ROOT,source_hashes)
    inputs=[ROOT/'captures/ai-lob-action-001/before0000-workram.bin',native_fixture,
            native_fixture.parent/'provenance.json',native_fixture.parent/'source-metadata.json']
    if args.capture:inputs.extend((directory/'run.json',directory/'debug.log',directory/'capture-source.py'))
    input_hashes={str(p.relative_to(ROOT)):sha(p) for p in inputs}
    report={'passed':True,'program_sha256':SHA,'random_seed':'0x9516b66','total_cases_passed':sum(counts.values()),'original_instruction_cases':dict(counts),'memory_write_events':dict(write_counts),'nonstack_write_address_width_counts':dict(write_footprints),'write_scope':'Every original write is checked against actor/ball/bounded-stack ranges; final payloads of all nonstack writes match native RAM. This does not claim matching machine-store order for compiled C.','event_argument_comparisons':dict(event_counts),'unexpected_write_events':0,'branches':dict(branches),'callback_dispatch_handoffs':dispatch_receipts,'complete_scenarios':chains,'native_host_boundary_replay':fixture_report,'independent_mame':mame,'comparison':'All128KiB WorkRAM except256bounded original stack scratch bytes and8synthetic return/argument bytes. Exact release/sound/body/shadow call arguments, original974 waitword1, liveD4 and reset14ba8 endpoints. Complete coroutines retain original registers/stack across yields.','boundaries':{'0x179c4':'XYZ body after movement; renderer body is an output boundary.','0x177fa':'Ground shadow offset0 after body; renderer body is an output boundary.','0x17a3a':'Ground body with4716 for lying wait.','0x17368':'Ground recovery body consumes pre-moveD2/D3.','0x1886':'Sound command output; natural proof additionally runs existing sound producer.','0x974':'Actual yield waitword1, original live registers retained.','0x14ba8':'Actual tail-JMP before outer reset; caller must reset/dispatch in sameupdate.'},'limitations':['This regression covers16b66 and shared16c16. The additional16ab2 forward reaction is proved separately by scripts/validate_contact_action.py and build/pwrgoal/contact-action/validation.json.','The original callback scheduler/stack replacement is documented, not replaced by this coroutine module.','Directed interleaved fixtures prove original width and control-flow behavior, not reachability of arbitrary RAM states.'],'sources_sha256':source_hashes,'sources_unchanged_during_run':True}
    report['input_artifacts_sha256']=input_hashes
    report['capture_inventory_verified']=bool(args.capture)
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'cases':sum(counts.values()),'groups':dict(counts),'mame_intervals':mame['intervals'] if mame else None,'report':str(args.out)},indent=2))
if __name__=='__main__':main()
