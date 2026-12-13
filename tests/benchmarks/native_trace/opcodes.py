"""Interpreter dispatch-to-dispatch ARM model cycles on one unchanged Lua workload."""

import argparse
import gzip
import json
import os
import re
import struct
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from output import CACHE, ROOT, digest, save_table, table

MODEL = Path(__file__).parent / "model/arm_minor.py"
HARNESS = ROOT / "tests/benchmarks/luajit_compare"


def opcode_names():
    guest = re.findall(
        r"^BC\((\w+)\)", (ROOT / "machine/cpp/spec/blua32/bytecode_list.inl").read_text(), re.MULTILINE
    )
    internal = re.findall(
        r"^OP\((\w+)\)", (ROOT / "machine/cpp/machine/cpu/interpreter/dispatch_op_list.inl").read_text(), re.MULTILINE
    )
    header = (
        (ROOT / "third_party/luajit/src/lj_bc.h")
        .read_text()
        .split("#define BCDEF(_)")[1]
        .split("/* Bytecode opcode numbers")[0]
    )
    bc = re.findall(r"^\s*_\((\w+),", header, re.MULTILINE)
    return guest, internal, bc


def symbols(binary, prefix):
    raw = subprocess.check_output([prefix + "nm", "-nSC", binary], text=True)
    return [
        (int(a, 16), int(size or "0", 16), name)
        for a, size, name in re.findall(r"^([0-9a-f]+) (?:([0-9a-f]+) )?\w (.*)$", raw, re.MULTILINE)
    ]


def fast_names(binary, syms, nbc, length, prefix):
    # buildvm's lj_bc_ofs gives the exact assembler targets even for aliases.
    start = next(a for a, _, n in syms if n == "lj_vm_asm_begin")
    ofs = next(a for a, _, n in syms if n == "lj_bc_ofs")
    segments = subprocess.check_output([prefix + "readelf", "-lW", binary], text=True)
    for off, addr, size in re.findall(r"^\s*LOAD\s+(0x\w+)\s+(0x\w+)\s+0x\w+\s+(0x\w+)", segments, re.MULTILINE):
        pos = ofs - int(addr, 16)
        if 0 <= pos <= int(size, 16) - length * 2:
            with binary.open("rb") as f:
                f.seek(int(off, 16) + pos + nbc * 2)
                offsets = struct.unpack(f"<{length - nbc}H", f.read((length - nbc) * 2))
            names = defaultdict(list)
            for a, _, n in syms:
                if n.startswith("lj_ff_"):
                    names[a].append(n[6:])
            return ["FF:" + "/".join(names[start + delta]) for delta in offsets]
    raise ValueError("lj_bc_ofs outside ELF LOAD segments")


