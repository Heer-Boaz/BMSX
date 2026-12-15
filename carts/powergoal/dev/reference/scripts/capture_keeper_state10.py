#!/usr/bin/env python3
"""Capture the original goal-time state10 keeper until real1bedc callback.

Uses the retained ordinary gameplay inputs from announcement_probe.lua.
No game RAM, ROM or CPU-register writes; bounded by frames, time and intervals.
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
from capture_keeper_state6 import hook,parse_events
from validate_gameplay import parse_registers

ROOT=Path(__file__).resolve().parents[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--timeout',type=int,default=180);ap.add_argument('--max-frame',type=int,default=4000)
    ap.add_argument('--updates',type=int,default=800)
    args=ap.parse_args();exe=shutil.which(args.mame);assert exe
    if not 1<=args.updates<=1200 or args.max_frame<3000:raise ValueError('Invalid capture bounds')
    out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    for folder in ('config','nvram','snapshots'):(out/folder).mkdir(parents=True,exist_ok=True)
    identity='a2==temp2 && d@40e776==temp3'
    commands=['focus maincpu','g','bpset ca22','g','bpclear']+save('GOAL_ORIGIN')
    commands+=['bpset 1e006,w@410090==2','g','temp2=a2','temp3=d@40e776','temp4=a6','bpclear']+save('ACTION_ENTRY')
    commands+=['printf "ENTRY_CONTEXT FRAME=%08X SLOT=%08X TASK=%08X CONTEXT=%08X RETURN=%08X CALLBACK=%08X\\n",w@408114,temp3,w@(temp3+4),a6,d@sp,d@(temp3+6)']
    finish=';'.join(['trace off']+save('FINISHED')+['quit'])
    interrupted=';'.join(['trace off']+save('INTERRUPTED_RESUME')+['quit'])
    common=[('FRAME','w@408114'),('ACTOR','a2'),('SLOT','d@40e776'),('A3','a3')]
    hooks=[hook(0x31a0,identity,'BODY',common+[('SOURCE','a2'),('X','w@(a2+6)'),('Y','w@(a2+8)'),('Z','w@(a2+a)'),
        ('E6','d@(a2+e6)'),('F6','d@(a2+f6)'),('INDEX','w@(a2+58)'),('COUNT','w@(a2+5a)'),('EC','w@(a2+ec)'),
        ('ID','d0&ffff'),('WORD','(d0>>10)&ffff'),('PX','d2&ffff'),('PY','d3&ffff'),('DRAW','d4&ffff'),('SORT','a0&ffff'),('RETURN','d@sp')])]
    for pc,name in ((0x1886,'SOUND'),(0x1a4e,'SOUNDSTOP'),(0x9e4,'TASKSTOP'),(0xa36,'TASKRESUME'),(0xaee,'MATCHWAKE')):
        hooks.append(hook(pc,identity,name,common+[('ID','w@(sp+4)')]))
    for index in range(args.updates):
        if index:
            commands+=[f'bpset 1bedc,{identity},{{{finish}}}',
                f'bpset 1be9a,{identity} && w@408114==((temp6+1)&ffff)',
                f'bpset 1be9a,{identity} && w@408114!=((temp6+1)&ffff),{{{interrupted}}}','g','bpclear']
        commands+=save(f'BEFORE{index:04d}')+[f'bpset 1bed0,{identity}']+hooks
        if index<2:commands+=[f'trace interval-{index:04d}.trace,maincpu,noloop']
        commands+=['g','trace off','bpclear']+save(f'AFTER{index:04d}')+['temp6=w@408114']
    commands+=['quit',''];(out/'probe.debug').write_text('\n'.join(commands));shutil.copyfile(__file__,out/'capture-source.py')
    shutil.copyfile(ROOT/'mame/announcement_probe.lua',out/'input-source.lua')
    driver='''local root=assert(os.getenv("PWRGOAL_MAME_SOURCE"))
dofile(root .. "/announcement_probe.lua")
local screen=assert(manager.machine.screens[":screen"])
local limit=tonumber(os.getenv("PWRGOAL_MAX_FRAME"))
_G.powergoal_state10_limit=emu.add_machine_frame_notifier(function()
    local v=screen.frame_number;local n=type(v)=="function" and screen:frame_number() or v
    if n>=limit then manager.machine:exit() end
end)
'''
    (out/'capture-driver.lua').write_text(driver)
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen',
        'PWRGOAL_TRACE_FRAME':'1000','PWRGOAL_TRACE_DIR':str(out),'PWRGOAL_ANNOUNCEMENT_DIR':str(out),
        'PWRGOAL_MAME_SOURCE':str(ROOT/'mame'),'PWRGOAL_MAX_FRAME':str(args.max_frame)}
    env=os.environ.copy();env.update(settings)
    command=[str(Path(exe).resolve()),'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
        '-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0','-autoboot_script',str(out/'capture-driver.lua'),
        '-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    report={'complete':False,'mame':'0.276','arguments':command,'environment_overrides':settings,'entry':'0x1e006',
        'end':'actual original callback1bedc, not a fabricated state10 timer','interval_limit':args.updates,'frame_limit':args.max_frame,
        'wall_timeout_seconds':args.timeout,'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'runner_sha256':sha(Path(__file__)),
        'capture_helper_sha256':sha(ROOT/'scripts/capture_keeper_state6.py'),'input_source_sha256':sha(out/'input-source.lua'),
        'mutations':'No game RAM, ROM or CPU-register writes. Ordinary retained coin/start/button input events are logged.'}
    error=None
    try:
        with (out/'mame.log').open('w') as log:
            run=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert run.returncode==0,run.returncode
        log=(out/'debug.log').read_text();done=re.search(r'^FINISHED PC=',log,re.M)
        assert done,'Original1bedc callback not reached inside capture bounds'
        log=log[:done.start()];starts=list(re.finditer(r'^BEFORE\d{4} PC=',log,re.M));intervals=[]
        assert not re.search(r'^INTERRUPTED_RESUME PC=',log,re.M),'Nonconsecutive original resume'
        for index,start in enumerate(starts):
            before=parse_registers(out/'debug.log',f'BEFORE{index:04d}');after=parse_registers(out/'debug.log',f'AFTER{index:04d}')
            end=re.search(r'^AFTER'+f'{index:04d}'+r' PC=',log[start.start():],re.M);assert end
            assert before['A2']==after['A2'] and before['A6']==after['A6'] and after['PC']==0x1bed0
            intervals.append({'update':index+1,'before_registers':before,'after_registers':after,
                'events':parse_events(log[start.start():start.start()+end.start()])})
        final=parse_registers(out/'debug.log','FINISHED');assert final['PC']==0x1bedc
        report.update(complete=True,actor=hex(intervals[0]['before_registers']['A2']),context=hex(intervals[0]['before_registers']['A6']),
            intervals=intervals,callback_registers=final,goal_origin_registers=parse_registers(out/'debug.log','GOAL_ORIGIN'),
            event_counts={kind:sum(e['kind']==kind for row in intervals for e in row['events']) for kind in ('BODY','SOUND','TASKSTOP','TASKRESUME','MATCHWAKE')})
    except Exception as caught:error=caught;report['error']=str(caught)
    finally:
        report['sha256']={p.relative_to(out).as_posix():sha(p) for p in out.rglob('*') if p.is_file() and p.name!='run.json'}
        (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'complete':report['complete'],'intervals':len(report.get('intervals',[])),'actor':report.get('actor'),'events':report.get('event_counts'),'error':report.get('error')},indent=2))
    if error:raise error
if __name__=='__main__':main()
