#!/usr/bin/env python3
"""Capture natural keeper state6, live opponent A3, ordered task/draw requests and real recovery.

No game RAM, ROM or CPU-register writes. Optional --human reuses ordinary
input ports and the retained NVRAM seed. Every run has frame and wall limits.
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
EVENTS=('BODY','OPPONENT','SOUND','TASKSTOP','TASKRESUME','MATCHWAKE','SOUNDSTOP',
        'TASKCREATE','CALLBACK','CALLBACK_RETURN','CLAIM','CONTACT')
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def parse_events(text):
    return [{'kind':line.split(' ',1)[0],**{k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',line)}}
            for line in text.splitlines() if line.split(' ',1)[0] in EVENTS]
def hook(pc,identity,kind,fields):
    fmt=kind+' ENTRY=%08X '+' '.join(k+'=%08X' for k,v in fields)
    return f'bpset {pc:x},{identity},{{printf "'+fmt+'\\n",pc,'+','.join(v for k,v in fields)+';g}'

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--frame',type=int,default=1000);ap.add_argument('--max-frame',type=int,default=24000)
    ap.add_argument('--timeout',type=int,default=180);ap.add_argument('--updates',type=int,default=400)
    ap.add_argument('--human',action='store_true')
    args=ap.parse_args()
    if not 0<args.frame<args.max_frame or not 1<=args.updates<=500:raise ValueError('Invalid capture bounds')
    exe=shutil.which(args.mame)
    if exe is None:raise ValueError('MAME executable not found')
    exe=str(Path(exe).resolve());out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    identity='a2==temp2 && d@40e776==temp3'
    commands=['focus maincpu','g','bpset 1c2d6','g','temp2=a2','temp3=d@40e776','temp4=a6','bpclear']
    commands+=save('CALLER')+[f'bpset 1bed0,{identity}','g','bpclear']+save('CALLERAFTER')
    commands+=[f'bpset 1daac,{identity}','g','bpclear']+save('ACTION_ENTRY')
    commands+=['printf "ENTRY_CONTEXT FRAME=%08X SLOT=%08X TASK=%08X CONTEXT=%08X RETURN=%08X OWNER=%08X\\n",w@408114,temp3,w@(temp3+4),a6,d@sp,d@411b8a']
    # A completed state6 transfer includes the reached state5 tail and, when
    # outside the goal area, the already recovered carrying reposition.
    done='w@(a2+e4)!=6 && w@(a2+e4)!=5 && (d@(a2+de)&ffffff)!=1cace && (d@(a2+de)&ffffff)!=1cb66 && (d@(a2+de)&ffffff)!=1cbbc'
    finish=';'.join(['trace off']+save('FINISHED')+['quit'])
    interrupted=';'.join(['trace off']+save('INTERRUPTED_RESUME')+['quit'])
    common=[('FRAME','w@408114'),('ACTOR','a2'),('SLOT','d@40e776'),('A3','a3')]
    hooks=[]
    for victim in (False,True):
        src='a3' if victim else 'a2'
        cond=identity+(' && d@sp==213a8' if victim else ' && d@sp!=213a8')
        fields=common+[('SOURCE',src),('X',f'w@({src}+6)'),('Y',f'w@({src}+8)'),('Z',f'w@({src}+a)'),
            ('E6','d@(a2+e6)'),('F6','d@(a2+f6)'),('INDEX','w@(a2+58)'),('COUNT','w@(a2+5a)'),('EC','w@(a2+ec)'),
            ('ID','d0&ffff'),('WORD','(d0>>10)&ffff'),('PX','d2&ffff'),('PY','d3&ffff'),('DRAW','d4&ffff'),('SORT','a0&ffff'),('RETURN','d@sp')]
        hooks.append(hook(0x31a0,cond,'BODY',fields))
    hooks.append(hook(0x21380,identity,'OPPONENT',common+[('X','w@(a3+6)'),('Y','w@(a3+8)'),('Z','w@(a3+a)'),('CACHE','d@(a3+54)'),('FACING','w@(a3+5e)')]))
    for pc,name in ((0x1886,'SOUND'),(0x1a4e,'SOUNDSTOP'),(0x9e4,'TASKSTOP'),(0xa36,'TASKRESUME'),(0xaee,'MATCHWAKE'),(0xb8a,'CALLBACK')):
        hooks.append(hook(pc,identity,name,common+[('ID','w@(sp+4)')]))
    hooks.append(hook(0x1dd0a,identity,'CALLBACK_RETURN',common+[('SR','sr')]))
    hooks.append(hook(0xa8a,identity,'TASKCREATE',common+[('ID','w@(sp+4)'),('TARGET','d@(sp+6)')]))
    for pc,name in ((0x1dc62,'CONTACT'),(0x2b22a,'CLAIM')):
        hooks.append(hook(pc,identity,name,common+[('OWNER','d@411b8a'),('FLAGS','w@413b48')]))
    for index in range(args.updates):
        if index:
            commands+=[f'bpset 1be9a,{identity} && w@408114==((temp6+1)&ffff)',
                       f'bpset 1be9a,{identity} && w@408114!=((temp6+1)&ffff),{{{interrupted}}}','g','bpclear']
        commands+=save(f'BEFORE{index:04d}')
        commands+=[f'bpset 1bed0,{identity} && ({done}),{{{finish}}}',f'bpset 1bed0,{identity}']+hooks
        if index<2:commands+=[f'trace interval-{index:04d}.trace,maincpu,noloop']
        commands+=['g','trace off','bpclear']+save(f'AFTER{index:04d}')+['temp6=w@408114']
    commands+=['quit',''];(out/'probe.debug').write_text('\n'.join(commands));shutil.copyfile(__file__,out/'capture-source.py')
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen',
              'PWRGOAL_TRACE_FRAME':str(args.frame),'PWRGOAL_TRACE_DIR':str(out),'PWRGOAL_MAX_FRAME':str(args.max_frame),
              'PWRGOAL_CAPTURE_MAME_DIR':str(ROOT/'mame')}
    seeds={}
    if args.human:
        shutil.copytree(ROOT/'captures/nvram-seed-001',out/'nvram',dirs_exist_ok=True)
        seeds={p.relative_to(out/'nvram').as_posix():sha(p) for p in (out/'nvram').rglob('*') if p.is_file()}
        scenario=(ROOT/'captures/player-control-001/scenario-resolved.lua').read_text().replace('["end_frame"]=2700',f'["end_frame"]={args.max_frame}')
        (out/'scenario-source.lua').write_text(scenario)
        settings.update(PWRGOAL_SCENARIO=str(out/'scenario-source.lua'),PWRGOAL_SCENARIO_DIR=str(out))
    driver='''local dir = assert(os.getenv("PWRGOAL_CAPTURE_MAME_DIR"))
if os.getenv("PWRGOAL_SCENARIO") then dofile(dir .. "/scenario.lua") end
dofile(dir .. "/trace_window.lua")
local machine=manager.machine
local screen=assert(machine.screens[":screen"])
local limit=assert(tonumber(os.getenv("PWRGOAL_MAX_FRAME")))
local out=assert(os.getenv("PWRGOAL_TRACE_DIR"))
_G.powergoal_keeper_state6_limit=emu.add_machine_frame_notifier(function()
    local value=screen.frame_number
    local frame=type(value)=="function" and screen:frame_number() or value
    if frame>=limit then
        local f=assert(io.open(out .. "/frame-limit.json","wb"))
        f:write(string.format('{"screen_frame":%d,"reason":"bounded capture frame limit"}\\n',frame))
        f:close();machine:exit()
    end
end)
'''
    (out/'capture-driver.lua').write_text(driver);env=os.environ.copy();env.update(settings)
    command=[exe,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
             '-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0',
             '-autoboot_script',str(out/'capture-driver.lua'),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),
             '-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    report={'complete':False,'mame':'0.276','arguments':command,'environment_overrides':settings,
            'entry':'0x1daac','caller':'0x1c2d6','caller_return':'0x1bed0','interval_limit':args.updates,
            'frame_limit':args.max_frame,'wall_timeout_seconds':args.timeout,'human_input_scenario':args.human,
            'initial_nvram_sha256':seeds,'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
            'runner_sha256':sha(Path(__file__)),'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),
            'trace_lua_sha256':sha(ROOT/'mame/trace_window.lua'),
            'scenario_lua_sha256':sha(ROOT/'mame/scenario.lua') if args.human else None,
            'mutations':'No game RAM, ROM or CPU-register writes. Breakpoints/temporaries only; optional retained ordinary input scenario.'}
    error=None
    try:
        with (out/'mame.log').open('w') as log:
            run=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
        if run.returncode:raise AssertionError(f'MAME returned {run.returncode}')
        log=(out/'debug.log').read_text();starts=list(re.finditer(r'^BEFORE\d{4} PC=',log,re.M))
        report['recorded_before_intervals']=len(starts)
        if re.search(r'^INTERRUPTED_RESUME PC=',log,re.M):raise AssertionError('Interrupted original one-update sequence; later resume not concatenated')
        if not re.search(r'^FINISHED PC=',log,re.M):raise AssertionError('No full original state6 exit within capture bounds')
        intervals=[]
        for index,start in enumerate(starts):
            before=parse_registers(out/'debug.log',f'BEFORE{index:04d}')
            label='FINISHED' if index==len(starts)-1 else f'AFTER{index:04d}'
            after=parse_registers(out/'debug.log',label)
            assert before['A2']==after['A2'] and before['A6']==after['A6'] and after['PC']==0x1bed0
            end=re.search(r'^'+label+r' PC=',log[start.start():],re.M)
            intervals.append({'update':index+1,'before_registers':before,'after_registers':after,'after_debug_label':label,
                              'events':parse_events(log[start.start():start.start()+end.start()])})
            if index:
                old=(out/f'after{index-1:04d}-workram.bin').read_bytes();new=(out/f'before{index:04d}-workram.bin').read_bytes()
                assert int.from_bytes(new[0x8114:0x8116],'big')==(int.from_bytes(old[0x8114:0x8116],'big')+1)&65535
        for region in ('workram','shared'):shutil.copyfile(out/f'finished-{region}.bin',out/f'after{len(intervals)-1:04d}-{region}.bin')
        report.update(complete=True,actor=hex(intervals[0]['before_registers']['A2']),context=hex(intervals[0]['before_registers']['A6']),
                      consecutive_original_frames=True,intervals=intervals,
                      caller_before_registers=parse_registers(out/'debug.log','CALLER'),
                      caller_after_registers=parse_registers(out/'debug.log','CALLERAFTER'),
                      event_counts={kind:sum(e['kind']==kind for row in intervals for e in row['events']) for kind in EVENTS})
    except Exception as caught:error=caught;report['error']=str(caught)
    finally:
        report['sha256']={p.relative_to(out).as_posix():sha(p) for p in out.rglob('*') if p.is_file() and p.name!='run.json'}
        (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report.get(k) for k in ('complete','actor','context','recorded_before_intervals','event_counts','error')},indent=2))
    if error:raise error

if __name__=='__main__':main()
