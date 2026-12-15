#!/usr/bin/env python3
"""Original MC68020 proof for goal callbacks, live registers and real arrivals.

Named scheduler/audio/projection queues are explicit boundaries. Action
instructions, arithmetic, RNG, formation/ownership and counters run unchanged.
"""
import argparse,ctypes as C,hashlib,json,random,struct,subprocess,tempfile
from collections import Counter
from pathlib import Path
from validate_match import Event,Result as MatchResult,evs
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound
from validation_provenance import source_snapshot,verify_source_snapshot
ROOT=Path(__file__).resolve().parents[1];RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000;ACTOR=0x4130c8;OFFICIAL=0x413ac8
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class State(C.Structure):
 _fields_=[(n,C.c_uint32) for n in ('entry','actor','sequence','table','d5','d6','d7','variant')]+[('return_pc',C.c_uint32*4),('depth',C.c_uint8),('finished',C.c_uint8),('reserved',C.c_uint8*2)]
class Render(C.Structure):
 _fields_=[('helper',C.c_uint32),('table',C.c_uint32)]+[(n,C.c_uint16) for n in ('base','pose','graphic','render_word','x','y','height','facing','phase','event_index')]+[(n,C.c_uint8) for n in ('layer','contact_offset','cache_projection','reserved')]
class Result(C.Structure):
 _fields_=[('match',MatchResult),('continuation',C.c_uint32),('variant',C.c_uint32),('render_count',C.c_uint16),('arrived',C.c_uint16),('renders',Render*4)]
