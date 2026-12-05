#!/usr/bin/env python3
"""Capture one original gameplay subroutine call with MAME's debugger.

Uses an isolated MAME configuration and observes attract-mode execution. No game
registers or RAM are changed. Debugger temporary variables remember the caller's
return PC and stack pointer so an interrupt return cannot finish the capture.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

from validate_gameplay import parse_registers, verify_return

ROOT = Path(__file__).resolve().parents[1]
REGISTERS = ("pc", "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7",
             "a0", "a1", "a2", "a5", "sp")


def printf_registers(label: str) -> str:
    fields = " ".join(f"{name.upper()}=%08X" for name in REGISTERS)
    return f'printf "{label} {fields}\\n",' + ",".join(REGISTERS)


def capture(args) -> dict:
    output = args.out.resolve()
    rom_directory = args.rom_dir.resolve()
    if output.exists() and any(output.iterdir()):
        raise ValueError("Use a new empty output directory")
    if args.frame < 1 or args.timeout < 1:
        raise ValueError("frame and timeout must be positive")
    executable = shutil.which(args.mame)
    if executable is None:
        raise ValueError(f"MAME executable not found: {args.mame}")
    output.mkdir(parents=True, exist_ok=True)
    for subdirectory in ("config", "nvram", "snapshots"):
        (output / subdirectory).mkdir()

    if args.kind == "actor":
        entry = 0x23448
        before_label, after_label = "MOVEMENT", "AFTER"
        before_name, after_name = "movement-before-workram.bin", "movement-after-workram.bin"
    else:
        entry = 0x2AD4E
        before_label, after_label = "BALL_BEFORE", "BALL_AFTER"
        before_name, after_name = "before-workram.bin", "after-workram.bin"

    # Relative filenames contain no debugger metacharacters. subprocess cwd is
    # the isolated output directory, which also receives MAME's debug.log.
    debugger_script = "\n".join([
        "focus maincpu", "g", f"bpset {entry:x}", "g",
        printf_registers(before_label),
        f"save {before_name},400000:maincpu,20000",
        "temp0=sp", "temp1=d@sp", "bpclear",
        "bpset temp1,sp==temp0+4", "g",
        printf_registers(after_label),
        f"save {after_name},400000:maincpu,20000", "quit", "",
    ])
    script_path = output / "probe.debug"
    script_path.write_text(debugger_script)
    command = [executable, "pwrgoal", "-rompath", str(rom_directory),
               "-video", "none", "-sound", "none", "-nothrottle", "-nosleep",
               "-frameskip", "0", "-debug", "-debugger", "qt",
               "-debugscript", str(script_path), "-debuglog", "-autoboot_delay", "0",
               "-autoboot_script", str(ROOT / "mame/trace_window.lua"),
               "-skip_gameinfo", "-noplugins",
               "-inipath", str(output / "config"),
               "-cfg_directory", str(output / "config"),
               "-nvram_directory", str(output / "nvram"),
               "-snapshot_directory", str(output / "snapshots")]
    environment = os.environ.copy()
    settings = {"SDL_VIDEODRIVER": "dummy", "QT_QPA_PLATFORM": "offscreen",
                "PWRGOAL_TRACE_FRAME": str(args.frame), "PWRGOAL_TRACE_DIR": str(output)}
    environment.update(settings)
    receipt = {"arguments": command, "working_directory": str(output),
               "environment_overrides": settings, "kind": args.kind,
               "entry_pc": f"0x{entry:06x}", "timeout_seconds": args.timeout,
               "script_sha256": hashlib.sha256(script_path.read_bytes()).hexdigest(),
               "game_state_mutations": "None; debugger breakpoints and debugger temporary variables only"}
    try:
        with (output / "mame.log").open("w") as log:
            result = subprocess.run(command, cwd=output, env=environment,
                                    stdout=log, stderr=subprocess.STDOUT, timeout=args.timeout)
        receipt["exit_code"] = result.returncode
        if result.returncode:
            raise RuntimeError(f"MAME exited with {result.returncode}; see {output / 'mame.log'}")
        before = parse_registers(output / "debug.log", before_label)
        after = parse_registers(output / "debug.log", after_label)
        before_ram = (output / before_name).read_bytes()
        after_ram = (output / after_name).read_bytes()
        if len(after_ram) != 0x20000:
            raise AssertionError("Incomplete after-call Work RAM capture")
        receipt["call"] = verify_return(before, after, before_ram, entry)
        receipt["before_registers"] = {name: f"0x{value:08x}" for name, value in before.items()}
        receipt["after_registers"] = {name: f"0x{value:08x}" for name, value in after.items()}
        receipt["ram_sha256"] = {name: hashlib.sha256((output / name).read_bytes()).hexdigest()
                                  for name in (before_name, after_name)}
        receipt["complete"] = True
    except Exception as error:
        receipt["complete"] = False
        receipt["error"] = str(error)
        raise
    finally:
        (output / "run.json").write_text(json.dumps(receipt, indent=2) + "\n")
    return receipt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mame", default="mame")
    parser.add_argument("--rom-dir", type=Path, required=True)
    parser.add_argument("--kind", choices=("actor", "ball"), required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--frame", type=int, default=1560)
    parser.add_argument("--timeout", type=int, default=180)
    print(json.dumps(capture(parser.parse_args()), indent=2))
