#!/usr/bin/env python3
"""Run an explicit bounded MAME input scenario with isolated configuration."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

ROOT=Path(__file__).resolve().parents[1]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mame",default="mame")
    parser.add_argument("--rom-dir",type=Path,required=True)
    parser.add_argument("--scenario",type=Path,required=True,help="Lua plan or a captured scenario-resolved.lua")
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--nvram-seed",type=Path)
    parser.add_argument("--seconds-limit",type=int,default=120)
    parser.add_argument("--sound",action="store_true",help="enable emulated sound and write mixed output WAV")
    args=parser.parse_args()
    scenario=args.scenario.resolve(); output=args.out.resolve()
    if output.exists() and any(output.iterdir()): raise ValueError("Use a new empty output directory")
    if not scenario.is_file(): raise ValueError("Scenario file not found")
    if args.seconds_limit<=0: raise ValueError("seconds-limit must be positive")
    output.mkdir(parents=True,exist_ok=True)
    config=output/"config"; config.mkdir()
    nvram=output/"nvram";nvram.mkdir()
    if args.nvram_seed: shutil.copytree(args.nvram_seed.resolve(),nvram,dirs_exist_ok=True)
    seed_hashes={p.relative_to(nvram).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in nvram.rglob('*') if p.is_file()}
    shutil.copyfile(scenario,output/"scenario-source.lua")
    command=[args.mame,"pwrgoal","-rompath",str(args.rom_dir.resolve()),"-video","none","-nothrottle","-nosleep","-frameskip","0","-skip_gameinfo","-noplugins",
             "-inipath",str(config),"-cfg_directory",str(config),"-nvram_directory",str(nvram),"-snapshot_directory",str(output),"-state_directory",str(output),
             "-seconds_to_run",str(args.seconds_limit),"-autoboot_delay","0","-autoboot_script",str(ROOT/"mame/scenario.lua")]
    command += ["-sound","none"] if not args.sound else ["-sound","sdl","-wavwrite",str(output/"mixed-audio.wav")]
    environment=os.environ.copy();environment.update(SDL_VIDEODRIVER="dummy",SDL_AUDIODRIVER="dummy",PWRGOAL_SCENARIO=str(scenario),PWRGOAL_SCENARIO_DIR=str(output))
    receipt={"arguments":command,"scenario_sha256":hashlib.sha256(scenario.read_bytes()).hexdigest(),"initial_nvram_sha256":seed_hashes,
             "runner_sha256":hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
             "lua_runner_sha256":hashlib.sha256((ROOT/"mame/scenario.lua").read_bytes()).hexdigest(),
             "input_method":"MAME digital ioport_field:set_value; applied after named completed frame",
             "mutations":"input ports only; no direct writes to game RAM"}
    with (output/"mame.log").open("w") as log:
        result=subprocess.run(command,cwd=ROOT,env=environment,stdout=log,stderr=subprocess.STDOUT)
    receipt["exit_code"]=result.returncode
    receipt["complete"]=json.loads((output/"complete.json").read_text()) if (output/"complete.json").exists() else None
    resolved=output/"scenario-resolved.lua"
    receipt["resolved_scenario"]={"file":resolved.name,"sha256":hashlib.sha256(resolved.read_bytes()).hexdigest(),
                                  "scope":"Resolved plan data; no dofile dependencies"} if resolved.is_file() else None
    (output/"run.json").write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps({"output":str(output),"exit_code":result.returncode,"complete":receipt["complete"],
                      "resolved_scenario":receipt["resolved_scenario"]},indent=2))
    if result.returncode or not receipt["complete"] or receipt["complete"]["reason"]!="scenario_complete" or not receipt["resolved_scenario"]:
        raise SystemExit("Scenario did not finish normally with a resolved snapshot; see mame.log")


if __name__=="__main__": main()
