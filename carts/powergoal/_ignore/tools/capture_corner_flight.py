"""Read-only MAME: follow the natural corner kick into the next owner's slot."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from reference_cpu import REF

sys.path.insert(0,str(REF/'scripts'))
from capture_ai import save

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ('mame','rom-dir','out'): parser.add_argument('--'+key,type=Path,required=True)
    opt=parser.parse_args(); out=opt.out.resolve(); out.mkdir(parents=True,exist_ok=False)
    for name in ('config','nvram','snapshots'): (out/name).mkdir()
    # First wait for an actor actually dispatched to e810. Only its kick
    # qualifies, irrespective of how long the approach or airmail takes.
    obs='printf "PG_BALL %04X %04X %04X %04X %04X %04X %04X %04X %04X %04X %08X %04X %04X %04X %04X %08X %08X\\n",w@408114,w@413b48,w@413b4e,w@413b50,w@413b52,w@413b68,w@413b6a,w@413b6c,w@413b70,w@413b84,d@413b74,w@411b84,w@411b86,w@411b88,w@413b86,d@411b8a,d@411b8e'
    script=out/'probe.debug'
    script.write_text('\n'.join(['focus maincpu','g','bpset e810','g','temp2=a2','bpclear',
        'bpset 2b01e,a2==temp2','bpset 2b00c,a2==temp2','bpset 2b004,a2==temp2','g','bpclear',*save('KICK'),'temp0=d@sp',
        'bpset temp0,a2==temp2','g','bpclear',*save('LAUNCHED'),
        'bpset 2a410,1,{'+obs+';g}','bpset 2b22a,a2!=temp2','g','bpclear',*save('COLLECT'),
        'temp1=a2','temp0=d@sp','bpset temp0,a2==temp1','g',*save('OWNED'),'quit','']))
    cmd=[str(opt.mame.resolve()),'pwrgoal','-rompath',str(opt.rom_dir.resolve()),'-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
         '-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-autoboot_delay','0','-autoboot_script',str(REF/'mame/trace_window.lua'),
         '-skip_gameinfo','-noplugins','-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),'-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out/'snapshots')]
    env=dict(os.environ,SDL_VIDEODRIVER='dummy',SDL_AUDIODRIVER='dummy',QT_QPA_PLATFORM='offscreen',PWRGOAL_TRACE_FRAME='1000',PWRGOAL_TRACE_DIR=str(out))
    with (out/'mame.log').open('w') as log:
        subprocess.run(cmd,cwd=out,env=env,stdout=log,stderr=subprocess.STDOUT,check=True,timeout=240)
    events=[[int(w,16) for w in line.split()[1:]] for line in (out/'debug.log').read_text().splitlines() if line.startswith('PG_BALL ')]
    files=[f for f in out.iterdir() if f.suffix=='.bin' or f.name in ('probe.debug','debug.log')]
    receipt={'mame':subprocess.check_output([cmd[0],'-version'],text=True).strip(),'sha256':{f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(files)},'ball':events}
    assert (out/'owned-workram.bin').is_file() and events
    (out/'run.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(receipt['mame'],hex(events[0][0]),hex(events[-1][0]),len(events),'ball slots')
if __name__=='__main__': main()
