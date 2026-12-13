"""Small physical inputs, independent of commercial ROMs or any game engine."""

import hashlib
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from zipfile import ZipFile

from arcade_hw.es5505 import (
    BANK_WORDS,
    BLE,
    DIR,
    LPE,
    render_voice,
    source_pcm,
    source_window,
)
from arcade_hw.mame import parse_driver
from arcade_hw.roms import audit_roms, reconstruct
from arcade_hw.taito_f3 import decode_palette, decode_tile


class RomTests(unittest.TestCase):
    def test_split_set_reassembles_words_with_holes(self):
        image = bytes(range(32))
        words = [image[i : i + 2] for i in range(0, len(image), 2)]
        chips = [b"".join(words[lane::2]) for lane in range(2)]
        lines = ["ROM_START( sample )", 'ROM_REGION( 0x28, "gfx", 0 )']
        for lane, chip in enumerate(chips):
            lines.append(
                f'ROM_LOAD32_WORD("lane{lane}", {4 + 2 * lane:#x}, {len(chip):#x}, '
                f"CRC({zlib.crc32(chip):08x}) SHA1({hashlib.sha1(chip).hexdigest()}) )"
            )
        lines.extend(["ROM_END", 'GAME( 1994, sample, 0, board, input, state, init, 0, "Lab", "Sample", 0 )'])
        spec = parse_driver("\n".join(lines), ["sample"])["sample"]
        with tempfile.TemporaryDirectory() as root:
            parent = Path(root) / "parent.zip"
            child = Path(root) / "child.zip"
            with ZipFile(child, "w") as archive:
                archive.writestr("lane0", chips[0])
                archive.writestr("lane1", bytes(len(chips[1])))
            with ZipFile(parent, "w") as archive:
                archive.writestr("shared/odd", chips[1])
            _, incomplete = audit_roms([child], spec)
            self.assertFalse(incomplete["valid"])
            verified, report = audit_roms([child, parent], spec)
        self.assertTrue(report["valid"])
        regions, extents = reconstruct(verified, spec)
        self.assertEqual(regions["gfx"], bytes(4) + image + bytes(4))
        self.assertEqual(extents["gfx"], 4 + len(image))


class GraphicsTests(unittest.TestCase):
    def test_sprite_and_playfield_planes_recover_the_same_pens(self):
        # Encode an identical sequence of six-bit indices in both board layouts.
        # Tile zero is blank: both plane offsets must address the second tile.
        pens = bytes(range(64)) * 4
        low = bytes(128) + bytes(
            a | (b << 4) for a, b in zip((v & 15 for v in pens[::2]), (v & 15 for v in pens[1::2]))
        )
        sprites = bytearray(64)
        field = bytearray(64)
        for i, pen in enumerate(pens):
            sprites[i // 4] |= (pen >> 4) << (2 * (i % 4))
            for plane in range(2):
                field[2 * (i // 8) + plane] |= ((pen >> (4 + plane)) & 1) << (i % 8)
        regions = {
            "sprites": low,
            "sprites_hi": bytes(64) + sprites,
            "tilemap": low,
            "tilemap_hi": bytes(64) + field,
        }
        for kind in ("sprites", "tilemap"):
            self.assertEqual(decode_tile(regions, kind, 1), pens)

    def test_palette_preserves_indices_with_identical_colours(self):
        palette = decode_palette(bytes.fromhex("ff123456 00123456") + bytes(32768 - 8))
        self.assertEqual(palette[:2], [(18, 52, 86)] * 2)


class AudioTests(unittest.TestCase):
    def test_loop_crossing_retains_fractional_phase_and_bank(self):
        bank = bytearray(2 * BANK_WORDS)
        region = bank + struct.pack(">4h", -100, 0, 100, 200) + bank[8:]
        start, end = source_window(LPE, 0, 512, 3 * 512)
        self.assertEqual(source_pcm(region, 3, start, end), struct.pack("<4h", -100, 0, 100, 200))
        pcm, playing = render_voice(
            region, 5, bank=3, frequency=1536, control=LPE, accumulator=0, start=512, end=3 * 512
        )
        self.assertTrue(playing)
        # 0, 1.5, 3, 4.5 -> 2.5, 4 -> 2
        self.assertEqual(struct.unpack("<5h", pcm), (-100, 50, 200, 150, 100))

    def test_reverse_voice_without_loop_enable_stops_after_start_word(self):
        region = struct.pack(">4h", 1, 2, 3, 4) + bytes(2 * BANK_WORDS - 8)
        control = DIR | BLE
        self.assertEqual(source_window(control, 3 * 512, 512, 5 * 512), (1, 3))
        pcm, playing = render_voice(
            region, 8, bank=0, frequency=1024, control=control, accumulator=3 * 512, start=512, end=5 * 512
        )
        self.assertFalse(playing)
        self.assertEqual(pcm, struct.pack("<3h", 4, 3, 2))
