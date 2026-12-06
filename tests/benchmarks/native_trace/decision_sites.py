"""Read compiler-owned reasons; retain snapshot resume and originating source separately."""

import json
import re
import struct
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path

from decision_path import tsv
from opcodes import opcode_names, symbols


@dataclass(eq=False)
class Site:
    owner: str
    address: int
    kind: str
    cold: int = 0
    file: str = ""
    line: int = 0
    op: str = ""
    snapshot: str = ""
    predicate: str = ""
    origin: str = ""
    inverse: bool = False
    condition: str = ""
    ref: int = 0
    outcomes: Counter = field(default_factory=Counter)


@cache
def source_lines(path):
    return Path(path).read_text().splitlines()


def cpp_predicate(row, directory):
    # Quote the issuing expression, not a catalog keyed on fragile line numbers.
    if not int(row["line"]):
        return ""
    lines = source_lines(directory / Path(row["file"]).name)
    i = int(row["line"]) - 1
    j = i
    while ";" not in lines[j] and j + 1 < len(lines):
        j += 1
    return " ".join(line.strip() for line in lines[i : j + 1]).split(";")[0]


def bmsx_sites(directory, manifest, binutils):
    result = json.loads((directory / "result.json").read_text())
    if result["backend"] != "native-enabled":
        raise ValueError("BMSX decision capture requires the native backend")
    published, evicted = result["measurementPublishedRegions"], result["measurementEvictedRegions"]
    if published or evicted:
        raise ValueError(
            f"BMSX published {published} regions and evicted {evicted} during measurement; "
            "the final map cannot describe earlier code. For a warm comparison increase --warmups."
        )
    m = json.loads((directory / "native.json").read_text())
    if m["architecture"] != "arm-thumb2":
        raise ValueError("decision capture requires Thumb-2 BMSX")
    main = json.loads((directory / "elf-modules.json").read_text())["modules"][0]
    elf = Path(main["path"])
    emitter_sources = elf.parent / "native-decision-sources"
    bytecode = {
        pc: row for fn in manifest["functions"] for row in fn["instructions"] for pc in (row["pc"], row["bodyPc"])
    }
    entries, alloc, sites = set(), [], []
    body = {}
    for region in m["regions"]:
        binary = directory / region["file"]
        name = binary.stem
        alloc.append((region["start"], binary, name))
        entries.update(e["hostAddress"] for e in region["entries"])
        for row in tsv(binary.with_suffix(".decisions.tsv")):
            pc = int(row["guest_pc"])
            bc = bytecode[pc]
            source = bc["sourceRange"]
            path = source["path"] if source else ""
            if path == manifest["modulePath"]:
                path = manifest["sourcePath"]
            source_line = source["start"]["line"] if source else 0
            kind, host, cold = row["kind"], int(row["address"]), int(row["cold"])
            if kind == "body":
                for addr in range(host, cold, 2):
                    body[addr] = (path, source_line, bc["instructionText"])
                continue
            s = Site(name, host, kind, cold, path, source_line, bc["instructionText"], f"{pc:#x} {row['exit']}")
            s.origin = (
                (Path(row["file"]).name + ":" + row["line"] + " " + row["function"].split("(")[0])
                if row["file"]
                else ""
            )
            if kind in ("guard", "not-emitted"):
                s.predicate = row["reason"] or cpp_predicate(row, emitter_sources)
            else:
                s.predicate = {
                    "forwarded": "A dominating field-value definition supplies this read; no lookup or key guard here.",
                    "proved-receiver-tag": "Type propagation already established the receiver tag.",
                    "hash-layout-input": "An admitted hash-vector input carries the receiver proof.",
                    "array-layout-input": "An admitted array-layout input carries the receiver proof.",
                    "reused-field-node": "A dominating lookup supplied the field node; no node lookup here.",
                    "link": "Patched destination and available credit select native continuation vs cold path.",
                    "publish": "Publish execution state to the gate for "
                    + row["exit"]
                    + "; not necessarily an interpreter dispatch.",
                }[kind]
            sites.append(s)
    for gate in m["gate"]:
        alloc.append((gate["start"], directory / gate["file"], gate["symbol"]))
    # The ordinary GNU computed-goto table retains real handler label addresses
    # (ELF REL addends); resolve against the measured main executable's load bias.
    syms = symbols(elf, binutils)
    ((base, size),) = [(a, s) for a, s, n in syms if n.endswith("CPU::runLoop<false>(int, int)::targets")]
    guest, internal, _ = opcode_names(native=True)
    (seg,) = [s for s in main["segments"] if s["virtualAddress"] <= base < s["virtualAddress"] + s["bytes"]]
    with elf.open("rb") as f:
        f.seek(seg["fileOffset"] + base - seg["virtualAddress"])
        raw = f.read(size // 2)  # second table is recorder dispatch
    ((start, nbytes),) = [(a, s) for a, s, n in syms if n.endswith("CPU::runLoop<false>(int, int)")]
    handlers = defaultdict(list)
    for name, (target,) in zip([*guest, *internal], struct.iter_unpack("<I", raw), strict=True):
        if name not in guest and not name.startswith("Fused"):
            continue
        if not start <= (target & ~1) < start + nbytes:
            raise ValueError("incorrect computed-goto table encoding")
        handlers[(target & ~1) + main["loadBias"]].append(name)
    return alloc, sites, entries, handlers, body


def dump_ir(path):
    ir, trace = {}, None
    for line in path.read_text().splitlines():
        if line.startswith("---- TRACE "):
            match = re.match(r"---- TRACE (\d+) IR$", line)
            trace = int(match[1]) if match else None
        elif trace and (m := re.match(r"(\d+)\s+(.*)", line)):
            ir[trace, int(m[1])] = line.strip()
    return ir


def luajit_sites(prefix, build):
    result = json.loads(Path(str(prefix) + ".run.json").read_text())
    events = result["measured_compile_events"]
    if any(events.values()):
        raise ValueError(
            f"LuaJIT compile events during measurement: {events}; "
            "the final map cannot describe earlier code. For a warm comparison increase --warmups."
        )
    traces = json.loads(Path(str(prefix) + ".manifest.json").read_text())["traces"]
    state, blocks, snaps, handlers = {}, {}, {}, defaultdict(list)
    stack_parent = {}
    vm = {}
    bc = opcode_names()[2]
    op_header = (build / "src/lj_ir.h").read_text().split("#define IRDEF(_)")[1].split("typedef enum")[0]
    irops = re.findall(r"^\s*_\((\w+),", op_header, re.MULTILINE)
    funcs = (build / "src/lj_folddef.h").read_text().split("fold_func[] = {")[1].split("};")[0]
    folds = [s.strip().strip(",") for s in funcs.splitlines() if s.strip()]
    ir = dump_ir(Path(str(prefix) + ".warmup.dump"))
    with Path(str(prefix) + ".compiler.tsv").open() as f:
        for line in f:
            tag, *a = line.rstrip("\n").split("\t")
            if tag == "T":
                state[int(a[0])] = ([], [], [])
                stack_parent.pop(int(a[0]), None)
                for key in [k for k in snaps if k[0] == int(a[0])]:
                    del snaps[key]
            elif tag == "A":
                state[int(a[0])][0].clear()  # retry/re-alignment: only final assembly exists
                state[int(a[0])][2].clear()
            elif tag == "B":
                addr, op, lineno, path = a
                blocks[int(addr, 16)] = (path.removeprefix("@"), int(lineno), bc[int(op)])
            elif tag == "S":
                snaps[int(a[0]), int(a[1])] = blocks.get(int(a[2], 16), ("", 0, "snapshot PC not recorded"))
            elif tag == "SP":
                tr, synthetic_exit, parent, snap = map(int, a)
                stack_parent[tr] = (synthetic_exit, parent, snap)
            elif tag == "P":
                tr, pc, recording, op, one, two, rule, ref, drop = a
                reason = "CSE: dominating equivalent IR after folding" if rule == "-1" else folds[int(rule)]
                proof = (
                    "guard proved, no IR emitted"
                    if drop == "1"
                    else f"reused {'constant' if int(ref) < 0 else 'existing SSA ref'} {ref}; no new IR"
                )
                s = Site(
                    "trace-" + tr,
                    0,
                    "fold",
                    predicate=f"{irops[int(op)]} ({one},{two}): {reason}: {proof}",
                    origin="lj_opt_fold",
                )
                if recording == "1":
                    s.file, s.line, s.op = blocks.get(int(pc, 16), ("", 0, "recording"))
                else:
                    s.op = "loop/optimizer phase (not a recording PC)"
                state[int(tr)][1].append(s)
            elif tag in ("I", "D"):
                state[int(a[0])][2].append((tag, *a[1:]))
            elif tag == "G":
                tr, addr, snap, ref, polarity, owner, line, cc = a
                s = Site(
                    "trace-" + tr,
                    int(addr, 16),
                    "guard",
                    snapshot=snap,
                    origin=owner,
                    inverse=(polarity == "fallthrough"),
                )
                s.predicate = (
                    "stack has room for this trace"
                    if owner == "asm_stack_check"
                    else "collector not in atomic/finalize after GC step"
                    if owner == "asm_gc_check"
                    else f"IR {ref} ({owner})"
                )
                s.ref = int(ref)
                s.condition = (
                    "fail on "
                    + ["EQ", "NE", "CS", "CC", "MI", "PL", "VS", "VC", "HI", "LS", "GE", "LT", "GT", "LE", "AL"][
                        int(cc)
                    ]
                    + (" (loop branch inverted)" if s.inverse else "")
                )
                s.origin += f" lj_asm_arm.h:{line}"
                state[int(tr)][0].append(s)
            elif tag == "V":
                addr, op = a
                idx = int(op)
                handlers[int(addr, 16)].append(bc[idx] if idx < len(bc) else f"fast-function {idx - len(bc)}")
            elif tag == "VM":
                vm = {int(a[0], 16): "exit handler", int(a[1], 16): "interpreter resume"}
            else:
                raise ValueError("unknown LuaJIT diagnostic record " + tag)
    if not vm or not handlers:
        raise ValueError("missing LuaJIT VM dispatch witnesses")
    alloc, sites, entries, links = [], [], set(), {}
    body = {}
    for t in traces:
        n = t["id"]
        name = f"trace-{n}"
        start = t["address"]
        alloc.append((start, Path(t["binary"]), name))
        entries.add(start)
        if t["loop_offset"]:
            entries.add(start + t["loop_offset"])
        links[name] = f"{t['link_type']} → {t['link']}"
        guards, proofs, emission = state[n]
        for kind, ref, snap, *bounds in emission:
            f, line, op = snaps.get((n, int(snap)), ("", 0, ""))
            value = ir.get((n, int(ref)), f"IR {ref}")
            if kind == "D":
                sites.append(
                    Site(
                        name,
                        0,
                        "dead IR",
                        file=f,
                        line=line,
                        op=op,
                        snapshot=snap,
                        predicate=value + ": unused result, no side effects; no machine instructions",
                        origin="lj_asm_trace",
                    )
                )
            else:
                lo, hi = (int(v, 16) for v in bounds)
                for pc in range(max(start, lo), min(start + t["bytes"], hi), 4):
                    body[pc] = (f, line, value) if pc not in body else ("", 0, "overlapping assembler spans")
        for s in guards:
            if not start <= s.address < start + t["bytes"]:
                raise ValueError("guard outside final trace")
            snap = int(s.snapshot)
            if n in stack_parent and snap == stack_parent[n][0]:
                _, parent, parent_snap = stack_parent[n]
                s.file, s.line, s.op = snaps[parent, parent_snap]
                s.snapshot += f" → trace-{parent} snapshot {parent_snap}"
            else:
                s.file, s.line, s.op = snaps[n, snap]
            if s.origin.split()[0] not in ("asm_stack_check", "asm_gc_check"):
                s.predicate = ir.get((n, s.ref), s.predicate)
            s.predicate += "; " + s.condition
        sites.extend([*guards, *proofs])
    return alloc, sites, entries, handlers, vm, links, body
