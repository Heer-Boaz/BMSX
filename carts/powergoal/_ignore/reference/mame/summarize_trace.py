#!/usr/bin/env python3
"""Index an actual MAME main-CPU trace without treating every PC as a function."""

from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import json
from pathlib import Path
import re


def summarize(trace: Path, output: Path) -> dict:
    rows = []
    for line in trace.read_text(encoding="utf-8").splitlines():
        match = re.match(r"^([0-9A-Fa-f]+):\s+(.*)", line)
        if match:
            rows.append((int(match.group(1), 16), match.group(2)))
    if not rows:
        raise ValueError("No MAME instruction lines were found")
    pcs = sorted({pc for pc, _ in rows})
    calls = collections.Counter()
    for (pc, instruction), (following, _) in zip(rows, rows[1:]):
        if re.match(r"^(?:jsr|bsr)(?:\.[bwl])?\s", instruction):
            calls[pc, instruction, following] += 1

    output.mkdir(parents=True, exist_ok=True)
    names = ("executed-pcs.txt", "call-successors.csv", "trace-index.json")
    for name in names:
        if (output / name).exists():
            raise ValueError(f"Refusing to overwrite {output / name}")
    (output / names[0]).write_text("".join(f"{pc:06X}\n" for pc in pcs), encoding="ascii")
    with (output / names[1]).open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(("call_pc", "instruction", "next_observed_pc", "observations", "evidence"))
        for (pc, instruction, following), count in sorted(calls.items()):
            writer.writerow((f"0x{pc:06X}", instruction, f"0x{following:06X}", count,
                "Next trace PC after a call; may be interrupt entry, requires instruction/flow confirmation"))
    result = {
        "trace_file": trace.name,
        "trace_sha256": hashlib.sha256(trace.read_bytes()).hexdigest(),
        "trace_bytes": trace.stat().st_size,
        "trace_instructions": len(rows),
        "first_traced_pc": f"0x{rows[0][0]:06X}",
        "last_traced_pc": f"0x{rows[-1][0]:06X}",
        "unique_executed_pcs": len(pcs),
        "lowest_pc": f"0x{min(pcs):06X}",
        "highest_pc": f"0x{max(pcs):06X}",
        "call_events": sum(calls.values()),
        "unique_call_successors": len(calls),
        "notes": [
            "Executed PCs identify observed instruction starts, not automatically function entries.",
            "Call successors are candidates: interrupt boundaries require confirmation.",
            "This summary reports only this trace; it is not complete game-code coverage.",
        ],
    }
    (output / names[2]).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path)
    parser.add_argument("output", type=Path, help="directory for a fresh trace index")
    args = parser.parse_args()
    try:
        print(json.dumps(summarize(args.trace, args.output), indent=2))
    except (OSError, ValueError) as error:
        parser.exit(2, f"error: {error}\n")


if __name__ == "__main__":
    main()
