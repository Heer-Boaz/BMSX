"""Diagnostic-only native exit census. All reported costs are guest cycles."""
import argparse
import bisect
import csv
from functools import cache
import itertools
import json
import os
from collections import Counter, defaultdict
from pathlib import Path
import subprocess

from output import CACHE, ROOT, digest, save_table, table
from host_peak import read_peak


class Symbols:
    def __init__(self, path, sha):
        data = json.loads(path.read_text())
        if data["sha256"] != sha:
            raise ValueError("symbol map does not belong to these ROM bytes")
        self.functions = sorted(f for image in data["images"] for f in image["functions"])
        self.lines = sorted(line for image in data["images"] for line in image["lines"])
        self.fpc = [f[0] for f in self.functions]
        self.lpc = [line[0] for line in self.lines]

    def function(self, pc):
        i = bisect.bisect_right(self.fpc, pc) - 1
        if i >= 0:
            addr, size, name = self.functions[i]
            if pc < addr + size:
                return name
        return "(unmapped)"

    def location(self, pc):
        if not pc:
            return "—"
        i = bisect.bisect_right(self.lpc, pc) - 1
        name = self.function(pc)
        if name != "(unmapped)" and i >= 0 and self.lines[i][1]:
            _, path, line = self.lines[i]
            return f"{path}:{line} @ {pc:08x}"
        return f"{name} @ {pc:08x}"


class Census:
    def __init__(self, path):
        self.issuable = Counter()
        self.work = Counter()            # previous stop, first scalar instruction, and actual charged PC
        self.own = Counter()              # exclusive scalar debit at pc/opcode
        self.tails = defaultdict(Counter) # one orthogonal attribution of the SAME debit
        self.stops = Counter()            # includes stops with no scalar work
        self.phases = Counter()
        self.paths = Counter()
        self.dispatch = Counter()        # context at each issue, not just at the initial exit
        self.sides = defaultdict(Counter)  # private snapshot state at the actual stop
        self.public = defaultdict(Counter) # actual recording decision at the materialized receiver
        self.records = Counter()
        self.published = Counter()
        self.markers = []
        self.clocks = {}
        self.total = None
        with path.open() as stream:
            self._consume(csv.reader(stream, delimiter="\t", quoting=csv.QUOTE_NONE))
        if self.total is None:
            raise ValueError("incomplete capture: missing final G record")
        scalar = self.total[0]
        if self.own.total() != scalar or sum(v["cycles"] for v in self.tails.values()) != scalar:
            raise ValueError("non-closing debit ledger (self and last stop must independently equal scalar total)")

        by_stop, by_episode = Counter(), Counter()
        for (initial, edge, first, pc), cost in self.work.items():
            by_stop[initial, edge, first] += cost
        for (initial, edge, first, *_), counts in self.tails.items():
            by_episode[initial, edge, first] += counts["cycles"]
        if by_stop != by_episode:
            raise ValueError("exit-to-work attribution differs from actual scalar episodes")
        if self.public:
            observed = Counter()
            for (initial, edge, first, decision), row in self.public.items():
                observed[initial, edge, first] += row["cycles"]
            if observed != by_stop:
                raise ValueError("public recording decisions differ from scalar episodes at the receiving PC")
        attributed = Counter()
        for (initial, edge, first), cost in by_stop.items():
            attributed[initial, edge] += cost
        if self.dispatch:
            observed = Counter()
            for (initial, edge, context, selector), cost in self.dispatch.items():
                observed[initial, edge] += cost
            if attributed != observed:
                raise ValueError("per-issue dispatch context differs from charged work at that exit")
        if self.sides:
            cost, stops = Counter(), Counter()
            for (initial, edge, status), v in self.sides.items():
                cost[initial, edge] += v["cycles"]
                stops[edge] += v["stops"]
            if cost != attributed or stops != self.stops:
                raise ValueError("snapshot status does not account for the original stops and scalar work")

    def _consume(self, records):
        phase = "start"
        for a in records:
            tag = a[0]
            if tag in ("T", "E", "O", "W", "D", "S", "U"):
                i = 1 if tag == "E" else 2
                edge = (*[int(x, 16) for x in a[i:i+3]], *a[i+3:i+7], int(a[i+7]))
                if tag == "E":
                    self.stops[edge] += int(a[9])
                elif tag == "D":
                    flags = int(a[10])
                    context = "+".join(name for bit, name in enumerate(("recording", "GC-atomic", "hook", "restart"))
                                       if flags & (1 << bit)) or "ordinary"
                    self.dispatch[int(a[1]), edge, context, a[11]] += int(a[12])
                elif tag == "S":
                    row = self.sides[int(a[1]), edge, a[10]]
                    row["stops"] += int(a[11])
                    row["cycles"] += int(a[12])
                elif tag == "U":
                    row = self.public[int(a[1]), edge, int(a[10], 16), a[11]]
                    row["episodes"] += int(a[12])
                    row["cycles"] += int(a[13])
                elif tag == "W":
                    pc, op, cost = int(a[11], 16), a[12], int(a[14])
                    self.own[pc, op] += cost
                    self.issuable[int(a[13]), op] += cost
                    self.phases[phase] += cost
                    self.work[int(a[1]), edge, int(a[10], 16), pc] += cost
                elif tag == "O":
                    self.paths[int(a[1]), edge, int(a[10], 16), a[11]] += int(a[12])
                else:
                    first = int(a[10], 16)
                    row = self.tails[int(a[1]), edge, first, *a[14:19]]
                    for col, v in zip(("cycles", "issues", "episodes"), a[11:14]):
                        row[col] += int(v)
            elif tag == "M":
                self.markers.append(a[1:])
                phase = a[2]
            elif tag == "Q":
                self.clocks[a[1]] = tuple(map(int, a[2:4]))
            elif tag == "R":
                self.records[a[2], int(a[3], 16), int(a[4], 16), int(a[5], 16), a[7]] += 1
            elif tag == "P":
                self.published[int(a[3], 16), a[5]] += 1
            elif tag == "G":
                if self.total is not None:
                    raise ValueError("multiple capture totals")
                self.total = tuple(map(int, a[1:]))
            else:
                raise ValueError(f"unknown trace record: {tag}")

    def functions(self, sym):
        result = Counter()
        for (pc, _), v in self.own.items():
            result[sym.function(pc)] += v
        return result


