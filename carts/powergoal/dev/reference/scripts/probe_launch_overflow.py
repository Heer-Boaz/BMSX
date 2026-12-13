#!/usr/bin/env python3
"""MAME arithmetic fixture for a DIVS.L overflow that crashes Unicorn2.1.4.

This is deliberately modified input state, not an observed gameplay scenario.
The original launch instructions are unmodified. All changes are recorded.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
from validate_gameplay import parse_registers,verify_return
ROOT=Path(__file__).resolve().parents[1]
REGS=('pc','sr','d0','d1','d2','d3','d4','d5','d6','d7','a0','a1','a2','a3','a4','a5','a6','sp')
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mame',default='mame');p.add_argument('--rom-dir',type=Path,required=True);p.add_argument('--out',type=Path,required=True);a=p.parse_args()
 out=a.out.resolve()
 if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
 for name in ('config','nvram'):(out/name).mkdir(parents=True,exist_ok=True)
 exe=shutil.which(a.mame)
 if not exe:raise ValueError('MAME not found')
 def regs(label):return 'printf "'+label+' '+' '.join(n.upper()+'=%08X' for n in REGS)+'\\n",'+','.join(REGS)
 commands=['focus maincpu','g','bpset 2b0f0','g','d0=80','d1=ffff','d2=1','w@413b52=8000',regs('BEFORE'),'save before-workram.bin,400000:maincpu,20000','temp0=sp','temp1=d@sp','bpclear','bpset temp1,sp==temp0+4','g',regs('AFTER'),'save after-workram.bin,400000:maincpu,20000','quit','']
 script=out/'probe.debug';script.write_text('\n'.join(commands))
 command=[exe,'pwrgoal','-rompath',str(a.rom_dir.resolve()),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-autoboot_delay','0','-autoboot_script',str(ROOT/'mame/trace_window.lua'),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram')]
 env=os.environ.copy();settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':'1560','PWRGOAL_TRACE_DIR':str(out)};env.update(settings)
 receipt={'arguments':command,'environment_overrides':settings,'fixture_mutations':{'D0':'0x80','D1':'0xffff','D2':'0x1','word413b52':'0x8000'},'original_instruction_mutations':False,'scope':'Synthetic signed-division overflow, not natural gameplay'}
 try:
  with (out/'mame.log').open('w') as log:r=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=60)
  assert r.returncode==0
  before=parse_registers(out/'debug.log','BEFORE');after=parse_registers(out/'debug.log','AFTER')
  receipt['return']=verify_return(before,after,(out/'before-workram.bin').read_bytes(),0x2b0f0)
  receipt.update(complete=True,before_registers=before,after_registers=after)
  receipt['hashes']={name:hashlib.sha256((out/name).read_bytes()).hexdigest() for name in ('probe.debug','before-workram.bin','after-workram.bin')}
 except Exception as e:receipt.update(complete=False,error=str(e));raise
 finally:(out/'run.json').write_text(json.dumps(receipt,indent=2)+'\n')
 print(json.dumps({'complete':True,'return':receipt['return'],'mutations':receipt['fixture_mutations']},indent=2))
if __name__=='__main__':main()
