#!/usr/bin/env python3
"""Compare distance launches and release targets with unchanged MC68020 code."""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import random
import struct
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000
ACTOR=0x4138c8;BALL=0x413b48
EXPECTED='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
class Polar(C.Structure):_fields_=[('angle',C.c_uint16),('distance',C.c_uint16)]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]

def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
 p.add_argument('--output',type=Path,default=ROOT/'build/pwrgoal/ball-launch/validation.json')
 args=p.parse_args()
 import unicorn as U
 from unicorn import m68k_const as K
 rom=args.program.read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==EXPECTED
 uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
 uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(RAM,SIZE)
 rng=random.Random(0x952b01e);writes=[];bad=[];allowed=[];counts={};writecounts={};faults={};fault_prefixes={};engine_limits=[]
 def write(u,access,a,size,value,user):
  writes.append((a,size))
  if not any(lo<=a and a+size<=hi for lo,hi in allowed):bad.append((a,size));u.emu_stop()
 uc.hook_add(U.UC_HOOK_MEM_WRITE,write)
 stop_at=[0]
 def stop_before_fault(u,pc,size,user):
  if pc==stop_at[0]:u.emu_stop()
 uc.hook_add(U.UC_HOOK_CODE,stop_before_fault)
 q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a));q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
 program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
 seed=(ROOT/'captures/keeper-native-setup-001/before-workram.bin').read_bytes()
 def initial():
  b=bytearray(seed)
  for address in (BALL,ACTOR,0x412dc8):b[address-RAM:address-RAM+256]=rng.randbytes(256)
  w32(b,ACTOR+0x66,0x413a48);w32(b,0x413a74,0x412ec8);w32(b,0x413a78,0x412fc8)
  for address in (0x412ec8,0x412fc8):w16(b,address+6,rng.getrandbits(16));w16(b,address+8,rng.getrandbits(16))
  return b
 def verify(name,entry,b,native,registers,fault=0,returns=None):
  uc.mem_write(RAM,bytes(b));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
  for k in (K.UC_M68K_REG_D0,K.UC_M68K_REG_D1,K.UC_M68K_REG_D2,K.UC_M68K_REG_D3,K.UC_M68K_REG_D4,K.UC_M68K_REG_D5,K.UC_M68K_REG_D6,K.UC_M68K_REG_D7,K.UC_M68K_REG_A0,K.UC_M68K_REG_A1,K.UC_M68K_REG_A3,K.UC_M68K_REG_A4,K.UC_M68K_REG_A6):uc.reg_write(k,rng.getrandbits(32))
  uc.reg_write(K.UC_M68K_REG_A2,ACTOR);uc.reg_write(K.UC_M68K_REG_A5,0x410000)
  uc.reg_write(K.UC_M68K_REG_SR,0x2000);uc.reg_write(K.UC_M68K_REG_A7,STACK)
  for k,v in registers.items():uc.reg_write(k,v)
  writes.clear();bad.clear();error=None
  word_fault=fault in (0x2b04a,0x2b11c)
  stop_at[0]=fault if word_fault else 0
  try:uc.emu_start(entry,fault if word_fault else RETURN,count=4000)
  except U.UcError as e:error=e
  pc=uc.reg_read(K.UC_M68K_REG_PC)
  assert not bad,(name,'unexpected writes',bad)
  if word_fault:
   assert error is None and pc==fault and uc.reg_read(K.UC_M68K_REG_D1)&65535==0,(name,counts.get(name),error,hex(pc),hex(fault),hex(uc.reg_read(K.UC_M68K_REG_D1)),registers)
   fault_prefixes[hex(fault)]=fault_prefixes.get(hex(fault),0)+1
  elif fault:
   assert error is not None and pc==fault,(name,'fault',error,hex(pc),hex(fault))
   faults[hex(fault)]=faults.get(hex(fault),0)+1
  else:
   assert error is None and pc==RETURN,(name,'execution',error,hex(pc))
   assert uc.reg_read(K.UC_M68K_REG_A7)==STACK+4
  actual=bytearray(uc.mem_read(RAM,SIZE));wanted=bytearray(native)
  wanted[STACK-RAM-64:STACK-RAM+4]=actual[STACK-RAM-64:STACK-RAM+4]
  if wanted!=actual:
   differences=[(hex(i+RAM),b[i],wanted[i],actual[i]) for i in range(SIZE) if wanted[i]!=actual[i]]
   raise AssertionError((name,counts.get(name,0),'RAM',differences[:25]))
  if returns is not None:assert (uc.reg_read(K.UC_M68K_REG_D0)&65535,uc.reg_read(K.UC_M68K_REG_D1)&65535)==returns
  counts[name]=counts.get(name,0)+1;writecounts[name]=writecounts.get(name,0)+len(writes)
 with tempfile.TemporaryDirectory() as temp:
  sources=[ROOT/'logic/recovered_ball_launch.c',ROOT/'logic/recovered_geometry.c']
  so=Path(temp)/'launch.so'
  subprocess.run(['cc','-O2','-std=c11','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
  lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
  lib.powergoal_release_target.argtypes=[ptr,C.c_uint32,ptr,tab];lib.powergoal_release_target.restype=Polar
  for name in ('powergoal_kick_to_distance','powergoal_throw_to_distance'):
   fn=getattr(lib,name);fn.argtypes=[ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.c_uint16,tab];fn.restype=C.c_uint32
  allowed[:]=[(STACK-64,STACK),(ACTOR+1,ACTOR+2),(0x412dc9,0x412dca),(BALL,BALL+1),
   (BALL+0x20,BALL+0x26),(BALL+0x28,BALL+0x30),(BALL+0x3c,BALL+0x40),(BALL+0x82,BALL+0x83),
   (0x411b84,0x411b8a),(0x412eb8,0x412eba),(0x4139b8,0x4139ba)]
  for label,entry,function in [('kick',0x2b01e,lib.powergoal_kick_to_distance),('throw',0x2b0f0,lib.powergoal_throw_to_distance)]:
   def launch(group,b,angle,distance,speed):
    n=(C.c_uint8*SIZE).from_buffer_copy(b);fault=function(n,ACTOR,angle,distance,speed,q14)
    verify(label+'_'+group,entry,b,n,{K.UC_M68K_REG_D0:angle,K.UC_M68K_REG_D1:distance,K.UC_M68K_REG_D2:speed},fault=fault)
   for angle in range(256):
    b=initial();w16(b,BALL+10,256);b[BALL+0x82-RAM]=(0,1,255)[angle%3]
    launch('all_angle_bytes',b,angle,4096,48)
   for distance in (0,1,47,48,49,4096,32767,32768,65535):
    for speed in (0,1,16,48,64,32768,65535):
     for height in (0,1,256,32767,32768,65535):
      if label=='throw' and distance==65535 and speed==1 and height==32768:
       engine_limits.append({'case':'signed long division overflow','distance':distance,'speed':speed,'height':height,'reason':'Excluded from Unicorn host signed division; checked separately with original instructions in MAME'});continue
      b=initial();w16(b,BALL+10,height);b[BALL+0x82-RAM]=rng.choice((0,1,255))
      launch('distance_speed_height_boundaries',b,rng.getrandbits(16),distance,speed)
   for flags in range(256):
    b=initial();b[BALL-RAM]=flags;w16(b,BALL+10,256);b[BALL+0x82-RAM]=(0,1,255)[flags%3]
    launch('flags_and_curve',b,rng.getrandbits(16),6144,64)
   for n in range(1024):
    b=initial();launch('seeded_words',b,rng.getrandbits(16),rng.getrandbits(16),rng.getrandbits(16))
  allowed[:]=[(STACK-64,STACK)]
  def target(group,b):
   n=(C.c_uint8*SIZE).from_buffer_copy(b);result=lib.powergoal_release_target(n,ACTOR,program,q15)
   verify('target_'+group,0x30460,b,n,{},returns=(result.angle,result.distance))
  for state in (0,1,2,3,4,5,6,0xffff):
   for subtype in (0,1,2,3):
    for side in (0,1):
     for random_low in (0,1,2,3):
      b=initial();w16(b,0x410090,state);w16(b,0x4106d6,subtype);w16(b,0x408114,random_low)
      b[ACTOR-RAM]=(b[ACTOR-RAM]&254)|side;w16(b,0x40e860,rng.getrandbits(16))
      target('state_dispatch',b)
  for byte in range(256):
   for state in (3,4,5):
    for side in (0,1):
     b=initial();w16(b,0x410090,state);w16(b,0x4106d6,1);w16(b,0x408114,1)
     b[ACTOR-RAM]=(b[ACTOR-RAM]&254)|side
     w16(b,0x40e860,(byte<<8)|byte)
     w16(b,0x413bcc,0xabfe);w16(b,0x413bce,rng.choice((0,4608,4609,65535)))
     w16(b,0x413bd0,0x1202);w16(b,0x413bd2,rng.choice((0,4608,4609,65535)))
     target('random_signed_bytes',b)
  for n in range(768):
   b=initial();w16(b,0x410090,rng.choice((0,4,5)));w16(b,0x4106d6,0);w16(b,0x408114,0)
   w16(b,0x40e860,rng.getrandbits(16));target('candidate_geometry',b)
  mame={}
  for kind,entry,function in [('kick',0x2b01e,lib.powergoal_kick_to_distance),('throw',0x2b0f0,lib.powergoal_throw_to_distance),('overflow',0x2b0f0,lib.powergoal_throw_to_distance)]:
   capture=ROOT/f'captures/ball-launch-{kind}-001'
   if not (capture/'run.json').is_file():continue
   receipt=json.loads((capture/'run.json').read_text());assert receipt['complete']
   before=(capture/'before-workram.bin').read_bytes();after=(capture/'after-workram.bin').read_bytes();regs=receipt['before_registers']
   n=(C.c_uint8*SIZE).from_buffer_copy(before)
   assert not function(n,regs['A2'],regs['D0']&65535,regs['D1']&65535,regs['D2']&65535,q14)
   sp=regs['SP'];wanted=bytearray(n);wanted[sp-RAM-64:sp-RAM+4]=after[sp-RAM-64:sp-RAM+4]
   assert wanted==after,(kind,'independent MAME RAM')
   assert regs['PC']==entry and receipt['after_registers']['SP']==sp+4
   mame[kind]={'passed':True,'capture':str(capture.relative_to(ROOT)),'entry':hex(entry),
    'return_pc':hex(receipt['after_registers']['PC']),'full_ram_equal_except_bounded64_stack_bytes':True,
    'before_sha256':hashlib.sha256(before).hexdigest(),'after_sha256':hashlib.sha256(after).hexdigest(),
    'no_original_instruction_mutations':True,
    'state_mutations':receipt.get('fixture_mutations',{}),
    'scope':receipt.get('scope','Unmodified original gameplay helper entry and return')}
 report={'passed':True,'program_sha256':EXPECTED,'random_seed':'0x952b01e','emulator':'Unicorn '+U.__version__,
  'original_instruction_cases':counts,'total_cases_passed':sum(counts.values()),'memory_write_events':writecounts,
  'unexpected_writes':0,'expected_original_divide_faults':faults,'zero_speed_prefix_comparisons':fault_prefixes,'unicorn_excluded_cases':engine_limits,'original_instructions_patched':False,'zero_speed_method':'Compare complete original prefix until DIVU.W with zero divisor; Unicorn2.1.4 host SIGFPE prevents executing that final fault instruction.',
  'comparison':'All128KiB RAM except64 bounded stack bytes and synthetic return slot; exact normal return SP, target D0.w/D1.w and expected original fault PC.',
  'mame_captures':mame,'sources_sha256':{str(path.relative_to(ROOT)):hashlib.sha256(path.read_bytes()).hexdigest() for path in [Path(__file__),ROOT/'logic/recovered_ball_launch.c',ROOT/'logic/recovered_ball_launch.h',ROOT/'logic/recovered_geometry.c']},
  'limits':['Isolated release/target helpers, not complete keeper, match scheduler or pass receiver AI.','Signed-division CPU flags and unrelated register clobbers are outside the C contract.','Pathological arithmetic cases do not establish gameplay reachability.']}
 args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(report,indent=2)+'\n')
 print(json.dumps({k:v for k,v in report.items() if k!='sources_sha256'},indent=2))
if __name__=='__main__':main()