def read_run(run):
    meta = json.loads((run / "capture.json").read_text())
    return meta, Symbols(run / "symbols.json", meta["rom_sha256"]), Census(run / "raw.tsv")


def report(run, limit, site=None):
    meta, sym, c = read_run(run)
    scalar, native, frontier = c.total
    total = sum(c.total)
    weight = lambda n: f"{n:,} ({100*n/scalar:.2f}%)" if scalar else str(n)
    lines = ["# Native exit census", "", f"Guest cycles: **{total:,}** = {scalar:,} scalar "
             f"({100*scalar/total:.3f}%) + {native:,} native + {frontier:,} frontier." if total else "Guest cycles: **0**.",
             f"Input ROM SHA-256: {' / '.join(meta['rom_sha256'])}.",
             "Self cost and cost after a stop are **two partitions of the same scalar work**, not additive. "
             "A tail is not a predicted saving. Funded means credit at the observed stop, not uninterrupted eligibility."]
    if "begin" in c.clocks:
        lines += ["", f"Begins at absolute guest tick / machine clock {c.clocks['begin']}"
                  + (f", ends at {c.clocks['end']}." if "end" in c.clocks else " and ends at the requested serial marker.")]
    if (peak := meta.get("host_peak")):
        lines += [f"Host maximum: **{peak['run_ns']/1e6:.3f} ms**, host frame {peak['host_frame']}, "
                  f"ticks {peak['tick_before']} → {peak['tick_after']}, machine clock {peak['cycle_before']} → {peak['cycle_after']}. "
                  f"Across {peak['measured_calls']} measured host calls: p99 bucket {peak['p99_ms']} ms, "
                  f"{peak['over_period']} over period, {peak['missed_deadlines']} missed deadlines. "
                  "The census measures the corresponding complete logical ticks, not the host duration or worker schedule."]
    if "input-origin" in c.clocks:
        lines.append(f"Cartridge input frame zero at absolute guest tick / machine clock {c.clocks['input-origin']}.")
    supported = sum(v for (admitted, op), v in c.issuable.items() if admitted)
    lines += ["", f"Of the exclusive scalar debit, **{weight(supported)}** was at instructions the compiler "
              f"can emit with these operands; {weight(scalar-supported)} was at unsupported instructions. "
              "Emittable is not the same as recorded or resident."]
    lines += table("Scalar work between output markers", ["Since (inclusive of work issuing the next marker)", "Scalar"], (
        (k, weight(v)) for k, v in c.phases.items()))
    funcs = c.functions(sym)
    save_table(run / "functions.tsv", ["function", "scalar_cycles"], funcs.most_common())
    lines += table("Where the interpreter did the work", ["Function", "Exclusive scalar"], (
        (k, weight(v)) for k, v in funcs.most_common(limit)))
    # Count raw stops exactly once at their own granularity. A single stop can
    # issue no scalar work, or an episode can cross one or more marker windows.
    families, sites, resume = defaultdict(Counter), defaultdict(Counter), defaultdict(Counter)
    @cache
    def found(pc):
        return site is None or site in f"{pc:08x} {sym.function(pc)} {sym.location(pc)}"
    def family(e):
        return e[3:8]  # kind, route, reason, return check, funded
    dispatch = Counter()
    for (initial, e, context, selector), cost in c.dispatch.items():
        if found(e[0]) or found(e[1]) or (e[2] and found(e[2])):
            dispatch[context, selector] += cost
    if c.dispatch:
        lines += table("Dispatch state at every charged scalar instruction", ["Live context", "Decoded selector", "Exclusive scalar"],
                       ([*k, weight(v)] for k, v in dispatch.most_common(limit)))
        lines += ["", "Sampled at issue. An exit labelled collector does not imply GC-atomic throughout its tail; "
                  "ordinary guest-op means unpatched bytecode, not an unsupported opcode. "
                  "dispatch.tsv partitions each exit by the context that actually ran."]
        if site is None:
            save_table(run / "dispatch.tsv", ["exit_site", "target", "guard_trace_root", "exit", "reason", "issue_context", "decoded_selector", "scalar_cycles"],
                       ([*map(sym.location, e[:3]), "initial" if initial else e[3], e[5], context, selector, cost]
                        for (initial,e,context,selector), cost in c.dispatch.most_common()))
    if c.sides:
        # A guard can lack a private child and a public fallback simultaneously.
        # Recorder outcomes below match (parent trace, receiving PC); they are
        # historical attempts, not evidence that a specific run was recording.
        attempts = defaultdict(Counter)
        for (ev, rt, pc, par, outcome), n in c.records.items():
            if par and ev in ("abort", "stop", "empty"):
                attempts[par, rt][ev + ":" + outcome] += n
        cols = ["Guard root", "Exit site", "Receiver", "Exit", "Dispatch stop", "Private side", "Stops", "Ensuing scalar", "Recording at this parent/receiver"]
        rows = []
        for (initial,e,status), v in sorted(c.sides.items(), key=lambda item: -item[1]["cycles"]):
            if status != "-" and (found(e[0]) or found(e[1]) or found(e[2])):
                seen = attempts[e[2], e[1]].most_common(3)
                rows.append([sym.location(e[2]), sym.location(e[0]), sym.location(e[1]), e[3], e[5], status,
                             v["stops"], v["cycles"], "; ".join(f"{n} × {what}" for what,n in seen) or "—"])
        lines += table("Why a private snapshot returned to the VM", cols, rows[:limit])
        if site is None:
            save_table(run / "sides.tsv", cols, rows)
    for e, v in c.stops.items():
        families[family(e)]["stops"] += v
        sites[e[:2] + family(e)]["stops"] += v
    for (initial, e, first, op, dispatch, recording, admission, emittable), v in c.tails.items():
        k = ("initial", "—", "—", "—", 0) if initial else family(e)
        families[k].update(v)
        sites[e[:2] + k].update(v)
        if found(e[0]) or found(first) or found(e[1]) or (e[2] and found(e[2])):
            resume[(*e[:3], *k, first, op, dispatch, recording, admission, emittable)].update(v)
    # Unlike a last-PC histogram, this join attributes every actual caller,
    # callee and later instruction in the episode to the stop it followed.
    causes = defaultdict(Counter)
    consumers = Counter()
    for (initial, e, first, pc), cost in c.work.items():
        name = sym.function(pc)
        why = ("initial", "—", "—") if initial else (e[3], e[4], e[5])
        causes[name][why] += cost
        if found(e[0]) or found(first) or found(pc) or found(e[1]) or (e[2] and found(e[2])):
            consumers[name, *why, e[0], e[1]] += cost
    lines += table("Why the hottest functions ran in the interpreter", ["Charged function", "Exclusive scalar", "Largest preceding exit families (scalar cycles)"],
                   ([name, weight(v), "; ".join(f"{'/'.join(k)}: {n:,}" for k, n in causes[name].most_common(3))]
                    for name,v in funcs.most_common(limit)))
    lines += table(f"From exit to the function that actually did the work{': ' + site if site else ''}",
                   ["Charged function", "Exit", "Route", "Reason", "Exit site", "Intended receiver", "Exclusive scalar from this edge"],
                   ([*k[:4], sym.location(k[4]), sym.location(k[5]), weight(v)] for k, v in consumers.most_common(limit)))
    if site is None:
        save_table(run / "attribution.tsv", ["charged_function", "exit", "route", "reason", "site", "target", "scalar_cycles"],
                   ([*k[:4], sym.location(k[4]), sym.location(k[5]), v] for k,v in consumers.most_common()))
    bycost = lambda kv: (-kv[1]["cycles"], kv[0])
    cols = ["Exit", "Route", "Why dispatch stopped", "Fast RET refused", "Funded", "Stops", "Scalar episodes", "Ensuing scalar"]
    lines += table("Why control left native code", cols, (
        [*k, v["stops"], v["episodes"], weight(v["cycles"])] for k, v in sorted(families.items(), key=bycost)[:limit]))
    receiving = defaultdict(Counter)
    pcsets = defaultdict(set)
    for k, v in resume.items():
        src, target, guard, kind, route, why, check, funded, first, op, dispatch, rec, adm, emittable = k
        if funded and why in ("no-page", "no-entry") and first == target:
            k2 = (kind, op, dispatch, rec, emittable)
            receiving[k2].update(v)
            pcsets[k2].add(first)
    missing = Counter()
    for (kind, *_), counts in receiving.items():
        missing[kind] += counts["cycles"]
    lines += ["", f"**Funded missing entrances{' matching ' + site if site else ''}: {weight(missing.total())}** of scalar work followed "
              "a no-page/no-entry stop with credit and the first scalar PC equal to its intended receiver. "
              + "; ".join(f"{kind}: {debit:,}" for kind, debit in missing.most_common(5)) + "."]
    if c.public:
        decisions = defaultdict(Counter)
        details = []
        for (initial,e,first,decision), v in sorted(c.public.items(), key=lambda item: -item[1]["cycles"]):
            if initial or e[5] not in ("no-page", "no-entry") or not e[7] or first != e[1]:
                continue
            if not (found(e[0]) or found(first) or found(e[2])):
                continue
            decisions[decision].update(v)
            details.append([sym.location(e[0]), sym.location(first), e[3], decision, v["episodes"], v["cycles"]])
        lines += table("What the VM actually did about those missing entrances", ["Recording decision", "Scalar episodes", "Ensuing scalar"],
                       ([decision, v["episodes"], weight(v["cycles"])] for decision,v in sorted(decisions.items(), key=lambda item: -item[1]["cycles"])))
        if site is None:
            save_table(run / "continuations.tsv", ["exit_site", "actual_receiver", "exit", "public_decision", "episodes", "scalar_cycles"], details)
    lines += table("Funded missing entrances: what actually ran there", ["Exit", "Receiver opcode", "Decoded dispatch",
        "Recording", "Source emittable", "Distinct PCs", "Ever published at that PC (public)", "Episodes", "Ensuing scalar"],
        ([*k, len(pcsets[k]), sum(c.published[pc, "public"] > 0 for pc in pcsets[k]), v["episodes"], weight(v["cycles"])]
         for k, v in sorted(receiving.items(), key=bycost)[:limit]))
    lines += table("Dominant individual exit → intended target", ["Exit instruction", "Target", *cols], (
        [sym.location(k[0]), sym.location(k[1]), *k[2:], v["stops"], v["episodes"], weight(v["cycles"])]
        for k, v in sorted(sites.items(), key=bycost)[:limit]))
    rc = ["site", "target", "guard_trace_root", "exit", "route", "stop_reason", "return_check", "funded",
          "first_scalar", "opcode", "decoded_dispatch", "recorder_active", "warm_entry_flag", "source_emittable", "episodes", "scalar_issues", "scalar_cycles"]
    def receiver_rows():
        for k, v in sorted(resume.items(), key=bycost):
            yield [*map(sym.location, k[:3]), *k[3:8], sym.location(k[8]), *k[9:], v["episodes"], v["issues"], v["cycles"]]
    if site is None:
        save_table(run / "edges.tsv", rc, receiver_rows())
        save_table(run / "recording.tsv", ["event", "root", "trigger_pc", "parent", "reason_or_link", "count"],
                   ([ev, sym.location(rt), sym.location(pc), sym.location(par), out, n] for (ev, rt, pc, par, out), n in c.records.most_common()))
        save_table(run / "self.tsv", ["pc", "function", "opcode", "scalar_cycles"],
                   ([sym.location(pc), sym.function(pc), op, v] for (pc, op), v in c.own.most_common()))
    lines += table(f"Actual receiving dispatch{': ' + site if site else ''}", rc, itertools.islice(receiver_rows(), limit))
    paths = Counter()
    for (initial, e, pc, outcome), n in c.paths.items():
        if found(e[0]) or found(pc) or found(e[1]):
            paths[outcome, "at intended receiving PC" if pc == e[1] and not initial else "elsewhere in episode"] += n
    lines += table("Observed scalar paths (executions, not estimated savings)", ["Branch taken", "Where", "Count"],
                   ((*k, n) for k, n in paths.most_common(limit)))
    if site is None:
        save_table(run / "paths.tsv", ["exit_site", "exit_kind", "target", "scalar_pc", "outcome", "count"],
                   ([sym.location(e[0]), "initial" if initial else e[3], sym.location(e[1]), sym.location(pc), path, n]
                    for (initial, e, pc, path), n in c.paths.most_common()))
        save_table(run / "bodies.tsv", ["body_start", "entry_class", "times_published"],
                   ([sym.location(pc), kind, n] for (pc, kind), n in c.published.most_common()))
    lines += table("Recorder stops and aborts (not runtime exits)", ["Event", "Root", "Trigger instruction", "Reason / link", "Times"], (
        [ev, sym.location(rt), sym.location(pc), out, n] for (ev, rt, pc, par, out), n in
        itertools.islice(((k, v) for k, v in c.records.most_common() if k[0] != "start" and (found(k[1]) or found(k[2]))), limit)))
    lines += ["", "Recorder and trace-body publication histories include the run-up to the selected window, **not** a claim of residency at an exit. "
              "Raw P rows distinguish public, private and side entry; raw E includes zero-work stops. "
              "Self includes VM tariffs, not host cycles. No per-instruction logging in a normal core."]
    result = "\n".join(lines) + "\n"
    if site is None:
        (run / "report.md").write_text(result)
    print(result)


