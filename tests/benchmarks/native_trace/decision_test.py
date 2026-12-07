import io
import json
import struct
import tempfile
import unittest
from pathlib import Path
from typing import ClassVar

from decision_path import MeasuredPath
from decision_sites import Site
from decisions import explain
from native_calls import CallLedger
from opcodes import GROUPS, charge, opcode_names

from output import save_table


class Timing(unittest.TestCase):
    def test_inclusive_intervals_and_boundary_work(self):
        def read(tick, addr):
            return f"{tick}: system.cpu: 0x888 :   ldr   pc, [r3, r4 LSL #2] : MemRead :  A={addr:#x}\n"

        data = (
            read(120, 16) + read(120, 20) + read(170, 16) + "200: system.cpu: 0x994 :   gem5op   : IntAlu :\n"
        ).encode()
        w = {"begin": 100, "end": 200, "period": 10}
        n, c = charge(io.BytesIO(data), w, 16, ["a", "b"], 0x994)
        self.assertEqual((n, c), ({"a": 1, "b": 1}, {"@entry": 2, "a": 0, "b": 5, "@last:a": 3}))
        with self.assertRaisesRegex(ValueError, "workend"):
            charge(io.BytesIO(data), w, 16, ["a", "b"], 0x998)

    def test_crosswalk_does_not_invent_bytecodes(self):
        guest, _, bc = opcode_names()
        self.assertTrue(set(GROUPS) <= set(guest))
        self.assertTrue(set(" ".join(GROUPS.values()).split()) <= set(bc))
        self.assertEqual([GROUPS[op] for op in ("ADDVK", "ADDKV", "ADDVV")], ["ADDVN", "ADDNV", "ADDVV"])
        self.assertNotIn("SELF", GROUPS)
        self.assertNotIn("RFE", GROUPS)


class Decisions(unittest.TestCase):
    def test_return_to_scalar_needs_a_decision(self):
        class Measured:
            insn: ClassVar = {8: (bytes(4), "bx r1", 1), 40: (bytes(4), "ldr r0, [r2]", 1)}

            def walk(self):
                return iter([(8, 40), (40, 44)])

            def assign(self, _):
                return {8: "region-1"}

        with self.assertRaisesRegex(ValueError, "scalar handler .* without a native decision"):
            explain("BMSX", Measured(), [(8, None, "region-1")], [], {8}, {40: ["MOV"]}, {}, {}, {})

    def test_runtime_work_includes_nested_calls_until_native_reentry(self):
        ledger = CallLedger()
        owners = {8: "gate", 12: "region"}
        source = ("source.lua", 1, "SETT")
        for pc, dst, op in [
            (8, 40, "blx r2"),
            (40, 60, "bl #60"),
            (60, 44, "bx lr"),
            (44, 12, "bx lr"),
            (12, 16, "add"),
        ]:
            ledger.step(pc, dst, owners, op, source)
        key = ("gate", 8, 40, *source)
        self.assertEqual((ledger.calls[key], ledger.work[key]), (1, 3))

    def test_compressed_edges_preserve_loop_and_final_syscall(self):
        with tempfile.TemporaryDirectory() as d:
            base = Path(d) / "counts"
            edges = Path(d) / "edges"
            save_table(
                base,
                ["address", "bytes", "disassembly", "executions"],
                [("0x10", "0000", "cmp", 2), ("0x12", "0000", "bne", 2), ("0x14", "0000", "svc", 1)],
            )
            Path(str(base) + ".summary.json").write_text(
                json.dumps(
                    {
                        "valid_single_envelope": True,
                        "marker_memory_read_failures": 0,
                        "first_pc": 16,
                        "last_pc": 20,
                        "nonsequential_successors": 1,
                        "instruction_executions": 5,
                    }
                )
            )
            edges.write_bytes(struct.pack("<II", 18, 16))
            self.assertEqual(list(MeasuredPath(base, edges).walk()), [(16, 18), (18, 16), (16, 18), (18, 20)])
            edges.write_bytes(b"")
            with self.assertRaisesRegex(ValueError, "branch stream"):
                MeasuredPath(base, edges)

    def test_inverted_loop_guard_falls_through_to_snapshot(self):
        # Actual branch points to hot loop. The *sequential* arm goes through
        # the stub to VM. The earlier guard hit must not be called an exit.
        g = Site("trace-1", 12, "guard", inverse=True)

        class Measured:
            insn: ClassVar = {
                8: (bytes(4), "cmp", 2),
                12: (bytes(4), "ble #8", 2),
                16: (bytes(4), "bl #40", 1),
                40: (bytes(4), "b #44", 1),
                44: (bytes(4), "bx lr", 1),
            }

            def walk(self):
                return iter([(8, 12), (12, 8), (8, 12), (12, 16), (16, 40), (40, 44), (44, 48)])

            def assign(self, _):
                return dict.fromkeys((8, 12, 16), "trace-1")

        _, _, chains, _ = explain(
            "LuaJIT",
            Measured(),
            [(8, None, "trace-1")],
            [g],
            {8},
            {44: ["RET"]},
            {},
            {40: "exit handler"},
            {"trace-1": "loop"},
        )
        self.assertEqual((g.outcomes["hold"], g.outcomes["miss"], g.outcomes["scalar dispatch"]), (1, 1, 1))
        self.assertEqual(sum(chains.values()), 1)

    def test_side_link_is_not_an_interpreter_exit(self):
        g = Site("trace-1", 12, "guard")

        class Measured:
            insn: ClassVar = {12: (bytes(4), "bne #20", 1), 20: (bytes(4), "add", 1)}

            def walk(self):
                return iter([(12, 20), (20, 24)])

            def assign(self, _):
                return {12: "trace-1", 20: "trace-2", 24: "trace-2"}

        explain(
            "LuaJIT",
            Measured(),
            [(12, None, "trace-1"), (20, None, "trace-2")],
            [g],
            {20},
            {},
            {},
            {},
            {"trace-1": "loop", "trace-2": "root"},
        )
        self.assertEqual((g.outcomes["miss"], g.outcomes["native link"], g.outcomes["scalar dispatch"]), (1, 1, 0))


if __name__ == "__main__":
    unittest.main()
