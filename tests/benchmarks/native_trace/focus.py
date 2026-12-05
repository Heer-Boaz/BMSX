"""One shared Lua input, two ARM32 executions, both exit reports."""
import argparse
from collections import defaultdict
import csv
import json
import os
from pathlib import Path
import re
import subprocess

from output import CACHE, ROOT, digest, table
from report import Census, report
from arm_cost import cost_report


def reference_guards(dump):
    # The first snapshot preceding a group of guards owns the exit number.
    # A texit identifies a snapshot, not one unique comparison in that group.
    guards = defaultdict(list)
    trace = snap = None
    for line in dump.splitlines():
        line = re.sub(r"\x1b\[[0-9;]*m", "", line)
        if line.startswith("---- TRACE "):
            m = re.match(r"---- TRACE (\d+) IR", line)
            trace, snap = (int(m[1]) if m else None), None
        elif trace is not None:
            m = re.search(r"SNAP\s+#(\d+)", line)
            if m:
                snap = int(m[1])
            elif snap is not None and re.match(r"\d+\s+>", line):
                guards[trace, snap].append(line.strip())
    return guards


def fixture_symbols(manifest):
    fn, lines = [], []
    for f in manifest["functions"]:
        fn.append([f["codeAddress"], f["codeBytes"], f["id"]])
        for row in f["instructions"]:
            r = row["sourceRange"]
            loc = [r["path"], r["start"]["line"]] if r else ["", 0]
            if not lines or loc != lines[-1][1:]:
                lines.append([row["pc"], *loc])
    return {"functions": fn, "lines": lines}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT/"tests/benchmarks/luajit_compare/fixtures/pietious_collect_events.lua")
    parser.add_argument("--output", type=Path, default=CACHE/"focus")
    parser.add_argument("--runner", type=Path, required=True, help="ARM bmsx_luajit_compare_runner built with EXIT_TRACE and PERF_MAP")
    parser.add_argument("--count-runner", type=Path, help="also count the whole warm invocation with a separate PERF_MAP runner, EXIT_TRACE off")
    parser.add_argument("--interpreter-runner", type=Path, help="also measure both interpreters on the same invocation; BMSX_ENABLE_NATIVE_BLOCKS=OFF")
    parser.add_argument("--baseline-count-runner", type=Path, help="earlier observer-free runner for matched cost comparison")
    parser.add_argument("--addr2line", default="arm-linux-gnueabihf-addr2line", help="ELF symbolizer for counted BMSX code")
    parser.add_argument("--qemu", default="qemu-arm")
    parser.add_argument("--sysroot", default=os.environ.get("ARM_RUNTIME_SYSROOT", "/usr/arm-linux-gnueabihf"))
    parser.add_argument("--warmups", type=int, default=8)
    parser.add_argument("--limit", type=int, default=8)
    args = parser.parse_args()
    if (args.baseline_count_runner or args.interpreter_runner) and not args.count_runner:
        parser.error("the optional comparison runners require --count-runner")
    src, out = args.source.resolve(), args.output.resolve()
    out.mkdir(exist_ok=True, parents=True)
    pack, native, ref = out/"fixture", out/"bmsx", out/"luajit"
    harness = ROOT/"tests/benchmarks/luajit_compare"
    env = dict(os.environ, ARM_RUNTIME_SYSROOT=args.sysroot, LUAJIT_COMPARE_EXITS="1",
               LUAJIT_COMPARE_FIXTURES=str(src.parent), LUAJIT_COMPARE_WARMUPS=str(args.warmups))
    subprocess.run(["node", "--import", "tsx", harness/"bmsx_compile.ts", src, pack, "3", "--bios-libs"], cwd=ROOT, check=True)
    subprocess.run([harness/"luajit/run_suite.sh", ref, args.qemu, "1" if args.count_runner else "0", src.stem], env=env, check=True)
    runner = args.runner.resolve()
    subprocess.run([args.qemu, "-cpu", "cortex-a7", "-L", args.sysroot, runner, pack/"fixture.rom", native, "100000000", str(args.warmups)], check=True)
    manifest = json.loads((pack/"bytecode.json").read_text())
    sha = [digest(pack/"fixture.rom")]
    n = json.loads((native/"result.json").read_text())
    j = json.loads((ref/f"{src.stem}.run.json").read_text())
    if digest(src) != manifest["sourceSha256"] or n["checksum"] != j["checksum"] or n["warmups"] != j["warmups"]:
        raise ValueError("unmatched input, warmups or observed result; refusing comparison")
    census = Census(native/"raw.tsv")
    if sum(census.total) != n["measuredGuestCycles"]:
        raise ValueError("exit census is not the measured invocation")
    (native/"symbols.json").write_text(json.dumps({"sha256": sha, "images": [fixture_symbols(manifest)]}))
    (native/"capture.json").write_text(json.dumps(dict(rom_sha256=sha, workload=dict(source_sha256=digest(src),
        warmups=args.warmups, checksum=n["checksum"]), replay_sha256=digest(runner)), indent=2))
    report(native, args.limit)
    guards = reference_guards((ref/f"{src.stem}.exits.dump").read_text())
    with (ref/f"{src.stem}.exits.tsv").open() as f:
        rows = sorted(csv.DictReader(f, delimiter="\t"), key=lambda r: -int(r["count"]))
    lines = ["# Focused ARM32 trace comparison", "", f"{src.name} — SHA-256 {digest(src)}. Both checksums: **{n['checksum']}**; {args.warmups} warmups.",
             f"BMSX issued {sum(census.total):,} guest cycles, {census.total[0]:,} in the interpreter. [Weighted BMSX exit sites](bmsx/report.md).",
             f"LuaJIT took {sum(int(r['count']) for r in rows)} trace-snapshot exits in one warm invocation. "
             "LuaJIT and BMSX do not share bytecodes, guest tariffs or a one-to-one exit definition."]
    lines += table("Taken LuaJIT exits with their original snapshot guards", ["Trace", "Snapshot", "Taken", "Trace link", "Guard IR for snapshot"], (
        [r["trace"], r["snapshot"], r["count"], f"{r['link_type']} → {r['link']}",
         "; ".join(guards[int(r["trace"]), int(r["snapshot"])]) or "(implicit exit; see trace dump)"] for r in rows))
    lines += ["", f"[Full LuaJIT recording, IR and snapshots](luajit/{src.stem}.exits.dump). "
              "Taken exits and this dump come from the same diagnostic invocation; the independent marker run does not attach a texit callback."]
    if args.count_runner:
        plugin = env.get("LUAJIT_COMPARE_PLUGIN", str(harness/"luajit/count_plugin.so"))
        scored = []
        for label, binary in (("Baseline", args.baseline_count_runner), ("BMSX", args.count_runner), ("BMSX interpreter", args.interpreter_runner)):
            if not binary:
                continue
            target = out/"cost"/label.lower().replace(" ", "-")
            target.mkdir(parents=True, exist_ok=True)
            subprocess.run([args.qemu, "-cpu", "cortex-a7", "-L", args.sysroot, "-plugin", f"{plugin},out={target}/counts.tsv",
                            binary.resolve(), pack/"fixture.rom", target, "100000000", str(args.warmups)], check=True)
            if (target/"raw.tsv").exists():
                raise ValueError(f"{target}: use an observer-free counting binary and a separate output directory")
            scored.append((label, target))
        interp = None
        if args.interpreter_runner:
            interp = out/"cost/luajit-interpreter"/src.stem
            subprocess.run([harness/"luajit/run_suite.sh", interp.parent, args.qemu, "1", src.stem],
                           env=dict(env, LUAJIT_COMPARE_INTERPRETER="1", LUAJIT_COMPARE_EXITS="0"), check=True)
        lines += cost_report(out, ref/f"{src.stem}.counts.tsv", scored, n, args.addr2line, interp)
    (out/"focus.md").write_text("\n".join(lines)+"\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