def compare(base, candidate, limit):
    m0, s0, a = read_run(base)
    m1, s1, b = read_run(candidate)
    if (m0["rom_sha256"], m0["workload"], a.markers, sum(a.total)) != (m1["rom_sha256"], m1["workload"], b.markers, sum(b.total)):
        raise ValueError("unmatched ROM bytes, input/window, marker stream or guest cycles; refusing A/B")
    fa, fb = a.functions(s0), b.functions(s1)
    delta = {k: fb[k]-fa[k] for k in fa.keys() | fb.keys()}
    if sum(delta.values()) != b.total[0] - a.total[0]:
        raise ValueError("unattributed A/B cost")
    rows = sorted(delta.items(), key=lambda p: (p[1], p[0]))
    def report_rows(rows):
        return ([k, fa[k], fb[k], f"{d:+,}"] for k, d in rows)
    cols = ["Function", "Baseline scalar", "Candidate scalar", "Δ scalar"]
    save_table(candidate / "comparison.tsv", cols, report_rows(rows))
    lines = ["# Matched native exit comparison", "", f"{sum(a.total):,} guest cycles; {len(a.markers)} output markers matched.",
             f"**Scalar: {a.total[0]:,} → {b.total[0]:,} ({b.total[0]-a.total[0]:+,})**; native {a.total[1]:,} → {b.total[1]:,}; frontier {a.total[2]:,} → {b.total[2]:,}."]
    lines += table("Largest observed decreases in interpreter work", cols, report_rows(itertools.islice((p for p in rows if p[1]<0),limit)))
    lines += table("Largest observed increases in interpreter work", cols, report_rows(itertools.islice((p for p in reversed(rows) if p[1]>0),limit)))
    result = "\n".join(lines) + "\n"
    (candidate / "comparison.md").write_text(result)
    print(result)


