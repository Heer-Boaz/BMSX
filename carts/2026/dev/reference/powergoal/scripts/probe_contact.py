#!/usr/bin/env python3
"""Capture a real fast-fielder collection and its explicit scheduler boundary."""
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
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--mame',default='mame');p.add_argument('--rom-dir',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True);p.add_argument('--frame',type=int,default=1560)
    p.add_argument('--timeout',type=int,default=120)
    a=p.parse_args();out=a.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    exe=shutil.which(a.mame)
    if exe is None:raise ValueError('MAME executable not found')
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    def regs(label):return 'printf "'+label+' '+' '.join(n.upper()+'=%08X' for n in REGS)+'\\n",'+','.join(REGS)
    commands=['focus maincpu','g','bpset 2ab96','g',regs('BEFORE'),'save before-workram.bin,400000:maincpu,20000',
      'temp0=sp','temp1=d@sp','bpclear','bpset b8a','g',regs('CALLBACK_BEFORE'),
      'save callback-before-workram.bin,400000:maincpu,20000','temp2=sp','temp3=d@sp','bpclear','bpset temp3,sp==temp2+4','g',
      regs('CALLBACK_AFTER'),'save callback-after-workram.bin,400000:maincpu,20000','bpclear','bpset temp1,sp==temp0+4','g',
      regs('AFTER'),'save after-workram.bin,400000:maincpu,20000','quit','']
    script=out/'probe.debug';script.write_text('\n'.join(commands))
    command=[exe,'pwrgoal','-rompath',str(a.rom_dir.resolve()),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
      '-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-autoboot_delay','0','-autoboot_script',str(ROOT/'mame/trace_window.lua'),
      '-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    env=os.environ.copy();settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':str(a.frame),'PWRGOAL_TRACE_DIR':str(out)};env.update(settings)
    receipt={'arguments':command,'environment_overrides':settings,'script_sha256':hashlib.sha256(script.read_bytes()).hexdigest(),
      'mutations':'No game RAM/register/input mutations; breakpoints and debugger temporaries only',
      'scope':'Fast-contact collection branch0x2ab96 through original team-scan return. Its prefix from0x2aa74 has only read RAM. Scheduler callback0xb8a is separately bracketed.'}
    try:
        with (out/'mame.log').open('w') as log:result=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=a.timeout)
        receipt['exit_code']=result.returncode
        if result.returncode:raise RuntimeError('MAME failed; see mame.log')
        for label in ('BEFORE','CALLBACK_BEFORE','CALLBACK_AFTER','AFTER'):receipt[label.lower()+'_registers']=parse_registers(out/'debug.log',label)
        before=receipt['before_registers'];after=receipt['after_registers']
        receipt['return']=verify_return(before,after,(out/'before-workram.bin').read_bytes(),0x2ab96)
        receipt['callback_return']=verify_return(receipt['callback_before_registers'],receipt['callback_after_registers'],(out/'callback-before-workram.bin').read_bytes(),0xb8a)
        receipt['files_sha256']={name:hashlib.sha256((out/name).read_bytes()).hexdigest() for name in ('before-workram.bin','after-workram.bin','callback-before-workram.bin','callback-after-workram.bin','debug.log','probe.debug')}
        receipt['complete']=True
    except Exception as error:receipt.update(complete=False,error=str(error));raise
    finally:(out/'run.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt,indent=2))

if __name__=='__main__':main()
