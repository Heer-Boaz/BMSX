#!/usr/bin/env python3
"""Passively record original goal result task2b or2c through its real exit.

Ordinary coin/start/button inputs reproduce goal-order003. ROM, RAM and CPU
registers are never changed; callbacks are observed as original resume PCs.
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

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def snapshot(label):
    return save(label)+[
        f'save {label.lower()}-tilemap.bin,610000:maincpu,10000',
        f'save {label.lower()}-lines.bin,62a000:maincpu,1000',
        f'save {label.lower()}-palette.bin,440000:maincpu,8000']

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mame',default='mame')
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--task',type=lambda v:int(v,0),choices=(0x2b,0x2c),required=True)
    parser.add_argument('--updates',type=int,default=500)
    parser.add_argument('--timeout',type=int,default=300)
    args=parser.parse_args();out=args.out.resolve();exe=shutil.which(args.mame)
    assert exe and (not out.exists() or not any(out.iterdir()))
    for name in ('config','nvram','snapshots'):(out/name).mkdir(parents=True,exist_ok=True)
    entry,callback=(0x9dda,0x9ef6) if args.task==0x2b else (0x4324c,0x4326c)
    identity='d@40e776==temp3'
    commands=['focus maincpu','g',f'bpset {entry:x},w@410126==0','g','bpclear','temp3=d@40e776']+snapshot('TASK_ENTRY')
    end=';'.join(snapshot('FINISHED')+['quit'])
    interrupted=';'.join(snapshot('INTERRUPTED_RESUME')+['quit'])
    def trace(pc,kind,fields):
        common=[('FRAME','w@408114'),('SLOT','d@40e776'),('A2','a2')]+fields
        return f'bpset {pc:x},{identity},{{printf "'+kind+' PC=%08X '+' '.join(k+'=%08X' for k,_ in common)+'\\n",pc,'+','.join(v for _,v in common)+';g}'
    events=[]
    for pc in (0x35f0,0x363e):events.append(trace(pc,'QUEUE',[('D0','d0'),('D1','d1'),('A0','a0'),('A1','a1')]))
    for pc in (0x3664,0x3744,0x375e,0x269c,0x1f98,0xa4ae,0x43168,0x41898,0x419e6,0x434be):events.append(trace(pc,'DRAW',[('D0','d0'),('D1','d1'),('D2','d2'),('D3','d3'),('D6','d6'),('A0','a0'),('A1','a1')]))
    for pc in (0x38f8,0x381e,0x37b8):events.append(trace(pc,'HELPER',[('D0','d0'),('D1','d1'),('A0','a0')]))
    events.append(trace(0xb7e,'REGISTER',[('TARGET','d@(sp+4)')]))
    events.append(trace(0xb8a,'CALLBACK',[('ID','w@(sp+4)')]))
    for pc in (0xaf8,0xa8a):events.append(trace(pc,'CREATE',[('ID','w@(sp+4)'),('TARGET','d@(sp+6)')]))
    for pc in (0x1886,0x1a4e):events.append(trace(pc,'SOUND',[('ID','w@(sp+4)')]))
    for i in range(args.updates):
        if i:
            for resume in ('temp0',f'{callback:x}'):
                commands += [f'bpset {resume},{identity} && w@408114==((temp6+temp7)&ffff)',f'bpset {resume},{identity} && w@408114!=((temp6+temp7)&ffff),{{{interrupted}}}']
            commands+=['g','bpclear']
        commands+=snapshot(f'BEFORE{i:04d}')+[f'bpset b18,{identity},{{{end}}}',f'bpset 974,{identity}']+events+['g','bpclear']+snapshot(f'AFTER{i:04d}')+['temp0=d@sp','temp6=w@408114','temp7=w@(sp+4)']
    commands+=['quit',''];(out/'probe.debug').write_text('\n'.join(commands));shutil.copyfile(__file__,out/'capture-source.py')
    lua=ROOT/'mame/announcement_probe.lua';shutil.copyfile(lua,out/'input-source.lua')
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':'1000','PWRGOAL_TRACE_DIR':str(out),'PWRGOAL_ANNOUNCEMENT_DIR':str(out)}
    env=os.environ.copy();env.update(settings)
    cmd=[str(Path(exe).resolve()),'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0','-autoboot_script',str(lua),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    report={'complete':False,'task_id':hex(args.task),'entry':hex(entry),'arguments':cmd,'environment_overrides':settings,'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'runner_sha256':sha(Path(__file__)),'input_source_sha256':sha(lua),'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),'mutations':'No ROM, game RAM or CPU-register writes; ordinary recorded coin/start/button inputs and debugger temporaries only.'}
    error=None
    try:
        with (out/'mame.log').open('w') as log:run=subprocess.run(cmd,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert run.returncode==0
        text=(out/'debug.log').read_text();starts=list(re.finditer(r'^BEFORE\d{4} PC=',text,re.M));report['recorded_before_intervals']=len(starts)
        assert not re.search(r'^INTERRUPTED_RESUME PC=',text,re.M),'nonconsecutive resume'
        assert re.search(r'^FINISHED PC=00000B18',text,re.M),'no original task exit'
        rows=[]
        for i,start in enumerate(starts):
            label='FINISHED' if i==len(starts)-1 else f'AFTER{i:04d}'
            before=parse_registers(out/'debug.log',f'BEFORE{i:04d}');after=parse_registers(out/'debug.log',label)
            finish=re.search(r'^'+label+r' PC=',text[start.start():],re.M);assert finish
            events=[]
            for line in text[start.start():start.start()+finish.start()].splitlines():
                if line.startswith(('QUEUE ','DRAW ','HELPER ','REGISTER ','CALLBACK ','CREATE ','SOUND ')):
                    events.append({'kind':line.split()[0],**{k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',line)}})
            rows.append({'interval':i+1,'before_registers':before,'after_registers':after,'after_debug_label':label,'events':events})
        for region in ('workram','shared','tilemap','lines','palette'):shutil.copyfile(out/f'finished-{region}.bin',out/f'after{len(rows)-1:04d}-{region}.bin')
        report.update(complete=True,finish_pc=hex(rows[-1]['after_registers']['PC']),intervals=rows,consecutive_original_frames=True)
    except Exception as exc:error=exc;report['error']=str(exc)
    finally:
        report['sha256']={str(f.relative_to(out)):sha(f) for f in out.rglob('*') if f.is_file() and f.name not in ('run.json','mame.log')}
        (out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
    if error:raise error
    print(json.dumps({'complete':True,'intervals':len(rows),'out':str(out)}))

if __name__=='__main__':main()
