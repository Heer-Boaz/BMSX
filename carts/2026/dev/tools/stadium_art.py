"""World 2.2O PF2 spectators (72be/2c640) and PF3 goal (e3ac); no screenshots."""
import struct

from f3_palette import packed_color
from playfield_tiles import flipped_tile, tile_words


def pack_stadium(rom, regions, out):
    # All rows share one CLUT. Preserve F3 pen-zero transparency, including
    # a non-zero opaque black pen if the original palette contains one.
    slots = (0x28, 0x4e, 0x26, 0x134)
    levels = rom[0x336e:0x338e]
    palette = bytearray()
    for slot in slots:
        addr = 0x33356 + 32*slot if slot < 0x100 else 0x341d6 + 32*(slot & 255)
        palette += struct.pack('<32H', 0, *(packed_color(rom, addr+2*p, levels) for p in range(1,32)))

    tiles = {}
    def tile(attr, code):
        key = (attr, code)
        if key not in tiles:
            offset = 32 * slots.index(attr & 511)
            tiles[key] = bytes(p+offset if p else 0 for p in flipped_tile(regions, code, attr))
        return tiles[key]

    def rows(strips, height):
        for j in range(height):
            cells = [tile(attr, t) for attr, codes in strips for t in codes[4*j:4*j+4]]
            yield b''.join(c[16*y:16*y+16] for y in range(16) for c in cells)

    def column(table, n, height, attr=None):
        p, = struct.unpack_from('>I', rom, table+4*n)
        if attr is None:
            attr, = struct.unpack_from('>H', rom, p)
            p += 2
        else:
            assert struct.unpack_from('>HH', rom, p) == (3, height-1)
            p += 4
        return attr, tile_words(rom, p, 4*height)

    indices = bytearray()
    def cycle(cheer):
        height, frames = (9,8) if cheer else (6,4)
        unique = {}
        for f in range(frames):
            strips = [column(0x2c672,4*f+i,9,0xc44e) if cheer else column(0x727e,4*i+f,6)
                      for i in range(4)]
            for row in rows(strips, height):
                indices.append(unique.setdefault(row, len(unique)))
        return b''.join(unique)
    ordinary = cycle(False)
    cheering = cycle(True)
    # 71fc loads physical columns right-to-left. In screen order the
    # first four cells of the ring correspond to descriptor index one.
    ad_table, = struct.unpack_from('>I', rom, 0x3112c+34+20)
    ads = b''.join(next(rows([column(ad_table,(1+4*k+i)%8,1) for i in range(4)],1)) for k in range(2))
    pk_table, = struct.unpack_from('>I', rom, 0x3112c+8*34+20)
    assert all(column(pk_table,k,1)==column(ad_table,(k-3)%8,1) for k in range(-8,4))
    assert struct.unpack_from('>HH',rom,0x379a2) == (0,5)
    net = tile_words(rom,0x379a6,6)
    assert net == [net[0]]*6
    assert (len(indices),len(ordinary),len(cheering)) == (96,15*4096,40*4096)
    # Give the 8-bit GP0 U coordinate three fractional F3 bits. Eight
    # identical samples per pen. The exclusive right vertex can reach
    # seven samples beyond the mesh (step <= 256, U = step >> 5).
    # Reserve one transparent pen on each side for both orientations.
    pens = tile(0xc534, net[0])
    mesh = b''.join(bytes(8) + b''.join(bytes([p])*8 for p in pens[y:y+16]) + bytes(8)
                    for y in range(0,256,16))
    (out/'ic_stadium.bin').write_bytes(indices + palette + ordinary + ads + mesh + cheering)
