"""ARM instruction and traffic ledgers for a warm Lua invocation or cold cartridge."""
from bisect import bisect_right
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "luajit_compare/luajit"))
from summarize_luajit import summarize

from output import CACHE, ROOT, digest, save_table, table

METRICS = ("executions", "read_events", "write_events", "read_bytes", "write_bytes", "nonsequential_successors")


def envelope(counts):
    summary = json.loads(Path(str(counts) + ".summary.json").read_text())
    if not summary["valid_single_envelope"]:
        raise ValueError(f"{counts}: expected one complete measurement interval")
    return [summary["instruction_executions"], *(summary[k] for k in METRICS[1:])]


def arm_owners(run, counts, addr2line, *, stable_native):
    # The runner exports the actual ELF load biases and the final machine bytes.
    # Only use a final native map for a warm interval without compile/eviction.
    allocations = []
    if stable_native:
        result = json.loads((run / "result.json").read_text())
        if result["measurementPublishedRegions"] or result["measurementEvictedRegions"]:
            raise ValueError("the final native map does not cover a single code lifetime")
        mcode = json.loads((run / "native.json").read_text())
        allocations = sorted((a["start"], (run / a["file"]).read_bytes(), kind, a["symbol"])
                             for kind in ("regions", "gate") for a in mcode[kind])
    starts = [a[0] for a in allocations]
    modules = json.loads((run / "elf-modules.json").read_text())["modules"]
    runner = modules[0]
    segments = [(s["start"], s["start"] + s["bytes"], m) for m in modules for s in m["segments"] if s["flags"] & 1]
    visited = {}
    owners, symbols = defaultdict(Counter), defaultdict(Counter)
    with counts.open() as f:
        for row in csv.DictReader(f, delimiter="\t"):
            pc = int(row["address"], 16)
            i = bisect_right(starts, pc) - 1
            if i >= 0 and pc < starts[i] + len(allocations[i][1]):
                start, code, kind, name = allocations[i]
                instr = bytes.fromhex(row["bytes"])
                visited[kind, pc] = len(instr)
                if code[pc-start:pc-start+len(instr)] != instr:
                    raise ValueError(f"captured bytes differ at {pc:x}: cannot assign native instruction")
            else:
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
    code_rows = [[kind, sum(1 for _, _, k, _ in allocations if k == kind),
                  sum(len(data) for _, data, k, _ in allocations if k == kind),
                  sum(size for (k, _), size in visited.items() if k == kind),
                  sum(v["executions"] for (k, _), v in rows if k == kind)] for kind in ("regions", "gate") if any(k == kind for _, _, k, _ in allocations)]
    return rows, code_rows


def cost_report(out, reference_counts, scored, observation, addr2line, reference_interpreter=None):
    lines = ["", "## Whole warm invocation, exit observer disabled", "",
             "QEMU Cortex-A7 executed instructions and data transactions, including calls, VM, allocation and GC. "
             "Not guest tariffs, hardware cycles, or wall time. Neither engine's marker overhead is subtracted."]
    costs, hottest, code = [], [], []
    for name, run in scored:
        r = json.loads((run / "result.json").read_text())
        if any(r[k] != observation[k] for k in ("checksum", "warmups", "measuredGuestCycles")):
            raise ValueError("ARM cost and exit measurements did not execute the same fixture")
        counts = run / "counts.tsv"
        is_native = r["backend"] == "native-enabled"
        if is_native == (name == "BMSX interpreter"):
            raise ValueError(f"{name}: wrong measurement backend")
        owners, body_rows = arm_owners(run, counts, addr2line, stable_native=is_native)
        code.extend([name, *row] for row in body_rows)
        costs.append([name, *envelope(counts)])
        if name == "BMSX":
            hottest = [[kind, symbol, v["executions"], v["read_events"], v["write_events"]]
                       for (kind,symbol),v in owners[:8]]
    prefix = reference_counts.parent / reference_counts.name.removesuffix(".counts.tsv")
    reference = summarize(prefix)
    if any(reference["measured_compile_events"].values()):
        raise ValueError("the final LuaJIT machine-code map is not stable during measurement")
    code.append(["LuaJIT", "traces", reference["exported_trace_count"], reference["trace_bytes"],
                 reference["trace_visited_bytes"], reference["dynamic_native"]["instructions"]])
    costs.append(["LuaJIT", *envelope(reference_counts)])
    if reference_interpreter:
        result = json.loads(reference_interpreter.with_suffix(".run.json").read_text())
        if result["checksum"] != observation["checksum"] or result["warmups"] != observation["warmups"] or (
                result["exported_trace_count"] or any(result["measured_compile_events"].values())):
            raise ValueError("unmatched or JIT-enabled LuaJIT interpreter control")
        costs.append(["LuaJIT interpreter", *envelope(reference_interpreter.with_suffix(".counts.tsv"))])
    code_cols = ["Engine", "Code", "Bodies", "Generated bytes", "Bytes visited", "Instruction visits"]
    save_table(out/"generated-code.tsv", code_cols, code)
    save_table(out / "arm-cost.tsv", ["engine", *METRICS], costs)
    return lines + table("Measured ARM work", ["Engine", *METRICS], costs) + table("Actual generated code", code_cols, code) + [
        "Shared BMSX gates are separate; LuaJIT trace bytes exclude its VM and exit stubs. The whole invocation above includes both runtimes."] + table(
        "Largest exclusive BMSX ARM costs", ["Owner", "Symbol", "Instructions", "Reads", "Writes"], hottest)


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
        owners, _ = arm_owners(target, counts, args.addr2line, stable_native=False)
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
                     "Includes compilation, rendering, devices and GC. Same tick window, not a sub-tick guest-cycle A/B. "
                     "End clocks are reported separately: already-admitted groups may cross a display deadline. Not hardware time.",
                     *table("Observed Cortex-A7 instructions and traffic", cols, rows),
                     "Exclusive instruction counts by ELF symbol. Dynamically emitted code can be replaced during startup; "
                     "it is not attributed using a final code map. See arm-owner-delta.tsv for every owner.",
                     *table("Largest exclusive increases" if len(rows) == 2 else "Largest exclusive owners",
                            work_cols, totals[:12])]) + "\n"
    (out/"report.md").write_text(msg)
    print(msg)
