#!/usr/bin/env python3
"""M18 bounded natural FE08 capture with small, lossless state deltas.

Only ordinary coin/start/button input, debugger breakpoints and debugger
variables are used. No ROM, RAM or CPU registers are modified. Entry/finish
retain full work RAM; interval samples cover explicitly named small regions.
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

ROOT=Path(__file__).resolve().parents[1]
REGIONS=(('actor','temp2',256),('scorer','410770',32),('projection','40fb80',384),
         ('sound','40e7c8',392),('timers','417c00',64),('shared','c00000',2048))
EVENTS=('ENTRY','DRAW','PROJECT','SPRITE','SOUND','CALLBACK','REGISTER','TABLE_CALLBACK','PROGRAM','TAIL')
def sha_bytes(b):return hashlib.sha256(b).hexdigest()
def sha(p):return sha_bytes(p.read_bytes())
def observe_state(label):
    return [registers(label),f'printf "{label}_CONTEXT FRAME=%08X SCORE0=%08X SCORE1=%08X SLOT=%08X GUARD=%08X MODE=%08X FLAGS=%08X\\n",w@408114,w@4139ca,w@413a4a,d@40e776,b@408110,b@41011d,b@40f7aa']+[f'save {label.lower()}-{name}.bin,{address}:maincpu,{size:x}' for name,address,size in REGIONS]
def patches(previous,current):
    result=[];i=0
    while i<len(current):
        if previous[i]==current[i]:i+=1;continue
        start=i
        while i<len(current) and previous[i]!=current[i]:i+=1
        result.append([start,current[start:i].hex()])
    return result

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame',default='mame');ap.add_argument('--out',required=True,type=Path)
    ap.add_argument('--entry',type=lambda x:int(x,0),choices=(0xfe08,),required=True)
    ap.add_argument('--max-frame',type=int,default=16000);ap.add_argument('--updates',type=int,default=900)
    ap.add_argument('--timeout',type=int,default=240);ap.add_argument('--input-offset',type=int,default=0)
    args=ap.parse_args();assert 3000<args.max_frame<=16000 and 1<=args.updates<=1200 and 0<=args.input_offset<=1200 and 0<args.timeout<=240
    out=args.out.resolve();assert not out.exists() or not any(out.iterdir())
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    exe=shutil.which(args.mame);assert exe;exe=str(Path(exe).resolve())
    identity='a2==temp2 && d@40e776==temp3'
    def event(pc,name,values,condition=identity):
        fields=[('FRAME','w@408114'),('ACTOR','a2'),('SLOT','d@40e776')]+values
        return f'bpset {pc:x},{condition},{{printf "{name} PC=%08X '+' '.join(k+'=%08X' for k,_ in fields)+'\\n",pc,'+','.join(v for _,v in fields)+';g}'
    commands=['focus maincpu','g']
    for pc in (0xf6f2,0xf7a0,0xf84e,0xf9f2,0xfc98,0xfe08,0xff04,0x10036,0x10118,0x10296):
        if pc!=args.entry:commands.append(event(pc,'SEARCH_ENTRY',[],condition='1'))
    commands+=[f'bpset {args.entry:x}','g','bpclear','temp2=a2','temp3=d@40e776']+save('ACTION_ENTRY')
    commands+=['printf "ACTION_ENTRY_CONTEXT FRAME=%08X SCORE0=%08X SCORE1=%08X SLOT=%08X\\n",w@408114,w@4139ca,w@413a4a,d@40e776']
    finish=';'.join(save('FINISHED')+['printf "FINISHED_CONTEXT FRAME=%08X SCORE0=%08X SCORE1=%08X SLOT=%08X\\n",w@408114,w@4139ca,w@413a4a,d@40e776','quit'])
    interrupted=';'.join(save('INTERRUPTED')+['quit'])
    events=[]
    for pc in (0x10b7a,0x10be2,0xfe08,0xff0e):events.append(event(pc,'ENTRY',[('D5','d5'),('D6','d6'),('D7','d7'),('A3','a3')]))
    for pc in (0x10d52,0xfe6a,0xfce4):events.append(event(pc,'DRAW',[('D0','d0'),('D4','d4'),('D5','d5'),('D6','d6'),('D7','d7'),('A3','a3'),('X','w@(a2+6)'),('Y','w@(a2+8)'),('Z','w@(a2+a)'),('PHASE','w@41077a'),('A0','a0'),('A4','a4'),('BASES','d@410782')]))
    for pc in (0x45fa,0x4580,0x4730):events.append(event(pc,'PROJECT',[('D2','d2'),('D3','d3'),('D4','d4')]))
    for pc in (0x31a0,0x3220):events.append(event(pc,'SPRITE',[('ID','d0&ffff'),('WORD','(d0>>10)&ffff'),('PX','d2&ffff'),('PY','d3&ffff'),('DRAW','d4&ffff'),('SORT','a0&ffff')]))
    events.append(event(0x1886,'SOUND',[('ID','w@(sp+4)')]))
    events.append(event(0xb7e,'REGISTER',[('TARGET','d@(sp+4)')]))
    for pc in (0xfe9c,0xfeb6,0xfd40):events.append(event(pc,'TABLE_CALLBACK',[('D6','d6'),('D7','d7'),('A3','a3')]))
    for pc in (0xfe4e,0xfe5a,0xfe60,0xfeac,0xfeb2):events.append(event(pc,'PROGRAM',[('D6','d6'),('D7','d7'),('A0','a0'),('A3','a3'),('A4','a4')]))
    endpoint=0xf5f0
    for i in range(args.updates):
        if i:commands += [f'bpset temp0,{identity} && w@408114==((temp6+temp7)&ffff)',f'bpset temp0,{identity} && w@408114!=((temp6+temp7)&ffff),{{{interrupted}}}','g','bpclear']
        commands+=observe_state(f'BEFORE{i:04d}')+[f'bpset {endpoint:x},{identity},{{{finish}}}',f'bpset 974,{identity}']+events+['g','bpclear']+observe_state(f'AFTER{i:04d}')+['temp0=d@sp','temp6=w@408114','temp7=w@(sp+4)']
    commands+=['quit',''];(out/'probe.debug').write_text('\n'.join(commands))
    source=(ROOT/'mame/announcement_probe.lua').read_text().replace('frame>=30000',f'frame>={args.max_frame}')
    if args.input_offset:
        source=source.replace('local log=assert',f'for _,e in ipairs(events) do e[1]=e[1]+{args.input_offset} end\nlocal log=assert',1)
    # Progress is a read-only observation and is bounded with the same run.
    source=source.replace('if frame==1000 then',"if frame%600==0 then local p=assert(io.open(directory..'/frame-progress.json','wb'));p:write(string.format('{\"screen_frame\":%d}\\n',frame));p:close() end\n if frame==1000 then")
    lua=out/'input-source.lua';lua.write_text(source)
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_ANNOUNCEMENT_DIR':str(out)}
    env=os.environ.copy();env.update(settings)
    cmd=[exe,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
         '-window','-resolution','320x240','-keyboardprovider','none','-mouseprovider','none','-lightgunprovider','none','-joystickprovider','none',
         '-uifontprovider','none','-midiprovider','none','-networkprovider','none','-output','none','-noreadconfig',
         '-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0','-autoboot_script',str(lua),
         '-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    report={'schema':'powergoal.compact-natural-scorer.v1','milestone':'M18','complete':False,'mame':'0.276','requested_entry':args.entry,'endpoint':endpoint,
            'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'capture_source_sha256':sha(Path(__file__)),
            'input_source_sha256':sha(lua),'ordinary_input_offset_frames':args.input_offset,'arguments':cmd,'environment_overrides':settings,
            'limits':{'screen_frame':args.max_frame,'intervals':args.updates,'wall_seconds':args.timeout},
            'mutations':'No game RAM, ROM or CPU-register writes. Only ordinary recorded input ports, debugger variables and breakpoints.',
            'state_scope':'Full work RAM/shared only at entry and finish. Interval snapshots contain the six named regions and actual registers/context. No claim of full-RAM interval equivalence.',
            'event_contract':'SPRITE records real31a0/3220 queue calls after clipping. DRAW/PROJECT records helper entry; tagged callback observations are real original entry calls.',
            'regions':[{ 'name':name,'address':address,'bytes':size} for name,address,size in REGIONS]}
    error=None
    try:
        with (out/'mame.log').open('w') as stream:proc=subprocess.run(cmd,cwd=out,env=env,stdout=stream,stderr=subprocess.STDOUT,timeout=args.timeout)
        assert proc.returncode==0,f'MAME returned {proc.returncode}'
    except Exception as caught:error=str(caught)
    log=(out/'debug.log').read_text(errors='replace') if (out/'debug.log').exists() else ''
    report['search_entries']=[{'kind':'SEARCH_ENTRY',**{k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',line)}} for line in log.splitlines() if line.startswith('SEARCH_ENTRY ')]
    samples=[];previous={};temporary=[]
    for match in re.finditer(r'^(BEFORE\d{4}|AFTER\d{4}) PC=',log,re.M):
        label=match.group(1);state={'label':label,'registers':parse_registers(out/'debug.log',label),'regions':{}}
        context=re.search(r'^'+label+r'_CONTEXT (.*)$',log,re.M)
        if context:state['context']={k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',context.group(1))}
        for name,address,size in REGIONS:
            path=out/f'{label.lower()}-{name}.bin'
            if not path.exists():continue
            data=path.read_bytes();assert len(data)==size
            encoded={'sha256':sha_bytes(data),'patches':patches(previous[name],data)} if name in previous else {'sha256':sha_bytes(data),'hex':data.hex()}
            # Verify the serialized delta against the actual sampled bytes before deleting the temporary file.
            rebuilt=bytearray(previous.get(name,b''))
            if 'hex' in encoded:rebuilt=bytearray.fromhex(encoded['hex'])
            else:
                for offset,hexdata in encoded['patches']:rebuilt[offset:offset+len(hexdata)//2]=bytes.fromhex(hexdata)
            assert bytes(rebuilt)==data
            state['regions'][name]=encoded;previous[name]=data;temporary.append(path)
        samples.append((match.start(),state))
    entry=re.search(r'^ACTION_ENTRY PC=',log,re.M);finish=re.search(r'^FINISHED PC=',log,re.M)
    if entry:report['entry_registers']=parse_registers(out/'debug.log','ACTION_ENTRY')
    if finish:report['finish_registers']=parse_registers(out/'debug.log','FINISHED')
    for i,(start,state) in enumerate(samples):
        end=samples[i+1][0] if i+1<len(samples) else (finish.start() if finish else len(log))
        state['events']=[{'kind':line.split(' ',1)[0],**{k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',line)}} for line in log[start:end].splitlines() if line.split(' ',1)[0] in EVENTS]
    report['samples']=[s for _,s in samples]
    report['recorded_intervals']=sum(s['label'].startswith('BEFORE') for _,s in samples)
    report['event_counts']={name:sum(e['kind']==name for _,s in samples for e in s['events']) for name in EVENTS}
    report['interrupted_resume']=bool(re.search(r'^INTERRUPTED PC=',log,re.M))
    report['complete']=bool(entry and finish and not error and not report['interrupted_resume'])
    if not report['complete']:report['error']=error or 'No complete original action before capture bound'
    report['sample_delta_contract']='First sample per region has hex; every subsequent same-named region applies [byte_offset,hex] runs to the previous sample. SHA256 binds each reconstructed sample. Labels retain chronological before/after order.'
    report['retained_files_sha256']={p.relative_to(out).as_posix():sha(p) for p in out.rglob('*') if p.is_file() and p not in temporary and p.name!='run.json'}
    (out/'run.json').write_text(json.dumps(report,separators=(',',':'))+'\n')
    for path in temporary:path.unlink()
    print(json.dumps({k:report.get(k) for k in ('complete','requested_entry','recorded_intervals','event_counts','error')},indent=2))
    if not report['complete']:raise SystemExit(2)
if __name__=='__main__':main()
