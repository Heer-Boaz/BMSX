"""Count ARM work in a direct runtime call, including callees, until generated code resumes."""

import json
import re
import subprocess
from collections import Counter
from pathlib import Path


class CallLedger:
    def __init__(self):
        self.open = None
        self.work = Counter()
        self.calls = Counter()

    def step(self, pc, dest, owners, asm, source):
        if self.open is not None:
            if pc not in owners:
                self.work[self.open] += 1
                return
            self.open = None
        if pc in owners and dest not in owners and re.match(r"^blx?(?:\.w)? ", asm):
            self.open = (owners[pc], pc, dest, *source)
            self.calls[self.open] += 1

    def rows(self, engine, directory, prefix, binutils):
        targets = {key[2] for key in self.calls}
        names = {}
        if engine == "LuaJIT":
            for dest, name in re.findall(r"\b0x([0-9a-f]+)\s+->(lj_\w+)", Path(str(prefix) + ".final.asm").read_text()):
                names[int(dest, 16)] = name
        elif targets:
            # QEMU records the guest loader's shared-object paths; a host file
            # at that path is not necessarily the ARM ELF. Resolve the measured
            # runner itself; other modules keep their identity and ELF offset.
            main, *shared = json.loads((directory / "elf-modules.json").read_text())["modules"]
            for mod in (main, *shared):
                pcs = [
                    pc
                    for pc in sorted(targets)
                    if any(s["flags"] & 1 and s["start"] <= pc < s["start"] + s["bytes"] for s in mod["segments"])
                ]
                if not pcs:
                    continue
                if mod is main:
                    result = subprocess.run(
                        [binutils + "addr2line", "-f", "-C", "-e", mod["path"]],
                        input="".join(f"{p - mod['loadBias']:x}\n" for p in pcs),
                        text=True,
                        check=True,
                        stdout=subprocess.PIPE,
                    )
                    names.update(zip(pcs, result.stdout.splitlines()[::2], strict=True))
                else:
                    names.update((p, f"{mod['path']}+{p - mod['loadBias']:#x}") for p in pcs)
        for key, count in self.calls.items():
            owner, pc, dest, *source = key
            # A LuaJIT BL to an exit stub publishes a snapshot, not an ordinary
            # C helper. Keep unresolved targets in branches.tsv only.
            if dest not in names or names[dest] == "??":
                continue
            yield [engine, owner, hex(pc), names[dest], hex(dest), *source, count, self.work[key]]
