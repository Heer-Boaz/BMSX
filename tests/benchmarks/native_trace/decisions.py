"""Explain both outcomes of native decisions on one unchanged Lua source invocation."""

import argparse
import json
import os
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from decision_path import MeasuredPath
from decision_sites import Site, bmsx_sites, luajit_sites
from decision_source import source_comparison
from native_calls import CallLedger
from opcodes import HARNESS

from output import CACHE, ROOT, digest, save_table, table


def explain(engine, path, alloc, sites, entries, handlers, body, vm, links, calls=None):
    owners = path.assign(alloc)
    observed = path.insn
    by_pc = {s.address: s for s in sites if s.address and s.kind != "body"}
    if len(by_pc) != sum(bool(s.address) for s in sites):
        raise ValueError(f"{engine}: two decision records claim the same machine branch")
    native_names = {name for _, _, name in alloc if not name.startswith("bmsx_native_gate_")}
    # SLJIT exposes the *patch address*, i.e. the start of MOVW/MOVT, not
    # the final (possibly predicated) BX. Use the actual visited instructions.
    link_words = {}
    patch_targets = {}
    for s in sites:
        if s.kind != "link" or s.address not in observed:
            continue
        pc = s.address
        target = 0
        for word, expected in enumerate(("movw", "movt")):
            code, asm, _ = observed[pc]
            if not asm.startswith(expected + " "):
                raise ValueError(f"unrecognized Thumb link at {pc:#x}")
            target |= int(asm.split("#")[-1], 0) << (16 * word)
            pc += len(code)
        patch_targets[s] = target & ~1
        s.predicate = (
            "No native destination installed; patch points at the cold continuation."
            if (target & ~1) == s.cold
            else f"Native destination {target & ~1:#x} installed."
        )
        if observed[pc][1].startswith("it "):
            s.predicate += " Transfer requires positive remaining guest credit."
            link_words[pc] = s
            pc += len(observed[pc][0])
        link_words[pc] = s

    pending = []
    chains = Counter()
    checkpoints = Counter()
    via = ""

    def finish(outcome):
        nonlocal via
        if not pending:
            return
        chains[tuple((s.owner, s.address, s.kind) for s in pending), via, outcome] += 1
        for s in pending:
            s.outcomes[outcome] += 1
        pending.clear()
        via = ""

    native_edges = Counter()
    transitions = Counter()
    conditional = re.compile(r"^(?:b(?:eq|ne|cs|cc|hs|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le)(?:\.w)?|cbn?z) ")

    def native_outcome():
        return "via gate → native" if via == "shared native gate" else "runtime → native" if via else "native link"

    last_native = None
    for pc, dst in path.walk():
        if pc in handlers and last_native is not None:
            if not pending:
                raise ValueError(
                    f"{engine}: scalar handler {handlers[pc]} after {last_native:#x} without a native decision"
                )
            last_native = None
        if pending:
            if pc in handlers:
                finish("scalar dispatch")
            elif pc in entries:
                finish(native_outcome())
        if pc in vm:
            checkpoints[vm[pc], bool(pending)] += 1
            if pending:
                via = vm[pc]
        owner = owners.get(pc)
        successor = owners.get(dst)
        if engine == "BMSX" and pending:
            if owner == "bmsx_native_gate_return_to_cpp":
                via = "return to C++"
            elif owner and owner.startswith("bmsx_native_gate_") and not via:
                via = "shared native gate"
            if owner and not successor and via != "return to C++":
                via = "C++ helper from generated code"
        if calls is not None and (calls.open is not None or (owner and not successor)):
            source = (pending[0].file, pending[0].line, pending[0].op) if pending else body.get(pc, ("", 0, ""))
            calls.step(pc, dst, owners, observed[pc][1], source)
        if owner and owner not in native_names:
            asm = observed[pc][1]
            if owner != successor or conditional.match(asm):
                transitions[owner, pc, dst, successor or "outside generated code"] += 1
        if owner not in native_names:
            continue
        last_native = pc
        code, asm, _ = observed[pc]
        end = pc + len(code)
        if conditional.match(asm):
            transitions[owner, pc, dst, successor or "outside generated code"] += 1
        s = by_pc.get(pc)
        if s and s.kind == "guard":
            if engine == "BMSX" and dst not in (end, s.cold):
                raise ValueError(f"guard at {pc:#x}: unexpected target {dst:#x}")
            misses = dst == s.cold if engine == "BMSX" else ((dst == end) if s.inverse else (dst != end))
            s.outcomes["miss" if misses else "hold"] += 1
            if misses:
                pending.append(s)
        elif s and s.kind == "publish":
            s.outcomes["issue"] += 1
            pending.append(s)
        if pc in link_words:
            link = link_words[pc]
            # An IT may skip the conditional branch callback in QEMU. Both
            # outcomes still enter the MOVW and have exactly one completion.
            if asm.startswith("bx ") or dst != end:
                arm = (
                    "unpatched"
                    if patch_targets[link] == link.cold
                    else "followed installed target"
                    if dst == patch_targets[link]
                    else "insufficient guest credit"
                )
                link.outcomes[arm] += 1
                link.outcomes["issue"] += 1
                pending.append(link)
                if dst != end and dst != link.cold and successor in native_names:
                    finish(native_outcome())
        if owner != successor:
            native_edges[owner, pc, dst, successor or "outside generated code"] += 1
        # Some trace tails are unconditional and have no guard. Calls to C
        # helpers are not VM exits; the hardware path retains their destination.
        if engine == "LuaJIT" and owner != successor and not pending and not s:
            if successor in native_names or dst in vm:
                tail = Site(owner, pc, "tail", predicate="Trace tail link: " + links[owner], origin="asm_tail_link")
                by_pc[pc] = tail
                sites.append(tail)
                tail.outcomes["issue"] += 1
                pending.append(tail)
        elif engine == "LuaJIT" and s and s.kind == "tail":
            s.outcomes["issue"] += 1
            pending.append(s)
    finish("end of call")
    for s in sites:
        if s.kind == "link" and s.address in observed and s.outcomes["issue"] != observed[s.address][2]:
            raise ValueError(f"unaccounted Thumb link decisions at {s.address:#x}")
        if s.kind == "guard" and s.outcomes["hold"] + s.outcomes["miss"] != observed.get(s.address, (b"", "", 0))[2]:
            raise ValueError("guard visits do not close")
    if engine == "LuaJIT" and any(n for (_, attributed), n in checkpoints.items() if not attributed):
        raise ValueError(f"LuaJIT VM exit without an identified trace branch: {checkpoints}")

    # Internal machine choices and helper calls remain visible, even when they
    # never reach a guard/exit. Report both arms including actual destinations.
    for edge, n in native_edges.items():
        transitions[edge] = n
    # No counter inferred for optimized-away guards. Zero measured visits and
    # a compiler proof are two materially different observations.
    rows = []
    for s in sites:
        if not s.address:
            how = "compiler evidence (no dynamic guard)"
        elif s.address not in observed:
            how = "not visited"
        else:
            how = "measured"
        op = observed[s.address][1] if s.address in observed else ""
        rows.append(
            [
                engine,
                s.owner,
                hex(s.address) if s.address else "",
                s.kind,
                s.file,
                s.line,
                s.op,
                s.snapshot,
                how,
                op,
                s.predicate,
                s.origin,
                *[s.outcomes[k] for k in OUTCOMES],
            ]
        )
    edge_rows = []
    for (owner, pc, dst, dest), n in transitions.items():
        s = by_pc.get(pc)
        source = (s.file, s.line, s.op) if s else body.get(pc, ("", 0, ""))
        code, asm, _ = observed[pc]
        edge_rows.append(
            [
                engine,
                owner,
                hex(pc),
                asm,
                "fallthrough" if dst == pc + len(code) else "transfer",
                dest,
                hex(dst),
                n,
                *source,
            ]
        )
    return rows, edge_rows, chains, checkpoints