def charge(trace, window, base, names, end_pc):
    # Commit time at the *same* successful indexed dispatch load on every visit.
    # Host callees are included; do not infer an opcode from an aliased label.
    begin, end, period = (window[n] for n in ("begin", "end", "period"))
    last, since = None, begin
    totals, hits = Counter(), Counter()
    read = re.compile(rb"^\s*(\d+): .*?: 0x[0-9a-f]+\s+:\s+(.*?)\s+: MemRead :\s+A=(0x[0-9a-f]+)")
    marker = re.compile(rb"^\s*(\d+): .*?: (0x[0-9a-f]+)\s+:\s+gem5op\s+:")
    complete = False
    for line in trace:
        if b"gem5op" in line:
            m = marker.match(line)
            if m and int(m[1]) == end and int(m[2], 16) == end_pc:
                complete = True
        if b": MemRead : " not in line:
            continue
        _, sep, address = line.rpartition(b" A=")
        if not sep:
            continue
        slot = int(address, 16) - base
        if not 0 <= slot < 4 * len(names):
            continue
        m = read.match(line)
        if slot % 4 or not m or b"lsl #2" not in m[2].lower() or not m[2].startswith(b"ldr"):
            raise ValueError(f"non-dispatch read of dispatch table in measured call: {line!r}")
        now, current = int(m[1]), names[slot // 4]
        if not since <= now <= end:
            raise ValueError("dispatch retirement outside ordered work-item window")
        totals[last or "@entry"] += now - since
        if last is not None:
            hits[last] += 1
        last, since = current, now
    if not complete:
        raise ValueError("commit trace missing matching workend instruction")
    if last is None:
        raise ValueError("no bytecode dispatch retired")
    totals["@last:" + last] += end - since
    if sum(totals.values()) != end - begin or any(t % period for t in totals.values()):
        raise ValueError("dispatch ledger does not close in integer model cycles")
    return hits, {k: t // period for k, t in totals.items()}


# Semantic counterparts, NOT a translation of instruction counts. Some families
# overlap (e.g. KSHORT). CALL bodies, function headers and return are separate.
GROUPS = {
    "MOV": "MOV",
    "LOADK": "KSTR KNUM KSHORT KPRI",
    "LOADNIL": "KNIL",
    "KBOOL": "KPRI",
    "KSMI": "KSHORT",
    "ITERN": "ITERN",
    "ISNEXT": "ISNEXT",
    "GETT": "TGETV",
    "SETT": "TSETV",
    "SETTK": "TSETV",
    "NEWT": "TNEW TDUP",
    "CONCAT": "CAT",
    "CONCATN": "CAT",
    "UNM": "UNM",
    "NOT": "NOT",
    "LEN": "LEN",
    "BNOT": "BNOT",
    "EQVV": "ISEQV",
    "NEVV": "ISNEV",
    "JMP": "JMP UCLO",
    "JMPIF": "IST ISTC",
    "JMPIFNOT": "ISF ISFC",
    "CLOSURE": "FNEW",
    "GETUP": "UGET",
    "SETUP": "USETV USETS USETN USETP",
    "VARARG": "VARG",
    "CALL": "CALL CALLM CALLT CALLMT",
    "RET": "RET RET0 RET1 RETM",
    "FORPREP": "FORI",
    "FORLOOP": "FORL IFORL",
    "GETGL": "GGET",
    "SETGL": "GSET",
    "GETI": "TGETB",
    "SETI": "TSETB",
    "SETIK": "TSETB",
    "GETFIELD": "TGETS",
    "SETFIELD": "TSETS",
    "SETFIELDK": "TSETS",
    **{
        op + kind: op + peer
        for op in ("ADD", "SUB", "MUL", "DIV", "MOD")
        for kind, peer in (("VK", "VN"), ("KV", "NV"), ("VV", "VV"))
    },
    **{
        op + kind: peer
        for op, peer in (("POW", "POW"), ("BAND", "BAND"), ("BOR", "BOR"), ("BXOR", "BXOR"),
                         ("SHL", "BSHL"), ("SHR", "BSHR"), ("LT", "ISLT"), ("NLT", "ISGE"),
                         ("LE", "ISLE"), ("NLE", "ISGT"))
        for kind in ("VK", "KV", "VV")
    },
    **{
        op + kind: peer
        for op, peer in (("EQ", "ISEQS ISEQN ISEQP"), ("NE", "ISNES ISNEN ISNEP"))
        for kind in ("VK", "KV")
    },
}
NO_PEER = {
    "SELF": "method lookup + receiver move; no single handler",
    "SETLIST": "list initialization; TSETM only covers multi-result tail",
    **{f"IDIV{kind}": "no floor-division bytecode in pin" for kind in ("VK", "KV", "VV")},
    "TBC": "no to-be-closed bytecode in pin",
    "LOADKR": "dynamic constant-pool index",
}


def report(out, src, bmsx, luajit, prefix):
    guest, internal, bc = opcode_names()
    costs, entry_rows, all_rows = {}, [], []
    results = [json.loads((out / d / "result.json").read_text()) for d in ("bmsx", "luajit")]
    if results[0]["backend"] != "interpreter" or any(results[0][k] != results[1][k] for k in ("checksum", "warmups")):
        raise ValueError("unmatched interpreter result/warmups")
    manifest = json.loads((out / "fixture/bytecode.json").read_text())
    if manifest["sourceSha256"] != digest(src):
        raise ValueError("shared Lua input does not match BMSX bytecode manifest")
    windows = []
    for eng, binary, result in zip(("bmsx", "luajit"), (bmsx, luajit), results):
        syms = symbols(binary, prefix)
        if eng == "bmsx":
            ((base, size),) = [(a, s) for a, s, n in syms if n.endswith("CPU::runLoop<false>(int, int)::targets")]
            names = guest + internal
            if len(names) * 4 != size:
                raise ValueError("scalar selector names differ from measured ELF dispatch table")
        else:
            base = result["dispatch"]
            names = bc + fast_names(binary, syms, len(bc), result["length"], prefix)
        d = out / eng
        window = json.loads((d / "window.json").read_text())
        windows.append(window)
        with gzip.open(d / "retired.gz", "rb") as f:
            n, cycles = charge(f, window, base, names, next(a for a, _, name in syms if name == "bmsx_model_end"))
        costs[eng] = n, cycles
        for op in dict.fromkeys(names):
            all_rows.append([eng, op, n[op], cycles.get(op, 0), f"{cycles[op] / n[op]:.2f}" if n[op] else ""])
        for k, c in cycles.items():
            if k.startswith("@"):
                all_rows.append([eng, k, "", c, ""])
        entry_rows.append(
            [
                eng,
                sum(n.values()) + 1,
                sum(cycles.values()),
                cycles["@entry"],
                next(v for k, v in cycles.items() if k.startswith("@last:")),
            ]
        )
    if (windows[0]["period"], windows[0]["model"]) != (windows[1]["period"], windows[1]["model"]):
        raise ValueError("timing models differ")
    save_table(
        out / "handlers.tsv", ["engine", "handler", "complete_intervals", "model_cycles", "mean_cycles"], all_rows
    )
    rows = []
    for op in guest:
        peers = GROUPS.get(op, "").split()
        if not set(peers) <= set(bc):
            raise ValueError(f"{op}: reference mapping does not exist in pin")
        bn, bt = costs["bmsx"]
        ln, lt = costs["luajit"]
        n = sum(ln[k] for k in peers)
        rows.append(
            [
                op,
                bn[op],
                f"{bt[op] / bn[op]:.2f}" if bn[op] else "",
                bt.get(op, 0),
                " ".join(peers),
                n if peers else "",
                f"{sum(lt.get(k, 0) for k in peers) / n:.2f}" if n else "",
                NO_PEER.get(
                    op, "BLua32 machine operation" if not peers else "semantic family, not a paired dynamic instance"
                ),
            ]
        )
    cols = [
        "BMSX opcode",
        "BMSX intervals",
        "BMSX mean cycles",
        "BMSX total cycles",
        "LuaJIT handlers",
        "LuaJIT intervals",
        "LuaJIT weighted mean cycles",
        "comparison",
    ]
    save_table(out / "opcodes.tsv", cols, rows)
    costs_cols = ["Runtime", "Dispatches", "Model cycles", "Entry cycles", "Final handler + return cycles"]
    lines = [
        "# ARM32 interpreter comparison",
        "",
        f"{src.name} ({digest(src)}), {results[0]['warmups']} warmups, checksum {results[0]['checksum']}.",
        windows[0]["model"]
        + ". Simulated cycles, not measured hardware cycles. Includes real helper and allocation work.",
        *table("Complete work item", costs_cols, entry_rows),
        "Means cover completed dispatch-load-to-dispatch-load intervals only. Entry and last dispatch through harness return are separate.",
        "Counts differ: compare like source work, not the sum of overlapping reference families. Empty means unavailable, not zero cycles.",
        "[All BMSX opcodes and reference families](opcodes.tsv) · [Every dispatch handler and boundary cost](handlers.tsv).",
        *table(
            "Most expensive BMSX handlers in this call",
            cols,
            sorted((r for r in rows if r[1]), key=lambda r: -costs["bmsx"][1][r[0]])[:12],
        ),
    ]
    (out / "report.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument(
        "--gem5",
        default=os.environ.get("GEM5_ARM", "gem5.opt"),
        help="ARM-enabled gem5.opt or equivalent launcher (GEM5_ARM)",
    )
    p.add_argument(
        "--runner",
        type=Path,
        default=os.environ.get("BMSX_TIMING_RUNNER"),
        required="BMSX_TIMING_RUNNER" not in os.environ,
        help="static interpreter-only ARM timing driver (BMSX_TIMING_RUNNER)",
    )
    p.add_argument(
        "--luajit-interpreter",
        type=Path,
        default=os.environ.get("LUAJIT_TIMING_RUNNER"),
        required="LUAJIT_TIMING_RUNNER" not in os.environ,
        help="static ARM driver from model/luajit_interpreter.c (LUAJIT_TIMING_RUNNER)",
    )
    p.add_argument("--output", type=Path)
    p.add_argument("--binutils", default="arm-linux-gnueabihf-")
    p.add_argument("--warmups", type=int, default=8)
    a = p.parse_args()
    if a.warmups < 1:
        p.error("at least one warmup required")
    src = a.source.resolve()
    out = (a.output or CACHE / "opcodes" / src.stem).resolve()
    b, l = a.runner.resolve(), a.luajit_interpreter.resolve()
    subprocess.run(
        ["node", "--import", "tsx", HARNESS / "bmsx_compile.ts", src, out / "fixture", "3", "--bios-libs"],
        cwd=ROOT,
        check=True,
    )
    for engine, args in (
        ("bmsx", [b, out / "fixture/fixture.rom", out / "bmsx", "100000000"]),
        ("luajit", [l, src, out / "luajit/result.json"]),
    ):
        directory = out / engine
        directory.mkdir(parents=True, exist_ok=True)
        subprocess.run([a.gem5, "-d", directory, "--debug-file=retired.gz", MODEL, *args, str(a.warmups)], check=True)
    (out / "capture.json").write_text(
        json.dumps(
            {
                "source_sha256": digest(src),
                "rom_sha256": digest(out / "fixture/fixture.rom"),
                "bmsx_elf_sha256": digest(b),
                "luajit_elf_sha256": digest(l),
                "model_sha256": digest(MODEL),
            },
            indent=2,
        )
    )
    report(out, src, b, l, a.binutils)
    print(f"Capture: {out / 'report.md'}")


if __name__ == "__main__":
    main()
