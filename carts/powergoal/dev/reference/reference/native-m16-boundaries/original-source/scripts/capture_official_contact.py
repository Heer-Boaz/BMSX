#!/usr/bin/env python3
"""Capture a natural original71ea/738a reaction through actual6fa8 reset.

No original RAM, ROM or CPU-register mutations.  The optional retained human
scenario changes only ordinary input ports.  Every attempt is bounded and its
raw output is retained, including interrupted or unsuccessful attempts.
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
NAMES=('IMAGE','SPRITE','PROJECT','SOUND','REGISTER','DISPATCH')
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def parse_events(text):
    result=[]
    for line in text.splitlines():
        name=line.split(' ',1)[0]
        if name in NAMES:
            result.append({'kind':name,**{k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',line)}})
    return result
def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--entry',type=lambda x:int(x,0),choices=(0x71ea,0x738a),default=0x738a)
    ap.add_argument('--frame',type=int,default=1000);ap.add_argument('--max-frame',type=int,default=36000)
    ap.add_argument('--updates',type=int,default=500);ap.add_argument('--timeout',type=int,default=180)
    ap.add_argument('--human',action='store_true');args=ap.parse_args()
    assert 0<args.frame<args.max_frame and 1<=args.updates<=800
    out=args.out.resolve();assert not out.exists() or not any(out.iterdir())
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    executable=shutil.which(args.mame);assert executable;executable=str(Path(executable).resolve())
    identity='a2==temp2 && d@40e776==temp3'
    commands=['focus maincpu','g',f'bpset {args.entry:x},a2==413ac8','g','temp2=a2','temp3=d@40e776','bpclear']+save('ACTION_ENTRY')
    commands+=['printf "ENTRY_CONTEXT FRAME=%08X SLOT=%08X TASK=%08X LOD=%08X\\n",w@408114,temp3,w@(temp3+4),w@40fc48']
    finish=';'.join(['trace off']+save('FINISHED')+['quit'])
    final=';'.join(save('RESET_YIELD')+['quit'])
    interrupted=';'.join(['trace off']+save('INTERRUPTED')+['quit'])
    def observe(address,name,values):
        pairs=[('FRAME','w@408114'),('ACTOR','a2'),('SLOT','d@40e776')]+values
        fmt=name+' ENTRY=%08X '+' '.join(key+'=%08X' for key,_ in pairs)
        return f'bpset {address:x},{identity},{{printf "{fmt}\\n",'+','.join(['pc']+[v for _,v in pairs])+';g}'
    common=[('X','w@(a2+6)'),('Y','w@(a2+8)'),('Z','w@(a2+a)'),('D5','d5'),('D7','d7'),('A3','a3'),('LOD','w@40fc48')]
    events=[observe(0x71cc,'IMAGE',common+[('HELPER','71cc')]),
            observe(0x7bd6,'IMAGE',common+[('HELPER','7bd6'),('ID','d0&ffff')]),
            observe(0x45fa,'PROJECT',[('D2','d2'),('D3','d3'),('D4','d4')]),
            observe(0x4580,'PROJECT',[('D2','d2'),('D3','d3'),('D4','d4')]),
            observe(0x1886,'SOUND',[('ID','w@(sp+4)')]),
            observe(0xb7e,'REGISTER',[('TARGET','d@(sp+4)')]),
            observe(0x70e0,'DISPATCH',[('FLAGS','w@(a2)'),('PRIORITY','b@(a2+3c)')])]
    for pc in (0x31a0,0x3220):
        events.append(observe(pc,'SPRITE',[('ID','d0&ffff'),('WORD','(d0>>10)&ffff'),('PX','d2&ffff'),('PY','d3&ffff'),('DRAW','d4&ffff'),('SORT','a0&ffff')]))
    for i in range(args.updates):
        if i:
            commands+=[f'bpset temp0,{identity} && w@408114==((temp6+1)&ffff)',
                       f'bpset temp0,{identity} && w@408114!=((temp6+1)&ffff),{{{interrupted}}}','g','bpclear']
        commands+=save(f'BEFORE{i:04d}')
        commands+=[f'bpset 6fa8,{identity},{{{finish}}}',f'bpset 974,{identity}']
        # A re-entry while waiting means the old action was interrupted, not
        # the next interval of the original coroutine. Preserve that evidence.
        commands+=events
        if i<2:commands.append(f'trace interval-{i:04d}.trace,maincpu,noloop')
        commands+=['g']
        if i<2:commands+=['trace off']
        commands+=['bpclear']+save(f'AFTER{i:04d}')+['temp0=d@sp','temp6=w@408114']
        # The finish action has continued to the real next974. Detect it
        # without modifying game state or attempting a false final resume.
        commands+=[f'if pc==974 && d@sp==707a,{{{final}}}']
    commands+=['quit','']
    (out/'probe.debug').write_text('\n'.join(commands));shutil.copyfile(__file__,out/'capture-source.py')
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen',
              'PWRGOAL_TRACE_FRAME':str(args.frame),'PWRGOAL_TRACE_DIR':str(out),
              'PWRGOAL_MAX_FRAME':str(args.max_frame),'PWRGOAL_CAPTURE_MAME_DIR':str(ROOT/'mame')}
    seed={}
    if args.human:
        shutil.copytree(ROOT/'captures/nvram-seed-001',out/'nvram',dirs_exist_ok=True)
        seed={p.relative_to(out/'nvram').as_posix():sha(p) for p in (out/'nvram').rglob('*') if p.is_file()}
        scenario=(ROOT/'captures/player-control-001/scenario-resolved.lua').read_text().replace('["end_frame"]=2700',f'["end_frame"]={args.max_frame}')
        (out/'scenario-source.lua').write_text(scenario)
        settings.update(PWRGOAL_SCENARIO=str(out/'scenario-source.lua'),PWRGOAL_SCENARIO_DIR=str(out))
    driver='''local dir=assert(os.getenv("PWRGOAL_CAPTURE_MAME_DIR"))
if os.getenv("PWRGOAL_SCENARIO") then dofile(dir.."/scenario.lua") end
dofile(dir.."/trace_window.lua")
local machine=manager.machine
local screen=assert(machine.screens[":screen"])
local limit=assert(tonumber(os.getenv("PWRGOAL_MAX_FRAME")))
local out=assert(os.getenv("PWRGOAL_TRACE_DIR"))
_G.powergoal_official_limit=emu.add_machine_frame_notifier(function()
 local v=screen.frame_number
 local frame=type(v)=="function" and screen:frame_number() or v
 if frame%600==0 then
  local f=assert(io.open(out.."/frame-progress.json","wb"))
  f:write(string.format('{"screen_frame":%d,"reason":"read-only progress observation"}\\n',frame));f:close()
 end
 if frame>=limit then
  local f=assert(io.open(out.."/frame-limit.json","wb"))
  f:write(string.format('{"screen_frame":%d,"reason":"bounded capture frame limit"}\\n',frame))
  f:close();machine:exit()
 end
end)
'''
    (out/'capture-driver.lua').write_text(driver)
    env=os.environ.copy();env.update(settings)
    command=[executable,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
             '-window','-resolution','320x240','-keyboardprovider','none','-mouseprovider','none','-lightgunprovider','none',
             '-joystickprovider','none','-uifontprovider','none','-midiprovider','none','-networkprovider','none','-output','none','-noreadconfig',
             '-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0','-autoboot_script',str(out/'capture-driver.lua'),
             '-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    report={'complete':False,'arguments':command,'environment_overrides':settings,'mame':'0.276','requested_entry':hex(args.entry),
            'frame_limit':args.max_frame,'interval_limit':args.updates,'wall_timeout_seconds':args.timeout,
            'human_input_scenario':args.human,'initial_nvram_sha256':seed,'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
            'runner_sha256':sha(Path(__file__)),'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),
            'trace_lua_sha256':sha(ROOT/'mame/trace_window.lua'),
            'mutations':'No original game RAM, ROM or CPU-register writes; only debugger temporaries/breakpoints and optional ordinary input ports.',
            'event_contract':'IMAGE at71cc is preclip candidate, nested7bd6 observes its selected graphic only when first clip passes. SPRITE is an actual31a0/3220 queue call. PROJECT and audio/register services are original calls.'}
    error=None
    try:
        with (out/'mame.log').open('w') as stream:
            proc=subprocess.run(command,cwd=out,env=env,stdout=stream,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert proc.returncode==0,f'MAME returned{proc.returncode}'
        log=(out/'debug.log').read_text();starts=list(re.finditer(r'^BEFORE\d{4} PC=',log,re.M));report['recorded_before_intervals']=len(starts)
        if re.search(r'^ACTION_ENTRY PC=',log,re.M):report['entry_registers']=parse_registers(out/'debug.log','ACTION_ENTRY')
        if re.search(r'^INTERRUPTED PC=',log,re.M):raise AssertionError('Reaction interrupted before a consecutive original resume')
        assert re.search(r'^FINISHED PC=',log,re.M),'No genuine6fa8 endpoint before capture bound'
        finish_start=re.search(r'^FINISHED PC=',log,re.M).start()
        intervals=[]
        for i,start in enumerate(starts):
            if start.start()>finish_start:break
            before=parse_registers(out/'debug.log',f'BEFORE{i:04d}')
            label='FINISHED' if i+1==len(starts) or starts[i+1].start()>finish_start else f'AFTER{i:04d}'
            end=re.search(r'^'+label+r' PC=',log[start.start():],re.M);assert end
            after=parse_registers(out/'debug.log',label)
            assert before['A2']==after['A2']==0x413ac8
            if i:
                previous=(out/f'after{i-1:04d}-workram.bin').read_bytes();current=(out/f'before{i:04d}-workram.bin').read_bytes()
                assert int.from_bytes(current[0x8114:0x8116],'big')==(int.from_bytes(previous[0x8114:0x8116],'big')+1)&65535
            intervals.append({'update':i+1,'before_registers':before,'after_registers':after,'after_debug_label':label,
                              'events':parse_events(log[start.start():start.start()+end.start()])})
        assert intervals[-1]['after_registers']['PC']==0x6fa8
        for suffix in ('workram','shared'):shutil.copyfile(out/f'finished-{suffix}.bin',out/f'after{len(intervals)-1:04d}-{suffix}.bin')
        report.update(complete=True,entry=hex(intervals[0]['before_registers']['PC']),actor='0x413ac8',finish_pc='0x6fa8',
                      consecutive_original_frames=True,intervals=intervals,
                      event_counts={name:sum(e['kind']==name for it in intervals for e in it['events']) for name in NAMES})
        if re.search(r'^RESET_YIELD PC=',log,re.M):report['reset_yield_registers']=parse_registers(out/'debug.log','RESET_YIELD')
    except Exception as caught:error=caught;report['error']=str(caught)
    finally:
        report['sha256']={p.relative_to(out).as_posix():sha(p) for p in out.rglob('*') if p.is_file() and p.name!='run.json'}
        (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report.get(k) for k in ('complete','entry','actor','finish_pc','recorded_before_intervals','event_counts','error')},indent=2))
    if error:raise error
if __name__=='__main__':main()
