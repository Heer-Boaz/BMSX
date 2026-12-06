"""One source-line index into both compilers' evidence, without assuming matching IR."""

from collections import Counter, defaultdict

from output import save_table, table


def source_comparison(directory, records):
    groups = defaultdict(Counter)
    for r in records:
        if r["site"] in ("tail", "link", "publish"):
            continue
        key = (r["source"] or "(no recorded source)", r["line"])
        evidence = "compiler" if r["evidence"].startswith("compiler evidence") else "machine guard"
        cause = r["predicate / compiler proof"]
        item = (r["engine"], evidence, r["guest op / resume op"], cause)
        slot = groups[key, item]
        slot["sites"] += 1
        for field in ("hold", "miss", "scalar dispatch", "runtime → native"):
            slot[field] += int(r[field])
    keys = sorted({key for key, _ in groups})
    summaries = defaultdict(Counter)
    grouped = defaultdict(list)
    for (key, (engine, level, op, cause)), c in groups.items():
        v = [c["hold"], c["miss"], c["scalar dispatch"], c["runtime → native"]]
        for field, count in zip(("held", "missed", "then scalar", "via runtime to native"), v):
            summaries[key][engine, field] += count
        grouped[key].append([engine, level, op, cause, c["sites"], *v])
    sides = ("BMSX", "LuaJIT")
    fields = ("held", "missed", "then scalar", "via runtime to native")
    save_table(
        directory / "source-lines.tsv",
        ["source", "line", *[e + " " + field for e in sides for field in fields]],
        ([*k, *[summaries[k][e, field] for e in sides for field in fields]] for k in keys),
    )
    cols = [
        "Engine",
        "Evidence",
        "Guest op / resume op",
        "Predicate / proof",
        "Sites",
        "Held",
        "Missed",
        "Then scalar",
        "Via runtime to native",
    ]
    lines = [
        "# Why, by source line",
        "",
        (
            "BMSX locates the issued/replayed operation; LuaJIT locates the snapshot's resume bytecode or the recorder PC for a fold. "
            "Hoisted guards can protect other source lines. A blank side means no matching evidence, not proof that the operation was free. "
            "Compiler rows count decisions at compile time, never hypothetical runtime hits."
        ),
    ]
    for path, line in sorted(keys, key=lambda k: -sum(summaries[k][e, "missed"] for e in sides)):
        lines += table(
            f"{path}:{line}", cols, sorted(grouped[path, line], key=lambda r: (r[0], -r[6], -r[5], r[2], r[3]))
        )
    (directory / "source-comparison.md").write_text("\n".join(lines) + "\n")
