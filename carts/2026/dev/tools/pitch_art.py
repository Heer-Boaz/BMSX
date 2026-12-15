"""2.2O pitch strips (6c12/723a/38dc), compiled to page-local indexed GP0 textures."""

import struct

from f3_palette import packed_color
from playfield_tiles import flipped_tile, tile_words


def pack_pitch(rom, regions, out, stage):
    # 6c12 descriptor 1 (US–France opening); orientation follows the F3 flip.
    desc = 0x3112C + stage*0x22
    table = int.from_bytes(rom[desc + 16 : desc + 20], 'big')
    rows = struct.unpack_from('>H', rom, desc + 6)[0] + 1
    first,columns=(10,16) if stage==1 else (8,12)
    stride=columns//4
    strips = struct.unpack_from(f'>{columns}I', rom, table - first*4)
    if stage == 1:
        # The right margin is two repeats of the same 64-pixel strip
        # as the left margin. The mesh addresses the first strip directly.
        assert struct.unpack_from('>2I', rom, table + (columns-first)*4) == (strips[0],)*2
    assert (table,rows)==((0x3128a,26) if stage==1 else (0x31316,32))
    levels = rom[0x336E:0x338E]
    palette = {}
    # Keep the transparent endpoint of the last affine band (v=448).
    heights = (256,193) if stage == 1 else (256,256)
    pages = [bytearray(256*h) for h in heights for _ in range(stride)]
    tile_cache = {}
    for col, ptr in enumerate(strips):
        attr = struct.unpack_from('>H', rom, ptr)[0]
        tiles = tile_words(rom, ptr+2, rows*4)
        # 6d1c fills two more physical rows immediately above the normal
        # 26-row descriptor: the running track between the boards and the stand.
        stream = [(attr, t) for t in tiles]
        if stage == 1:
            track = 0x3620e
            track_attr, = struct.unpack_from('>H', rom, track)
            stream[:0] = [(track_attr, t) for t in tile_words(rom, track+2, 8)]
        for index, (attr, code) in enumerate(stream):
            key = (attr, code & 0x1fff)
            if key not in tile_cache:
                pens = flipped_tile(regions, code, attr)
                tile_cache[key] = bytes(palette.setdefault(((attr & 511) << 4) | pen, len(palette)+1)
                                        for pen in pens)
            x = col * 64 + (index % 4) * 16
            y = (index // 4) * 16
            page = pages[(y // 256) * stride + x // 256]
            src = tile_cache[key]
            for j in range(16):
                dest = ((y % 256) + j) * 256 + x % 256
                page[dest : dest + 16] = src[j * 16 : j * 16 + 16]
    cluts=bytearray()
    for shade in (range(-1,3) if stage==1 else (-1,)):
        colors=[0]
        for slot in palette:
            addr=0x33356+slot*2
            if shade>=0:
                if 0x1a0<=slot<0x1c0: addr=0x6ea2+128*shade+2*(slot-0x1a0)
                elif 0x2a0<=slot<0x2c0: addr=0x6ee2+128*shade+2*(slot-0x2a0)
            colors.append(packed_color(rom,addr,levels))
        cluts+=struct.pack('<256H',*(colors+[0]*(256-len(colors))))
    (out / ('ic_pitch.bin' if stage==1 else 'ic_pk_pitch.bin')).write_bytes(cluts + b''.join(pages))
    return len(pages), len(palette)
