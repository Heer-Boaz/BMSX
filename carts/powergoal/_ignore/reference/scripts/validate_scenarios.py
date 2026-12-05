#!/usr/bin/env python3
"""Check frame-zero input handling and frozen scenario replay in real MAME.

Two four-observation runs (frames 0..3) exercise only these runner contracts.
This does not test match behavior, game physics or audio.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def validate(mame: str, rom_dir: Path, output: Path, report_path: Path):
    executable = shutil.which(mame)
    if executable is None:
        raise ValueError(f"MAME executable not found: {mame}")
    output = output.resolve()
    if output.exists() and any(output.iterdir()):
        raise ValueError("Use a new empty output directory")
    output.mkdir(parents=True, exist_ok=True)
    dependency = output / "shared-plan.lua"
    source = output / "source.lua"
    # Include escaped strings, booleans, a float and empty tables to exercise
    # source serialization, without adding any extra emulated scenario behavior.
    dependency.write_text('''return {
    name="frozen \\"quoted\\" plan\\nline",
    end_frame=3,
    events={{frame=0,control="right",value=1},{frame=2,control="right",value=0}},
    capture_frames={0,2},
    metadata={enabled=true,scale=0.125,empty={}}
}\n''')
    # Lua accepts this JSON-quoted path (only ordinary pathname characters are
    # needed here). The source is intentionally dependent on a separate file.
    source.write_text("return dofile(" + json.dumps(str(dependency), ensure_ascii=False) + ")\n")
    source_hash = sha256(source)
    dependency_hash = sha256(dependency)

    def run(plan, directory):
        command = [sys.executable, str(ROOT / "scripts/run_scenario.py"),
                   "--mame", executable, "--rom-dir", str(rom_dir.resolve()),
                   "--scenario", str(plan), "--out", str(directory), "--seconds-limit", "10"]
        result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=60)
        (output / (directory.name + "-runner.log")).write_text(result.stdout + result.stderr)
        if result.returncode:
            raise AssertionError(f"Scenario run failed: {directory}; see its mame.log")
        receipt = json.loads((directory / "run.json").read_text())
        assert receipt["complete"] == {"captures": 2, "frame": 3, "reason": "scenario_complete"}
        assert receipt["resolved_scenario"]["sha256"] == sha256(directory / "scenario-resolved.lua")
        return receipt

    original = output / "original"
    original_receipt = run(source, original)
    frozen = original / "scenario-resolved.lua"
    # Remove both original input sources before replay. A remaining hidden
    # source-file dependency would now fail instead of silently reloading them.
    shutil.copyfile(dependency, output / "shared-plan-evidence.lua")
    source.unlink()
    dependency.unlink()
    replay = output / "replay"
    replay_receipt = run(frozen, replay)

    expected_events = [
        {"frame": 0, "control": "right", "value": 1, "phase": "after_completed_frame"},
        {"frame": 2, "control": "right", "value": 0, "phase": "after_completed_frame"},
    ]
    for directory in (original, replay):
        events = [json.loads(line) for line in (directory / "events.jsonl").read_text().splitlines()]
        assert events == expected_events, f"Input events were duplicated, lost or reordered: {events}"
        with (directory / "frame-state.csv").open(newline="") as handle:
            frames = [int(row["frame"]) for row in csv.DictReader(handle)]
        assert frames == [0, 1, 2, 3], frames
    original_plan = json.loads((original / "scenario.json").read_text())["plan"]
    replay_plan = json.loads((replay / "scenario.json").read_text())["plan"]
    assert original_plan == replay_plan
    assert frozen.read_bytes() == (replay / "scenario-resolved.lua").read_bytes()
    assert original_receipt["initial_nvram_sha256"] == replay_receipt["initial_nvram_sha256"]
    compared = ["events.jsonl", "frame-state.csv"]
    for frame in (0, 2):
        stem = f"frame-{frame:06d}"
        compared += [f"{stem}-{name}.bin" for name in ("workram", "sprites", "palette")]
        compared.append(f"{stem}-screen.png")
    for name in compared:
        assert (original / name).read_bytes() == (replay / name).read_bytes(), name

    report = {
        "passed": True,
        "mame": json.loads((original / "scenario.json").read_text())["mame"],
        "original_source_sha256": source_hash,
        "original_dependency_sha256": dependency_hash,
        "resolved_scenario_sha256": sha256(frozen),
        "original_sources_removed_before_replay": not source.exists() and not dependency.exists(),
        "observed_frames_each_run": [0, 1, 2, 3],
        "input_events_each_run": expected_events,
        "frame_zero_events_each_run": 1,
        "resolved_plan_equal": True,
        "resolved_snapshot_bytes_equal": True,
        "identical_output_files": compared,
        "initial_nvram_hashes_equal": original_receipt["initial_nvram_sha256"] == replay_receipt["initial_nvram_sha256"],
        "captures": str(output),
        "scope": "Runner contracts only: one frame-zero input event and replay of a frozen resolved plan after deleting original sources",
    }
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2) + "\n")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mame", default="mame")
    parser.add_argument("--rom-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(validate(args.mame, args.rom_dir, args.out, args.report), indent=2))
