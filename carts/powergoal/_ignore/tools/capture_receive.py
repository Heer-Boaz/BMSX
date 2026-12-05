"""Follow a natural collection through the real scheduler on the user's F3 ROM."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from reference_cpu import REF

sys.path.insert(0,str(REF/'scripts'))
from capture_ai import registers

def capture(exe, roms, out):
    out.mkdir(parents=True,exist_ok=False)
    for name in ('config','nvram','snapshots'):
        (out/name).mkdir()
    # Restrict renderer/sound/yield taps by original return address and
    # actor task. Other actors and real sound/video keep running in MAME.
    columns = ('w@(a2+6)','w@(a2+8)','w@(a2+5e)','w@(a2+88)',
               'w@413b4e','w@413b50','w@413b52','w@413b68','w@413b6a',
               'w@413b6c','w@413b70','d@413b74','w@413bb8','w@413bba','w@413b84','w@413b48')
    def fields(tag):
        return 'printf "'+tag+' '+' '.join(['%08X']*len(columns))+'\\n",'+','.join(columns)
    commands=['focus maincpu','g','bpset 2ab96','g','temp2=a0',registers('COLLECTION'),
              'bpclear','bpset 168d6,a2==temp2','g',registers('DISPATCH'),
              'save input.bin,400000:maincpu,20000','temp3=a6','bpclear',
              'bpset 16994,a2==temp2 && a6==temp3','g',registers('RECEIVE'),'bpclear',
              'bpset 17368,a2==temp2 && a6==temp3 && d@sp==16a5c,{printf "PG_POSE %X %X\\n",a3,d5;g}',
              'bpset 1886,a2==temp2 && a6==temp3 && d@sp==16a1a,{printf "PG_SOUND %X\\n",w@(sp+4);g}',
              'bpset 16a70,a2==temp2 && a6==temp3,{'+fields('PG_WAIT')+';g}',
              'bpset 14bf4,a2==temp2 && a6==temp3','g',fields('PG_RESET'),
              'printf "PG_INPUT %08X\\n",d@(a2+28)','quit','']
    script=out/'probe.debug';script.write_text('\n'.join(commands))
    command=[str(exe),'pwrgoal','-rompath',str(roms),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
             '-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-autoboot_delay','0','-autoboot_script',str(REF/'mame/trace_window.lua'),
             '-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),
             '-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    env=dict(os.environ,SDL_VIDEODRIVER='dummy',SDL_AUDIODRIVER='dummy',QT_QPA_PLATFORM='offscreen',
             PWRGOAL_TRACE_FRAME='1560',PWRGOAL_TRACE_DIR=str(out))
    with (out/'mame.log').open('w') as log:
        subprocess.run(command,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,check=True,timeout=120)
    events=[line.split() for line in (out/'debug.log').read_text().splitlines() if line.startswith('PG_')]
    assert sum(x[0]=='PG_WAIT' for x in events)==10 and events[-1]==['PG_INPUT','FFFFFFFF']
    receipt=dict(mame=subprocess.check_output([exe,'-version'],encoding='utf8').strip(),frame_trigger=1560,
                 game='pwrgoal',script_sha256=hashlib.sha256(script.read_bytes()).hexdigest(),
                 input_sha256=hashlib.sha256((out/'input.bin').read_bytes()).hexdigest(),columns=columns,events=events)
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(receipt['mame'],receipt['input_sha256'],len(events),'events')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('mame','rom-dir','out'): p.add_argument('--'+name,required=True,type=Path)
    args=p.parse_args()
    capture(args.mame.resolve(),args.rom_dir.resolve(),args.out.resolve())
