#!/usr/bin/env python3
"""Capture an unchanged announcement tilemap draw in an ordinarily entered match."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
from validate_gameplay import parse_registers,verify_return
ROOT=Path(__file__).resolve().parents[1]
REGS=('pc','sr','d0','d1','d2','d3','d4','d5','d6','d7','a0','a1','a2','a3','a4','a5','a6','sp')
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mame',required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--kind',choices=('goal_draw','kickoff_glyph','kickoff_narrow'),default='goal_draw');p.add_argument('--timeout',type=int,default=150);args=p.parse_args();out=args.out.resolve()
 if out.exists() and any(out.iterdir()):raise ValueError('Use an empty output directory')
 for name in ('config','nvram'):(out/name).mkdir(parents=True,exist_ok=True)
 def regs(label):return 'printf "'+label+' '+' '.join(n.upper()+'=%08X' for n in REGS)+'\\n",'+','.join(REGS)
 condition='a1==4923e' if args.kind=='goal_draw' else '(w@410162==9)||(w@410162==fff7)'
 if args.kind=='kickoff_narrow':condition='(a1==410094)&&('+condition+')'
 lines=['focus maincpu','g','bpset 3664,'+condition,'g',regs('BEFORE'),'save before-workram.bin,400000:maincpu,20000','save before-video.bin,610000:maincpu,20000','temp0=sp','temp1=d@sp','bpclear','bpset temp1,sp==temp0+4','g',regs('AFTER'),'save after-workram.bin,400000:maincpu,20000','save after-video.bin,610000:maincpu,20000','quit','']
 script=out/'probe.debug';script.write_text('\n'.join(lines));lua=ROOT/'mame/announcement_probe.lua'
 command=[args.mame,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-autoboot_delay','0','-autoboot_script',str(lua),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out)]
 settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_ANNOUNCEMENT_DIR':str(out)}
 receipt={'arguments':command,'kind':args.kind,'environment_overrides':settings,'script_sha256':hashlib.sha256(script.read_bytes()).hexdigest(),'lua_sha256':hashlib.sha256(lua.read_bytes()).hexdigest(),'mutations':'No game memory/register changes. Twelve ordinary coin/start/button input events are recorded in inputs.csv.'}
 try:
  with (out/'mame.log').open('w') as log:r=subprocess.run(command,cwd=out,env={**os.environ,**settings},stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
  if r.returncode:raise RuntimeError('MAME failed; see mame.log')
  before=parse_registers(out/'debug.log','BEFORE');after=parse_registers(out/'debug.log','AFTER');boundary=verify_return(before,after,(out/'before-workram.bin').read_bytes(),0x3664)
  receipt.update(exit_code=r.returncode,before_registers=before,after_registers=after,return_boundary=boundary,complete=True)
  receipt['sha256']={name:hashlib.sha256((out/name).read_bytes()).hexdigest() for name in ('before-workram.bin','after-workram.bin','before-video.bin','after-video.bin','debug.log','probe.debug','inputs.csv')}
 except Exception as error:receipt.update(complete=False,error=str(error));raise
 finally:(out/'run.json').write_text(json.dumps(receipt,indent=2)+'\n')
 print(json.dumps({'complete':True,'kind':args.kind,'before':before,'boundary':boundary},indent=2))
if __name__=='__main__':main()
