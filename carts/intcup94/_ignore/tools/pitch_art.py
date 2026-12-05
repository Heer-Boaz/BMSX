"""2.2O pitch strips (6c12/723a/38dc), compiled to page-local indexed GP0 textures."""

import struct

from powergoal.assets import decode_tile
from f3_palette import packed_color


def strip(rom, address, count):
    # 38dc..397a: descriptor colour, literal, repeated or ascending tile IDs.
    palette = struct.unpack_from('>H', rom, address)[0]
    p = address + 2
    tiles = []
    while len(tiles) < count:
        token = struct.unpack_from('>H', rom, p)[0]
        p += 2
        if token & 0x8000:
            length = (token & 0xFFF) + 1
            base = struct.unpack_from('>H', rom, p)[0]
            p += 2
            tiles.extend(range(base, base + length) if (token + 1) & 0x1000 else [base] * length)
        else:
            tiles.append(token)
    return palette, tiles[:count]


def pack_pitch(rom, regions, out):
    # 6c12 descriptor 1 (US–France opening); orientation follows the F3 flip.
    desc = 0x3112C + 0x22
    table = int.from_bytes(rom[desc + 16 : desc + 20], 'big')
    rows = struct.unpack_from('>H', rom, desc + 6)[0] + 1
    assert (table, rows) == (0x3128A, 26)
    levels = rom[0x336E:0x338E]
    palette = {}
    pages = [bytearray(65536) for _ in range(10)]
    tile_cache = {}
    for col in range(18):
        ptr = struct.unpack_from('>I', rom, table + 4 * (col - 10))[0]
        attr, tiles = strip(rom, ptr, rows * 4)
        bank = attr & 511
        for index, tile in enumerate(tiles):
            key = (attr, tile)
            if key not in tile_cache:
                pens = decode_tile(
                    regions['tilemap'][128 * tile : 128 * tile + 128],
                    regions['tilemap_hi'][64 * tile : 64 * tile + 64],
                    'tilemap',
                )
                pixels = bytearray(256)
                for y in range(16):
                    for x in range(16):
                        pen = pens[(y if attr & 0x8000 else 15 - y) * 16 + (x if attr & 0x4000 else 15 - x)]
                        slot = (bank << 4) | (pen & ((((attr >> 10) & 3) << 4) | 15))
                        # The opening stage palette upload starts at 33356; its
                        # two kit-overwritten slots are outside the field's used pens.
                        color = packed_color(rom, 0x33356 + 2 * slot, levels)
                        pixels[y * 16 + x] = palette.setdefault(color, len(palette) + 1)
                tile_cache[key] = pixels
            x = col * 64 + (index % 4) * 16
            y = (index // 4) * 16
            page = pages[(y // 256) * 5 + x // 256]
            src = tile_cache[key]
            for j in range(16):
                dest = ((y % 256) + j) * 256 + x % 256
                page[dest : dest + 16] = src[j * 16 : j * 16 + 16]
    colors = [0, *palette]
    colors += [0] * (256 - len(colors))
    (out / 'ic_pitch.bin').write_bytes(struct.pack('<256H', *colors) + b''.join(pages))
    return len(pages), len(palette)
