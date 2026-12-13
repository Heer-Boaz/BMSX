#!/usr/bin/env python3
"""Differential original-instruction proof for reached state4 corner restart.

Each original coroutine retains its actual CPU registers and stack across974.
Only named scheduler/audio/camera/queue bodies are external event boundaries;
all rule, movement, ownership, aim timing and release instructions run unchanged.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib,json,random,re,struct,subprocess,tempfile
from pathlib import Path
from validate_match import Event,Result as MatchResult,evs
from validate_player import Events as PlayerEvents
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot
ROOT=Path(__file__).resolve().parents[1];RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000;ACTOR=0x4132c8
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class MatchState(C.Structure):
 _fields_=[(n,C.c_uint32) for n in ('entry','actor','pool','position')]+[(n,C.c_uint16) for n in ('x','y','announcement','reserved')]+[('finished',C.c_uint8),('padding',C.c_uint8*3)]
class CornerState(C.Structure):
 _fields_=[(n,C.c_uint32) for n in ('entry','actor','target','sequence')]+[(n,C.c_uint16) for n in ('remaining','buttons','announcement','reserved')]+[('finished',C.c_uint8),('padding',C.c_uint8*3)]
class WorkerState(C.Structure):
 _fields_=[('entry',C.c_uint32),('controller',C.c_uint16),('reserved',C.c_uint16),('finished',C.c_uint8),('padding',C.c_uint8*3)]
class Result(C.Structure):
 _fields_=[('match',MatchResult),('player',PlayerEvents),('render_helper',C.c_uint32)]+[(n,C.c_uint16) for n in ('graphic_id','render_word','render_height','reserved')]+[(n,C.c_uint8) for n in ('direct_graphic','claimed','released','padding')]
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/restart/validation.json');ap.add_argument('--quick',action='store_true');args=ap.parse_args()
 import unicorn as U
 from unicorn import m68k_const as K
 rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
 program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
 fixture=ROOT/'captures/restart-native-m10-boundary';provenance=json.loads((fixture/'provenance.json').read_text());assert provenance['kind']=='native_M10_host_fixture_not_original_MAME_evidence'
 for name,digest in provenance['sha256'].items():assert sha(fixture/name)==digest
 base=(fixture/'out-workram.bin').read_bytes();rng=random.Random(0x9511d160);counts=Counter();writecounts=Counter();eventcounts=Counter();branches=Counter();footprints=Counter();scenarios=[];corner_sequences=[];aim_cases=[]
 sources=sorted((ROOT/'logic').glob('*.c'));source_hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'scripts/capture_restart.py',ROOT/'scripts/capture_restart_order.py',ROOT/'scripts/validate_sound_commands.py'])
 u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
 events=[];draws=[];writes=[];stops={0x974,0xb18,0x14ba8,0xd1b6,0xd218,0xd35e};accepted=(1<<64)-1;callback_actors={};drawhelper=0;worker_mode=False;selected=ACTOR
 boundaries={0x1886:1,0x1a4e:2,0xa80:3,0xa8a:5,0xb8a:6,0xb7e:7}
 for pc in boundaries:u.mem_write(pc,b'\x4e\x75')
 u.mem_write(0x179d0,b'\x4e\x75');u.mem_write(0x31a0,b'\x4e\x75');u.mem_write(0x1f8a,b'\x4e\x75');u.mem_write(0x3a1fa,b'\x4e\x75')
 u.mem_write(0x4580,bytes.fromhex('7000740076004e75'));u.mem_write(0x4730,bytes.fromhex('78004e75'));u.mem_write(0x4716,b'\x4e\x75')
 def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
 def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
 def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
 def hook(uc,pc,size,user):
  nonlocal drawhelper
  if pc in stops:uc.emu_stop();return
  if pc in (0x10d7c,0x10d24):drawhelper=pc
  elif pc==0xeb28:drawhelper=0x10dd6
  if pc in boundaries:
   kind=boundaries[pc];sp=reg('A7');a=b=c=0
   if pc==0xb7e:ident=0;a=gl(sp+4)
   else:ident=gw(sp+4)
   if pc==0xb8a:a=callback_actors.get(ident,0);b=int(bool(accepted&(1<<ident)));uc.reg_write(K.UC_M68K_REG_SR,(reg('SR')&~1)|(1-b))
   elif pc==0xa8a:a=gl(sp+6)
   events.append((kind,ident,pc,a,b,c))
  elif pc==0x179d0:
   a=reg('A2');draws.append(('table',0x179d0,reg('A3'),reg('D5')&65535,gw(a+6),gw(a+8),gw(a+0x5e)))
  elif pc==0x31a0:
   if worker_mode:
    # Original world indicator coordinates are retained before4580 replacesD2/D3.
    events.append((12,reg('D0')&65535,0x1098e,0,world[0],0))
   else:
    a=reg('A2');draws.append(('direct',drawhelper,reg('D0')&65535,(reg('D0')>>16)&65535,gw(a+6),gw(a+8),gw(a+0x5e)))
  elif pc==0x4580 and worker_mode:world[0]=((reg('D2')&65535)<<16)|(reg('D3')&65535)
  elif pc==0x3a1f6:events.append((9,0,pc,0,0,0))
  elif pc==0x1f8a:events.append((9,0,pc,reg('A0'),reg('D1'),0))
  if pc in (0xd160,0xd1b6,0xd218,0xd2a8,0xd35e,0xe810,0xe958,0xea14,0xea54,0xeab4,0xeb5e):branches[hex(pc)]+=1
 world=[0]
 allowed_writes=[(STACK-256,STACK+16),(0x40e860,0x40e862),(0x40fc94,0x40fc95),(0x410090,0x410092),(0x41009c,0x41011c),(0x41012a,0x41012e),(0x410134,0x41013f),(0x41015d,0x41015f),(0x410162,0x410164),(0x41033b,0x41033c),(0x4106d6,0x4106ec),(0x410778,0x4107a1),(0x411b84,0x411b92),(0x411fe9,0x411fee),(0x4123c8,0x4139c8),(0x4139d6,0x4139d8),(0x413a56,0x413a58),(0x413ac8,0x413ac9),(0x413b48,0x413c48)]
 def memory(uc,access,a,n,v,user):
  writes.append((a,n));assert any(lo<=a and a+n<=hi for lo,hi in allowed_writes),('unexpected original write',hex(reg('PC')),hex(a),n)
 u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
 def setup(b,entry,actor=ACTOR,regs=None):
  nonlocal selected,drawhelper
  u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'));selected=actor;drawhelper=0
  for n in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(n)),0x1234abcd)
  for n in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(n)),0)
  u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A2,actor);u.reg_write(K.UC_M68K_REG_A5,0x410000);u.reg_write(K.UC_M68K_REG_A7,STACK);u.reg_write(K.UC_M68K_REG_PC,entry)
  for key,val in (regs or {}).items():u.reg_write(getattr(K,'UC_M68K_REG_'+key),val)
  callback_actors.clear()
  for side in range(2):
   for i in range(11):
    a=0x4123c8+side*0xb00+i*256;callback_actors[r16(b,a+0x22)]=a
  callback_actors[0x24]=0x413ac8
 def run():
  events.clear();draws.clear();writes.clear()
  try:u.emu_start(reg('PC'),RETURN,count=1000000)
  except Exception as error:raise AssertionError(('original exception',hex(reg('PC')),hex(reg('A7')),{k:hex(reg(k)) for k in ['D0','D1','D2','A0','A1','A2','A3','A4']},str(error)))
  pc=reg('PC');assert pc in stops,('endpoint',hex(pc),hex(reg('A7')))
  if pc==0xb18:events.append((11,0,0xb18,0,0,0))
  return pc
 def resume():
  sp=reg('A7');u.reg_write(K.UC_M68K_REG_PC,gl(sp));u.reg_write(K.UC_M68K_REG_A7,sp+4)
 def compare(group,before,native,out,pc,actor=ACTOR):
  actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(bytes(native))
  exclude=[(STACK-256,STACK+16),(actor+0x4c,actor+0x58)]
  for lo,hi in exclude:wanted[lo-RAM:hi-RAM]=actual[lo-RAM:hi-RAM]
  if wanted!=actual:
   diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]];raise AssertionError((group,counts[group],'RAM',diff[:22],hex(pc)))
  assert evs(out.match)==events,(group,counts[group],'events',evs(out.match),events)
  expected=[]
  if out.player.rendering:
   e=out.player
   if out.direct_graphic:expected=[('direct',out.render_helper,out.graphic_id,out.render_word,e.render_x,e.render_y,e.render_facing)]
   else:expected=[('table',out.render_helper,e.render_table,e.pose_offset,e.render_x,e.render_y,e.render_facing)]
  assert expected==draws,(group,counts[group],'draws',expected,draws)
  assert (pc==0x974)==bool(out.match.wait_ticks),(group,'yield',hex(pc),out.match.wait_ticks)
  if pc==0x974:assert gw(reg('A7')+4)==out.match.wait_ticks,(group,'wait')
  elif pc!=0xb18:assert out.match.external_entry==pc,(group,'external',hex(pc),hex(out.match.external_entry))
  counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(events)+len(draws)
  for a,n in writes:
   if not any(lo<=a and a+n<=hi for lo,hi in exclude):footprints[(hex(a),n)]+=1
 def live_corner(st,pc):
  if st.entry==0x10afe:assert st.target==reg('D7'),('live approachD7',hex(st.target),hex(reg('D7')))
  if st.entry==0xea18:assert st.buttons==(reg('D7')&65535),('live buttonD7',st.buttons,reg('D7'))
  if st.entry==0xea7e or pc==0x14ba8:
   assert st.sequence==reg('A3') and st.remaining==(reg('D7')&65535),('live sequenceA3/D7',hex(st.sequence),hex(reg('A3')),st.remaining,reg('D7')&65535)
 def initial(actor=ACTOR):
  b=bytearray(base);w16(b,0x410162,0);w16(b,0x40fc48,2);w16(b,actor,0x101);w16(b,actor+0x6e,0xffff);w16(b,actor+10,0);w16(b,actor+0x3c,0);w16(b,0x4106e6,0x1bc0);w16(b,0x4106e8,0x2c0);w16(b,0x41077a,2);w16(b,0x4106d6,1);b[0x11fea]=0;return b
 with tempfile.TemporaryDirectory() as td:
  so=Path(td)/'restart.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),*map(str,sources),'-o',str(so)],check=True)
  lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
  lib.powergoal_restart_match_begin.argtypes=[C.POINTER(MatchState)];lib.powergoal_restart_match_tick.argtypes=[ptr,C.POINTER(MatchState),ptr,C.c_uint64];lib.powergoal_restart_match_tick.restype=Result
  lib.powergoal_corner_begin.argtypes=[C.POINTER(CornerState),C.c_uint32];lib.powergoal_corner_tick.argtypes=[ptr,C.POINTER(CornerState),ptr,tab,tab];lib.powergoal_corner_tick.restype=Result
  lib.powergoal_restart_worker_begin.argtypes=[C.POINTER(WorkerState),C.c_uint32];lib.powergoal_restart_worker_tick.argtypes=[ptr,C.POINTER(WorkerState),tab];lib.powergoal_restart_worker_tick.restype=Result
  for name in ('powergoal_sound_start','powergoal_sound_stop'):
   getattr(lib,name).argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];getattr(lib,name).restype=C.c_int
  for flags in (0,0x20,0x40,0x60):
   for side in (0,0x40):
    for x in (0x1c01,0xe3ff):
     for y in (0x1000,0x1001,0x8000,0xffff):
      b=initial();b[0x13b48]=side;b[0x13b49]=flags;w16(b,0x413b4e,x);w16(b,0x413b50,y)
      n=buf(b);st=MatchState();lib.powergoal_restart_match_begin(C.byref(st));setup(b,0x557c);out=lib.powergoal_restart_match_tick(n,C.byref(st),program,accepted);pc=run();compare('match_rule_dispatch_and_corner_selection',b,n,out,pc)
  # Explicit rare-effect boundary: preserve preceding writes and never invent
  # the overlay-worker completion outside this reconstructed normal route.
  for case in range(16):
   b=initial();b[0x13b48]=0;b[0x13b49]=32;w16(b,0x413b4e,0x1c01);w16(b,0x413b50,0x1000);b[0x1011d]=255 if case&1 else 0;w16(b,0x4106dc,[38,39,40,65535][(case>>1)%4]);w16(b,0x40e860,0 if case<8 else 1)
   n=buf(b);st=MatchState();lib.powergoal_restart_match_begin(C.byref(st));setup(b,0x557c);out=lib.powergoal_restart_match_tick(n,C.byref(st),program,accepted);pc=run();compare('rare_effect_counter_RNG_external_boundary',b,n,out,pc)
  # 503a writes distances for ten players; 5070 selects only the first nine.
  # Include ties, disabled/negative actors, an ineligible closest tenth actor,
  # and signed coordinate wrapping instead of relying on one roster fixture.
  for case in range(8 if args.quick else 128):
   b=initial();pool=0x4123c8 if case&1 else 0x412ec8;x=rng.randrange(65536);y=rng.randrange(65536)
   for j in range(10):
    a=pool+j*256;w16(b,a,[0,1,0x8000,0xffff][(case+j)%4] if case%4 else 0);w16(b,a+6,rng.randrange(65536));w16(b,a+8,rng.randrange(65536))
   if case%4==1:
    for j in range(10):w16(b,pool+j*256,1);w16(b,pool+j*256+6,x+256);w16(b,pool+j*256+8,y)
    w16(b,pool+9*256+6,x)
   n=buf(b);st=MatchState(entry=0xd300,pool=pool,x=x,y=y);setup(b,0xd300,regs={'A1':pool,'D2':x,'D3':y});out=lib.powergoal_restart_match_tick(n,C.byref(st),program,accepted);pc=run();compare('nearest_first_nine_distance_flags_and_ties',b,n,out,pc)
   if case%4==1:assert st.actor==pool
  # Complete rule task: true1/30 waits, nearest eligible actor, callback
  # success/failure, announcement gate and actor busy/height gate.
  for scenario in range(4 if args.quick else 96):
   b=initial();side=scenario&1;b[0x13b48]=0x40 if side else 0;b[0x13b49]=0x20
   w16(b,0x413b4e,0xe3ff if side else 0x1c01);w16(b,0x413b50,[0x1000,0x1001,0x8000,0xffff][scenario%4]);w16(b,0x410162,7 if scenario%3 else 0)
   accepted=((1<<64)-1) if scenario%2 else 0
   n=buf(b);st=MatchState();lib.powergoal_restart_match_begin(C.byref(st));setup(b,0x557c)
   for step in range(16):
    before=bytearray(n)
    if step==2:w16(before,0x410162,0)
    if st.entry in (0xd31e,0xd400) and scenario%4:
     before[st.actor-RAM]=(before[st.actor-RAM]|128) if step<5 else (before[st.actor-RAM]&127)
     w16(before,st.actor+10,1 if step<6 else 0)
    C.memmove(n,bytes(before),SIZE);original_stack=bytes(u.mem_read(STACK-256,272));u.mem_write(RAM,bytes(before));u.mem_write(STACK-256,original_stack)
    out=lib.powergoal_restart_match_tick(n,C.byref(st),program,accepted);pc=run();compare('complete_corner_match_task',before,n,out,pc)
    if pc==0xb18:break
    assert pc==0x974;resume()
   else:raise AssertionError(('match did not finish',scenario,hex(st.entry)))
  accepted=(1<<64)-1
  # Exact native M10 boundary, including every retained actor statistic.
  b=bytearray(base);n=buf(b);st=MatchState();lib.powergoal_restart_match_begin(C.byref(st));setup(b,0x557c)
  for step in range(16):
   out=lib.powergoal_restart_match_tick(n,C.byref(st),program,accepted);pc=run();compare('native_M10_out_boundary_rule_replay',b,n,out,pc)
   if pc==0xb18:break
   assert pc==0x974;resume()
  else:raise AssertionError('native rule did not finish')
  # The independent camera gate cannot suppress phase/speed writes. Those
  # exact helper branches also have the dedicated AI-animation proof.
  for case in range(12 if args.quick else 1536):
   b=initial();w16(b,ACTOR+6,rng.randrange(65536));w16(b,ACTOR+8,rng.randrange(65536));w16(b,ACTOR+0x88,[0,1,15,16,31,32,63,255,256,32767,32768,65535][case%12]);w16(b,ACTOR+0x58,rng.randrange(65536));w16(b,ACTOR+0x5e,rng.randrange(65536));w16(b,0x40fc48,case%3)
   w16(b,0x41077c,32);w16(b,0x41077e,16);x,y=rng.randrange(65536),rng.randrange(65536);target=(y<<16)|x
   n=buf(b);st=CornerState(entry=0x10afe,actor=ACTOR,target=target);setup(b,0x10afe,regs={'D7':target});u.mem_write(STACK,struct.pack('>III',0x10ad0,0xe88c,RETURN))
   out=lib.powergoal_corner_tick(n,C.byref(st),program,q14,q15);pc=run();compare('approach_word_arithmetic_and_exact_target',b,n,out,pc)
  for case in range(16 if args.quick else 2048):
   b=initial();human=case%3!=0;w16(b,ACTOR+0x6e,0 if human else 65535);w16(b,ACTOR+12,rng.randrange(65536));w16(b,0x41077a,rng.randrange(65536));w16(b,0x410778,[0,1,0xffff,0x8000,0x7fff,60,180][case%7]);w16(b,ACTOR+0xb0,[0,0xdf,0xe0,0x160,0x180,0x181,0x8000,0xffff][case%8]);b[ACTOR-RAM+0xaa]=(case&1)*8;b[ACTOR-RAM+0xab]=case%20;w32(b,ACTOR+0x28,rng.getrandbits(32));b[0x11fea]=1 if case%11==0 else 0
   n=buf(b);st=CornerState(entry=0xe908,actor=ACTOR);setup(b,0xe908,regs={'A4':0x15510});out=lib.powergoal_corner_tick(n,C.byref(st),program,q14,q15);pc=run();compare('human_AI_direction_buttons_idle_and_timeout',b,n,out,pc)
  # Real sequence positions with signed counters and button-charge edges.
  for case in range(16 if args.quick else 1536):
   b=initial();sequence=0xe3be if case&1 else 0xe3ec;poses=11 if case&1 else 10;index=case%poses;pointer=sequence+2+index*4;remaining=[0,1,2,6,0x7fff,0x8000,0xffff][case%7]
   w16(b,ACTOR+0x6e,0 if case%3 else 65535);w16(b,ACTOR+0x88,4);w16(b,0x41077a,rng.randrange(256));w16(b,ACTOR+0x5c,r16(b,0x41077a));w16(b,ACTOR+0x5e,r16(b,0x41077a));w32(b,0x410782,0xe3b8);w16(b,0x41078a,[0x200,0x800,0x801,0x1000,0x1800][case%5]);b[0x107a0]=case%4;b[0x1079e]=[0,1,127,128,255][case%5];b[0x1079f]=[0,1,5,6,29,30,31,127,255][case%9];b[ACTOR-RAM+0x2b]=(case%4)<<4;w16(b,0x40e860,rng.randrange(65536));w16(b,0x40fc48,case%3)
   # For human release the real controller contract clamps charge to0..30;
   # preserve only this valid table-index domain when a release marker follows.
   if int.from_bytes(rom[pointer+2:pointer+4],'big')&0x8000 and r16(b,ACTOR+0x6e)==0:b[0x1079f]%=31
   n=buf(b);st=CornerState(entry=0xea7e,actor=ACTOR,sequence=pointer,remaining=remaining);setup(b,0xea7e,regs={'A3':pointer,'D7':remaining,'A4':0x15510});out=lib.powergoal_corner_tick(n,C.byref(st),program,q14,q15);pc=run();compare('sequence_signed_countdown_release_and_reset',b,n,out,pc)
  for scenario in range(4 if args.quick else 48):
   b=initial();human=scenario%3==0;w16(b,ACTOR+0x6e,0 if human else 0xffff);w16(b,ACTOR+6,0x1800+(scenario%4)*0x100);w16(b,ACTOR+8,0x400+(scenario%5)*0x200);w16(b,0x40e860,scenario*1171);w16(b,0x408114,scenario);w16(b,ACTOR+0xb0,[0,0xe0,0x180,0x8000][scenario%4]);w16(b,0x40fc48,scenario%3)
   n=buf(b);st=CornerState();lib.powergoal_corner_begin(C.byref(st),ACTOR);setup(b,0xe810);released=[];draw_count=0;kick_rows=[];max_intervals=1200
   for step in range(max_intervals):
    before=bytearray(n)
    # Explicit externally supplied announcement/task/input state; does not
    # claim these directed fixtures are original scheduler recordings.
    if step>20:w16(before,0x410162,0)
    if step>60:before[0x1079d]=0
    if human:
     w32(before,ACTOR+0x28,0xffff0000)
     if step>75:before[ACTOR-RAM+0x29]=0xef
     if scenario%2 and step>78:before[ACTOR-RAM+0x2b]=0x10
    C.memmove(n,bytes(before),SIZE);original_stack=bytes(u.mem_read(STACK-256,272));u.mem_write(RAM,bytes(before));u.mem_write(STACK-256,original_stack)
    out=lib.powergoal_corner_tick(n,C.byref(st),program,q14,q15);pc=run();compare('complete_corner_actor_intervals',before,n,out,pc);live_corner(st,pc)
    if out.render_helper==0x10dd6:kick_rows.append({'interval':len(kick_rows)+1,'actor_interval':step+1,'helper':hex(out.render_helper),'table':hex(out.player.render_table),'pose_offset':out.player.pose_offset,'facing':out.player.render_facing,'graphic_id':out.graphic_id,'render_word':out.render_word,'lod':r16(before,0x40fc48),'x':out.player.render_x,'y':out.player.render_y,'released':bool(out.released)})
    if out.released:released.append(step+1)
    draw_count+=int(bool(out.player.rendering))
    if pc==0x14ba8:break
    assert pc==0x974,('unexpected action',hex(pc));resume()
   else:raise AssertionError(('corner did not finish',scenario,hex(st.entry),bytes(n)[0x10778:0x107a1].hex()))
   scenarios.append({'scenario':scenario,'human':human,'intervals':step+1,'draws':draw_count,'release_intervals':released,'finish_pc':hex(pc)})
   full=any(row['pose_offset']==24 for row in kick_rows);assert len(kick_rows)==(65 if full else 59);assert [row['interval'] for row in kick_rows if row['released']]==([30] if full else [24]);corner_sequences.append({'scenario':scenario,'sequence':hex(0xe3be if full else 0xe3ec),'draws':len(kick_rows),'release_draw':30 if full else 24,'rows':kick_rows})
  worker_mode=True
  for scenario in range(4 if args.quick else 96):
   b=initial();w32(b,0x411b8a,ACTOR);w16(b,ACTOR+0x6e,[0,1,3,0xffff][scenario%4]);w16(b,0x410778,60);w16(b,0x410796,5);w16(b,0x41079a,5);w16(b,0x410798,12);w16(b,0x410794,0);b[0x1079c]=255;b[0x1079d]=255;w16(b,0x41078e,0x1bc0);w16(b,0x410790,0x2c0);w16(b,0x41077a,scenario*7)
   n=buf(b);st=WorkerState();lib.powergoal_restart_worker_begin(C.byref(st),0x1091a);setup(b,0x1091a)
   for step in range(200):
    before=bytearray(n);w16(before,0x408114,step);C.memmove(n,bytes(before),SIZE);original_stack=bytes(u.mem_read(STACK-256,272));u.mem_write(RAM,bytes(before));u.mem_write(STACK-256,original_stack)
    out=lib.powergoal_restart_worker_tick(n,C.byref(st),q14);pc=run();compare('complete_aim_worker_intervals',before,n,out,pc);assert st.controller==(reg('A2')&65535),('live aimA2',st.controller,reg('A2'))
    if pc==0xb18:break
    resume()
   else:raise AssertionError('aim worker did not finish')
  for case in range(16 if args.quick else 2048):
   b=initial();w32(b,0x411b8a,ACTOR);controller=[0,1,2,3,0xffff,0x7fff,0x8000,0xff80][case%8];w16(b,ACTOR+0x6e,[0,1,2,3,0xffff][case%5]);w16(b,0x41077a,rng.randrange(65536));w16(b,0x410792,rng.randrange(65536));w16(b,0x410794,[0,1,4,124,128,132,0x7fff,0x8000,0xfffc,0xffff][case%10]);w16(b,0x410798,[0,1,11,12,13,0x7fff,0x8000,0xffff][case%8]);w16(b,0x41079a,[0,1,2,5,0x7fff,0x8000,0xffff][case%7]);w16(b,0x410796,case%16);b[0x1079c]=255 if case%3 else 0;b[0x1079d]=255 if case%5 else 0;b[0x11fea]=255 if case%7==0 else 0;w16(b,0x408114,case)
   n=buf(b);st=WorkerState(entry=0x10922,controller=controller);setup(b,0x10922,regs={'A2':controller if controller<32768 else controller|0xffff0000});out=lib.powergoal_restart_worker_tick(n,C.byref(st),q14);pc=run();compare('aim_worker_controller_words_and_signed_edges',b,n,out,pc)
   indicator=[e for e in out.match.events[:out.match.count] if e.kind==12];aim_cases.append({'case':case,'controller_word':hex(controller),'owner_controller_word':hex(r16(b,ACTOR+0x6e)),'radius':r16(b,0x410794),'remaining_points':r16(b,0x410798),'frame_word':r16(b,0x408114),'count':len(indicator),'graphic_ids':[e.id for e in indicator],'render_word':0,'world_xy':[hex(e.arg1) for e in indicator]})
  worker_mode=False
  for case in range(8 if args.quick else 128):
   b=initial();b[0xf7b5]=case&255;b[0x1011d]=255 if case%2 else 0;w16(b,0x410162,1 if case%3 else 0);w16(b,0x40810c,[0,0x100,0x7fff,0x8000,0xffff][case%5]);n=buf(b);st=WorkerState(entry=0xe442);setup(b,0xe442);out=lib.powergoal_restart_worker_tick(n,C.byref(st),q14);pc=run();compare('announcement_monitor_original_wait_and_video_request',b,n,out,pc)
  # Natural captures retain full original rendering, task allocation and
  # sound publication. The C action receives the real intervening task state.
  def merged_ranges(spans):
   ranges=[]
   for lo,hi in sorted(spans):
    if ranges and lo<=ranges[-1][1]:ranges[-1]=(ranges[-1][0],max(hi,ranges[-1][1]))
    else:ranges.append((lo,hi))
   return ranges
  def callback_mask(b):
   mask=0;current=r32(b,0x40e776)-2
   for slot in range(0x408776,0x40e776,0x200):
    ident=r16(b,slot+6)
    if r16(b,slot) and r32(b,slot+8) and slot!=current and ident<64:mask|=1<<ident
   return mask
  def natural_capture(name,kind):
   d=ROOT/'captures'/name;r=json.loads((d/'run.json').read_text());assert r['complete'] and r['program_sha256']==SHA
   for filename,digest in r['sha256'].items():assert sha(d/filename)==digest,('capture artifact changed',name,filename)
   actor=r['intervals'][0]['before_registers']['A2'] if kind=='corner' else 0
   st=CornerState() if kind=='corner' else MatchState()
   if kind=='corner':
    lib.powergoal_corner_begin(C.byref(st),actor)
    first=(d/'before0000-workram.bin').read_bytes();assert r32(first,r['intervals'][0]['before_registers']['SP'])==0x16948
   else:lib.powergoal_restart_match_begin(C.byref(st));st.entry=0xd160
   log=(d/'debug.log').read_text();segments=re.split(r'^BEFORE\d{4} PC=',log,flags=re.M)[1:];timeline=[];consumer=[];all_sounds=[];callback_proof=[]
   globals=[(0x40fc94,0x40fc95),(0x40e860,0x40e862),(0x410090,0x410092),(0x41009c,0x41011c),(0x41012a,0x41012e),(0x410134,0x41013f),(0x41015d,0x41015f),(0x410162,0x410164),(0x41033b,0x41033c),(0x4106d6,0x4106ec),(0x410778,0x4107a1),(0x411b84,0x411b92),(0x411fe9,0x411ff0),(0x413b48,0x413c48),(0x413ac8,0x413ac9),(0x4139d6,0x4139d8),(0x413a56,0x413a58),(0x412eb8,0x412eba),(0x4139b8,0x4139ba),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
   for side in range(2):
    for j in range(11):
     address=0x4123c8+side*0xb00+j*256;globals.extend([(address+1,address+2),(address+0x3c,address+0x40),(address+0x86,address+0x88)])
   if kind=='corner':globals.extend([(actor,actor+0x4c),(actor+0x58,actor+256)])
   spans=merged_ranges(globals)
   for i,it in enumerate(r['intervals']):
    before=(d/f'before{i:04d}-workram.bin').read_bytes();after=(d/f'after{i:04d}-workram.bin').read_bytes();shared=(d/f'before{i:04d}-shared.bin').read_bytes();after_shared=(d/f'after{i:04d}-shared.bin').read_bytes();n=buf(before)
    out=lib.powergoal_corner_tick(n,C.byref(st),program,q14,q15) if kind=='corner' else lib.powergoal_restart_match_tick(n,C.byref(st),program,callback_mask(before))
    if kind=='corner':
     registers=it['after_registers']
     if st.entry==0x10afe:assert st.target==registers['D7']
     if st.entry==0xea18:assert st.buttons==(registers['D7']&65535)
     if st.entry==0xea7e or st.finished:assert st.sequence==registers['A3'] and st.remaining==(registers['D7']&65535)
    else:
     for event in out.match.events[:out.match.count]:
      if event.kind==6 and event.arg0!=0x413ac8 and event.arg1:
       slots=[slot for slot in range(0x408776,0x40e776,0x200) if r16(before,slot) and r16(before,slot+6)==event.id and r32(before,slot+8)]
       assert len(slots)==1;slot=slots[0];assert r32(before,slot+8)==0x168d6 and r32(after,slot+8)==0 and r16(after,slot)==0xff01
       callback_proof.append({'interval':i+1,'actor':hex(event.arg0),'task_id':event.id,'slot':hex(slot),'before_registered':'0x168d6','after_registered':0,'after_state':'0xff01'})
    wanted=bytearray(n);sound=SoundContext();load_sound(sound,wanted,shared);sound_calls=[]
    for event in out.match.events[:out.match.count]:
     if event.kind in (1,2):
      sound_calls.append(('start' if event.kind==1 else 'stop',event.id));fn=lib.powergoal_sound_start if event.kind==1 else lib.powergoal_sound_stop;assert fn(C.byref(sound),program,len(rom),event.id)>=0
    save_sound(sound,wanted);produced=bytearray(sound.shared)
    if shared[0x482:0x484]!=after_shared[0x482:0x484]:consumer.append({'interval':i+1,'before':int.from_bytes(shared[0x482:0x484],'big'),'after':int.from_bytes(after_shared[0x482:0x484],'big')})
    assert produced[0x482:0x484]==shared[0x482:0x484];produced[0x482:0x484]=after_shared[0x482:0x484]
    assert produced==after_shared,('MAME sound RAM',name,i+1)
    for lo,hi in spans:
     if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:
      diff=[(hex(x+RAM),before[x],wanted[x],after[x]) for x in range(lo-RAM,hi-RAM) if wanted[x]!=after[x]];raise AssertionError(('natural',name,i+1,'RAM',diff[:20]))
    segment=segments[i].split('FINISHED PC=')[0] if i==len(r['intervals'])-1 else segments[i].split(f'AFTER{i:04d} PC=')[0]
    observed=[('start' if a=='SOUND' else 'stop',int(b,16)) for a,b in re.findall(r'^(SOUND|SOUND_STOP) ID=([0-9A-F]+)',segment,re.M)]
    assert sound_calls==observed,('natural sounds',name,i+1,sound_calls,observed)
    if out.match.wait_ticks:
     assert it['after_registers']['PC']==0x974
     sp=it['after_registers']['SP'];assert r16(after,sp+4)==out.match.wait_ticks
    else:assert it['after_registers']['PC']==(0x14ba8 if kind=='corner' else 0xb18)
    draw_ids=[int(x,16) for x in re.findall(r'^DRAW ID=([0-9A-F]+)',segment,re.M)]
    if kind=='corner' and out.player.rendering:
     if out.direct_graphic:
      visible=((r16(after,actor+0x4c)+224)&65535)<448 and ((r16(after,actor+0x4e)+112)&65535)<368
      assert draw_ids==([out.graphic_id] if visible else []),('natural body',i+1,out.graphic_id,draw_ids,visible)
     else:
      # Ground helper179d0 has its separately proved projection/LOD gate.
      assert len(draw_ids)<=1
    entry={'interval':i+1,'before_pc':hex(it['before_registers']['PC']),'after_pc':hex(it['after_registers']['PC']),'continuation':hex(st.entry),'wait_ticks':out.match.wait_ticks,'claimed':bool(out.claimed),'released':bool(out.released),'finished':bool(out.match.finished),'sounds':[{'kind':a,'id':hex(b)} for a,b in sound_calls],'render_helper':hex(out.render_helper),'render_table':hex(out.player.render_table),'pose_offset':out.player.pose_offset,'render_x':out.player.render_x,'render_y':out.player.render_y,'render_height':out.render_height,'render_facing':out.player.render_facing,'graphic_id':out.graphic_id if out.direct_graphic else None,'render_word':out.render_word,'visible_graphics':draw_ids}
    timeline.append(entry);all_sounds.extend({'interval':i+1,'kind':a,'id':hex(b)} for a,b in sound_calls)
   return {'callback_registration':callback_proof,'stacked_caller':'0x16948' if kind=='corner' else None,'intervals':len(r['intervals']),'actor':hex(actor) if actor else None,'capture_run_sha256':sha(d/'run.json'),'capture_hashes_verified':len(r['sha256']),'compared_workram_bytes':sum(hi-lo for lo,hi in spans),'compared_workram_ranges':[[hex(a),hex(b)] for a,b in spans],'shared_sound_bytes_per_interval':2046,'external_audio_consumer_pointer':{'maincpu_address':'0xc00482','bytes':2,'owner':'independent original audio CPU','changes':consumer},'timeline':timeline,'sounds':all_sounds}
  natural={name:natural_capture(name,kind) for name,kind in [('restart-corner-match-001','match'),('restart-corner-match-002','match'),('restart-corner-actor-002','corner')]}
  order_dir=ROOT/'captures/restart-corner-order-001';order=json.loads((order_dir/'run.json').read_text());assert order['complete']
  for name,digest in order['sha256'].items():assert sha(order_dir/name)==digest
  oe=order['events'];origin=(order_dir/'restart_origin-workram.bin').read_bytes();begin=(order_dir/'corner_begin-workram.bin').read_bytes();finished=(order_dir/'finished-workram.bin').read_bytes();origin_frame=r16(origin,0x408114);begin_frame=r16(begin,0x408114)
  assert (begin_frame-origin_frame)&65535==32
  origin_events=[e for e in oe if e['FRAME']==origin_frame];assert [e.get('PC') for e in origin_events[:4]]==[0x2bef6,0x2bef6,0x2a410,0x557c];assert origin_events[2]['MATCH']==0 and origin_events[3]['MATCH']==4
  matchwaits=[e for e in oe if e['kind']=='TASK_WAIT' and e['TASK']==0x21];assert [(e['FRAME'],e['WAIT']) for e in matchwaits]==[(origin_frame,1),((origin_frame+1)&65535,30)]
  callbacks=[e for e in oe if e['kind']=='CALLBACK'];assert [e['ID'] for e in callbacks]==[0x15,0x24] and all(e['FRAME']==((origin_frame+31)&65535) for e in callbacks)
  announcement=next(e for e in oe if e.get('PC')==0x829a);monitor=next(e for e in oe if e.get('PC')==0xe438);assert announcement['FRAME']==monitor['FRAME']==begin_frame and announcement['SLOT']<monitor['SLOT']<origin_events[3]['SLOT']
  aim=next(e for e in oe if e.get('PC')==0x1091a);assert aim['ANN']==0 and aim['SLOT']==announcement['SLOT'];aimloop=next(e for e in oe if e.get('PC')==0x10922);assert aimloop['ACTOR']==0xffffffff
  ready=next(e for e in oe if e['kind']=='TASK_WAIT' and e.get('RETURN')==0x109e4);assert ready['FRAME']==aim['FRAME'] and ready['RADIUS']==4
  exit_monitor=[e for e in oe if e.get('PC')==0xe442][-1];assert exit_monitor['ANN']==0 and ((aim['FRAME']-exit_monitor['FRAME'])&65535)==1
  for e in oe:
   if e.get('PC') in (0x829a,0xe438,0xe442,0x1091a,0x10922):
    frame=[q for q in oe if q['FRAME']==e['FRAME']];assert next(i for i,q in enumerate(frame) if q.get('PC')==0x2a410)<frame.index(e)
  order_proof={'capture':str((order_dir/'run.json').relative_to(ROOT)),'sha256':sha(order_dir/'run.json'),'capture_hashes_verified':len(order['sha256']),'events':len(oe),'origin_frame':hex(origin_frame),'actor_start_frame':hex(begin_frame),'actor_start_delay_frames':32,'finished_frame':hex(r16(finished,0x408114)),'match_slot':hex(origin_events[3]['SLOT']),'announcement_then_aim_slot':hex(announcement['SLOT']),'monitor_slot':hex(monitor['SLOT']),'waits':[1,30],'callback_ids':[hex(e['ID']) for e in callbacks],'aim_start_frame':hex(aim['FRAME']),'first_aim_radius_after':4,'checks':['Selectors and ball precede state4 match557c in the same frame','True1/30 waits precede actor/official callbacks','Corneractor starts on the following roster update,32frames after out','Announcement25 and monitor7 execute after ball, in ascending original slots','Monitor sees announcementclear one frame before aim creation','Aim reuses the freed announcementslot and executes its first radius0to4 interval after ball in the allocation frame','Aim A2 is signed controllerword, not actorpointer'],'scope':'One complete naturally reached corner and its actual allocated task slots; no claim of a general original scheduler.'}

  verify_source_snapshot(ROOT,source_hashes)
  report={'program_sha256':SHA,'total_cases':sum(counts.values()),'case_counts':dict(counts),'original_write_counts':dict(writecounts),'event_counts':dict(eventcounts),'branches':dict(branches),'complete_scenarios':scenarios,'complete_corner_sequences':corner_sequences,'aim_selector_cases':aim_cases,'original_write_scope':{'ranges':[[hex(a),hex(b)] for a,b in allowed_writes],'checked_accesses':sum(writecounts.values()),'address_width_counts':[{'address':a,'width':n,'count':v} for (a,n),v in sorted(footprints.items())],'note':'Every original access is checked for its full width against these bounds. Full final RAM is separately compared. This does not claim matching machine-store order for compiled C.'},'independent_mame':natural,'original_task_order':order_proof,'source_sha256':source_hashes,'native_fixture_provenance':str((fixture/'provenance.json').relative_to(ROOT)),'quick_development_run':args.quick,'scope':'Full128KiB RAM except bounded synthetic stack and original camera-cache fields; exact ordered scheduler/audio/render events, yields and original reset/exit boundaries.'}
  args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'cases':sum(counts.values()),'groups':dict(counts),'natural':{k:{'intervals':v['intervals'],'compared_workram_bytes':v['compared_workram_bytes']} for k,v in natural.items()},'out':str(args.out)},indent=2))
if __name__=='__main__':main()
