#!/usr/bin/env python3
"""Capture original match helpers, including the live kickoff preparation."""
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
KINDS={'formation':(0x2d662,0,None),'kickoff':(0x10754,0x107a2,None),
       'goal_setup':(0xca22,0xca7a,'(b@413b48&1)==0'),
       'kickoff_sequence':(0x10748,0x14ba8,None)}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mame',default='mame')
    p.add_argument('--rom-dir',type=Path,default=ROOT/'roms');p.add_argument('--kind',choices=KINDS,required=True)
    p.add_argument('--out',type=Path,required=True);p.add_argument('--frame',type=int,default=1000);p.add_argument('--timeout',type=int,default=90)
    a=p.parse_args();out=a.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    exe=shutil.which(a.mame)
    if exe is None:raise ValueError('MAME executable not found')
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    def regs(label):return 'printf "'+label+' '+' '.join(n.upper()+'=%08X' for n in REGS)+'\\n",'+','.join(REGS)
    entry,end,condition=KINDS[a.kind]
    commands=['focus maincpu','g',f'bpset {entry:x}'+(','+condition if condition else ''),'g',regs('BEFORE'),
              'save before-workram.bin,400000:maincpu,20000','temp0=sp','temp1=d@sp','bpclear',
              f'bpset {end:x},sp==temp0' if end else 'bpset temp1,sp==temp0+4',
              'g',regs('AFTER'),'save after-workram.bin,400000:maincpu,20000','quit','']
    if a.kind=='kickoff_sequence':
        commands=['focus maincpu','g','bpset 10748','g','temp2=a2','temp3=a6','bpclear']
        for update in range(40):
            if update:commands+=['bpset 107a4,a2==temp2 && a6==temp3','g','bpclear']
            commands+=[regs(f'BEFORE{update:04d}'),f'save before-{update:04d}-workram.bin,400000:maincpu,20000',
                f'save before-{update:04d}-shared.bin,c00000:maincpu,800',
                'bpset 107e6,a2==temp2 && a6==temp3',
                'bpset 14ba8,a2==temp2 && a6==temp3','g','bpclear',
                regs(f'AFTER{update:04d}'),f'save after-{update:04d}-workram.bin,400000:maincpu,20000',
                f'save after-{update:04d}-shared.bin,c00000:maincpu,800']
        commands+=['quit','']
    script=out/'probe.debug';script.write_text('\n'.join(commands))
    command=[exe,'pwrgoal','-rompath',str(a.rom_dir.resolve()),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
             '-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-autoboot_delay','0','-autoboot_script',str(ROOT/'mame/trace_window.lua'),
             '-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':str(a.frame),'PWRGOAL_TRACE_DIR':str(out)}
    env=os.environ.copy();env.update(settings)
    receipt={'arguments':command,'kind':a.kind,'environment_overrides':settings,'script_sha256':hashlib.sha256(script.read_bytes()).hexdigest(),
             'mutations':'No game memory, registers or input changed; debugger breakpoints/temporaries only'}
    try:
        with (out/'mame.log').open('w') as log:r=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=a.timeout)
        if r.returncode:raise RuntimeError('MAME failed; see mame.log')
        if a.kind=='kickoff_sequence':
            intervals=[]
            for update in range(40):
                before=parse_registers(out/'debug.log',f'BEFORE{update:04d}');after=parse_registers(out/'debug.log',f'AFTER{update:04d}')
                assert before['PC']==(0x10748 if update==0 else 0x107a4)
                assert after['PC']==(0x107e6 if update<39 else 0x14ba8)
                assert before['SP']==after['SP'] and before['A2']==after['A2'] and before['A6']==after['A6']
                intervals.append({'update':update+1,'before_registers':before,'after_registers':after,
                    'before_sha256':hashlib.sha256((out/f'before-{update:04d}-workram.bin').read_bytes()).hexdigest(),
                    'after_sha256':hashlib.sha256((out/f'after-{update:04d}-workram.bin').read_bytes()).hexdigest(),
                    'before_shared_sha256':hashlib.sha256((out/f'before-{update:04d}-shared.bin').read_bytes()).hexdigest(),
                    'after_shared_sha256':hashlib.sha256((out/f'after-{update:04d}-shared.bin').read_bytes()).hexdigest()})
            checked={'entry_pc':hex(entry),'end_pc':hex(end),'stack_pointer_unchanged_per_interval':True,'intervals':40,'draw_updates':39}
            receipt.update(exit_code=r.returncode,intervals=intervals,return_boundary=checked,complete=True)
            receipt['sha256']={name:hashlib.sha256((out/name).read_bytes()).hexdigest() for name in ('debug.log','probe.debug')}
        else:
            before=parse_registers(out/'debug.log','BEFORE');after=parse_registers(out/'debug.log','AFTER')
        if a.kind!='kickoff_sequence' and end:
            assert before['PC']==entry and after['PC']==end and before['SP']==after['SP']
            checked={'entry_pc':hex(entry),'end_pc':hex(end),'stack_pointer_unchanged':True}
        elif a.kind!='kickoff_sequence':checked=verify_return(before,after,(out/'before-workram.bin').read_bytes(),entry)
        if a.kind!='kickoff_sequence':
            receipt.update(exit_code=r.returncode,before_registers=before,after_registers=after,return_boundary=checked,complete=True)
            receipt['sha256']={name:hashlib.sha256((out/name).read_bytes()).hexdigest() for name in ('before-workram.bin','after-workram.bin','debug.log','probe.debug')}
    except Exception as error:receipt.update(complete=False,error=str(error));raise
    finally:(out/'run.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps({'kind':a.kind,'boundary':checked,'before':before,'after':after},indent=2))
if __name__=='__main__':main()
