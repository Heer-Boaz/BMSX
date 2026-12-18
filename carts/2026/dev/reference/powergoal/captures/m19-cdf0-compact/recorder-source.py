#!/usr/bin/env python3
"""M19 bounded natural CDF0 capture with small, lossless state deltas.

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
REGIONS=(('match','410090',0x170),('foul','4106c0',0x120),
         ('actors','4123c0',0x1740),('ball','413b48',0x100),
         ('effect','40fc66',0x250),('modes','40f780',0x40),
         ('sound','40e7c8',392),('timers','417c00',64),
         ('stack','temp4',512),('shared','c00000',2048))
EVENTS=('SOUND','STOP_SOUND','CALLBACK','ALLOCATE','ANNOUNCEMENT','WAIT_ACTOR','PHASE','EFFECT')
def sha_bytes(b):return hashlib.sha256(b).hexdigest()
def sha(p):return sha_bytes(p.read_bytes())
def observe_state(label):
    return [registers(label),f'printf "{label}_CONTEXT FRAME=%08X SCORE0=%08X SCORE1=%08X SLOT=%08X GUARD=%08X MODE=%08X FLAGS=%08X STACKBASE=%08X\\n",w@408114,w@4139ca,w@413a4a,d@40e776,b@408110,b@41011d,b@40f7aa,temp4']+[f'save {label.lower()}-{name}.bin,{address}:maincpu,{size:x}' for name,address,size in REGIONS]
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
    ap.add_argument('--entry',type=lambda x:int(x,0),choices=(0xcdf0,),default=0xcdf0)
    ap.add_argument('--max-frame',type=int,default=16000);ap.add_argument('--updates',type=int,default=900)
    ap.add_argument('--timeout',type=int,default=240);ap.add_argument('--input-offset',type=int,default=0)
    args=ap.parse_args();assert 3000<args.max_frame<=16000 and 1<=args.updates<=1200 and 0<=args.input_offset<=1200 and 0<args.timeout<=240
    out=args.out.resolve();assert not out.exists() or not any(out.iterdir())
    for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
    shutil.copyfile(Path(__file__),out/'recorder-source.py')
    exe=shutil.which(args.mame);assert exe;exe=str(Path(exe).resolve())
    identity='d@40e776==temp3'
    def event(pc,name,values,condition=identity):
        fields=[('FRAME','w@408114'),('ACTOR','a2'),('SLOT','d@40e776')]+values
        if not any(key=='SP' for key,_ in fields):fields.append(('SP','sp'))
        fields += [(f'STACK{offset:02X}',f'd@(sp+{offset:x})') for offset in range(0,16,4)]
        return f'bpset {pc:x},{condition},{{printf "{name} PC=%08X '+' '.join(k+'=%08X' for k,_ in fields)+'\\n",pc,'+','.join(v for _,v in fields)+';g}'
    commands=['focus maincpu','g',f'bpset {args.entry:x}','g','bpclear',
              'temp2=a2','temp3=d@40e776','temp4=sp-100']+save('ACTION_ENTRY')
    commands+=['printf "ACTION_ENTRY_CONTEXT FRAME=%08X SCORE0=%08X SCORE1=%08X SLOT=%08X STACKBASE=%08X\\n",w@408114,w@4139ca,w@413a4a,d@40e776,temp4']
    finish=';'.join(save('FINISHED')+['printf "FINISHED_CONTEXT FRAME=%08X SCORE0=%08X SCORE1=%08X SLOT=%08X STACKBASE=%08X\\n",w@408114,w@4139ca,w@413a4a,d@40e776,temp4','quit'])
    interrupted=';'.join(save('INTERRUPTED')+['quit'])
    events=[]
    events.append(event(0x1886,'SOUND',[('ID','w@(sp+4)')]))
    events.append(event(0x1a4e,'STOP_SOUND',[('ID','w@(sp+4)')]))
    events.append(event(0xb8a,'CALLBACK',[('ID','w@(sp+4)'),('D0','d0'),('D7','d7'),('A0','a0'),('A3','a3'),('SP','sp'),('RET','d@sp')]))
    for pc in (0xaee,0xa80,0x52be):
        values=[(f'D{i}',f'd{i}') for i in range(5)]+[('A0','a0'),('A3','a3'),('SP','sp'),('RET','d@sp')]
        if pc in (0xaee,0xa80):values.append(('TASK_ID','w@(sp+4)'))
        if pc==0xaee:values.append(('EXTRA_ACTOR','d@(sp+6)'))
        events.append(event(pc,'ALLOCATE',values))
    events.append(event(0x8256,'ANNOUNCEMENT',[('ID','d0&ffff'),('SP','sp'),('RET','d@sp')]))
    events.append(event(0xd400,'WAIT_ACTOR',[('A0','a0'),('SP','sp'),('RET','d@sp'),('D7','d7')]))
    for pc in (0xce32,0xce40,0xce5e,0xce88,0xce9c,0xced0,0xcee0,0xcfd4,0xd068,0xd0c6,0xd13e):events.append(event(pc,'PHASE',[('D0','d0'),('D2','d2'),('D4','d4'),('D7','d7'),('A0','a0'),('A3','a3'),('SP','sp')]))
    for pc in (0xd458,0x10e50):events.append(event(pc,'EFFECT',[('D0','d0'),('D2','d2'),('D3','d3'),('D4','d4'),('D7','d7'),('A3','a3'),('SP','sp')]))
    endpoint=0xb18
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
    report={'schema':'powergoal.compact-natural-foul.v2','milestone':'M19','complete':False,'mame':'0.276','requested_entry':args.entry,'endpoint':endpoint,
            'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'capture_source_sha256':sha(Path(__file__)),
            'input_source_sha256':sha(lua),'ordinary_input_offset_frames':args.input_offset,'arguments':cmd,'environment_overrides':settings,
            'limits':{'screen_frame':args.max_frame,'intervals':args.updates,'wall_seconds':args.timeout},
            'mutations':'No game RAM, ROM or CPU-register writes. Only ordinary recorded input ports, debugger variables and breakpoints.',
            'state_scope':'Full work RAM/shared only at entry and finish. Interval samples contain ten explicitly named regions and actual original registers; fixed stack window is entrySP-256..entrySP+256. No full-RAM interval equivalence claim.',
            'event_contract':'Original match-task identity is the measured scheduler slot, independent of changing A2. Events are pre-instruction helper-entry observations, not synthetic completions; scheduler/helper side effects remain original. SOUND/STOP_SOUND/CALLBACK read the original pushed WORD at SP+4. A80/AEE task ID is WORD[SP+4]; only AEE extra actor is LONG[SP+6]. Every event retains16 bytes from the real SP as four big-endian LONGs. 52BE retains its separate D0..D4 register contract.',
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
    if entry:
        report['entry_registers']=parse_registers(out/'debug.log','ACTION_ENTRY')
        report['resolved_region_addresses']={name:(report['entry_registers']['SP']-256 if address=='temp4' else int(address,16)) for name,address,_ in REGIONS}
    if finish:report['finish_registers']=parse_registers(out/'debug.log','FINISHED')
    for label,key in [('ACTION_ENTRY','entry_context'),('FINISHED','finish_context')]:
        found=re.search(r'^'+label+r'_CONTEXT (.*)$',log,re.M)
        if found:report[key]={k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',found.group(1))}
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
