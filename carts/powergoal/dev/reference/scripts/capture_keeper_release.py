#!/usr/bin/env python3
"""Capture the first original keeper release without changing RAM or inputs."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess

ROOT=Path(__file__).resolve().parents[1]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mame',required=True)
    parser.add_argument('--rom-dir',type=Path,default=ROOT/'roms')
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--kind',choices=('any','throw','kick'),default='any')
    parser.add_argument('--frame-limit',type=int,default=12000)
    parser.add_argument('--window',type=int,default=130)
    args=parser.parse_args();out=args.out.resolve()
    if out.exists() and any(out.iterdir()):raise ValueError('Use an empty output directory')
    for folder in ('config','nvram'):(out/folder).mkdir(parents=True,exist_ok=True)
    script=ROOT/'mame/keeper_release_capture.lua'
    settings={'SDL_VIDEODRIVER':'dummy','SDL_AUDIODRIVER':'dummy','PWRGOAL_KEEPER_CAPTURE_DIR':str(out),
              'PWRGOAL_KEEPER_RELEASE_KIND':args.kind,'PWRGOAL_KEEPER_CAPTURE_LIMIT':str(args.frame_limit),
              'PWRGOAL_KEEPER_CAPTURE_WINDOW':str(args.window)}
    command=[args.mame,'pwrgoal','-rompath',str(args.rom_dir.resolve()),'-video','none','-sound','none',
             '-nothrottle','-nosleep','-frameskip','0','-skip_gameinfo','-noplugins','-autoboot_delay','0',
             '-autoboot_script',str(script),'-inipath',str(out/'config'),'-cfg_directory',str(out/'config'),
             '-nvram_directory',str(out/'nvram'),'-snapshot_directory',str(out),'-seconds_to_run',str(args.frame_limit//58+10)]
    receipt={'arguments':command,'environment_overrides':settings,'initial_nvram_sha256':{},
             'lua_sha256':hashlib.sha256(script.read_bytes()).hexdigest(),
             'runner_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
             'mutations':'None; read-only frame/RAM/sprite/palette capture, no injected inputs'}
    with (out/'mame.log').open('w') as log:
        result=subprocess.run(command,cwd=ROOT,env={**os.environ,**settings},stdout=log,stderr=subprocess.STDOUT)
    receipt['exit_code']=result.returncode
    receipt['complete']=json.loads((out/'complete.json').read_text()) if (out/'complete.json').exists() else None
    (out/'run.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt['complete'],indent=2))
    if result.returncode or not receipt['complete'] or receipt['complete']['reason']!='release_window_complete':
        raise SystemExit('No complete release window; see the capture log and receipt')


if __name__=='__main__':main()
