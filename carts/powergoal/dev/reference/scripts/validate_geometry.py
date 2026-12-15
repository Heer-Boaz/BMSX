#!/usr/bin/env python3
"""Validate original integer angle/distance lookup against native C."""
import argparse,ctypes as C,hashlib,json,random,struct,subprocess,tempfile
from pathlib import Path
from validation_provenance import source_snapshot, verify_source_snapshot
ROOT=Path(__file__).resolve().parents[1]
class Polar(C.Structure):_fields_=[('angle',C.c_uint16),('distance',C.c_uint16)]
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--program',type=Path,required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
 import unicorn as U
 from unicorn import m68k_const as K
 rom=a.program.read_bytes()[:0x100000];sha=hashlib.sha256(rom).hexdigest()
 if sha!='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d':raise ValueError('Wrong program')
 atan=(C.c_uint8*513).from_buffer_copy(rom[0x2bcc2:0x2bec3]);cos=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
 u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(0x400000,0x20000)
 writes=[]
 def hook(uc,access,addr,size,value,data):
  if not (0x416ff8<=addr and addr+size<=0x417000):raise AssertionError(('write',hex(addr)))
  writes.append((addr,size))
 u.hook_add(U.UC_HOOK_MEM_WRITE,hook)
 values=(0,1,2,7,15,16,63,64,127,255,256,512,1024,7168,8192,0x7fff,0x8000,0x8001,0xffff)
 cases=[(x,y) for x in values for y in values]
 cases += [(x&65535,y&65535) for x in range(-32,33) for y in range(-32,33)]
 rng=random.Random(0x9502bc1c);cases += [(rng.getrandbits(16),rng.getrandbits(16)) for _ in range(4096)]
 sources=[ROOT/'logic/recovered_geometry.c'];source_hashes=source_snapshot(ROOT,sources,__file__)
 with tempfile.TemporaryDirectory() as t:
  so=Path(t)/'geometry.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
  lib=C.CDLL(str(so));f=lib.powergoal_distance_direction;f.argtypes=[C.c_uint16,C.c_uint16,C.POINTER(C.c_uint8),C.POINTER(C.c_int16)];f.restype=Polar
  direction=lib.powergoal_direction;direction.argtypes=[C.c_uint16,C.c_uint16,C.POINTER(C.c_uint8)];direction.restype=C.c_uint16
  for x,y in cases:
   expected=f(x,y,atan,cos);u.mem_write(0x417000,(0xff000).to_bytes(4,'big'));u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A7,0x417000);u.reg_write(K.UC_M68K_REG_D0,x);u.reg_write(K.UC_M68K_REG_D1,y)
   u.emu_start(0x2bc1c,0xff000,count=100)
   actual=(u.reg_read(K.UC_M68K_REG_D0)&65535,u.reg_read(K.UC_M68K_REG_D1)&65535)
   if direction(x,y,atan)!=actual[0]:raise AssertionError('Direction-only C API disagrees')
   if actual!=(expected.angle,expected.distance) or u.reg_read(K.UC_M68K_REG_PC)!=0xff000:raise AssertionError((hex(x),hex(y),actual,(expected.angle,expected.distance),hex(u.reg_read(K.UC_M68K_REG_PC))))
 report={'passed':True,'program_sha256':sha,'cases_passed':len(cases),'entries':['0x2bc1c','0x2bc3a'],'compared':['direction D0.w','distance D1.w'],'all_write_events_bounded_to_stack':True,'memory_write_events':len(writes),'table_sha256':hashlib.sha256(bytes(atan)).hexdigest(),'scope':'Original integer lookup/arithmetic including zero vector, octants and signed-word edge cases; not host atan2/sqrt approximation','sources_sha256':verify_source_snapshot(ROOT,source_hashes),'sources_unchanged_during_run':True}
 a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main()
