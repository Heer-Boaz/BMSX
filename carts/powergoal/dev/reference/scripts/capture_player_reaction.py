#!/usr/bin/env python3
"""Capture naturally reached player reaction16b66, without game mutation.

Records every original yield until its explicit reset jump to14ba8.
Only debugger breakpoints/temporaries change; attract-mode input is untouched.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from capture_ai import registers,save
from validate_gameplay import parse_registers

ROOT=Path(__file__).resolve().parents[1]
ENTRIES=(0x16b66,)
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--frame',type=int,default=1000);ap.add_argument('--timeout',type=int,default=180)
    ap.add_argument('--entry',type=lambda x:int(x,0),choices=ENTRIES)
    args=ap.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    exe=shutil.which(args.mame)
    if exe is None:raise ValueError('MAME executable not found')
    exe=str(Path(exe).resolve())
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    commands=['focus maincpu','g']
    for pc in ((args.entry,) if args.entry else ENTRIES):commands.append(f'bpset {pc:x}')
    commands+=['g','temp1=d@sp','temp2=a2','temp3=a6','bpclear']
    finish=';'.join(save('FINISHED')+['quit'])
    for update in range(400):
        if update:commands+=['bpset temp0,a2==temp2 && a6==temp3','g','bpclear']
        commands+=save(f'BEFORE{update:04d}')
        commands+=[f'bpset 14ba8,a2==temp2 && a6==temp3,{{{finish}}}', 'bpset 974,a2==temp2 && a6==temp3']
        body='printf "BODY HELPER=000179C4 TABLE=%08X POSE=%04X X=%04X Y=%04X Z=%04X FACING=%04X\\n",a3,d5&ffff,w@(a2+6),w@(a2+8),w@(a2+a),w@(a2+5e);g'
        prone='printf "BODY HELPER=00017A3A TABLE=%08X POSE=%04X X=%04X Y=%04X Z=0000 FACING=%04X\\n",a3,d5&ffff,w@(a2+6),w@(a2+8),w@(a2+5e);g'
        recovery='printf "BODY HELPER=00017368 TABLE=%08X POSE=%04X X=%04X Y=%04X Z=0000 FACING=%04X\\n",a3,d5&ffff,d2&ffff,d3&ffff,w@(a2+5e);g'
        shadow='printf "SHADOW OFFSET=%04X X=%04X Y=%04X\\n",d5&ffff,w@(a2+6),w@(a2+8);g'
        sound='printf "SOUND ID=%04X\\n",w@(sp+4);g'
        release='printf "RELEASE ACTOR=%08X\\n",a2;g'
        commands+=[f'bpset 179c4,a2==temp2 && a6==temp3,{{{body}}}',
                   f'bpset 17a3a,a2==temp2 && a6==temp3,{{{prone}}}',
                   f'bpset 17368,a2==temp2 && a6==temp3,{{{recovery}}}',
                   f'bpset 177fa,a2==temp2 && a6==temp3,{{{shadow}}}',
                   f'bpset 2b288,a2==temp2 && a6==temp3,{{{release}}}',
                   f'bpset 1886,a2==temp2 && a6==temp3,{{{sound}}}']
        if update<2:commands.append(f'trace interval-{update:04d}.trace,maincpu,noloop')
        commands+=['g']
        if update<2:commands.append('trace off')
        commands+=['bpclear']+save(f'AFTER{update:04d}')+['temp0=d@sp']
    commands+=['quit','']
    (out/'probe.debug').write_text('\n'.join(commands))
    shutil.copyfile(__file__,out/'capture-source.py')
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen',
              'PWRGOAL_TRACE_FRAME':str(args.frame),'PWRGOAL_TRACE_DIR':str(out)}
    env=os.environ.copy();env.update(settings)
    command=[exe,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
             '-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog',
             '-autoboot_delay','0','-autoboot_script',str(ROOT/'mame/trace_window.lua'),'-skip_gameinfo','-noplugins',
             '-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),
             '-snapshot_directory',str(out/'snapshots')]
    report={'arguments':command,'environment_overrides':settings,'mame':'0.276',
            'program_sha256':hashlib.sha256((ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]).hexdigest(),
            'runner_sha256':sha(Path(__file__)),'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),
            'lua_sha256':sha(ROOT/'mame/trace_window.lua'),
            'mutations':'No original game RAM, ROM, CPU register or input-port writes; debugger breakpoints and temporaries only.'}
    try:
        with (out/'mame.log').open('w') as log:
            run=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert run.returncode==0,run.returncode
        log=(out/'debug.log').read_text();assert re.search(r'^FINISHED PC=',log,re.M),'No original action return'
        count=len(re.findall(r'^BEFORE\d{4} PC=',log,re.M))
        for region in ('workram','shared'):shutil.copyfile(out/f'finished-{region}.bin',out/f'after{count-1:04d}-{region}.bin')
        intervals=[]
        for i in range(count):
            before=parse_registers(out/'debug.log',f'BEFORE{i:04d}')
            after=parse_registers(out/'debug.log','FINISHED' if i==count-1 else f'AFTER{i:04d}')
            assert before['A2']==after['A2'] and before['A6']==after['A6']
            if i<count-1:assert after['PC']==0x974
            intervals.append({'update':i+1,'before_registers':before,'after_registers':after})
        entry=intervals[0]['before_registers']['PC'];assert entry in ENTRIES
        ret=int.from_bytes((out/'before0000-workram.bin').read_bytes()[intervals[0]['before_registers']['SP']-0x400000:][:4],'big')
        assert intervals[-1]['after_registers']['PC']==0x14ba8
        report.update(complete=True,entry=hex(entry),caller_return_pc=hex(ret),finish_pc='0x14ba8',intervals=intervals)
        report['sha256']={p.name:sha(p) for p in out.iterdir() if p.is_file() and p.name not in ('mame.log','run.json')}
    except Exception as error:
        report.update(complete=False,error=str(error));raise
    finally:(out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'complete':True,'entry':hex(entry),'intervals':count,'caller_return_pc':hex(ret),'finish_pc':'0x14ba8'},indent=2))
if __name__=='__main__':main()
