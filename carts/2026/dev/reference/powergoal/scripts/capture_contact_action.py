#!/usr/bin/env python3
"""Capture a natural32bd8 contact action or its directly requested16ab2 victim.

No original game RAM, ROM, CPU register or input-port writes are used.
Debugger temporaries retain actor/task identity and the true original return.
"""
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
    ap.add_argument('--kind',choices=('action','victim'),required=True)
    ap.add_argument('--frame',type=int,default=1000);ap.add_argument('--timeout',type=int,default=180)
    args=ap.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    exe=shutil.which(args.mame)
    if exe is None:raise ValueError('MAME executable not found')
    exe=str(Path(exe).resolve())
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    commands=['focus maincpu','g','bpset 32bd8','g','temp6=a2','temp7=d@(a2+7a)','bpclear']
    commands+=save('CONTACT_ORIGIN')
    if args.kind=='victim':commands+=['bpset 16ab2,a2==temp7','g','bpclear']
    commands+=['temp1=d@sp','temp2=a2','temp3=a6']
    endpoint='temp1' if args.kind=='action' else '14ba8'
    finish=';'.join(['trace off']+save('FINISHED')+['quit'])
    for update in range(400 if args.kind=='victim' else 64):
        if update:commands+=['bpset temp0,a2==temp2 && a6==temp3','g','bpclear']
        commands+=save(f'BEFORE{update:04d}')
        commands+=[f'bpset {endpoint},a2==temp2 && a6==temp3,{{{finish}}}',
                   'bpset 974,a2==temp2 && a6==temp3']
        for pc in (0x17960,0x1796e):
            height='w@(a2+a)' if pc==0x17960 else '0'
            body=f'printf "DIRECT HELPER={pc:08X} BASE=%04X X=%04X Y=%04X Z=%04X FACING=%04X\\n",d0&ffff,w@(a2+6),w@(a2+8),{height},w@(a2+5e);g'
            commands.append(f'bpset {pc:x},a2==temp2 && a6==temp3,{{{body}}}')
        for pc in (0x179c4,0x17a3a,0x17368):
            x='d2&ffff' if pc==0x17368 else 'w@(a2+6)'
            y='d3&ffff' if pc==0x17368 else 'w@(a2+8)'
            height='w@(a2+a)' if pc==0x179c4 else '0'
            body=f'printf "BODY HELPER={pc:08X} TABLE=%08X POSE=%04X X=%04X Y=%04X Z=%04X FACING=%04X\\n",a3,d5&ffff,{x},{y},{height},w@(a2+5e);g'
            commands.append(f'bpset {pc:x},a2==temp2 && a6==temp3,{{{body}}}')
        for pc,event in ((0x177fa,'printf "SHADOW OFFSET=%04X X=%04X Y=%04X\\n",d5&ffff,w@(a2+6),w@(a2+8);g'),
                         (0x1886,'printf "SOUND ID=%04X\\n",w@(sp+4);g'),
                         (0xb8a,'printf "CALLBACK TARGET=%08X ID=%04X FLAGS=%04X PENDING=%04X ATTACKER=%08X\\n",a0,w@(sp+4),w@a0,w@(a0+3c),d@(a0+82);g'),
                         (0x2b22a,'printf "CLAIM ACTOR=%08X\\n",a2;g'),
                         (0x2b288,'printf "RELEASE ACTOR=%08X\\n",a2;g')):
            commands.append(f'bpset {pc:x},a2==temp2 && a6==temp3,{{{event}}}')
        if update<2 or update==20:commands.append(f'trace interval-{update:04d}.trace,maincpu,noloop')
        commands+=['g']
        if update<2 or update==20:commands.append('trace off')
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
    report={'arguments':command,'environment_overrides':settings,'kind':args.kind,'mame':'0.276',
            'program_sha256':hashlib.sha256((ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]).hexdigest(),
            'runner_sha256':sha(Path(__file__)),'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),
            'lua_sha256':sha(ROOT/'mame/trace_window.lua'),
            'mutations':'No original game RAM, ROM, CPU register or input-port writes; debugger breakpoints and temporaries only.'}
    try:
        with (out/'mame.log').open('w') as log:
            run=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert run.returncode==0,run.returncode
        log=(out/'debug.log').read_text();assert re.search(r'^FINISHED PC=',log,re.M),'No original action endpoint'
        count=len(re.findall(r'^BEFORE\d{4} PC=',log,re.M))
        for region in ('workram','shared'):shutil.copyfile(out/f'finished-{region}.bin',out/f'after{count-1:04d}-{region}.bin')
        intervals=[]
        for i in range(count):
            before=parse_registers(out/'debug.log',f'BEFORE{i:04d}')
            after=parse_registers(out/'debug.log','FINISHED' if i==count-1 else f'AFTER{i:04d}')
            assert before['A2']==after['A2'] and before['A6']==after['A6']
            if i<count-1:assert after['PC']==0x974
            intervals.append({'update':i+1,'before_registers':before,'after_registers':after})
        first=intervals[0]['before_registers'];before=(out/'before0000-workram.bin').read_bytes()
        stack=first['SP']-0x400000;ret=int.from_bytes(before[stack:stack+4],'big')
        entry=first['PC'];assert entry==(0x32bd8 if args.kind=='action' else 0x16ab2)
        assert intervals[-1]['after_registers']['PC']==(ret if args.kind=='action' else 0x14ba8)
        origin=parse_registers(out/'debug.log','CONTACT_ORIGIN')
        origin_ram=(out/'contact_origin-workram.bin').read_bytes()
        victim=int.from_bytes(origin_ram[origin['A2']-0x400000+0x7a:][:4],'big')
        report.update(complete=True,entry=hex(entry),caller_return_pc=hex(ret),
                      caller_stack_words=[hex(int.from_bytes(before[stack+i:stack+i+4],'big')) for i in range(0,32,4)],
                      contact_origin_registers=origin,contact_attacker=hex(origin['A2']),contact_victim=hex(victim),
                      finish_pc=hex(intervals[-1]['after_registers']['PC']),intervals=intervals)
        report['sha256']={p.name:sha(p) for p in out.iterdir() if p.is_file() and p.name not in ('mame.log','run.json')}
    except Exception as error:
        report.update(complete=False,error=str(error));raise
    finally:(out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ('complete','kind','entry','contact_attacker','contact_victim','caller_return_pc','finish_pc')}|{'intervals':count},indent=2))
if __name__=='__main__':main()
