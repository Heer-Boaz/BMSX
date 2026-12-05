#!/usr/bin/env python3
"""Capture real field/goal and all-actor ball-relation boundaries in MAME."""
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
KINDS={
 'relations':(0x2b924,None,None),
 'goal_award':(0xc9ca,None,(0xca22,0xcc30)),
 'goal_line':(0x2b2aa,'(w@(a2+6)>1c00)&&(w@(a2+6)<e400)&&(w@(a2+8)>=d30)&&(w@(a2+8)<=12d0)&&(w@(a2+a)<=250)&&((b@(a2+1)&20)==0)',None),
 'field':(0x2b2aa,None,None),
}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mame',default='mame')
    p.add_argument('--rom-dir',type=Path,default=ROOT/'roms');p.add_argument('--kind',choices=KINDS,required=True)
    p.add_argument('--out',type=Path,required=True);p.add_argument('--frame',type=int,default=1560);p.add_argument('--timeout',type=int,default=90)
    a=p.parse_args();out=a.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    exe=shutil.which(a.mame)
    if exe is None:raise ValueError('MAME executable not found')
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    def regs(label):return 'printf "'+label+' '+' '.join(n.upper()+'=%08X' for n in REGS)+'\\n",'+','.join(REGS)
    entry,condition,ends=KINDS[a.kind]
    commands=['focus maincpu','g',f'bpset {entry:x}'+(','+condition if condition else ''),'g',regs('BEFORE'),'save before-workram.bin,400000:maincpu,20000','temp0=sp','temp1=d@sp','bpclear']
    if ends:commands.extend(f'bpset {end:x},sp==temp0' for end in ends)
    else:commands.append('bpset temp1,sp==temp0+4')
    commands+=['g',regs('AFTER'),'save after-workram.bin,400000:maincpu,20000','quit','']
    script=out/'probe.debug';script.write_text('\n'.join(commands))
    command=[exe,'pwrgoal','-rompath',str(a.rom_dir.resolve()),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-autoboot_delay','0','-autoboot_script',str(ROOT/'mame/trace_window.lua'),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':str(a.frame),'PWRGOAL_TRACE_DIR':str(out)}
    env=os.environ.copy();env.update(settings)
    receipt={'arguments':command,'kind':a.kind,'environment_overrides':settings,'script_sha256':hashlib.sha256(script.read_bytes()).hexdigest(),'mutations':'No game memory, registers or input changed; debugger breakpoints/temporaries only'}
    try:
        with (out/'mame.log').open('w') as log:r=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=a.timeout)
        if r.returncode:raise RuntimeError('MAME failed; see mame.log')
        before=parse_registers(out/'debug.log','BEFORE');after=parse_registers(out/'debug.log','AFTER')
        if ends:
            assert before['PC']==entry and after['PC'] in ends and before['SP']==after['SP']
            checked={'entry_pc':hex(entry),'end_pc':hex(after['PC']),'stack_pointer_unchanged':True}
        else:checked=verify_return(before,after,(out/'before-workram.bin').read_bytes(),entry)
        receipt.update(exit_code=r.returncode,before_registers=before,after_registers=after,return_boundary=checked,complete=True)
        receipt['sha256']={name:hashlib.sha256((out/name).read_bytes()).hexdigest() for name in ('before-workram.bin','after-workram.bin','debug.log','probe.debug')}
    except Exception as error:receipt.update(complete=False,error=str(error));raise
    finally:(out/'run.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps({'kind':a.kind,'boundary':checked,'before':before,'after':after},indent=2))
if __name__=='__main__':main()