OUTCOMES = (
    "hold",
    "miss",
    "issue",
    "unpatched",
    "followed installed target",
    "insufficient guest credit",
    "native link",
    "via gate → native",
    "runtime → native",
    "scalar dispatch",
    "end of call",
)
DEC_COLS = [
    "engine",
    "native owner",
    "ARM pc",
    "site",
    "source",
    "line",
    "guest op / resume op",
    "guest pc + exit / snapshot",
    "evidence",
    "executed ARM",
    "predicate / compiler proof",
    "emitter",
    *OUTCOMES,
]


def report(out, src, build, binutils):
    manifest = json.loads((out / "fixture/bytecode.json").read_text())
    b = out / "bmsx"
    prefix = out / "luajit" / src.stem
    br = json.loads((b / "result.json").read_text())
    lr = json.loads(Path(str(prefix) + ".run.json").read_text())
    if (
        manifest["sourceSha256"] != digest(src)
        or Path(lr["fixture"]).resolve() != src
        or (br["checksum"], br["warmups"]) != (lr["checksum"], lr["warmups"])
    ):
        raise ValueError("unmatched source, warmups or invocation result")
    rows, edges, chains, call_rows = [], [], [], []
    summaries = []
    for engine in ("BMSX", "LuaJIT"):
        if engine == "BMSX":
            alloc, sites, entries, handlers, body = bmsx_sites(b, manifest, binutils)
            vm, links = {}, {}
            path = MeasuredPath(b / "counts.tsv", b / "edges.bin")
        else:
            alloc, sites, entries, handlers, vm, links, body = luajit_sites(prefix, build)
            path = MeasuredPath(Path(str(prefix) + ".counts.tsv"), Path(str(prefix) + ".edges"))
        calls = CallLedger()
        found, arms, episodes, _ = explain(engine, path, alloc, sites, entries, handlers, body, vm, links, calls)
        call_rows.extend(calls.rows(engine, b, prefix, binutils))
        rows.extend(found)
        edges.extend(arms)
        bysite = {(s.owner, s.address, s.kind): s for s in sites}
        for (seq, via, target), count in episodes.items():
            first = bysite[seq[0]]
            chains.append(
                [
                    engine,
                    first.file,
                    first.line,
                    first.op,
                    first.predicate,
                    " → ".join(f"{owner}@{pc:#x}:{kind}" for owner, pc, kind in seq),
                    via,
                    target,
                    count,
                ]
            )
        guards = [s for s in sites if s.kind == "guard"]
        dest = Counter()
        for (_, _, target), n in episodes.items():
            dest[target] += n
        summaries.append(
            [
                engine,
                len(guards),
                sum(s.outcomes["hold"] for s in guards),
                sum(s.outcomes["miss"] for s in guards),
                dest["native link"],
                dest["via gate → native"],
                dest["runtime → native"],
                dest["scalar dispatch"],
                dest["end of call"],
            ]
        )
    save_table(
        out / "native-calls.tsv",
        [
            "engine",
            "native owner",
            "ARM pc",
            "runtime callee",
            "destination",
            "source",
            "line",
            "guest op / IR",
            "calls",
            "outside ARM instruction visits",
        ],
        sorted(call_rows, key=lambda r: -r[-1]),
    )
    save_table(out / "decisions.tsv", DEC_COLS, rows)
    save_table(
        out / "branches.tsv",
        [
            "engine",
            "owner",
            "ARM pc",
            "ARM instruction",
            "arm",
            "destination",
            "target pc",
            "visits",
            "file",
            "line",
            "guest operation",
        ],
        sorted(edges),
    )
    ccols = [
        "engine",
        "first source",
        "line",
        "guest op / resume op",
        "first reason",
        "ordered decision chain",
        "runtime witness",
        "observed outcome",
        "count",
    ]
    save_table(out / "continuations.tsv", ccols, sorted(chains, key=lambda r: -r[-1]))
    source_comparison(out, [dict(zip(DEC_COLS, row, strict=True)) for row in rows])
    helper_calls, helper_work = Counter(), defaultdict(Counter)
    for row in call_rows:
        engine, callee = row[0], row[3]
        helper_calls[engine, callee] += row[-2]
        helper_work[engine][callee] += row[-1]
    scols = [
        "Engine",
        "Installed guard branches",
        "Guard held",
        "Guard missed",
        "Direct native",
        "Via native gate",
        "Via runtime to native",
        "First scalar handler",
        "Call ended",
    ]
    lines = [
        "# Why native execution continued or left",
        "",
        f"{src.name}, SHA-256 {digest(src)}, {br['warmups']} warmups, checksum {br['checksum']}.",
        *table("Actual machine decisions", scols, summaries),
        "The guard columns count BMSX cold guards and LuaJIT assembler guards, not identical events. BMSX branch links and ordinary control branches are reported separately. A failed guard can enter another trace; publishing to a gate is not proof of scalar execution. Chain columns count each completed decision episode once.",
        (
            "[Every guard, both outcomes and compiler proofs](decisions.tsv) · [Ordered causes up to first actual continuation](continuations.tsv) · "
            "[Reasons side by side per source line](source-comparison.md) ([counts](source-lines.tsv)) · [Internal conditional arms and transfers](branches.tsv) · [Named runtime calls, including callee work](native-calls.tsv)."
        ),
        "BMSX locations name the issuing/replayed operation; LuaJIT guard locations name the snapshot resume bytecode, not necessarily the source of a hoisted check.",
        *table(
            "Top reasons followed by real scalar execution",
            ["Engine", "Source:line", "Guest op / resume op", "First reason", "Count"],
            (
                [r[0], f"{Path(r[1]).name}:{r[2]}", r[3], r[4], r[-1]]
                for r in sorted((r for r in chains if r[-2] == "scalar dispatch"), key=lambda r: -r[-1])[:10]
            ),
        ),
        *table(
            "Frequent cold paths returning to native via runtime",
            ["Engine", "Source:line", "Guest op", "First reason", "Count"],
            (
                [r[0], f"{Path(r[1]).name}:{r[2]}", r[3], r[4], r[-1]]
                for r in sorted((r for r in chains if r[-2] == "runtime → native"), key=lambda r: -r[-1])[:8]
            ),
        ),
        *table(
            "Cost of leaving generated code for a named runtime call",
            ["Engine", "Callee", "Calls", "ARM instruction visits outside generated code"],
            (
                [engine, name, helper_calls[engine, name], n]
                for engine in ("BMSX", "LuaJIT")
                for name, n in helper_work[engine].most_common(5)
            ),
        ),
        "Instruction visits include callees until generated code resumes. These are not cycles or scalar bytecode counts.",
    ]
    (out / "report.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument(
        "--runner",
        type=Path,
        default=os.environ.get("BMSX_DECISION_RUNNER"),
        required="BMSX_DECISION_RUNNER" not in os.environ,
        help="ARMhf decision-map runner (BMSX_DECISION_RUNNER)",
    )
    p.add_argument(
        "--luajit",
        type=Path,
        default=os.environ.get("BMSX_DECISION_LUAJIT"),
        required="BMSX_DECISION_LUAJIT" not in os.environ,
        help="diagnostic build tree from luajit/build.sh (BMSX_DECISION_LUAJIT)",
    )
    p.add_argument(
        "--plugin",
        type=Path,
        default=os.environ.get("LUAJIT_COMPARE_PLUGIN"),
        required="LUAJIT_COMPARE_PLUGIN" not in os.environ,
        help="QEMU comparison plugin with edges= support (LUAJIT_COMPARE_PLUGIN)",
    )
    p.add_argument("--qemu", default=os.environ.get("BMSX_QEMU_ARM", "qemu-arm"))
    p.add_argument("--sysroot", default=os.environ.get("ARM_RUNTIME_SYSROOT", "/usr/arm-linux-gnueabihf"))
    p.add_argument("--binutils", default="arm-linux-gnueabihf-")
    p.add_argument("--output", type=Path)
    p.add_argument("--warmups", type=int, default=8)
    a = p.parse_args()
    if a.warmups < 1:
        p.error("at least one warmup required")
    src, build = a.source.resolve(), a.luajit.resolve()
    out = (a.output or CACHE / "decisions" / src.stem).resolve()
    b, lj = out / "bmsx", out / "luajit"
    for d in (b, lj):
        d.mkdir(parents=True, exist_ok=True)
    pack = out / "fixture"
    prefix = lj / src.stem
    subprocess.run(
        ["node", "--import", "tsx", HARNESS / "bmsx_compile.ts", src, pack, "3", "--bios-libs"], cwd=ROOT, check=True
    )
    qemu = [a.qemu, "-cpu", "cortex-a7", "-L", a.sysroot, "-plugin"]
    for old in b.glob("region-*.decisions.tsv"):
        old.unlink()
    subprocess.run(
        [
            *qemu,
            f"{a.plugin.resolve()},out={b}/counts.tsv,edges={b}/edges.bin",
            a.runner.resolve(),
            pack / "fixture.rom",
            b,
            "100000000",
            str(a.warmups),
        ],
        check=True,
    )
    # Never join metadata left by an earlier instrumented binary.
    Path(str(prefix) + ".compiler.tsv").unlink(missing_ok=True)
    subprocess.run(
        [
            *qemu,
            f"{a.plugin.resolve()},out={prefix}.counts.tsv,edges={prefix}.edges",
            build / "src/luajit",
            HARNESS / "luajit/run_fixture.lua",
            src,
            prefix,
            str(a.warmups),
        ],
        env=dict(os.environ, LUA_PATH=str(build / "src/?.lua"), BMSX_LJ_DECISIONS=str(prefix) + ".compiler.tsv"),
        check=True,
    )
    (out / "capture.json").write_text(
        json.dumps(
            {
                "source_sha256": digest(src),
                "rom_sha256": digest(pack / "fixture.rom"),
                "runner_sha256": digest(a.runner),
                "luajit_sha256": digest(build / "src/luajit"),
                "plugin_sha256": digest(a.plugin),
            },
            indent=2,
        )
    )
    report(out, src, build, a.binutils)
    print(f"Capture: {out / 'report.md'}")


if __name__ == "__main__":
    main()
