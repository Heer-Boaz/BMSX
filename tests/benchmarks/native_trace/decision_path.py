"""Reconstruct the one-thread QEMU instruction stream from observed discontinuities."""

import csv
import json
import struct
from collections import Counter
from pathlib import Path


def tsv(path):
    with path.open() as f:
        yield from csv.DictReader(f, delimiter="\t")


class MeasuredPath:
    def __init__(self, counts, edges):
        self.insn = {}
        for row in tsv(counts):
            pc = int(row["address"], 16)
            if pc in self.insn:
                raise ValueError(f"{pc:#x}: multiple instruction versions in warm interval")
            self.insn[pc] = (bytes.fromhex(row["bytes"]), row["disassembly"], int(row["executions"]))
        self.summary = json.loads(Path(str(counts) + ".summary.json").read_text())
        self.edges = edges
        if not self.summary["valid_single_envelope"] or self.summary["marker_memory_read_failures"]:
            raise ValueError("incomplete QEMU marker envelope")
        if edges.stat().st_size != self.summary["nonsequential_successors"] * 8:
            raise ValueError("incomplete branch stream")

    def walk(self):
        pc = self.summary["first_pc"]
        executed = Counter()
        with self.edges.open("rb") as f:
            while chunk := f.read(65536):
                for branch, destination in struct.iter_unpack("<II", chunk):
                    while pc != branch:
                        if pc > branch:
                            raise ValueError(f"unreachable sequential branch {pc:#x} -> {branch:#x}")
                        end = pc + len(self.insn[pc][0])
                        executed[pc] += 1
                        yield pc, end
                        pc = end
                    executed[pc] += 1
                    yield pc, destination
                    pc = destination
        while pc != self.summary["last_pc"]:
            end = pc + len(self.insn[pc][0])
            executed[pc] += 1
            yield pc, end
            pc = end
        executed[pc] += 1
        if (
            executed != {pc: n for pc, (_, _, n) in self.insn.items()}
            or executed.total() != self.summary["instruction_executions"]
        ):
            raise ValueError("control-flow reconstruction disagrees with independent per-instruction execution counts")

    def assign(self, allocations):
        """Check each actually executed machine instruction against its live owner."""
        from bisect import bisect_right

        spans = sorted((start, binary.read_bytes(), name) for start, binary, name in allocations)
        starts = [s for s, _, _ in spans]
        owners = {}
        for pc, (word, _, _) in self.insn.items():
            i = bisect_right(starts, pc) - 1
            if i < 0:
                continue
            start, code, name = spans[i]
            offset = pc - start
            if offset < len(code):
                if code[offset : offset + len(word)] != word:
                    raise ValueError(f"{pc:#x}: visited instruction differs from final {name}")
                owners[pc] = name
        return owners
