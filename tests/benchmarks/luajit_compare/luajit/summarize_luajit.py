#!/usr/bin/env python3
"""Summarize exported ARM traces and optional observed-PC TSVs.

Mnemonic-frequency counts and actual QEMU memory transactions remain separate.
Branch-link instructions include LuaJIT guard exits and are not Lua call counts.
"""
import argparse
import csv
import json
import re
from pathlib import Path

CONDITION = r"(?:eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le|al)?"
CALL = re.compile(r"(?:bl|blx)" + CONDITION + r"$")
BRANCH = re.compile(r"(?:b|bx)" + CONDITION + r"$")
ASSEMBLY = re.compile(r"^([0-9a-f]{8})\s+([0-9a-f]{8})\s+(.+)$", re.M)


def categories(disassembly):
    words = disassembly.strip().lower().split(None, 1)
    mnemonic = words[0].split(".")[0]
    operands = words[1] if len(words) > 1 else ""
    load = mnemonic.startswith(("ldr", "ldm", "ldrex", "ldc", "vldr", "vldm", "vld1", "vld2", "vld3", "vld4", "pop", "vpop", "swp"))
    store = mnemonic.startswith(("str", "stm", "strex", "stc", "vstr", "vstm", "vst1", "vst2", "vst3", "vst4", "push", "vpush", "swp"))
    link = bool(CALL.fullmatch(mnemonic))
    direct_pc = bool(re.match(r"(?:pc|r15)\s*,", operands)) and mnemonic.startswith(("mov", "add", "sub", "ldr"))
    multi_pc = load and bool(re.search(r"\{[^}]*\b(?:pc|r15)\b", operands))
    branch = link or bool(BRANCH.fullmatch(mnemonic)) or mnemonic in ("cbz", "cbnz", "tbb", "tbh") or direct_pc or multi_pc
    return {"instructions": 1, "load_opcodes": int(load), "store_opcodes": int(store),
            "branch_opcodes": int(branch), "branch_link_opcodes": int(link)}


def empty(static=False):
    result = dict(instructions=0, load_opcodes=0, store_opcodes=0, branch_opcodes=0, branch_link_opcodes=0)
    if not static:
        result.update(read_events=0, write_events=0, read_bytes=0, write_bytes=0,
                      branch_transfers=0, branch_link_transfers=0, unclassified_pc_discontinuities=0)
    return result


def add(counter, disassembly, executions=1, memory=None):
    classified = categories(disassembly)
    for key, amount in classified.items():
        counter[key] += amount * executions
    if memory:
        for key in ("read_events", "write_events", "read_bytes", "write_bytes"):
            counter[key] += int(memory[key])
        successors = int(memory.get("nonsequential_successors", 0))
        if classified["branch_opcodes"]:
            counter["branch_transfers"] += successors
            if classified["branch_link_opcodes"]:
                counter["branch_link_transfers"] += successors
        else:
            counter["unclassified_pc_discontinuities"] += successors


def summarize(prefix):
    manifest = json.loads(prefix.with_suffix(".manifest.json").read_text())
    result = json.loads(prefix.with_suffix(".run.json").read_text())
    traces = manifest["traces"]
    static = empty(True)
    static_by_trace = {t["id"]: empty(True) for t in traces}
    for address, word, disassembly in ASSEMBLY.findall(prefix.with_suffix(".final.asm").read_text()):
        add(static, disassembly)
        pc = int(address, 16)
        for trace in traces:
            if trace["address"] <= pc < trace["address"] + trace["bytes"]:
                add(static_by_trace[trace["id"]], disassembly)
                break
    assert static["instructions"] == sum(t["words"] for t in traces)
    result.update(trace_bytes=sum(t["bytes"] for t in traces), static=static,
                  static_by_trace=static_by_trace)
    result["warmup_abort_count"] = len(re.findall(r"^---- TRACE \d+ abort", prefix.with_suffix(".warmup.dump").read_text(), re.M))
    counts = prefix.with_suffix(".counts.tsv")
    if counts.exists():
        # Only a stable trace set can be joined to the final executable bytes.
        stable = not any(result["measured_compile_events"].values())
        code = {t["id"]: (prefix.parent / Path(t["binary"]).name).read_bytes() for t in traces} if stable else {}
        visited = set()
        totals, native, outside = empty(), empty(), empty()
        by_trace = {t["id"]: empty() for t in traces}
        with counts.open(newline="") as handle:
            for row in csv.DictReader(handle, delimiter="\t"):
                pc, executions = int(row["address"], 16), int(row["executions"])
                add(totals, row["disassembly"], executions, row)
                match = next((t for t in traces if t["address"] <= pc < t["address"] + t["bytes"]), None)
                add(native if match else outside, row["disassembly"], executions, row)
                if match:
                    if stable:
                        offset = pc - match["address"]
                        if code[match["id"]][offset:offset+4] != bytes.fromhex(row["bytes"]):
                            raise ValueError(f"{prefix}: mismatched LuaJIT machine code at {pc:x}")
                        visited.add(pc)
                    add(by_trace[match["id"]], row["disassembly"], executions, row)
        observer = json.loads(Path(str(counts) + ".summary.json").read_text())
        assert observer["valid_single_envelope"]
        assert observer["instruction_executions"] == totals["instructions"]
        if stable:
            result["trace_visited_bytes"] = 4 * len(visited)
        result.update(dynamic_total=totals, dynamic_native=native, dynamic_outside_traces=outside,
                      dynamic_by_trace=by_trace, observer=observer)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    output = {p.name.removesuffix(".manifest.json"): summarize(p.with_name(p.name.removesuffix(".manifest.json")))
              for p in sorted(args.directory.glob("*.manifest.json"))}
    print(json.dumps(output, indent=2))
