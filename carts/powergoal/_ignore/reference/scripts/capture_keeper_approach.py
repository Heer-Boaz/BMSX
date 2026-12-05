#!/usr/bin/env python3
"""Capture natural keeper1e364 approach through settlement and held-init or its real exit."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from capture_ai import save
from validate_gameplay import parse_registers

ROOT=Path(__file__).resolve().parents[1]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--frame',type=int,default=1000);ap.add_argument('--timeout',type=int,default=240)
    ap.add_argument('--mode',choices=('any','0','1'),default='any',help='Filter the actual context mode; mode2 is a separate unported routine')
    args=ap.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    exe=shutil.which(args.mame)
    if exe is None:raise ValueError('MAME executable not found')
    exe=str(Path(exe).resolve())
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    condition='b@(a6+3)!=2'
    if args.mode!='any':condition='b@(a6+3)=='+args.mode
    commands=['focus maincpu','g',f'bpset 1c1ae,{condition}','g','temp2=a2','temp3=a6','bpclear']
    commands+=save('CALLER')+['bpset 1bed0,a2==temp2 && a6==temp3','g','bpclear']+save('CALLERAFTER')
    commands+=['bpset 1e364,a2==temp2 && a6==temp3','g','bpclear']
    finish=';'.join(save('FINISHED')+['quit'])
    for update in range(500):
        if update:commands+=['bpset 1be9a,a2==temp2 && a6==temp3','g','bpclear']
        commands+=save(f'BEFORE{update:04d}')
        condition_done='w@(a2+e4)!=d || d@(a2+de)==1e760 || d@(a2+de)==1e7ea || d@(a2+de)==1e93c || d@(a2+de)==1e878'
        commands+=[f'bpset 1bed0,a2==temp2 && a6==temp3 && ({condition_done}),{{{finish}}}',
                   'bpset 1bed0,a2==temp2 && a6==temp3']
        body='printf "BODY ID=%04X WORD=%04X X=%04X Y=%04X Z=%04X PX=%04X PY=%04X DRAW=%04X SORT=%04X\\n",d0&ffff,(d0>>10)&ffff,w@(a2+6),w@(a2+8),w@(a2+a),d2&ffff,d3&ffff,d4&ffff,a0&ffff;g'
        shadow='printf "SHADOW ID=%04X X=%04X Y=%04X\\n",d0&ffff,w@(a2+6),w@(a2+8);g'
        sound='printf "SOUND ID=%04X\\n",w@(sp+4);g'
        effect='printf "EFFECT ID=%04X X=%04X Y=%04X Z=%04X\\n",d0&ffff,d2&ffff,d3&ffff,d4&ffff;g'
        commands+=[f'bpset 31a0,a2==temp2 && a6==temp3,{{{body}}}',
                   f'bpset 3220,a2==temp2 && a6==temp3,{{{shadow}}}',
                   f'bpset 1886,a2==temp2 && a6==temp3,{{{sound}}}',
                   f'bpset 52be,a2==temp2 && a6==temp3,{{{effect}}}']
        for pc,kind in (('9e4','TASKSTOP'),('aee','MATCHWAKE'),('a36','TASKRESUME'),('1a4e','SOUNDSTOP')):
            action=f'printf "{kind} ID=%04X\\n",w@(sp+4);g'
            commands+=[f'bpset {pc},a2==temp2 && a6==temp3,{{{action}}}']
        action='printf "TASKCREATE ID=%04X ENTRY=%08X\\n",w@(sp+4),d@(sp+6);g'
        commands+=[f'bpset a8a,a2==temp2 && a6==temp3,{{{action}}}','g','bpclear']
        commands+=save(f'AFTER{update:04d}')
    commands+=['quit','']
    (out/'probe.debug').write_text('\n'.join(commands));shutil.copyfile(__file__,out/'capture-source.py')
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen',
              'PWRGOAL_TRACE_FRAME':str(args.frame),'PWRGOAL_TRACE_DIR':str(out)}
    env=os.environ.copy();env.update(settings)
    command=[exe,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
             '-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog',
             '-autoboot_delay','0','-autoboot_script',str(ROOT/'mame/trace_window.lua'),'-skip_gameinfo','-noplugins',
             '-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),
             '-snapshot_directory',str(out/'snapshots')]
    report={'arguments':command,'environment_overrides':settings,'mame':'0.276',
            'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'runner_sha256':sha(Path(__file__)),
            'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),'lua_sha256':sha(ROOT/'mame/trace_window.lua'),
            'entry':'0x1e364','entry_condition':condition,
            'caller_entry':'0x1c1ae','caller_return':'0x1bed0',
            'task_event_logs':['TASKSTOP','MATCHWAKE','TASKRESUME','SOUNDSTOP','TASKCREATE'],
            'mutations':'No original game RAM, ROM, CPU register or input-port writes; debugger breakpoints and temporaries only.'}
    try:
        with (out/'mame.log').open('w') as log:
            run=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert run.returncode==0,run.returncode
        log=(out/'debug.log').read_text();assert re.search(r'^FINISHED PC=',log,re.M),'No completed original approach/held-entry dispatch'
        count=len(re.findall(r'^BEFORE\d{4} PC=',log,re.M))
        for region in ('workram','shared'):shutil.copyfile(out/f'finished-{region}.bin',out/f'after{count-1:04d}-{region}.bin')
        intervals=[]
        for i in range(count):
            before=parse_registers(out/'debug.log',f'BEFORE{i:04d}')
            after=parse_registers(out/'debug.log','FINISHED' if i==count-1 else f'AFTER{i:04d}')
            assert before['A2']==after['A2'] and before['A6']==after['A6']
            assert after['PC']==0x1bed0
            intervals.append({'update':i+1,'before_registers':before,'after_registers':after})
        report.update(complete=True,intervals=intervals,
                      caller={'before_registers':parse_registers(out/'debug.log','CALLER'),
                              'after_registers':parse_registers(out/'debug.log','CALLERAFTER')})
        report['sha256']={p.relative_to(out).as_posix():sha(p) for p in out.rglob('*') if p.is_file() and p.name not in ('mame.log','run.json')}
    except Exception as error:
        report.update(complete=False,error=str(error));raise
    finally:(out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'complete':True,'intervals':count,'actor':hex(intervals[0]['before_registers']['A2'])},indent=2))
if __name__=='__main__':main()
