import hashlib
import tempfile
from pathlib import Path
import unittest
import zipfile
import zlib

from powergoal.roms import audit_roms, place_load, reconstruct, RomError


def load(name, data, offset=0, group=1, stride=1):
    return dict(name=name, offset=offset, size=len(data), group=group, stride=stride, crc32=f"{zlib.crc32(data) & 0xffffffff:08x}", sha1=hashlib.sha1(data).hexdigest())


class ReconstructionTests(unittest.TestCase):
    def test_four_byte_lanes(self):
        expected = bytes(range(32))
        target = bytearray(32)
        for lane in range(4):
            data = expected[lane::4]
            place_load(target, data, load(str(lane), data, lane, 1, 4))
        self.assertEqual(bytes(target), expected)

    def test_two_word_lanes_without_word_swap(self):
        target = bytearray(16)
        place_load(target, bytes.fromhex("001144558899ccdd"), load("low", b"x" * 8, 0, 2, 4))
        place_load(target, bytes.fromhex("22336677aabbeeff"), load("high", b"x" * 8, 2, 2, 4))
        self.assertEqual(target.hex(), "00112233445566778899aabbccddeeff")

    def test_bounds_and_holes(self):
        data = b"AB"
        spec = {"regions": [{"name": "sample", "size": 8, "fill": 0, "loads": [load("chip", data, 4, 1, 2)]}]}
        regions, extents = reconstruct({"chip": data}, spec)
        self.assertEqual(regions["sample"], b"\x00\x00\x00\x00A\x00B\x00")
        self.assertEqual(extents["sample"], 7)
        with self.assertRaises(RomError):
            place_load(bytearray(3), data, load("chip", data, 2, 1, 2))

    def test_hash_matching_handles_merged_subdirs_and_renames(self):
        data = b"test-ROM"
        spec = {"regions": [{"name": "maincpu", "size": 8, "fill": 0, "loads": [load("chip.bin", data)]}]}
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / "test.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr("wrong/chip.bin", b"bad-ROM!")
                z.writestr("clone/renamed.bin", data)
                z.writestr("../../never-written", b"ignored")
            chips, report = audit_roms([archive], specification=spec)
            self.assertTrue(report["valid"])
            self.assertEqual(chips["chip.bin"], data)
            self.assertIn("clone/renamed.bin", report["files"][0]["origin"])

    def test_corruption_rejected(self):
        data = b"good"
        spec = {"regions": [{"name": "maincpu", "size": 4, "fill": 0, "loads": [load("chip.bin", data)]}]}
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "chip.bin").write_bytes(b"oops")
            chips, report = audit_roms([tmp], specification=spec)
            self.assertFalse(report["valid"])
            self.assertEqual(report["files"][0]["status"], "mismatch")
            self.assertFalse(chips)


if __name__ == "__main__":
    unittest.main()