class Worker(C.Structure):_fields_=[('entry',C.c_uint32),('finished',C.c_uint8),('reserved',C.c_uint8*3)]
class Image(C.Structure):_fields_=[('graphic_id',C.c_uint16),('pixel_dx',C.c_int16),('pixel_dy',C.c_int16)]
class Images(C.Structure):_fields_=[('external_entry',C.c_uint32),('render_word',C.c_uint16),('sound_command',C.c_uint16),('count',C.c_uint8),('wait_ticks',C.c_uint8),('images',Image*2)]
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--quick',action='store_true');ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/goal-actor/validation.json');args=ap.parse_args()
 import unicorn as U
 from unicorn import m68k_const as K
 rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
 program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
 base=(ROOT/'captures/goal-order-003/goal_origin-workram.bin').read_bytes();rng=random.Random(0x9513f550);counts=Counter();writes_count=Counter();event_count=Counter();footprints=Counter();sequences=[];natural=[]
 names=('goal_actor','match','keeper','ai_animation','field','ball_control','player','input','geometry','movement','animation','keeper_animation','walk_animation','ball_launch','contact','sound_commands')
 sources=[ROOT/f'logic/recovered_{name}.c' for name in names];hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'scripts/capture_goal_actor.py',ROOT/'scripts/validate_sound_commands.py'])
 u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
 events=[];writes=[];helper=0;offset=False;drawn=False;render_height=0;selected=ACTOR;accepted=(1<<64)-1;projected_x=0;stops={0x974,0xb18,0xcd66,0xcd78,0x14ba8,0x1bdf8,0x52be,0x7ae6,0x2d662,0xf84e,0xf9f2,0xfc98,0xfe08,0x10036,RETURN};callback_actors={}
 boundaries={0x1886:1,0x1a4e:2,0xa80:3,0xa8a:5,0xaf8:4,0xb8a:6,0xb7e:7}
 for pc in boundaries:u.mem_write(pc,b'\x4e\x75')
 for pc in (0x31a0,0x3220,0x179d0):u.mem_write(pc,b'\x4e\x75')
 u.mem_write(0x4580,bytes.fromhex('7000740076004e75'));u.mem_write(0x45fa,bytes.fromhex('7000740076004e75'));u.mem_write(0x4730,bytes.fromhex('78004e75'))
 def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
 def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
 def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
 def render(pc,graphic,word):
  a=reg('A2');events.append((12,graphic&65535,pc,word&65535,(gw(a+6)<<16)|gw(a+8),render_height if pc in (0x31a0,0x3220) else 0))
 def hook(uc,pc,size,user):
  nonlocal helper,offset,drawn,render_height
  if pc in stops and not (pc==0x2d662 and (u.mem_read(reg('A2')+1,1)[0]&1)):uc.emu_stop();return
  if pc in boundaries:
   kind=boundaries[pc];sp=reg('A7');ident=0 if pc==0xb7e else gw(sp+4);a=b=c=0
   if pc==0xb7e:a=gl(sp+4)
   elif pc in (0xa8a,0xaf8):a=gl(sp+6)
   elif pc==0xb8a:a=callback_actors.get(ident,0);b=int(bool(accepted&(1<<ident)));uc.reg_write(K.UC_M68K_REG_SR,(reg('SR')&~1)|(1-b))
   events.append((kind,ident,pc,a,b,c))
  elif pc in (0x10d52,0x10d7c):helper=pc;offset=False;drawn=False
  elif pc==0x45fa:render_height=reg('D4')&65535
  elif pc==0x4580:render_height=0
  elif pc==0xdad4:helper=0;offset=True;drawn=False
  elif pc==0x10dd6:
   a=reg('A2');graphic=((reg('D0')&65535)+(((u.mem_read(a+0x5f,1)[0]+16)&255)>>5))&65535;render(helper or pc,graphic,gw(a+0x20));drawn=True
  elif pc==0x179d0:
   a=reg('A2');f=gw(a+0x5e);direction=((f&0xff00)|((f+16)&255))>>5;graphic=(int.from_bytes(rom[reg('A3')+gw(0x40fc48)*2:reg('A3')+gw(0x40fc48)*2+2],'big')+(reg('D5')&65535)+direction)&65535;render(pc,graphic,gw(a+0x20))
  elif pc in (0x7b7a,0x7ba2):
   a=reg('A2');h=0x7b76 if pc==0x7b7a else pc;phase=gw(a+0x36)
   if h==0x7ba2:phase=(phase+(gw(a+0x30)>>3))&65535;phase=phase if phase<80 else 0
   else:phase=0
   table=0x7b94 if h==0x7ba2 else 0x7b66;baseword=int.from_bytes(rom[table+gw(0x40fc48)*2:table+gw(0x40fc48)*2+2],'big');graphic=(baseword+((phase&0xff00)|(phase&0xf8))+(((u.mem_read(a+0x2d,1)[0]+16)&255)>>5))&65535;render(h,graphic,0);drawn=True
  elif pc==0x7bd6:render(pc,reg('D0')&65535,0);drawn=True
  elif pc in (0x31a0,0x3220):
   if not drawn:render(pc,reg('D0')&65535,reg('D0')>>16)
   drawn=False;helper=0;offset=False
  elif pc==0x2b22a:events.append((13,0,pc,reg('A2'),0,0))
 allowed_writes=[(STACK-512,STACK+32),(0x40e860,0x40e862),(0x40fc94,0x40fc95),(0x41009c,0x41011c),(0x41012a,0x41012e),(0x410138,0x41013f),(0x410150,0x410152),(0x4106de,0x4106e0),(0x4106ea,0x4106ec),(0x410778,0x4107a3),(0x411b84,0x411b92),(0x4123c2,0x4123c3),(0x4123c8,0x413c48)]
 def write_hook(uc,access,a,n,v,user):
  assert any(lo<=a and a+n<=hi for lo,hi in allowed_writes),('unexpected original write',hex(reg('PC')),hex(a),n)
  writes.append((a,n));footprints[(a,n)]+=1
 u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,write_hook)
 def setup(b,entry,actor=ACTOR,regs=None):
  nonlocal selected,helper,offset,drawn,render_height
  u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'));selected=actor;helper=0;offset=False;drawn=False;render_height=0
  for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x1234abcd)
  for i in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
  for name,val in {'SR':0x2000,'A2':actor,'A5':0x410000,'A6':STACK,'A7':STACK,'PC':entry,**(regs or {})}.items():u.reg_write(getattr(K,'UC_M68K_REG_'+name),val)
  callback_actors.clear()
  for side in range(2):
   for i in range(11):
    a=0x4123c8+side*0xb00+i*256;callback_actors[r16(b,a+0x22)]=a
  callback_actors[0x24]=OFFICIAL
 def run():
  events.clear();writes.clear()
  try:u.emu_start(reg('PC'),RETURN+2,count=1000000)
  except Exception as e:raise AssertionError(('original exception',hex(reg('PC')),hex(reg('A7')),{x:hex(reg(x)) for x in ('D0','D1','D5','D6','D7','A0','A1','A2','A3','A4')},str(e)))
  pc=reg('PC');assert pc in stops,('endpoint',hex(pc))
  if pc==0xb18:events.append((11,0,pc,0,0,0))
  return pc
 def resume():
  sp=reg('A7');u.reg_write(K.UC_M68K_REG_PC,gl(sp));u.reg_write(K.UC_M68K_REG_A7,sp+4)
 def compare(group,native,out,pc,actor=ACTOR):
  actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(bytes(native));excluded=[(STACK-512,STACK+32),(actor+0x4c,actor+0x50),(actor+0x54,actor+0x58)]
  for lo,hi in excluded:wanted[lo-RAM:hi-RAM]=actual[lo-RAM:hi-RAM]
  if wanted!=actual:raise AssertionError((group,counts[group],'RAM',[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]][:24],hex(pc)))
  assert evs(out)==events,(group,counts[group],'events',evs(out),events,hex(pc))
  assert bool(out.wait_ticks)==(pc==0x974),(group,'yield',hex(pc),out.wait_ticks)
  if pc==0x974:assert out.wait_ticks==gw(reg('A7')+4),(group,'wait')
  elif pc!=0xb18:assert out.external_entry==pc,(group,'external',hex(out.external_entry),hex(pc))
  for a,n in writes:assert RAM<=a and a+n<=RAM+SIZE,('unexpected write',hex(a),n)
  counts[group]+=1;writes_count[group]+=len(writes);event_count[group]+=len(events)
 def initial(actor=ACTOR):
  b=bytearray(base);w16(b,0x410090,2);w16(b,0x40fc48,2);w16(b,actor+10,0);w16(b,actor+0x3c,0);w16(b,actor+0x88,16);w16(b,actor+0x40,24);w16(b,actor+0x58,0);w16(b,actor+0x5c,0);w16(b,actor+0x5e,0);w16(b,0x41077c,32);w16(b,0x41077e,16);w16(b,0x4139ca,1);w16(b,0x413a4a,0);return b
 with tempfile.TemporaryDirectory() as td:
  so=Path(td)/'goal.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),*map(str,sources),'-o',str(so)],check=True);lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
  lib.powergoal_goal_actor_begin.argtypes=[C.POINTER(State),C.c_uint32,C.c_uint32,C.c_uint32];lib.powergoal_goal_actor_tick.argtypes=[ptr,C.POINTER(State),ptr,tab,tab,C.c_uint16,C.c_uint64];lib.powergoal_goal_actor_tick.restype=Result
  lib.powergoal_goal_worker_begin.argtypes=[C.POINTER(Worker),C.c_uint32];lib.powergoal_goal_worker_tick.argtypes=[ptr,C.POINTER(Worker),C.c_uint64];lib.powergoal_goal_worker_tick.restype=MatchResult
  lib.powergoal_goal_official_dispatch.argtypes=[ptr,ptr];lib.powergoal_goal_official_dispatch.restype=MatchResult
  lib.powergoal_ai_official_tick.argtypes=[ptr,ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint16];lib.powergoal_ai_official_tick.restype=Images
  lib.powergoal_ai_contact_offset.argtypes=[ptr,C.c_uint16,C.c_uint16,C.c_uint16,C.c_uint16,C.POINTER(C.c_int16),C.POINTER(C.c_int16)]
  for name in ('powergoal_sound_start','powergoal_sound_stop'):
   getattr(lib,name).argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];getattr(lib,name).restype=C.c_int
  def step(n,st):
   out=lib.powergoal_goal_actor_tick(n,C.byref(st),program,q14,q15,projected_x,accepted)
   for g in out.renders[:out.render_count]:
    if g.cache_projection==2:lib.powergoal_ai_official_tick(C.cast(C.byref(n,st.actor-RAM),ptr),program,g.helper,r16(bytes(n),0x40fc48),0,0)
    elif g.cache_projection==3:w16(n,st.actor+0x28,0);w16(n,st.actor+0x2a,0)
   return out
  def chain(entry,b,actor,number,limit=1600,stop_after_arrival=False):
   n=buf(b);st=State();lib.powergoal_goal_actor_begin(C.byref(st),actor,entry,80);setup(b,entry,actor,{'D6':80});rows=[]
   for interval in range(limit):
    out=step(n,st);pc=run();compare('complete_goal_actor_coroutines',n,out.match,pc,actor)
    assert st.d6==reg('D6'),('D6',hex(entry),interval,hex(st.d6),hex(reg('D6')))
    rows.append({'interval':interval+1,'continuation':hex(st.entry),'variant':hex(st.variant),'d6':st.d6,'d7':st.d7,'arrived':out.arrived,'events':evs(out.match),'renders':[{name:getattr(g,name) for name,_ in Render._fields_} for g in out.renders[:out.render_count]]})
    if pc!=0x974 or (stop_after_arrival and out.arrived) or (entry==0x7a64 and st.entry==0x6fd0):break
    resume()
   else:
    if entry not in (0x10344,0x10584,0x106be,0x6fa8,0x6fd0):raise AssertionError(('incomplete chain',hex(entry),hex(st.entry),limit))
   return {'entry':hex(entry),'actor':hex(actor),'scenario':number,'intervals':len(rows),'endpoint':hex(pc),'timeline':rows}
  # The live incoming D6 byte is consumed before the first underlay callback.
  for case in range(16 if args.quick else 512):
   b=initial();owner=0x412ec8;w32(b,0x411b8a,owner);w16(b,ACTOR+0x24,case%10);b[ACTOR-RAM]=(case>>1)&1;b[owner-RAM]=case&1;w16(b,ACTOR+6,rng.randrange(65536));w16(b,ACTOR+8,rng.choice((0x27f,0x280,0x1d7f,0x1d80,0,0xffff,0x8000)));w16(b,ACTOR+0x5c,rng.randrange(65536));w16(b,ACTOR+0x58,rng.randrange(65536));w16(b,ACTOR+0x88,rng.randrange(65536));w16(b,ACTOR+0x40,rng.randrange(65536));w16(b,0x408114,case);incoming=rng.choice((0,1,80,0x80,0xff,0x12340000,0x123400ff))
   n=buf(b);st=State();lib.powergoal_goal_actor_begin(C.byref(st),ACTOR,0x10344,incoming);setup(b,0x10344,regs={'D6':incoming});out=step(n,st);pc=run();compare('action10_live_D6_side_ordinal_word_speed',n,out.match,pc);assert st.d6==reg('D6')
  for entry in (0xf7a0,0xf6f2,0xff04):
   for case in range(2 if args.quick else 8):
    b=initial();w16(b,ACTOR+6,0x1000);w16(b,ACTOR+8,0x1000);w32(b,0x411b8a,0x4123c8);w16(b,ACTOR+0x20,[3,6,0x8003,0x8006][case%4]);n=buf(b);st=State(entry=entry,actor=ACTOR,d5=(r16(b,ACTOR+0x20)<<16),d6=80,d7=(0x1100<<16)|0xf000,variant=entry);setup(b,entry,regs={'D5':st.d5,'D6':80,'D7':st.d7});rows=[]
    if entry==0xff04:
     dx,dy=((0,512),(512,512),(512,0),(512,-512),(0,-512),(-512,-512),(-512,0),(-512,512))[case]
     st.d7=((0x1000+dy)<<16)|(0x1000+dx);u.reg_write(K.UC_M68K_REG_D7,st.d7)
    for interval in range(1600):
     out=step(n,st);pc=run();compare('complete_scorer_variant_movement_pose_formation',n,out.match,pc)
     assert st.d6==reg('D6'),('scorerD6',hex(entry),interval,st.d6,reg('D6'))
     if entry==0xff04 and st.entry in (0xff4c,0xffc2):
      assert (st.sequence,st.table,st.d5,st.d7)==(reg('A3'),reg('A4'),reg('D5'),reg('D7')),('slide live registers',case,interval)
     rows.append({'interval':interval+1,'continuation':hex(st.entry),'arrived':out.arrived,'events':evs(out.match),'renders':[{name:getattr(g,name) for name,_ in Render._fields_} for g in out.renders[:out.render_count]]})
     if pc!=0x974:break
     resume()
    else:raise AssertionError(('scorer chain incomplete',hex(entry),hex(st.entry)))
    sequences.append({'entry':hex(entry),'scenario':case,'intervals':len(rows),'timeline':rows})
  # ff04 uses BYTE facing, a live D5 word/bit31 and unsigned SUBI.W
  # speed storage followed by BPL. Its negative counts call A4 instead of
  # being a universal animation end marker. Exercise those distinctions.
  for case in range(32 if args.quick else 1024):
   b=initial();w16(b,ACTOR+0x5e,rng.randrange(65536));w16(b,ACTOR+0x5c,rng.randrange(65536));w16(b,ACTOR+0x88,rng.randrange(65536));w16(b,0x40fc48,case%3)
   entry=0xff0e if case%2==0 else 0xff4c;d5=rng.getrandbits(32);d7=rng.getrandbits(32);sequence=0xfefa if case%3 else 0xfede
   if entry==0xff4c:
    d7=(d7&0xffff0000)|[0,1,2,0x7fff,0x8000,0xffff][case%6]
    w16(b,0x410778,[0,1,2,0x7fff,0x8000,0xffff][(case//6)%6]);w16(b,0x41077a,[0,0xbf,0xc0,0xc1,0x7fff,0x8000,0x80bf,0x80c0,0xffff][case%9])
   n=buf(b);st=State(entry=entry,actor=ACTOR,sequence=sequence,table=0xffa6,d5=d5,d6=80,d7=d7,variant=0xff04)
   setup(b,entry,regs={'A3':sequence,'A4':st.table,'D5':d5,'D6':80,'D7':d7});out=step(n,st);pc=run();compare('scorer_ff04_callback_byte_direction_word_speed',n,out.match,pc)
   assert (st.sequence,st.table,st.d5,st.d6,st.d7)==(reg('A3'),reg('A4'),reg('D5'),reg('D6'),reg('D7')),('slide edge registers',case)
  for entry in (0x10584,0x106be):sequences.append(chain(entry,initial(),ACTOR,0,96))
  for entry in (0x7108,0x7a64):
   b=initial(OFFICIAL);w16(b,OFFICIAL+6,0x800);w16(b,OFFICIAL+8,0x800);w32(b,OFFICIAL,0x80000000);w16(b,OFFICIAL+0x30,0);w16(b,OFFICIAL+0x36,0)
   sequences.append(chain(entry,b,OFFICIAL,0,1000,True if entry==0x7108 else False))
  # Independent word arithmetic and real RTS tails for each shared mover.
  for entry in (0x10afe,0x10b94,0x10be2,0x10c20,0x7c60,0x6fd0):
   for case in range(16 if args.quick else 768):
    official=entry in (0x7c60,0x6fd0);actor=OFFICIAL if official else ACTOR;b=initial(actor);target=(rng.randrange(65536)<<16)|rng.randrange(65536)
    w16(b,actor+6,rng.randrange(65536));w16(b,actor+8,rng.randrange(65536));w16(b,actor+12,rng.randrange(65536));w16(b,actor+(0x30 if official else 0x88),[0,1,2,15,16,31,32,0xff,0x100,0x7fff,0x8000,0xffff][case%12]);w16(b,actor+(0x2e if official else 0x5e),rng.randrange(65536));w16(b,actor+0x32,[0,1,16,0x7fff,0x8000,0xffff][case%6]);w16(b,0x41077c,[0,1,32,0x7fff,0x8000,0xffff][case%6]);w16(b,0x41077e,[0,1,16,0x7fff,0x8000,0xffff][case%6]);w16(b,0x40fc48,case%3)
    if entry==0x6fd0:w32(b,actor+0x20,0x413b48);w16(b,0x410090,case%3);w16(b,0x410158,case%40);w16(b,0x40fc2a,case&1);b[actor-RAM+0x3a]=case&255
    n=buf(b);st=State(entry=entry,actor=actor,d6=0x12340050,d7=target);st.depth=1;st.return_pc[0]=RETURN;setup(b,entry,actor,{'D6':st.d6,'D7':target});out=step(n,st);pc=run();compare('shared_movement_turn_stopping_word_and_byte_edges',n,out.match,pc,actor);assert st.d6==reg('D6'),('moveD6',hex(entry),case,st.d6,reg('D6'))
  # Full original random selection; unrecovered variants remain their actual
  # entry PC after every preceding write and allocation, never guessed poses.
  for case in range(16 if args.quick else 512):
   b=initial();w16(b,0x40e860,rng.randrange(65536));b[ACTOR-RAM]=(b[ACTOR-RAM]&254)|(case&1);w16(b,ACTOR+0x20,[3,6,0x8003,0x8006][case%4]);projected_x=[0,287,288,0xfee0,0xfedf,0x8000][case%6]
   w16(b,0x4139ca,[0,2,1,3][case%4]);w16(b,0x413a4a,[0,1,2,1][case%4]);b[0x107a1]=case&255
   u.mem_write(0x4580,bytes.fromhex('7000343c')+projected_x.to_bytes(2,'big')+bytes.fromhex('76004e75'));u.ctl_remove_cache(0x4580,0x4590)
   n=buf(b);st=State();lib.powergoal_goal_actor_begin(C.byref(st),ACTOR,0xf550,15);setup(b,0xf550,regs={'D6':15});out=step(n,st);pc=run();compare('scorer_visibility_rng_table_and_explicit_variants',n,out.match,pc)
  projected_x=0;u.mem_write(0x4580,bytes.fromhex('7000740076004e75'));u.ctl_remove_cache(0x4580,0x4590)
  for case in range(16 if args.quick else 512):
   actor=0x4138c8 if case&1 else ACTOR;b=initial(actor);b[actor-RAM+1]=(b[actor-RAM+1]&223)|(32 if case&1 else 0);w16(b,0x40e860,rng.randrange(65536));w16(b,actor+0x5e,rng.randrange(65536));w16(b,0x40fc48,case%3)
   n=buf(b);st=State();lib.powergoal_goal_actor_begin(C.byref(st),actor,0x10584,0x12345678);setup(b,0x10584,actor,{'D6':0x12345678});out=step(n,st);pc=run();compare('action12_all_field_keeper_tables_registrations_rng',n,out.match,pc,actor);assert st.d6==reg('D6')
  # Genuine 70e0 registration and first-set-bit dispatch, including the
  # remembered priority returning to the interrupted official continuation.
  original_stops=stops.copy();dispatch_targets=set(struct.unpack_from('>16I',rom,0x70a0));stops.clear();stops.update(dispatch_targets|{RETURN})
  for case in range(16 if args.quick else 256):
   b=initial(OFFICIAL);flags=rng.randrange(65536) if case%3 else (0 if case%6==0 else 1<<(case%16));w16(b,OFFICIAL,flags);b[OFFICIAL-RAM+0x3c]=case%18;setup(b,0x70e0,OFFICIAL);n=buf(b);out=lib.powergoal_goal_official_dispatch(n,program);pc=run()
   if pc==RETURN:out.external_entry=RETURN
   compare('official_actual_priority_dispatch_and_reregistration',n,out,pc,OFFICIAL)
  stops.clear();stops.update(original_stops)
  # Real callback carry, signed list counts and the original retry task's
  # failed_count-minus-one convention, plus workers with true 1/15/60 waits.
  for entry in (0xcd64,0xcd76,0xf4f6,0xf538,0xf682,0xf694):
   for case in range(8 if args.quick else 128):
    b=initial();second=entry==0xcd76;count=rng.choice((0xffff,0,1,2,5,9));listaddr=0x410736 if second else 0x4106f2;w16(b,0x410734 if second else 0x4106f0,count)
    for j in range(10):
     actor=0x4123c8+j*256;w32(b,listaddr+j*6,actor);w16(b,listaddr+j*6+4,[0,10,12,13][(case+j)%4]);w16(b,actor,[0,1,0x8001,0xffff][(case+j)%4]);w16(b,actor+10,[0,1,0xffff][(case+j)%3])
    w16(b,0x4139ca,case%3);w16(b,0x413a4a,(case//3)%3);b[0x106ec]=(case>>2)&1;b[0x106ed]=(case>>3)&1;w16(b,0x410786,0xb8)
    n=buf(b);st=Worker();lib.powergoal_goal_worker_begin(C.byref(st),entry);setup(b,entry);accepted=0 if case&1 else (1<<64)-1
    for tick in range(3):
     if tick==2:accepted=(1<<64)-1
     out=lib.powergoal_goal_worker_tick(n,C.byref(st),accepted);pc=run();compare('goal_retry_sound_camera_workers',n,out,pc)
     if pc!=0x974:break
     resume()
  accepted=(1<<64)-1
  for side in range(2):
   for ordinal in range(2):
    actor=0x4123c8+side*0xb00+ordinal*256;b=initial(actor);w32(b,0x411b8a,ACTOR);w16(b,actor+6,0);w16(b,actor+8,0x1000);w16(b,actor+0x88,0)
    sequences.append(chain(0x10608,b,actor,side*2+ordinal,1200,True))
  # Independent original MAME intervals include the entire actual f7a0
  # selection, movement, 240 overlay updates, forty-update tail and arrival.
  # Scheduler task records and renderer caches are named external state;
  # every action-owned actor/global byte and the audio producer are compared.
  def callback_mask(b):
   mask=0;current=r32(b,0x40e776)-2
   for slot in range(0x408776,0x40e776,0x200):
    ident=r16(b,slot+6)
    if r16(b,slot) and r32(b,slot+8) and slot!=current and ident<64:mask|=1<<ident
   return mask
  pu=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);pu.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);pu.mem_map(0,0x100000);pu.mem_write(0,rom);pu.mem_map(RAM,SIZE)
  def original_project_x(b,actor):
   pu.mem_write(RAM,b);pu.mem_write(STACK,RETURN.to_bytes(4,'big'))
   for key,val in {'SR':0x2000,'A5':0x410000,'A7':STACK,'D2':r16(b,actor+6),'D3':r16(b,actor+8)}.items():pu.reg_write(getattr(K,'UC_M68K_REG_'+key),val)
   pu.emu_start(0x4580,RETURN,count=1000);assert pu.reg_read(K.UC_M68K_REG_PC)==RETURN;return pu.reg_read(K.UC_M68K_REG_D2)&65535
  d=ROOT/'captures/goal-actor-scorer-002';capture=json.loads((d/'run.json').read_text());assert capture['complete'] and capture['program_sha256']==SHA
  for name,digest in capture['sha256'].items():assert sha(d/name)==digest,('changed natural capture',name)
  actor=int(capture['actor'],16);st=State();lib.powergoal_goal_actor_begin(C.byref(st),actor,0xf550,capture['intervals'][0]['before_registers']['D6']);timeline=[];consumer=[];callbacks=[]
  spans=[(actor,actor+0x4c),(actor+0x50,actor+0x54),(actor+0x58,actor+256),(0x40e860,0x40e862),(0x40fc94,0x40fc95),(0x41012a,0x41012e),(0x410138,0x41013f),(0x4106de,0x4106e0),(0x4106eb,0x4106ec),(0x410778,0x4107a2),(0x411b84,0x411b92),(0x4123c2,0x4123c3),(0x413b48,0x413c48),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
  for side in range(2):
   for j in range(11):
    address=0x4123c8+side*0xb00+j*256;spans.extend([(address+1,address+2),(address+0x3c,address+0x40),(address+0x86,address+0x88)])
  merged=[]
  for lo,hi in sorted(spans):
   if merged and lo<=merged[-1][1]:merged[-1]=(merged[-1][0],max(hi,merged[-1][1]))
   else:merged.append((lo,hi))
  visible_count=0;candidate_count=0
  for index,it in enumerate(capture['intervals']):
   before=(d/f'before{index:04d}-workram.bin').read_bytes();after=(d/f'after{index:04d}-workram.bin').read_bytes();shared=(d/f'before{index:04d}-shared.bin').read_bytes();after_shared=(d/f'after{index:04d}-shared.bin').read_bytes();n=buf(before);accepted=callback_mask(before);projected_x=original_project_x(before,actor)
   out=step(n,st);wanted=bytearray(n);snd=SoundContext();load_sound(snd,wanted,shared)
   for event in out.match.events[:out.match.count]:
    if event.kind in (1,2):assert (lib.powergoal_sound_start if event.kind==1 else lib.powergoal_sound_stop)(C.byref(snd),program,len(rom),event.id)>=0
    if event.kind==6 and event.arg1:
     slots=[slot for slot in range(0x408776,0x40e776,0x200) if r16(before,slot) and r16(before,slot+6)==event.id and r32(before,slot+8)]
     assert len(slots)==1;slot=slots[0];assert r32(after,slot+8)==0 and r16(after,slot)==0xff01
     callbacks.append({'interval':index+1,'actor':hex(event.arg0),'id':event.id,'slot':hex(slot),'registered_before':hex(r32(before,slot+8)),'registered_after':0})
   save_sound(snd,wanted);produced=bytearray(snd.shared)
   if shared[0x482:0x484]!=after_shared[0x482:0x484]:consumer.append({'interval':index+1,'before':shared[0x482:0x484].hex(),'after':after_shared[0x482:0x484].hex()})
   assert produced[0x482:0x484]==shared[0x482:0x484];produced[0x482:0x484]=after_shared[0x482:0x484];assert produced==after_shared,('natural audio',index+1)
   for lo,hi in merged:
    if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:raise AssertionError(('natural RAM',index+1,[(hex(x),before[x-RAM],wanted[x-RAM],after[x-RAM]) for x in range(lo,hi) if wanted[x-RAM]!=after[x-RAM]][:24]))
   assert st.d6==it['after_registers']['D6'] and st.d7==it['after_registers']['D7'],('natural live registers',index+1,hex(st.d6),hex(st.d7),hex(it['after_registers']['D6']),hex(it['after_registers']['D7']))
   observed=[];walk=0
   for e in it['events']:
    k=e['kind'];pc=e['pc']
    if k=='REGISTER':observed.append((7,0,pc,e['target'],0,0))
    elif k=='CREATE':observed.append((5 if pc==0xa8a else 4,e['id'],pc,e['target'],0,0))
    elif k in ('SOUND','SOUNDSTOP','RESTART'):observed.append(({'SOUND':1,'SOUNDSTOP':2,'RESTART':3}[k],e['id'],pc,0,0,0))
    elif k=='CALLBACK':observed.append((6,e['id'],pc,e['a0'],int(bool(accepted&(1<<e['id']))),0))
    elif k=='CLAIM':observed.append((13,0,pc,actor,0,0))
    elif k=='DRAW' and pc in (0x10d52,0x10d7c):walk=pc
    elif k=='DRAW' and pc==0x10dd6:
     graphic=((e['d0']&65535)+(((e['facing']+16)&255)>>5))&65535;observed.append((12,graphic,walk or pc,r16(before,actor+0x20),(e['x']<<16)|e['y'],0));walk=0
   assert evs(out.match)==observed,('natural ordered events',index+1,evs(out.match),observed)
   raw=[]
   for g in out.renders[:out.render_count]:
    px,py=r16(after,actor+0x4c),r16(after,actor+0x4e);conversion=it['after_registers']['D4']&65535
    if g.contact_offset:
     dx=C.c_int16();dy=C.c_int16();lib.powergoal_ai_contact_offset(program,r16(before,0x40fc48),g.facing,g.phase,conversion,C.byref(dx),C.byref(dy));px=(px+dx.value)&65535;py=(py+dy.value)&65535
    if ((px+224)&65535)<448 and ((py+112)&65535)<368:raw.append((g.graphic,g.render_word,px,py,conversion,g.y))
   actual_raw=[tuple(e[key] for key in ('id','word','px','py','draw','sort')) for e in it['events'] if e['kind']=='SPRITE'];assert raw==actual_raw,('natural raw graphics',index+1,raw,actual_raw)
   if out.match.wait_ticks:assert it['after_registers']['PC']==0x974 and r16(after,it['after_registers']['SP']+4)==out.match.wait_ticks
   else:assert it['after_registers']['PC']==0x14ba8 and out.match.external_entry==0x14ba8 and out.match.finished
   if index:assert r16(before,0x408114)==((r16((d/f'after{index-1:04d}-workram.bin').read_bytes(),0x408114)+1)&65535)
   renders=[{name:getattr(g,name) for name,_ in Render._fields_} for g in out.renders[:out.render_count]];timeline.append({'interval':index+1,'frame':r16(before,0x408114),'before_pc':hex(it['before_registers']['PC']),'after_pc':hex(it['after_registers']['PC']),'continuation':hex(st.entry),'variant':hex(st.variant),'d5':st.d5,'d6':st.d6,'d7':st.d7,'arrived':out.arrived,'events':evs(out.match),'renders':renders,'visible_graphics':[{'graphic_id':x[0],'render_word':x[1],'projected_x':x[2],'projected_y':x[3],'conversion':x[4],'sort_word':x[5]} for x in raw]});candidate_count+=out.render_count;visible_count+=len(raw)
  natural.append({'capture':str((d/'run.json').relative_to(ROOT)),'capture_run_sha256':sha(d/'run.json'),'capture_hashes_verified':len(capture['sha256']),'intervals':len(timeline),'actor':hex(actor),'entry':'0xf550','variant':'0xf7a0','finish_pc':'0x14ba8','compared_workram_ranges':[[hex(lo),hex(hi)] for lo,hi in merged],'compared_workram_bytes':sum(hi-lo for lo,hi in merged),'shared_audio_producer_bytes':2046,'audio_consumer_cursor':{'address':'0xc00482','bytes':2,'owner':'independent audio CPU','changes':consumer},'callbacks':callbacks,'candidate_images':candidate_count,'visible_sprite_calls':visible_count,'consecutive_original_frames':True,'timeline':timeline})
 pea_dir=ROOT/'captures/goal-retry-pea-oracle-001';pea_report=json.loads((pea_dir/'run.json').read_text());assert pea_report['returncode']==0
 for name,digest in pea_report['sha256'].items():assert sha(pea_dir/name)==digest
 pea_log=(pea_dir/'debug.log').read_text();assert 'FIRST PC=0000CD68 SP=00416FFC PUSHED=0000CD66' in pea_log and 'SECOND PC=0000CD7A SP=00416FFC PUSHED=0000CD78' in pea_log
 order_dir=ROOT/'captures/goal-order-003';order=json.loads((order_dir/'run.json').read_text());assert order['complete'] and order['program_sha256']==SHA
 for name,digest in order['sha256'].items():assert sha(order_dir/name)==digest
 assert not [e for e in order['events'] if e.get('RETURN')==0xcdc0]
 verify_source_snapshot(ROOT,hashes);report={'status':'passed','program_sha256':SHA,'source_sha256':hashes,'total_cases_passed':sum(counts.values()),'groups':dict(counts),'original_write_events':dict(writes_count),'ordered_event_counts':dict(event_count),'original_write_scope':{'ranges':[[hex(a),hex(b)] for a,b in allowed_writes],'checked_accesses':sum(footprints.values()),'address_width_counts':[{'address':hex(a),'width':n,'count':v} for (a,n),v in sorted(footprints.items())],'scope':'All original access widths checked before full final RAM comparison. Compiled C machine-store order is not claimed.'},'complete_sequences':sequences,'natural_captures':natural,'original_retry_PEA':{'capture':str((pea_dir/'run.json').relative_to(ROOT)),'sha256':sha(pea_dir/'run.json'),'kind':pea_report['kind'],'stacked_targets':['0xcd66','0xcd78'],'meaning':'Both original PEA0(PC) instructions push the address of their own extension word. After the real yield/RTS the port stops at that literal address; no repaired retry loop is substituted.'},'natural_order_binding':{'capture':str((order_dir/'run.json').relative_to(ROOT)),'sha256':sha(order_dir/'run.json'),'verified_artifacts':len(order['sha256']),'events':len(order['events']),'retry_yields_observed':0},'quick_development_run':args.quick,'scope':'Original action/RNG/movement/formation instructions; scheduler, audio commands and projected renderer requests are explicit boundaries. Full Work RAM compared except task stack and named player projection-cache bytes.'};args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'status':'passed','cases':sum(counts.values()),'groups':dict(counts),'out':str(args.out)}))
if __name__=='__main__':main()
