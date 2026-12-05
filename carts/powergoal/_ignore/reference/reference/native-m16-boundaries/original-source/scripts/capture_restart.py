#!/usr/bin/env python3
"""Observe an original goal-line corner decision or its complete corner actor.

Read-only debugger breakpoints/temporaries; no game RAM, ROM, CPU register or
input-port writes. The first naturally chosen corner after the requested frame
is followed, preserving the match-task origin for both perspectives.
"""
import argparse,hashlib,json,os,re,shutil,subprocess
from pathlib import Path
from capture_ai import save
from validate_gameplay import parse_registers
ROOT=Path(__file__).resolve().parents[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 ap=argparse.ArgumentParser(description=__doc__)
 ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,required=True)
 ap.add_argument('--kind',choices=('match','corner'),required=True)
 ap.add_argument('--human',action='store_true',help='Replay the retained ordinary input-port scenario then allow the original match to continue')
 ap.add_argument('--frame',type=int,default=1000);ap.add_argument('--timeout',type=int,default=240)
 args=ap.parse_args();out=args.out.resolve()
 if out.exists() and any(out.iterdir()):raise ValueError('Use a new empty directory')
 exe=shutil.which(args.mame)
 if exe is None:raise ValueError('MAME executable not found')
 exe=str(Path(exe).resolve())
 for sub in ('config','nvram','snapshots'):(out/sub).mkdir(parents=True,exist_ok=True)
 corner='(b@413b49&20)!=0 && ((b@413b48&40)==0 && (b@413b4e&80)==0 || (b@413b48&40)!=0 && (b@413b4e&80)!=0)'
 order=[]
 for pc in (0x2bef6,0x2a410,0x557c,0x1091a,0xe438):
  order.append(f'bpset {pc:x},w@410090==4 || (w@413b4e>1b00 && w@413b4e<e500),{{printf "ORDER FRAME=%04X PC=%08X ACTOR=%08X SLOT=%08X TASK=%04X MATCH=%04X\\n",w@408114,pc,a2,d@40e776,w@(d@40e776+4),w@410090;g}}')
 commands=['focus maincpu','g']+order+[f'bpset d160,{corner}','g','bpclear']+save('RESTART_ORIGIN')
 if args.kind=='corner':commands+=order+['bpset e810','g','bpclear']
 commands+=['temp2=a2','temp3=d@40e776']
 condition='d@40e776==temp3'+(' && a2==temp2' if args.kind=='corner' else '')
 endpoint='14ba8' if args.kind=='corner' else 'b18'
 finish=';'.join(['trace off']+save('FINISHED')+['quit'])
 for update in range(1200 if args.kind=='corner' else 500):
  if update:commands+=['bpset temp0,'+condition,'g','bpclear']
  commands+=save(f'BEFORE{update:04d}')+order
  commands+=[f'bpset {endpoint},{condition},{{{finish}}}',f'bpset 974,{condition}']
  for pc,label,fmt,values in [
   (0x1886,'SOUND','ID=%04X','w@(sp+4)'),(0x1a4e,'SOUND_STOP','ID=%04X','w@(sp+4)'),
   (0xb8a,'CALLBACK','ID=%04X A0=%08X A2=%08X','w@(sp+4),a0,a2'),
   (0xb7e,'REGISTER','ENTRY=%08X','d@(sp+4)'),
   (0xa8a,'ALLOC','ID=%04X ENTRY=%08X','w@(sp+4),d@(sp+6)'),
   (0xa80,'RESTART_TASK','ID=%04X','w@(sp+4)'),
   (0x31a0,'DRAW','ID=%04X A0=%08X X=%04X Y=%04X D4=%08X','d0&ffff,a0,d2&ffff,d3&ffff,d4'),
   (0x10d7c,'WALK','SPEED=%04X X=%04X Y=%04X FACING=%04X','w@(a2+88),w@(a2+6),w@(a2+8),w@(a2+5e)'),
   (0x10d24,'SIDEWALK','SPEED=%04X X=%04X Y=%04X FACING=%04X','w@(a2+88),w@(a2+6),w@(a2+8),w@(a2+5e)'),
   (0x10dd6,'KICK_DRAW','BASE=%04X X=%04X Y=%04X FACING=%04X','d0&ffff,w@(a2+6),w@(a2+8),w@(a2+5e)'),
   (0x15510,'IDLE','X=%04X Y=%04X FACING=%04X','w@(a2+6),w@(a2+8),w@(a2+5e)'),
   (0x2b22a,'CLAIM','ACTOR=%08X','a2'),(0x2b288,'RELEASE','ACTOR=%08X','a2'),
   (0x2b01e,'KICK','ENTRY=%08X ANGLE=%04X DIST=%04X SPEED=%04X','pc,d0&ffff,d1&ffff,d2&ffff'),
   (0x2b004,'KICK','ENTRY=%08X ANGLE=%04X DIST=%04X SPEED=%04X','pc,d0&ffff,d1&ffff,d2&ffff'),
   (0x2b00c,'KICK','ENTRY=%08X ANGLE=%04X DIST=%04X SPEED=%04X','pc,d0&ffff,d1&ffff,d2&ffff')]:
   commands.append(f'bpset {pc:x},{condition},{{printf "{label} {fmt}\\n",{values};g}}')
  if update<2:commands.append(f'trace interval-{update:04d}.trace,maincpu,noloop')
  commands+=['g']
  if update<2:commands+=['trace off']
  commands+=['bpclear']+save(f'AFTER{update:04d}')+['temp0=d@sp']
 commands+=['quit','']
 (out/'probe.debug').write_text('\n'.join(commands));shutil.copyfile(__file__,out/'capture-source.py')
 settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','QT_QPA_PLATFORM':'offscreen','PWRGOAL_TRACE_FRAME':str(args.frame),'PWRGOAL_TRACE_DIR':str(out)}
 seed_hashes={}
 if args.human:
  shutil.copytree(ROOT/'captures/nvram-seed-001',out/'nvram',dirs_exist_ok=True)
  seed_hashes={str(p.relative_to(out/'nvram')):sha(p) for p in (out/'nvram').rglob('*') if p.is_file()}
  scenario=(ROOT/'captures/player-control-001/scenario-resolved.lua').read_text().replace('[\"end_frame\"]=2700','[\"end_frame\"]=36000')
  (out/'scenario-source.lua').write_text(scenario)
  settings.update(PWRGOAL_SCENARIO=str(out/'scenario-source.lua'),PWRGOAL_SCENARIO_DIR=str(out),PWRGOAL_AI_CAPTURE_KIND='order')
 env=os.environ.copy();env.update(settings)
 command=[exe,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog','-autoboot_delay','0','-autoboot_script',str(ROOT/('mame/ai_capture.lua' if args.human else 'mame/trace_window.lua')),'-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
 report={'arguments':command,'environment_overrides':settings,'kind':args.kind,'mame':'0.276','program_sha256':sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),'runner_sha256':sha(Path(__file__)),'capture_helper_sha256':sha(ROOT/'scripts/capture_ai.py'),'lua_sha256':sha(ROOT/'mame/trace_window.lua'),'initial_nvram_sha256':seed_hashes,'human_input_scenario':args.human,'mutations':'No game RAM, ROM or CPU-register writes; optional retained ordinary input-port scenario plus debugger breakpoints/temporaries.'}
 try:
  with (out/'mame.log').open('w') as log:run=subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=args.timeout)
  assert run.returncode==0,run.returncode
  log=(out/'debug.log').read_text();assert re.search(r'^FINISHED PC=',log,re.M),'No original endpoint'
  count=len(re.findall(r'^BEFORE\d{4} PC=',log,re.M))
  for region in ('workram','shared'):shutil.copyfile(out/f'finished-{region}.bin',out/f'after{count-1:04d}-{region}.bin')
  intervals=[]
  for i in range(count):
   before=parse_registers(out/'debug.log',f'BEFORE{i:04d}');after=parse_registers(out/'debug.log','FINISHED' if i==count-1 else f'AFTER{i:04d}')
   assert before['A6']==after['A6']
   if args.kind=='corner':assert before['A2']==after['A2']
   if i<count-1:assert after['PC']==0x974
   intervals.append({'update':i+1,'before_registers':before,'after_registers':after})
  report.update(complete=True,entry=hex(intervals[0]['before_registers']['PC']),finish_pc=hex(intervals[-1]['after_registers']['PC']),origin_registers=parse_registers(out/'debug.log','RESTART_ORIGIN'),intervals=intervals)
  report['sha256']={p.name:sha(p) for p in out.iterdir() if p.is_file() and p.name not in ('mame.log','run.json')}
 except Exception as error:report.update(complete=False,error=str(error));raise
 finally:(out/'run.json').write_text(json.dumps(report,indent=2)+'\n')
 print(json.dumps({k:report[k] for k in ('complete','kind','entry','finish_pc')}|{'intervals':count},indent=2))
if __name__=='__main__':main()
