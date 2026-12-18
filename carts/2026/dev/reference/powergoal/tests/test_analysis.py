import csv
import importlib.util
import json
from pathlib import Path
import struct
import tempfile
import unittest

from powergoal.analysis import analyze_program, inspect_vectors, valid_code_address


def image(code=b"\x4e\x75"):
    data = bytearray(0x100000)
    struct.pack_into(">II", data, 0, 0x417FFC, 0xC0)
    data[0xC0:0xC0 + len(code)] = code
    return data


class AnalysisTests(unittest.TestCase):
    def test_powergoal_vectors_stop_before_code(self):
        data = image()
        vectors = inspect_vectors(data)
        self.assertEqual(len(vectors), 48)
        self.assertTrue(vectors[1]["seed_recommended"])
        self.assertEqual(vectors[1]["value_int"], 0xC0)
        self.assertTrue(valid_code_address(0xC0))
        self.assertFalse(valid_code_address(0xBE))

    def test_invalid_vector_targets_not_seeded(self):
        data = image()
        for index, value in enumerate((0, 0xFFFFFFFF, 0xC1, 0x100000, 0x80), 2):
            struct.pack_into(">I", data, index * 4, value)
        self.assertFalse(any(row["seed_recommended"] for row in inspect_vectors(data)[2:7]))

    def test_reports_keep_upper_rom_window_separate(self):
        data = image()
        data[0x100:0x10A] = b"TEST TEXT\0"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            report = analyze_program(bytes(data) + bytes(0x100000), root)
            self.assertEqual(report["input_size"], 0x200000)
            self.assertEqual(report["populated_program_bytes"], 0x100000)
            self.assertEqual(report["warnings"], [])
            with (root / "strings.csv").open() as handle:
                strings = list(csv.DictReader(handle))
            self.assertIn("TEST TEXT", [row["text"] for row in strings])
            memory_map = json.loads((root / "memory-map.json").read_text())
            self.assertIn("work_ram_mirror", [row["name"] for row in memory_map])

    def test_wrong_input_length_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(ValueError):
                analyze_program(b"\0" * 1024, Path(temp))


@unittest.skipUnless(importlib.util.find_spec("capstone"), "Install capstone for decoder checks")
class DisassemblyTests(unittest.TestCase):
    def run_disasm(self, data, **kwargs):
        from powergoal.disasm import disassemble_program
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        summary = disassemble_program(bytes(data), root, **kwargs)
        with (root / "instructions.csv").open() as handle:
            instructions = {int(row["address"], 16): row for row in csv.DictReader(handle)}
        return root, summary, instructions

    def test_bsr_displacement_uses_pc_plus_two(self):
        # MOVEQ #1,D0; BSR.W $d0; RTS. Separate callee at $d0 is RTS.
        data = image(bytes.fromhex("70016100000c4e75"))
        data[0xD0:0xD2] = bytes.fromhex("4e75")
        _, summary, instructions = self.run_disasm(data)
        self.assertEqual(set(instructions), {0xC0, 0xC2, 0xC6, 0xD0})
        self.assertEqual(summary["function_entry_candidates"], 2)

    def test_dbra_backward_loop_and_fallthrough(self):
        # DBRA D0,$c0; RTS. A repeated target must terminate traversal.
        _, _, instructions = self.run_disasm(image(bytes.fromhex("51c8fffe4e75")))
        self.assertEqual(set(instructions), {0xC0, 0xC4})

    def test_pc_relative_call(self):
        data = image(bytes.fromhex("4eba000a4e75"))
        data[0xCC:0xCE] = bytes.fromhex("4e75")
        _, _, instructions = self.run_disasm(data)
        self.assertEqual(set(instructions), {0xC0, 0xC4, 0xCC})

    def test_absolute_short_jump_sign_extends(self):
        root, _, instructions = self.run_disasm(image(bytes.fromhex("4ef8fff0")))
        self.assertEqual(set(instructions), {0xC0})
        self.assertIn("0xfffffff0", (root / "control-flow.csv").read_text())

    def test_verified_inline_string_is_not_code(self):
        from powergoal.disasm import INLINE_TEXT_HELPER, INLINE_TEXT_SIGNATURE
        data = image(bytes.fromhex("4eb82684") + b"HELLO\0" + bytes.fromhex("4e75"))
        data[INLINE_TEXT_HELPER:INLINE_TEXT_HELPER + len(INLINE_TEXT_SIGNATURE)] = INLINE_TEXT_SIGNATURE
        _, summary, instructions = self.run_disasm(data)
        self.assertEqual(summary["inline_strings_skipped"], 1)
        self.assertIn(0xCA, instructions)
        self.assertFalse(any(0xC4 <= address < 0xCA for address in instructions))

    def test_observed_instruction_not_a_function_entry(self):
        data = image()
        data[0x200:0x204] = bytes.fromhex("70014e75")
        _, summary, instructions = self.run_disasm(data, observed_pcs={0x200, 0x202})
        self.assertEqual(summary["observed_pcs_decoded"], 2)
        self.assertEqual(summary["function_entry_candidates"], 1)
        self.assertEqual(instructions[0x200]["evidence"], "mame_observed_pc")


if __name__ == "__main__":
    unittest.main()