def capture(args):
    bios = args.bios.resolve()
    cart = (args.rom or ROOT/"dist"/f"{args.cart}.rom").resolve()
    sha = [digest(p) for p in (bios, cart)]
    build = args.build_dir.resolve()
    target = build / "bmsx_trace_replay"
    if args.replay:
        target = args.replay.resolve()
    else:
        subprocess.run(["cmake", "-G", "Ninja", "-S", ROOT/"machine/cpp", "-B", build,
                        "-DCMAKE_BUILD_TYPE=Release", "-DBMSX_BUILD_TESTS=ON", "-DBMSX_BUILD_LIBRETRO=OFF",
                        "-DBMSX_NATIVE_COMPILER_WORKER=OFF", "-DBMSX_NATIVE_EXIT_TRACE=ON"], check=True)
        subprocess.run(["cmake", "--build", build, "--target", "bmsx_trace_replay", "-j", str(args.jobs)], check=True)
    workload = dict(ticks=args.ticks, start=args.start, until=args.until, press=args.press, release=args.release, mask=args.mask)
    out = (args.output or CACHE/"captures"/args.cart).resolve()
    out.mkdir(parents=True, exist_ok=True)
    if args.first_tick is not None:
        workload["first_tick"] = args.first_tick
    timeline = ""
    if args.input_timeline:
        timeline = out / "input.words"
        subprocess.run(["node", "--import", "tsx", ROOT/"tests/benchmarks/native_trace/controller_timeline.ts",
                        args.input_timeline.resolve(), timeline], cwd=ROOT, check=True)
        workload["cartridge_input_sha256"] = digest(timeline)
    symbols = out/"symbols.json"
    if not symbols.is_file() or json.loads(symbols.read_text())["sha256"] != sha:
        subprocess.run(["node", "--import", "tsx", ROOT/"tests/benchmarks/native_trace/symbols.ts", args.cart, bios, cart, symbols, str(args.opt)], cwd=ROOT, check=True)
    # Write a complete capture before replacing a previous result.
    raw = out/"capture.partial"
    with raw.open("w") as f:
        subprocess.run([target, bios, cart, str(args.ticks), args.start, args.until,
                        str(args.first_tick if args.first_tick is not None else -1), timeline,
                        str(args.press), str(args.release), hex(args.mask)], stdout=f, check=True)
    Census(raw)
    raw.replace(out/"raw.tsv")
    meta = dict(rom_sha256=sha, workload=workload, replay_sha256=digest(target))
    if args.peak:
        meta["host_peak"] = args.peak
    (out/"capture.json").write_text(json.dumps(meta, indent=2))
    report(out, args.limit)
    print(f"Capture: {out}/report.md")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    run = sub.add_parser("capture", help="capture native JIT exits and interpreter work for a cartridge")
    cold = sub.add_parser("arm-cost", help="count observer-free ARM work from reset through fixed cartridge ticks")
    cold.add_argument("--runner", type=Path, required=True, help="observer-free ARM bmsx_trace_tick_cost binary")
    cold.add_argument("--baseline-runner", type=Path, help="earlier ARM bmsx_trace_tick_cost binary")
    cold.add_argument("--qemu", default="qemu-arm", help="plugin-capable QEMU ARM user emulator")
    cold.add_argument("--addr2line", default="arm-linux-gnueabihf-addr2line")
    cold.add_argument("--sysroot", default=os.environ.get("ARM_RUNTIME_SYSROOT", "/usr/arm-linux-gnueabihf"))
    cold.add_argument("--plugin", type=Path, default=os.environ.get("LUAJIT_COMPARE_PLUGIN", ROOT/"tests/benchmarks/luajit_compare/luajit/count_plugin.so"))
    for cart in (run, cold):
        cart.add_argument("--bios", type=Path, default=ROOT/"dist/system/bmsx-bios.rom")
        cart.add_argument("cart", metavar="CART", help="cartridge build target (reads dist/CART.rom)")
        cart.add_argument("--rom", type=Path, help="measure this ROM instead, using CART for source symbols")
        cart.add_argument("--output", type=Path, help="report directory (default: under the native-trace cache)")
        cart.add_argument("--ticks", type=int, help="logical tick limit (default: 120)")
        cart.add_argument("--press", type=int, default=0, help="first tick of the controller input interval")
        cart.add_argument("--release", type=int, default=0, help="first tick after the controller input interval")
        cart.add_argument("--mask", type=lambda x:int(x,0), default=0, help="controller bits held in [press, release); default: no input")
    run.add_argument("--opt", type=int, default=3, help="compiler level used when reconstructing stripped symbols")
    run.add_argument("--build-dir", type=Path, default=CACHE/"build")
    run.add_argument("--replay", type=Path, help="use this prebuilt diagnostic runner instead of building")
    run.add_argument("--jobs", type=int, default=4)
    window = run.add_mutually_exclusive_group()
    window.add_argument("--start", default="", help="begin at this output marker (default: boot)")
    window.add_argument("--first-tick", type=int, help="first included absolute guest tick, as in the host's tick_before (default: boot)")
    window.add_argument("--peak-from", type=Path, help="select the maximum-duration call in this paced guest-tick timing log, not a percentile")
    run.add_argument("--input-timeline", type=Path, help="cartridge-relative frame-indexed keyboard input, on the paced host's guest-tick clock")
    run.add_argument("--until", default="", help="stop at this output marker instead of the tick limit")
    show = sub.add_parser("report")
    show.add_argument("run",type=Path)
    show.add_argument("--site",help="match PC in hex, source path/line or function id, at source, receiver or guard")
    diff = sub.add_parser("compare")
    diff.add_argument("baseline",type=Path)
    diff.add_argument("candidate",type=Path)
    for p in (run, show, diff):
        p.add_argument("--limit",type=int,default=12)
    args = parser.parse_args()
    if args.action == "capture":
        args.peak = None
        if args.peak_from:
            if args.ticks is not None or args.until:
                parser.error("--peak-from selects both ends of the window")
            args.peak = read_peak(args.peak_from)
            args.first_tick, args.ticks = args.peak["tick_before"], args.peak["tick_after"]
        if args.ticks is None:
            args.ticks = 120
        if args.first_tick is not None and not 0 <= args.first_tick < args.ticks:
            parser.error("--first-tick must be in [0, --ticks)")
        if args.input_timeline and (args.press or args.release or args.mask):
            parser.error("choose either --input-timeline or an absolute --press/--release/--mask interval")
        capture(args)
    elif args.action == "arm-cost":
        from arm_cost import cartridge_cost
        if args.ticks is None:
            args.ticks = 120
        cartridge_cost(args)
    elif args.action == "report":
        report(args.run, args.limit, args.site)
    else:
        compare(args.baseline, args.candidate, args.limit)


if __name__ == "__main__":
    main()
