#!/usr/bin/env python3
"""Record the original camera8/projection6 pair from a goal to real kickoff.

Only normal retained coin/start/button inputs and passive debugger reads. Each
camera interval ends before the separately identified background service8dec;
projection intervals include all original row-table and video writes.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from capture_ai import registers, save
from validate_gameplay import parse_registers

ROOT = Path(__file__).resolve().parents[1]
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()

def snapshot(label, video=False):
    result = [registers(label), f'save {label.lower()}-workram.bin,400000:maincpu,20000']
    if video: result.append(f'save {label.lower()}-video.bin,620000:maincpu,10000')
    return result

def parse_capture(out, report, limit):
    text=(out/'debug.log').read_text()
    finish=re.search(r'^FINISHED PC=00006DFC',text,re.M)
    assert finish, 'Original kickoff reset not followed by next camera turn'
    # MAME quit is deferred until the debugger script returns. Ignore any
    # subsequent command output after the actual completed FINISHED marker.
    text=text[:finish.start()]
    labels={}
    for line in text.splitlines():
        if line.startswith(('FOLLOW_BEFORE','FOLLOW_AFTER','PROJECTION_BEFORE','PROJECTION_AFTER')) and ' PC=' in line:
            labels[line.split()[0]]={k:int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9]*)=([0-9A-F]+)',line)}
    intervals=[]
    for n in range(limit):
        if f'FOLLOW_BEFORE{n:04d}' not in labels:break
        rec={'update':n+1}
        for stage in ('FOLLOW_BEFORE','FOLLOW_AFTER','PROJECTION_BEFORE','PROJECTION_AFTER'):
            rec[stage.lower()+'_registers']=labels[f'{stage}{n:04d}']
        frame=int.from_bytes((out/f'follow_before{n:04d}-workram.bin').read_bytes()[0x8114:0x8116],'big')
        rec['frame']=frame
        if intervals:assert frame==((intervals[-1]['frame']+1)&65535),('nonconsecutive',frame)
        intervals.append(rec)
    events=[]
    for line in text.splitlines():
        if line.startswith(('KICKOFF ','RESET ','STRIP ','GOAL ')):
            events.append({'kind':line.split()[0],**{k:int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9]*)=([0-9A-F]+)',line)}})
    assert intervals and any(e['kind']=='RESET' for e in events)
    report.pop('error',None)
    report.update(complete=True,intervals=intervals,events=events,goal_origin_registers=parse_registers(out/'debug.log','GOAL_ORIGIN'),
        parser_source_sha256=sha(Path(__file__)),finished_scope='Only complete camera/projection pairs before the real FINISHED marker')

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame', default='mame')
    ap.add_argument('--out', type=Path, required=True)
    ap.add_argument('--timeout', type=int, default=300)
    ap.add_argument('--updates', type=int, default=900)
    ap.add_argument('--parse-only',action='store_true',help='Reparse retained original logs without running or modifying MAME')
    args = ap.parse_args(); out = args.out.resolve()
    if args.parse_only:
        report=json.loads((out/'run.json').read_text())
        if not (out/'initial-parse-report.json').exists():shutil.copyfile(out/'run.json',out/'initial-parse-report.json')
        parse_capture(out,report,report['interval_limit'])
        report['parsing_repair']='Original MAME execution and leaves retained unchanged; ignore deferred-quit trailing output after FINISHED.'
        report['sha256']={f.relative_to(out).as_posix():sha(f) for f in out.rglob('*') if f.is_file() and f.name!='run.json'}
        (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps({'complete':report['complete'],'intervals':len(report['intervals']),'parsed_only':True}));return
    exe = shutil.which(args.mame); assert exe
    if out.exists() and any(out.iterdir()): raise ValueError('Use a new empty output directory')
    if not 1 <= args.updates <= 1200: raise ValueError('updates must be 1..1200')
    for sub in ('config','nvram','snapshots'): (out/sub).mkdir(parents=True, exist_ok=True)
    finish = ';'.join(snapshot('FINISHED')+['quit'])
    hooks = [
        'bpset 10748,1,{temp6=a2;printf "KICKOFF FRAME=%04X ACTOR=%08X\\n",w@408114,a2;g}',
        'bpset 14ba8,temp6!=0 && a2==temp6,{temp7=1;printf "RESET FRAME=%04X ACTOR=%08X\\n",w@408114,a2;g}',
        'bpset 4d72,w@(d@40e776+4)==8,{printf "STRIP FRAME=%04X INPUT=%08X RETURN=%08X\\n",w@408114,d0,d@sp;g}',
    ]
    for pc in (0xf550,0xf570,0xf586,0xf630,0xf670,0xc92c):
        hooks.append(f'bpset {pc:x},1,{{printf "GOAL FRAME=%04X PC=%08X ACTOR=%08X X=%04X Y=%04X ANGLE=%04X HEIGHT=%04X RESULT=%04X\\n",w@408114,pc,a2,w@408144,w@40813c,w@40fc2a,w@40fc2c,w@4106c4;g}}')
    commands = ['focus maincpu','g','bpset ca22','g','bpclear'] + save('GOAL_ORIGIN') + ['temp6=0','temp7=0']
    for n in range(args.updates):
        commands += hooks + [f'bpset 6dfc,temp7!=0,{{{finish}}}', 'bpset 6dfc,temp7==0','g','bpclear']
        commands += snapshot(f'FOLLOW_BEFORE{n:04d}') + hooks + ['bpset 8dec,w@(d@40e776+4)==8','g','bpclear']
        commands += snapshot(f'FOLLOW_AFTER{n:04d}') + hooks + ['bpset 445e','g','bpclear']
        commands += snapshot(f'PROJECTION_BEFORE{n:04d}', True) + hooks + ['bpset 974,w@(d@40e776+4)==6','g','bpclear']
        commands += snapshot(f'PROJECTION_AFTER{n:04d}', True)
    commands += ['quit','']
    (out/'probe.debug').write_text('\n'.join(commands)); shutil.copyfile(__file__, out/'capture-source.py')
    shutil.copyfile(ROOT/'mame/announcement_probe.lua', out/'input-source.lua')
    (out/'capture-driver.lua').write_text('''local root=assert(os.getenv("PWRGOAL_MAME_SOURCE"))
dofile(root .. "/announcement_probe.lua")
local screen=assert(manager.machine.screens[":screen"])
_G.powergoal_camera_limit=emu.add_machine_frame_notifier(function()
    local v=screen.frame_number;local n=type(v)=="function" and screen:frame_number() or v
    if n>=4000 then manager.machine:exit() end
end)
''')
    settings = {'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen',
        'PWRGOAL_TRACE_FRAME':'1000','PWRGOAL_TRACE_DIR':str(out),'PWRGOAL_ANNOUNCEMENT_DIR':str(out),
        'PWRGOAL_MAME_SOURCE':str(ROOT/'mame')}
    env = os.environ.copy(); env.update(settings)
    cmd=[str(Path(exe).resolve()),'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none',
        '-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog',
        '-autoboot_delay','0','-autoboot_script',str(out/'capture-driver.lua'),'-skip_gameinfo','-noplugins',
        '-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),
        '-snapshot_directory',str(out/'snapshots')]
    report={'complete':False,'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'runner_sha256':sha(Path(__file__)),
        'input_source_sha256':sha(out/'input-source.lua'),'arguments':cmd,'environment_overrides':settings,
        'mutations':'No game RAM, ROM or CPU-register writes. Retained ordinary coin/start/button input events are logged.',
        'scope':'Task8 6dfc..8dec (background service external); task6 445e..974 including all original video/row-table writes.',
        'end':'First camera frame after the actual10748 kickoff actor reached14ba8', 'interval_limit':args.updates}
    error=None
    try:
        with (out/'mame.log').open('w') as log:
            run=subprocess.run(cmd,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert run.returncode==0, run.returncode
        parse_capture(out,report,args.updates)
    except Exception as caught: error=caught; report['error']=str(caught)
    finally:
        report['sha256']={f.relative_to(out).as_posix():sha(f) for f in out.rglob('*') if f.is_file() and f.name!='run.json'}
        (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'complete':report['complete'],'intervals':len(report.get('intervals',[])),'error':report.get('error')}))
    if error: raise error

if __name__=='__main__': main()
