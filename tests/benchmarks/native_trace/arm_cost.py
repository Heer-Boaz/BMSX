"""ARM instruction and traffic ledgers for a cold cartridge."""
import argparse
import os
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import subprocess
from output import CACHE, ROOT, digest, save_table, table

METRICS = ("executions", "read_events", "write_events", "read_bytes", "write_bytes", "nonsequential_successors")


def envelope(counts):
    summary = json.loads(Path(str(counts) + ".summary.json").read_text())
    if not summary["valid_single_envelope"]:
        raise ValueError(f"{counts}: expected one complete measurement interval")
    return [summary["instruction_executions"], *(summary[k] for k in METRICS[1:])]


def arm_owners(run, counts, addr2line):
    modules = json.loads((run / "elf-modules.json").read_text())["modules"]
    runner = modules[0]
    segments = [(s["start"], s["start"] + s["bytes"], m) for m in modules for s in m["segments"] if s["flags"] & 1]
    owners, symbols = defaultdict(Counter), defaultdict(Counter)
    with counts.open() as f:
        for row in csv.DictReader(f, delimiter="\t"):
            pc = int(row["address"], 16)
            module = next((m for lo, hi, m in segments if lo <= pc < hi), None)
            if module is runner:
                kind, name = "runner", pc - runner["loadBias"]
            else:
                kind, name = ("shared object", module["path"]) if module else ("outside ELF", "(dynamic / unmapped)")
            v = {k: int(row[k]) for k in METRICS}
            if kind == "runner":
                symbols[name].update(v)
            else:
                owners[kind, name].update(v)
    # Resolve the executable's sampled PCs in a single ELF lookup process.
    pcs = list(symbols)
    names = subprocess.run([addr2line, "-e", runner["path"], "-f", "-C"], check=True, text=True,
                           input="".join(f"{pc:x}\n" for pc in pcs), stdout=subprocess.PIPE).stdout.splitlines()[::2]
    for pc, name in zip(pcs, names, strict=True):
        owners["runner", name].update(symbols[pc])
    if [sum(v[k] for v in owners.values()) for k in METRICS] != envelope(counts):
        raise ValueError("ARM ownership and complete instruction/traffic counters do not close")
    rows = sorted(owners.items(), key=lambda item: -item[1]["executions"])
    save_table(run / "arm-owners.tsv", ["owner", "symbol", *METRICS],
               ([kind, name, *(v[k] for k in METRICS)] for (kind,name),v in rows))
    return rows


def cartridge_cost(args):
    bios, cart = args.bios.resolve(), (args.rom or ROOT/"dist"/f"{args.cart}.rom").resolve()
    out = (args.output or CACHE/"arm-cost"/args.cart).resolve()
    sha = [digest(bios), digest(cart)]
    inputs = dict(ticks=args.ticks, press=args.press, release=args.release, mask=args.mask)
    markers, rows, ownership = None, [], []
    for name, runner in (("baseline", args.baseline_runner), ("candidate", args.runner)):
        if not runner:
            continue
        target = out/name
        target.mkdir(exist_ok=True, parents=True)
        counts = target/"counts.tsv"
        with (target/"machine.tsv").open("w") as log:
            subprocess.run([args.qemu, "-cpu", "cortex-a7", "-L", args.sysroot, "-plugin", f"{args.plugin.resolve()},out={counts}",
                            runner.resolve(), bios, cart, str(args.ticks), str(args.press), str(args.release), hex(args.mask)], cwd=target, stdout=log, check=True)
        lines = (target/"machine.tsv").read_text().splitlines()
        tag, ticks, clock = lines.pop().split("\t")
        if tag != "C" or int(ticks) != args.ticks or (markers is not None and lines != markers):
            raise ValueError("fixed logical tick sequence or output markers do not match")
        markers = lines
        (target/"capture.json").write_text(json.dumps(dict(rom_sha256=sha, workload=inputs, runner_sha256=digest(runner),
                                                           end_machine_clock=int(clock)), indent=2))
        rows.append([name, ticks, clock, *envelope(counts)])
        owners = arm_owners(target, counts, args.addr2line)
        ownership.append((name, dict(owners)))
    cols = ["Build", "Logical ticks", "End machine clock", *METRICS]
    save_table(out/"arm-cost.tsv", cols, rows)
    work_cols = ["Owner", "Symbol", *(name for name, _ in ownership)]
    totals = [[*key, *(ledger.get(key, {}).get("executions", 0) for _, ledger in ownership)]
              for key in set().union(*(ledger.keys() for _, ledger in ownership))]
    if len(ownership) == 2:
        work_cols.append("Change")
        for r in totals:
            r.append(r[-1] - r[-2])
    totals.sort(key=lambda r: (-r[-1], r[0], r[1]))
    save_table(out/"arm-owner-delta.tsv", work_cols, totals)
    msg = "\n".join(["# Cold cartridge ARM cost", "", f"BIOS / cart SHA-256: {' / '.join(sha)}.",
                     f"Reset, BIOS preparation and {args.ticks} complete logical ticks, {len(markers)} serial outputs. "
                     "Includes rendering, devices and GC. Same tick window, not a sub-tick guest-cycle A/B. "
                     "End clocks are reported separately: instructions may cross a display deadline. Not hardware time.",
                     *table("Observed Cortex-A7 instructions and traffic", cols, rows),
                     "See arm-owner-delta.tsv for every owner.",
                     *table("Largest exclusive increases" if len(rows) == 2 else "Largest exclusive owners",
                            work_cols, totals[:12])]) + "\n"
    (out/"report.md").write_text(msg)
    print(msg)


if __name__ == "__main__":
    cold = argparse.ArgumentParser(description=__doc__)
    cold.add_argument("--runner", type=Path, required=True, help="observer-free ARM bmsx_trace_tick_cost binary")
    cold.add_argument("--baseline-runner", type=Path, help="earlier ARM bmsx_trace_tick_cost binary")
    cold.add_argument("--qemu", default="qemu-arm", help="plugin-capable QEMU ARM user emulator")
    cold.add_argument("--addr2line", default="arm-linux-gnueabihf-addr2line")
    cold.add_argument("--sysroot", default=os.environ.get("ARM_RUNTIME_SYSROOT", "/usr/arm-linux-gnueabihf"))
    cold.add_argument("--plugin", type=Path, default=os.environ.get("LUAJIT_COMPARE_PLUGIN", ROOT/"tests/benchmarks/luajit_compare/luajit/count_plugin.so"))
    cold.add_argument("--bios", type=Path, default=ROOT/"dist/system/bmsx-bios.rom")
    cold.add_argument("cart", metavar="CART", help="cartridge build target (reads dist/CART.rom)")
    cold.add_argument("--rom", type=Path, help="measure this ROM instead, using CART as the capture name")
    cold.add_argument("--output", type=Path, help="report directory (default: under the native-trace cache)")
    cold.add_argument("--ticks", type=int, default=120, help="logical tick limit (default: 120)")
    cold.add_argument("--press", type=int, default=0, help="first tick of the controller input interval")
    cold.add_argument("--release", type=int, default=0, help="first tick after the controller input interval")
    cold.add_argument("--mask", type=lambda x:int(x,0), default=0, help="controller bits held in [press, release); default: no input")
    cartridge_cost(cold.parse_args())
