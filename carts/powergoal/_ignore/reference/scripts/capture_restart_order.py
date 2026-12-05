#!/usr/bin/env python3
"""Read-only original task-order trace for a complete naturally chosen corner."""
import argparse,hashlib,json,os,re,shutil,subprocess
from pathlib import Path
from capture_ai import save
ROOT=Path(__file__).resolve().parents[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,required=True);ap.add_argument('--frame',type=int,default=1000);ap.add_argument('--timeout',type=int,default=240);a=ap.parse_args();out=a.out.resolve()
 if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
 exe=shutil.which(a.mame);assert exe;exe=str(Path(exe).resolve())
 for name in ('config','nvram','snapshots'):(out/name).mkdir(parents=True,exist_ok=True)
 def order(pc,condition='1'):
  return f'bpset {pc:x},{condition},{{printf "ORDER FRAME=%04X PC=%08X ACTOR=%08X SLOT=%08X TASK=%04X MATCH=%04X ANN=%04X RADIUS=%04X READY=%02X\\n",w@408114,pc,a2,d@40e776,w@(d@40e776+4),w@410090,w@410162,w@410794,b@41079d;g}}'
 corner='(b@413b49&20)!=0 && ((b@413b48&40)==0 && (b@413b4e&80)==0 || (b@413b48&40)!=0 && (b@413b4e&80)!=0)'
 cmds=['focus maincpu','g']+[order(pc,'w@410090==4 || (w@413b4e>1b00 && w@413b4e<e500)') for pc in (0x2bef6,0x2a410,0x557c)]
 cmds += [f'bpset d160,{corner}','g','bpclear']+save('RESTART_ORIGIN')
 common=[order(pc) for pc in (0x2bef6,0x2a410,0x557c,0x1091a,0x10922,0xe438,0xe442,0x829a)]
 common+=['bpset b8a,1,{printf "CALLBACK FRAME=%04X SLOT=%08X TASK=%04X ID=%04X A0=%08X\\n",w@408114,d@40e776,w@(d@40e776+4),w@(sp+4),a0;g}',
          'bpset 974,w@(d@40e776+4)==7 || w@(d@40e776+4)==25 || w@(d@40e776+4)==21,{printf "TASK_WAIT FRAME=%04X SLOT=%08X TASK=%04X RETURN=%08X WAIT=%04X ANN=%04X RADIUS=%04X READY=%02X\\n",w@408114,d@40e776,w@(d@40e776+4),d@sp,w@(sp+4),w@410162,w@410794,b@41079d;g}']
 cmds+=common+['bpset e810','g','bpclear']+save('CORNER_BEGIN')+['temp2=a2','temp3=d@40e776']
 cmds+=common
 finish=';'.join(save('FINISHED')+['quit'])
 cmds += [f'bpset 14ba8,a2==temp2 && d@40e776==temp3,{{{finish}}}','g','quit','']
 (out/'probe.debug').write_text('\n'.join(cmds));shutil.copyfile(__file__,out/'capture-source.py')
 settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':str(a.frame),'PWRGOAL_TRACE_DIR':str(out)};env=os.environ.copy();env.update(settings)
 cmd=[exe,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0','-autoboot_script',str(ROOT/'mame/trace_window.lua'),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
 report={'arguments':cmd,'environment_overrides':settings,'mutations':'No original game RAM, ROM, CPU register or input-port writes; debugger breakpoints and temporaries only.','program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'runner_sha256':sha(Path(__file__))}
 try:
  with (out/'mame.log').open('w') as log:run=subprocess.run(cmd,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=a.timeout)
  assert run.returncode==0;log=(out/'debug.log').read_text();assert re.search(r'^FINISHED PC=00014BA8',log,re.M)
  data=[]
  for line in log.splitlines():
   if line.startswith(('ORDER ','TASK_WAIT ','CALLBACK ')):data.append({'kind':line.split()[0],**{k:int(v,16) for k,v in re.findall(r'([A-Z]+)=([0-9A-F]+)',line)}})
  report.update(complete=True,events=data,sha256={p.name:sha(p) for p in out.iterdir() if p.is_file() and p.name not in ('mame.log','run.json')})
 except Exception as error:report.update(complete=False,error=str(error));raise
 finally:(out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
 print(json.dumps({'complete':True,'events':len(data),'out':str(out)},indent=2))
if __name__=='__main__':main()
