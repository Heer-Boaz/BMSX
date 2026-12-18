"""Bit-order checks independent of the optimized extraction loops."""

import json
from pathlib import Path
import random
import struct
import tempfile
import unittest
import zlib

from powergoal.assets import (decode_palette, decode_tile, export_assets,
                             preview_palette, write_indexed_png)


def reference_tile(low, high, kind):
    # MAME's gfx_layout declarations + drawgfx.cpp's generic MSB-first readbit.
    # This deliberately uses offsets/planes instead of the optimized decoder.
    lx = [4, 0, 12, 8, 20, 16, 28, 24, 36, 32, 44, 40, 52, 48, 60, 56]
    if kind == "sprites":
        hx = [6, 4, 2, 0, 14, 12, 10, 8, 22, 20, 18, 16, 30, 28, 26, 24]
        hp = [0, 1]
    else:
        hx = [7, 6, 5, 4, 3, 2, 1, 0, 23, 22, 21, 20, 19, 18, 17, 16]
        hp = [8, 0]
    result = bytearray(256)
    for y in range(16):
        for x in range(16):
            for plane in range(4):
                bit = y * 64 + lx[x] + plane
                if low[bit // 8] & (0x80 >> (bit % 8)):
                    result[y * 16 + x] |= 8 >> plane
            for plane in range(2):
                bit = y * 32 + hx[x] + hp[plane]
                if high[bit // 8] & (0x80 >> (bit % 8)):
                    result[y * 16 + x] |= 32 >> plane
    return bytes(result)


def read_png(path):
    data = path.read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    p = 8
    result, compressed = {}, b""
    while p < len(data):
        size = struct.unpack_from(">I", data, p)[0]
        tag = data[p + 4:p + 8]
        payload = data[p + 8:p + 8 + size]
        crc = struct.unpack_from(">I", data, p + 8 + size)[0]
        assert crc == zlib.crc32(tag + payload)
        if tag == b"IHDR":
            result["header"] = struct.unpack(">IIBBBBB", payload)
        elif tag == b"PLTE":
            result["palette"] = payload
        elif tag == b"IDAT":
            compressed += payload
        p += size + 12
    result["scanlines"] = zlib.decompress(compressed)
    return result


class AssetTests(unittest.TestCase):
    def test_packed_nibbles_low_first(self):
        low = bytes([0xA5, 0xC3]) + bytes(126)
        for kind in ("sprites", "tilemap"):
            self.assertEqual(decode_tile(low, bytes(64), kind)[:4], bytes([5, 10, 3, 12]))

    def test_high_planes_sprite_order(self):
        high = bytes([0b11100100]) + bytes(63)
        tile = decode_tile(bytes(128), high, "sprites")
        self.assertEqual(tile[:4], bytes([0, 16, 32, 48]))
        self.assertFalse(any(tile[4:]))

    def test_high_planes_playfield_order(self):
        high = bytes([0x81, 0x42, 0x01, 0x80]) + bytes(60)
        tile = decode_tile(bytes(128), high, "tilemap")
        self.assertEqual(list(tile[:16]), [16, 32, 0, 0, 0, 0, 32, 16,
                                         16, 0, 0, 0, 0, 0, 0, 32])
        self.assertFalse(any(tile[16:]))

    def test_every_single_bit_maps_to_exactly_one_expected_pixel(self):
        for kind in ("sprites", "tilemap"):
            for source, length in (("low", 128), ("high", 64)):
                for bit in range(length * 8):
                    data = bytearray(length)
                    data[bit // 8] = 0x80 >> (bit % 8)
                    low = data if source == "low" else bytes(128)
                    high = data if source == "high" else bytes(64)
                    actual = decode_tile(low, high, kind)
                    self.assertEqual(actual, reference_tile(low, high, kind),
                                     f"{kind} {source} bit {bit}")
                    self.assertEqual(sum(bool(x) for x in actual), 1)

    def test_random_bytes_match_generic_layout(self):
        rng = random.Random(19941103)
        for _ in range(16):
            low, high = rng.randbytes(128), rng.randbytes(64)
            for kind in ("sprites", "tilemap"):
                self.assertEqual(decode_tile(low, high, kind), reference_tile(low, high, kind))

    def test_palette_big_endian_and_hardware_or(self):
        dump = bytearray(32768)
        dump[4:8] = bytes([0xAA, 0x12, 0x34, 0x56])
        dump[0x1010 * 4:0x1010 * 4 + 4] = bytes([0, 23, 45, 67])
        colors = decode_palette(dump)
        self.assertEqual(colors[1], (0x12, 0x34, 0x56))
        # 16 | 16 = 16, not 32. Bank and extra bit overlap in F3 addressing.
        pal = preview_palette("sprites", 1, colors)
        self.assertEqual(pal[0], (23, 45, 67))
        self.assertEqual(pal[16], (23, 45, 67))

    def test_export_tile_order_page_boundary_and_png_indices(self):
        count = 1025
        low = b"".join(bytes([(i & 15) | (((i + 1) & 15) << 4)]) * 128
                       for i in range(count))
        regions = {"sprites": low, "sprites_hi": bytes(count * 64),
                   "tilemap": low[:256], "tilemap_hi": bytes(128)}
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp)
            report = export_assets(regions, target)
            sprites = report["families"][0]
            self.assertEqual(len(sprites["atlases"]), 2)
            self.assertEqual(sprites["atlases"][1]["first_tile"], 1024)
            raw = (target / sprites["raw_file"]).read_bytes()
            self.assertEqual(len(raw), 1025 * 256)
            self.assertEqual(raw[256:260], bytes([1, 2, 1, 2]))
            png = read_png(target / sprites["atlases"][0]["file"])
            self.assertEqual(png["header"], (512, 512, 8, 3, 0, 0, 0))
            self.assertEqual(png["scanlines"][17:21], bytes([1, 2, 1, 2]))
            self.assertEqual(json.loads((target / "assets.json").read_text()), report)
            self.assertTrue((target / "index.html").is_file())

    def test_caps_each_family_and_rejects_bad_inputs_before_output(self):
        regions = {"sprites": bytes(256), "sprites_hi": bytes(128),
                   "tilemap": bytes(256), "tilemap_hi": bytes(128)}
        with tempfile.TemporaryDirectory() as tmp:
            report = export_assets(regions, Path(tmp) / "good", max_tiles=1)
            self.assertTrue(all(f["truncated"] for f in report["families"]))
            self.assertEqual([f["exported_tile_count"] for f in report["families"]], [1, 1])
            for kwargs in ({"max_tiles": 0}, {"palette_bank": 256}, {"palette_dump": b"bad"}):
                with self.assertRaises(ValueError):
                    export_assets(regions, Path(tmp) / "bad", **kwargs)
                self.assertFalse((Path(tmp) / "bad").exists())
            regions["tilemap_hi"] = bytes(64)
            with self.assertRaises(ValueError):
                export_assets(regions, Path(tmp) / "bad")
            self.assertFalse((Path(tmp) / "bad").exists())

    def test_png_rejects_out_of_range_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                write_indexed_png(Path(tmp) / "bad.png", 1, 1, b"\x40", [(0, 0, 0)] * 64)


if __name__ == "__main__":
    unittest.main()
