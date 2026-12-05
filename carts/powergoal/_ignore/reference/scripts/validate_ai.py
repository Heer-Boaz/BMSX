#!/usr/bin/env python3
"""Differential checks for original Power Goal AI decisions and shared movement.

All original instructions remain unpatched. Tests stop at exact external game
or renderer entrypoints; they do not pretend those handlers have completed.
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

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x4124c8;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
MOVE={0x2f9c6,0x2f9f0,0x2fa30,0x2fa40,0x2fa86,0x2fb0a}
ACTIONS={0x15442,0x159d4,0x159ea,0x159f4,0x15790,0x157b8,0x15cce,0x15dc4,0x15f10}
SPECIAL={0x31818,0x31810,0x319d6,0x319ce,0x324a2,0x3249a,0x31c5a,0x31c52,0x31f1e,0x31f16,0x32266,0x3225e,0x32276,0x3226e,0x329ba,0x329b2,0x32722,0x3271a}
NEAR={0x16142,0x1606a,0x163fe,0x16326,0x1632c}
class Action(C.Structure):_fields_=[('entry',C.c_uint32),('d0',C.c_uint16),('d1',C.c_uint16),('d2',C.c_uint16),('reserved',C.c_uint16)]
class Polar(C.Structure):_fields_=[('angle',C.c_uint16),('distance',C.c_uint16)]
def w16(b,a,v):struct.pack_into('>H',b,(a-RAM)&0x1ffff,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,(a-RAM)&0x1ffff,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,(a-RAM)&0x1ffff)[0]
def r32(b,a):return struct.unpack_from('>I',b,(a-RAM)&0x1ffff)[0]
def s16(v):return v if v<32768 else v-65536

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/ai/validation.json');args=p.parse_args()
 import unicorn as U
 from unicorn import m68k_const as K
 rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
 program=(C.c_uint8*len(rom)).from_buffer_copy(rom);atan=(C.c_uint8*513).from_buffer_copy(rom[0x2bcc2:0x2bec3]);q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
 base=(ROOT/'captures/ai-attack-movement-001/before0001-workram.bin').read_bytes()
 rng=random.Random(0x952f758);counts=Counter();writecounts=Counter();endpoints=Counter();writes=[];unexpected=[];stops=set()
 backing=(C.c_uint8*SIZE)();u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map_ptr(RAM,SIZE,U.UC_PROT_ALL,C.addressof(backing));u.mem_map_ptr(RAM+SIZE,SIZE,U.UC_PROT_ALL,C.addressof(backing))
 def code(uc,pc,size,user):
  if pc in stops:uc.emu_stop()
 def memory(uc,access,a,n,value,user):
  a=RAM+((a-RAM)&0x1ffff);writes.append((a,n))
  if not any(lo<=a and a+n<=hi for lo,hi in [(STACK-256,STACK+8),(ACTOR,ACTOR+256),(0x40e860,0x40e862)]):unexpected.append((a,n));uc.emu_stop()
 u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,memory)
 def initial(side=0):
  b=bytearray(base);a=ACTOR;t=0x4139c8+side*128;w32(b,a+0x66,t);b[a-RAM]=side;b[a+1-RAM]=0x41
  b[t+0x16-RAM]=0;b[t+0x17-RAM]=255 if side else 0;b[t+0x18-RAM]=0;b[t+0x19-RAM]=0;b[t+0x6c-RAM]=255
  w16(b,t,0);w16(b,t+0x1a,0);w16(b,t+0x58,0);w16(b,t+0x24,1);w32(b,t+0x4c,0x4123c8+side*0xb00)
  w16(b,a+0x24,1);w16(b,a+0x60,0);w16(b,a+0x78,0xffff);w16(b,a+0x80,0xffff);w32(b,a+0x7a,0x412ec8);w16(b,a+0x88,0);w16(b,a+0xc2,0xffff);w16(b,a+0xbc,0);w16(b,a+0xba,0);w16(b,a+0xb8,4)
  w16(b,0x410090,0);w16(b,0x410126,0);w16(b,0x40fc4a,0);w16(b,0x411b88,0xffff);b[0x13b48]=0x80|(side<<6);w16(b,0x413b84,60)
  w32(b,0x413a74,0x412ec8);w32(b,0x413a78,0x412fc8);w32(b,0x4139f4,0x4123c8);w32(b,0x4139f8,0x4125c8)
  return b
 def setup(b,regs=None):
  u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
  for n in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(n)),0x00000000)
  for n in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(n)),0x1234abcd)
  u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A2,ACTOR);u.reg_write(K.UC_M68K_REG_A3,r32(b,ACTOR+0x66));u.reg_write(K.UC_M68K_REG_A5,0x410000);u.reg_write(K.UC_M68K_REG_A7,STACK)
  for k,v in (regs or {}).items():u.reg_write(getattr(K,'UC_M68K_REG_'+k),v&0xffffffff)
 def compare(name,entry,b,n,stopset=(),expected=0,value=None,regs=None,live=()):
  setup(b,regs);stops.clear();stops.update(stopset);writes.clear();unexpected.clear()
  try:u.emu_start(entry,RETURN,count=1000000)
  except U.UcError as e:raise AssertionError((name,counts[name],hex(entry),'original exception',hex(u.reg_read(K.UC_M68K_REG_PC)),str(e))) from e
  pc=u.reg_read(K.UC_M68K_REG_PC);assert pc==(expected or RETURN),(name,counts[name],hex(entry),'endpoint',hex(pc),hex(expected or RETURN))
  assert not unexpected,(name,counts[name],'unexpected',unexpected)
  actual=bytes(u.mem_read(RAM,SIZE));wanted=bytearray(n);wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
  if wanted!=actual:
   diff=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]];raise AssertionError((name,counts[name],hex(entry),'RAM',diff[:24]))
  if value is not None:
   got=tuple(u.reg_read(getattr(K,'UC_M68K_REG_'+key))&65535 for key in live)
   assert got==tuple(value),(name,counts[name],'return',got,value)
  if not expected:assert u.reg_read(K.UC_M68K_REG_A7)==STACK+4,(name,'SP')
  counts[name]+=1;writecounts[name]+=len(writes);endpoints[hex(pc)]+=1
 sources=[ROOT/f'logic/{name}.c' for name in ('recovered_ai','recovered_player','recovered_ball_control','recovered_geometry','recovered_movement','recovered_walk_animation')]
 with tempfile.TemporaryDirectory(prefix='powergoal-ai-') as td:
  so=Path(td)/'ai.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),*map(str,sources),'-o',str(so)],check=True)
  lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
  specs={
   'begin':([ptr,C.c_uint32,ptr],None),'reset_choices':([ptr,C.c_uint32],None),
   'accelerate':([ptr,C.c_uint32,C.c_uint16],None),'approach_speed':([ptr,C.c_uint32,C.c_uint16],None),
   'steer':([ptr,C.c_uint32],Polar),'near_action':([ptr,C.c_uint32,ptr,C.c_uint16,C.c_uint16],Action),
   'contact':([ptr,C.c_uint32,tab],C.c_uint16),'move':([ptr,C.c_uint32,Action,tab,tab,ptr],Action),
   'shot_available':([ptr,C.c_uint32,ptr],C.c_uint16),'shot_target':([ptr,C.c_uint32,tab,ptr],Polar),
   'wide_cross_available':([ptr,C.c_uint32],C.c_uint16),'cross_target':([ptr,C.c_uint32,tab,ptr],C.c_uint16),
   'pass_choice':([ptr,C.c_uint32,ptr],C.c_uint16),'pass_target':([ptr,C.c_uint32],C.c_uint16),
   'ahead_pass_target':([ptr,C.c_uint32,C.c_uint32,tab,ptr],C.c_uint16),'avoid_opponents':([ptr,C.c_uint32,ptr,C.c_uint16],C.c_uint16),
   'special':([ptr,C.c_uint32,ptr,Action],Action),'attack':([ptr,C.c_uint32,ptr,tab],Action)}
  for name,(args_,ret) in specs.items():f=getattr(lib,'powergoal_ai_'+name);f.argtypes=args_;f.restype=ret
  def buf(b):return (C.c_uint8*SIZE).from_buffer_copy(b)
  for team in range(43):
   for index in range(10):
    b=initial(team&1);t=r32(b,ACTOR+0x66);w16(b,t,team);w16(b,ACTOR+0x24,index);w16(b,0x40e860,rng.getrandbits(16));n=buf(b);lib.powergoal_ai_begin(n,ACTOR,program);compare('role_and_initialization',0x2f758,b,n,stopset={0x2f77e},expected=0x2f77e)
  for seed in [0,1,127,128,255,256,32767,32768,65535]+[rng.getrandbits(16) for _ in range(80)]:
   b=initial();w16(b,0x40e860,seed);n=buf(b);lib.powergoal_ai_reset_choices(n,ACTOR);compare('decision_reset',0x2f98a,b,n)
  words=[0,1,2,7,8,15,16,19,20,25,26,32,63,127,128,255,256,32767,32768,65535]
  for label,entry in [('accelerate',0x2fab6),('approach_speed',0x2fae8)]:
   for speed in words:
    for limit in words:
     b=initial();w16(b,ACTOR+0x88,speed);w16(b,ACTOR+0x44,rng.choice(words));n=buf(b);getattr(lib,'powergoal_ai_'+label)(n,ACTOR,limit);compare(label,entry,b,n,regs={'D2':limit})
  for angle in range(0,256,4):
   for x,y in [(0,4096),(-0x1ac1,4096),(-0x1ac0,4096),(0x1ac0,4096),(0x1ac1,4096),(0,0x37f),(0,0x380),(0,0x1c80),(0,0x1c81)]:
    for diff in (-128,-15,-14,0,14,15,127):
     b=initial();w16(b,ACTOR+6,x);w16(b,ACTOR+8,y);w16(b,ACTOR+0x5c,angle);w16(b,ACTOR+0xd8,(angle+diff)&255);n=buf(b);p=lib.powergoal_ai_steer(n,ACTOR);compare('direction_steering',0x302e0,b,n,value=(p.angle,p.distance),live=('D0','D1'))
  for angle in range(0,256,8):
   for dist in (0,1,255,256,511,512,767,768,1023,1024,65535):
    b=initial();n=buf(b);a=lib.powergoal_ai_near_action(n,ACTOR,program,angle,dist);compare('directional_contact_choice',0x30336,b,n,stopset=NEAR,expected=a.entry,regs={'D0':angle,'D1':dist})
  for side in (0,1):
   for flags in (1,0x21,0x41,0x61):
    for otherflags in (1,0x21,0x41,0x61):
     for dist in (0,1,0x4f,0x50,0x51,0x7f,0x80,0x81,0xbf,0xc0,0xc1):
      b=initial(side);b[ACTOR+1-RAM]=flags;b[0x12ec9]=otherflags;w16(b,ACTOR+0x78,0);w16(b,ACTOR+0x80,dist);w16(b,ACTOR+0x7e,rng.randrange(256));w16(b,ACTOR+0x5c,rng.randrange(256));w16(b,ACTOR+0x88,rng.choice(words));n=buf(b);v=lib.powergoal_ai_contact(n,ACTOR,q14);compare('near_opponent_displacement',0x50f0,b,n,value=(v,),live=('D0',))
  print('Initialization, speed, steering and contact:',sum(counts.values()),flush=True)
  for side in (0,1):
   for angle in range(256):
    for add in (-1,0,1):
     b=initial(side);t=r32(b,ACTOR+0x66);off=0x413bd0 if side else 0x413bcc;w16(b,off,angle);lim=struct.unpack_from('>H',rom,0x2feae+(((angle+8)&255)>>4)*2)[0];w16(b,off+2,lim+add);n=buf(b);v=lib.powergoal_ai_shot_available(n,ACTOR,program);compare('shot_distance_table',0x2fe82,b,n,value=(v,),live=('D0',))
   for x in (-8000,-7168,-6400,-4096,-3072,0,3072,4096,6400,7168,8000):
    for y in (0,0xa00,0xd00-1,0xd00,4096,0x1300,0x1301,0x1600,8192):
     for facing in (0,12,13,64,127,128,192,243,244,255):
      b=initial(side);w16(b,ACTOR+6,x);w16(b,ACTOR+8,y);w16(b,0x412e38,facing);w16(b,0x413938,facing);w16(b,0x40e860,rng.getrandbits(16));n=buf(b);v=lib.powergoal_ai_shot_target(n,ACTOR,q15,atan);compare('shot_angle_and_strength',0x2fece,b,n,value=(v.angle,v.distance),live=('D0','D1'))
     n=buf(b);v=lib.powergoal_ai_wide_cross_available(n,ACTOR);compare('wide_cross_gate',0x2ff98,b,n,value=(v,),live=('D0',));n=buf(b);v=lib.powergoal_ai_cross_target(n,ACTOR,q15,atan);compare('cross_target',0x2ffcc,b,n,value=(v,),live=('D0',))
  for side in (0,1):
   for team in range(43):
    for index in range(10):
     b=initial(side);t=r32(b,ACTOR+0x66);w16(b,t,team);w16(b,ACTOR+0x24,index);w16(b,t+0x58,rng.randrange(4));w16(b,0x40e860,rng.getrandbits(16));w16(b,ACTOR+0x78,rng.choice((0xffff,0)));w16(b,ACTOR+0x7e,rng.randrange(256))
     n=buf(b);v=lib.powergoal_ai_pass_choice(n,ACTOR,program);compare('pass_receiver_choice',0x30012,b,n,value=(v,),live=('D0',))
   for dist in [0,255,256,767,768,1023,1024,1025,3839,3840,65535]:
    for angle in range(0,256,16):
     b=initial(side);receiver=0x4125c8;w32(b,ACTOR+0xc8,receiver);w16(b,receiver+0x72,dist);w16(b,receiver+0x70,angle);w16(b,0x40e860,rng.getrandbits(16));n=buf(b);v=lib.powergoal_ai_pass_target(n,ACTOR);compare('pass_distance_and_direction',0x300b6,b,n,value=(v,),live=('D0',))
     n=buf(b);v=lib.powergoal_ai_ahead_pass_target(n,ACTOR,receiver,q15,atan);compare('ahead_pass_target',0x300f4,b,n,value=(v,),live=('D0',),regs={'A0':receiver})
   for angle in range(0,256,32):
    for x,y in [(-0x1981,4096),(-0x1980,4096),(0,4096),(0x1980,4096),(0x1981,4096),(0,0x500),(0,0x501),(0,0x1aff),(0,0x1b00),(-7000,100),(7000,8000)]:
     for seed in (0,1,255,256,65535):
      b=initial(side);w16(b,ACTOR+6,x);w16(b,ACTOR+8,y);w16(b,0x40e860,seed)
      for other in (0x412ec8,0x412fc8,0x4123c8,0x4125c8):w16(b,other+0x70,rng.randrange(256));w16(b,other+0x72,rng.choice((0,128,1024,8000)))
      n=buf(b);v=lib.powergoal_ai_avoid_opponents(n,ACTOR,program,angle);compare('opponent_avoidance_and_edges',0x30154,b,n,value=(v,),live=('D0',),regs={'D0':angle})
  print('Shot, pass and avoidance:',sum(counts.values()),flush=True)
  for entry in sorted(MOVE):
   for variant in range(160):
    b=initial(variant&1);w16(b,ACTOR+6,rng.randrange(-7200,7200));w16(b,ACTOR+8,rng.randrange(0,8192));w16(b,ACTOR+0x88,rng.randrange(50));w16(b,ACTOR+0x5c,rng.randrange(256));w16(b,ACTOR+0x5e,rng.randrange(256));w16(b,ACTOR+0x70,rng.randrange(256));w16(b,ACTOR+0x74,rng.randrange(256));w16(b,ACTOR+0x0c,rng.randrange(256));w16(b,0x408114,variant);w16(b,0x410090,3 if variant%5==0 else 0)
    if variant%3==0:b[ACTOR+0x61-RAM]=1+variant%3
    d0=rng.randrange(-7200,7200)&65535;d1=rng.randrange(0,8192);d2=rng.randrange(50)
    if entry==0x2f9f0:d0=0
    n=buf(b);out=lib.powergoal_ai_move(n,ACTOR,Action(entry,d0,d1,d2,0),q14,q15,atan)
    compare('shared_movement_'+hex(entry),entry,b,n,stopset={0x17aa4,0x14cd4}|ACTIONS,expected=out.entry,regs={'D0':d0,'D1':d1,'D2':d2},value=(out.d0,) if out.entry==0x17aa4 else None,live=('D0',))
  for variant in range(1600):
   b=initial(variant&1);t=r32(b,ACTOR+0x66);b[t+0x16-RAM]=variant%4;b[t+0x18-RAM]=255 if variant&4 else 0;b[ACTOR+1-RAM]=rng.choice((1,5,0x41,0x45));b[0x13b48]=rng.choice((0,0,0x80));b[ACTOR+0x29-RAM]=rng.choice((0xff,0xef,0xdf,0xcf,0xe7,0xed,0xe5,0xee,0xeb));b[ACTOR-RAM]|=rng.choice((0,2));w16(b,ACTOR+0x70,rng.randrange(256));w16(b,ACTOR+0x74,rng.randrange(256));w16(b,ACTOR+0x76,rng.choice((0,100,159,160,161,256,432,600)));w16(b,0x413bbc,rng.choice((0,7,8,48,79,80,160,300,368,384,528,592,700)));w16(b,0x413b68,rng.randrange(256));w16(b,0x413b74,rng.choice((-1,0,1)));w16(b,0x411b88,rng.choice((-1,0,1)))
   entry=0x2fb6a if variant&1 else 0x2fb9a;angle=rng.randrange(256);buttons=rng.choice((0xef,0xdf));n=buf(b);out=lib.powergoal_ai_special(n,ACTOR,program,Action(entry,angle,buttons,0,0));compare('aerial_action_choice',entry,b,n,stopset=SPECIAL,expected=out.entry,regs={'D0':angle,'D1':buttons})
  continuations=[(0,0),(0x40,0x30d04),(0x40,0x30d6e),(0x40,0x30e2c),(0x40,0x30f80),(0x40,0x31014),(0x50,0x31140),(0x50,0x33236),(0x30,0x2fa40),(0x20,0x311aa),(0x20,0x2fb0a)]
  for variant in range(2000):
   b=initial(variant&1);t=r32(b,ACTOR+0x66);state,cont=continuations[variant%len(continuations)];w16(b,ACTOR+0xbc,state);w32(b,ACTOR+0xbe,cont);w16(b,ACTOR+0xba,rng.choice((0,1,2,8,20,0xffff)));w16(b,ACTOR+0x8a,rng.randrange(3));w16(b,ACTOR+0x8c,rng.choice((1024,1088,1089,3000)));w16(b,ACTOR+0xd8,rng.randrange(256));w16(b,ACTOR+0x5c,rng.randrange(256));w16(b,ACTOR+6,rng.randrange(-7000,7001));w16(b,ACTOR+8,rng.randrange(400,7800));w16(b,ACTOR+0xb8,rng.randrange(10));w16(b,ACTOR+0x78,rng.choice((0,0xffff)));w16(b,ACTOR+0x80,rng.randrange(4000));w16(b,ACTOR+0x7e,rng.randrange(256));w16(b,0x40e860,rng.getrandbits(16));w16(b,0x408114,rng.getrandbits(16));w16(b,0x413b84,rng.randrange(500));w16(b,0x411b9c,rng.randrange(16));w16(b,ACTOR+0x76,rng.choice((0,9,10,11,100,256,400)));w16(b,0x411b88,rng.choice((-1,0,12,13,25)))
   b[t+0x16-RAM]=rng.choice((0,0,1));b[t+0x6c-RAM]=rng.choice((0,255));w16(b,t+0x1a,rng.randrange(7)*2);w16(b,t+0x24,rng.choice((0,1,1,5)));b[0x13b48]=rng.choice((0,0x80,0x80));b[ACTOR+1-RAM]=rng.choice((1,5,0x41,0x45));w16(b,ACTOR+0xc2,0 if variant%13==0 else -1)
   for off in (0x413bcc,0x413bd0):w16(b,off,rng.randrange(256));w16(b,off+2,rng.randrange(8000))
   n=buf(b);out=lib.powergoal_ai_attack(n,ACTOR,program,q15);compare('attacking_decisions',0x30c48,b,n,stopset=MOVE|ACTIONS|SPECIAL|{0x33236},expected=out.entry)
   if out.entry in (0x2f9f0,0x2fa30):assert (u.reg_read(K.UC_M68K_REG_D2)&65535)==out.d2,('attack speed',variant,out.entry,out.d2,u.reg_read(K.UC_M68K_REG_D2)&65535)
  print('Movement, special and attacking branches:',sum(counts.values()),flush=True)
  mame=[];directory=ROOT/'captures/ai-attack-movement-001';receipt=json.loads((directory/'run.json').read_text())
  for row in receipt['intervals']:
   index=row['update']-1;before=(directory/f'before{index:04d}-workram.bin').read_bytes();after=(directory/f'after{index:04d}-workram.bin').read_bytes();actor=row['before_registers']['A2'];n=buf(before);out=lib.powergoal_ai_attack(n,actor,program,q15)
   if out.entry in MOVE:out=lib.powergoal_ai_move(n,actor,out,q14,q15,atan)
   assert out.entry==row['after_registers']['PC'],('MAME entry',index,hex(out.entry),hex(row['after_registers']['PC']))
   wanted=bytearray(n);sp=row['before_registers']['SP'];wanted[sp-RAM-256:sp-RAM+4]=after[sp-RAM-256:sp-RAM+4]
   if wanted!=after:
    diff=[(hex(i+RAM),wanted[i],after[i]) for i in range(SIZE) if wanted[i]!=after[i]];raise AssertionError(('MAME RAM',index,diff[:25]))
   if out.entry==0x17aa4:assert out.d0==(row['after_registers']['D0']&65535)
   assert (directory/f'before{index:04d}-shared.bin').read_bytes()==(directory/f'after{index:04d}-shared.bin').read_bytes()
   mame.append({'update':index+1,'entry':hex(row['before_registers']['PC']),'end':hex(out.entry),'full_workram_except256_stack_and_return':True,'shared_sound_ram_unchanged':True})
 report={'passed':True,'program_sha256':SHA,'emulator':'Unicorn '+U.__version__,'cpu_model':'MC68020','seed':'0x952f758','original_instructions_patched':False,'original_instruction_cases':dict(counts),'total_cases_passed':sum(counts.values()),'memory_write_events':dict(writecounts),'unexpected_writes':0,'boundaries':dict(endpoints),'independent_mame':{'capture':'captures/ai-attack-movement-001','intervals':mame,'game_or_register_mutations':False},'sources_sha256':{str(x.relative_to(ROOT)):hashlib.sha256(x.read_bytes()).hexdigest() for x in sources+[ROOT/'logic/recovered_ai.h',Path(__file__)]},'scope':'Entire128KiB RAM outside256 bounded stack bytes and8-byte synthetic return region; original returned words and live boundary inputs when consumed; action execution, rendering and general scheduler remain separate.'}
 args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({k:v for k,v in report.items() if k not in ('sources_sha256','independent_mame')},indent=2))
if __name__=='__main__':main()
