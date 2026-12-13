#!/usr/bin/env python3
"""Record an unchanged goal actor from callback entry to genuine reset.

The ordinary announcement_probe input sequence reaches the original goal.
Only debugger temporaries/breakpoints and ordinary input ports are used.
"""
import argparse,hashlib,json,os,re,shutil,subprocess
from pathlib import Path
from capture_ai import save
from validate_gameplay import parse_registers
ROOT=Path(__file__).resolve().parents[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mame',default='mame');p.add_argument('--out',type=Path,required=True);p.add_argument('--entry',type=lambda x:int(x,0),default=0xf550);p.add_argument('--updates',type=int,default=900);p.add_argument('--timeout',type=int,default=300);args=p.parse_args()
 out=args.out.resolve();assert not out.exists() or not any(out.iterdir());exe=shutil.which(args.mame);assert exe
 for name in ('config','nvram','snapshots'):(out/name).mkdir(parents=True,exist_ok=True)
 identity='a2==temp2 && d@40e776==temp3'
 commands=['focus maincpu','g',f'bpset {args.entry:x},w@410126==0','g','bpclear','temp2=a2','temp3=d@40e776']+save('ACTION_ENTRY')
 end=';'.join(save('FINISHED')+['quit']);interrupted=';'.join(save('INTERRUPTED_RESUME')+['quit'])
 def trace(pc,name,fields):
  common=[('FRAME','w@408114'),('ACTOR','a2'),('SLOT','d@40e776')]+fields
  return f'bpset {pc:x},{identity},{{printf "'+name+' PC=%08X '+' '.join(k+'=%08X' for k,_ in common)+'\\n",pc,'+','.join(v for _,v in common)+';g}'
 events=[]
 for pc in (0xf6f2,0xf7a0,0xf84e,0xf9f2,0xfc98,0xfe08,0xff04,0x10036,0x10118,0x10296,0xf670,0x10608,0x106b0):events.append(trace(pc,'ENTRY',[('D5','d5'),('D6','d6'),('D7','d7'),('A3','a3')]))
 for pc in (0x10d52,0x10d7c,0x10dd6,0x179d0,0x7b76,0x7ba2,0x7bd6):events.append(trace(pc,'DRAW',[('D0','d0'),('D5','d5'),('A3','a3'),('X','w@(a2+6)'),('Y','w@(a2+8)'),('Z','w@(a2+a)'),('FACING','w@(a2+5e)'),('PHASE','w@(a2+58)'),('LOD','w@40fc48')]))
 for pc in (0x31a0,0x3220):events.append(trace(pc,'SPRITE',[('ID','d0&ffff'),('WORD','(d0>>10)&ffff'),('PX','d2&ffff'),('PY','d3&ffff'),('DRAW','d4&ffff'),('SORT','a0&ffff')]))
 for pc,kind in ((0x1886,'SOUND'),(0x1a4e,'SOUNDSTOP'),(0xb8a,'CALLBACK'),(0xa80,'RESTART')):events.append(trace(pc,kind,[('ID','w@(sp+4)'),('A0','a0')]))
 for pc in (0xa8a,0xaf8):events.append(trace(pc,'CREATE',[('ID','w@(sp+4)'),('TARGET','d@(sp+6)')]))
 events.append(trace(0xb7e,'REGISTER',[('TARGET','d@(sp+4)')]))
 events.append(trace(0x2b22a,'CLAIM',[('OWNER','d@411b8a')]))
 for i in range(args.updates):
  if i:commands += [f'bpset temp0,{identity} && w@408114==((temp6+temp7)&ffff)',f'bpset temp0,{identity} && w@408114!=((temp6+temp7)&ffff),{{{interrupted}}}','g','bpclear']
  commands+=save(f'BEFORE{i:04d}')+[f'bpset 14ba8,{identity},{{{end}}}',f'bpset 106be,{identity},{{{end}}}',f'bpset 974,{identity}']+events+['g','bpclear']+save(f'AFTER{i:04d}')+['temp0=d@sp','temp6=w@408114','temp7=w@(sp+4)']
 commands+=['quit',''];(out/'probe.debug').write_text('\n'.join(commands));shutil.copyfile(__file__,out/'capture-source.py')
 lua=ROOT/'mame/announcement_probe.lua';shutil.copyfile(lua,out/'input-source.lua');settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':'1000','PWRGOAL_TRACE_DIR':str(out),'PWRGOAL_ANNOUNCEMENT_DIR':str(out)};env=os.environ.copy();env.update(settings)
 cmd=[str(Path(exe).resolve()),'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0','-autoboot_script',str(lua),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
 report={'complete':False,'arguments':cmd,'environment_overrides':settings,'program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'runner_sha256':sha(Path(__file__)),'input_source_sha256':sha(lua),'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),'mutations':'No ROM, game RAM or CPU-register writes; ordinary recorded coin/start/button inputs and debugger temporaries only.'}
 error=None
 try:
  with (out/'mame.log').open('w') as f:result=subprocess.run(cmd,cwd=out,env=env,stdout=f,stderr=subprocess.STDOUT,timeout=args.timeout)
  assert result.returncode==0
  text=(out/'debug.log').read_text();starts=list(re.finditer(r'^BEFORE\d{4} PC=',text,re.M));report['recorded_before_intervals']=len(starts)
  assert not re.search(r'^INTERRUPTED_RESUME PC=',text,re.M),'nonconsecutive resume'
  assert re.search(r'^FINISHED PC=',text,re.M),'no original reset'
  rows=[]
  for i,start in enumerate(starts):
   label='FINISHED' if i==len(starts)-1 else f'AFTER{i:04d}';before=parse_registers(out/'debug.log',f'BEFORE{i:04d}');after=parse_registers(out/'debug.log',label);finish=re.search(r'^'+label+r' PC=',text[start.start():],re.M);assert finish
   eventrows=[]
   for line in text[start.start():start.start()+finish.start()].splitlines():
    if line.startswith(('ENTRY ','DRAW ','SPRITE ','SOUND ','SOUNDSTOP ','CALLBACK ','REGISTER ','CREATE ','RESTART ','CLAIM ')):eventrows.append({'kind':line.split()[0],**{k.lower():int(v,16) for k,v in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)',line)}})
   rows.append({'update':i+1,'before_registers':before,'after_registers':after,'after_debug_label':label,'events':eventrows})
  for region in ('workram','shared'):shutil.copyfile(out/f'finished-{region}.bin',out/f'after{len(rows)-1:04d}-{region}.bin')
  report.update(complete=True,entry=hex(rows[0]['before_registers']['PC']),actor=hex(rows[0]['before_registers']['A2']),finish_pc=hex(rows[-1]['after_registers']['PC']),intervals=rows,consecutive_original_frames=True)
 except Exception as e:error=e;report['error']=str(e)
 finally:
  report['sha256']={str(f.relative_to(out)):sha(f) for f in out.rglob('*') if f.is_file() and f.name not in ('run.json','mame.log')};(out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
 if error:raise error
 print(json.dumps({'complete':True,'intervals':len(rows),'out':str(out)}))
if __name__=='__main__':main()
