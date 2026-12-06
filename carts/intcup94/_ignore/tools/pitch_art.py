"""2.2O pitch strips (6c12/723a/38dc), compiled to page-local indexed GP0 textures."""

import struct

from powergoal.assets import decode_tile
from f3_palette import packed_color
from playfield_tiles import tile_words


def pack_pitch(rom, regions, out, stage):
    # 6c12 descriptor 1 (US–France opening); orientation follows the F3 flip.
    desc = 0x3112C + stage*0x22
    table = int.from_bytes(rom[desc + 16 : desc + 20], 'big')
    rows = struct.unpack_from('>H', rom, desc + 6)[0] + 1
    first,columns=(10,18) if stage==1 else (8,12)
    stride=(columns+3)//4
    assert (table,rows)==((0x3128a,26) if stage==1 else (0x31316,32))
    levels = rom[0x336E:0x338E]
    palette = {}
    pages = [bytearray(65536) for _ in range(2*stride)]
    tile_cache = {}
    for col in range(columns):
        ptr = struct.unpack_from('>I', rom, table + 4 * (col-first))[0]
        attr = struct.unpack_from('>H', rom, ptr)[0]
        tiles = tile_words(rom, ptr+2, rows*4)
        bank = attr & 511
        # D78 has 8192 physical PF tiles. The outer strips of descriptor
        # 8 read beyond their repeating stand art; F3 wraps the tile address.
        for index, code in enumerate(tiles):
            tile=code & 0x1fff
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
            page = pages[(y // 256) * stride + x // 256]
            src = tile_cache[key]
            for j in range(16):
                dest = ((y % 256) + j) * 256 + x % 256
                page[dest : dest + 16] = src[j * 16 : j * 16 + 16]
    colors = [0, *palette]
    colors += [0] * (256 - len(colors))
    (out / ('ic_pitch.bin' if stage==1 else 'ic_pk_pitch.bin')).write_bytes(struct.pack('<256H', *colors) + b''.join(pages))
    return len(pages), len(palette)
