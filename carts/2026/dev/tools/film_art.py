"""2738c..2741e: compile the nine confetti tile scrolls, not nine pictures.

Each horizontal 32-pixel column can use the same material for all 224 scanlines.
Share columns across the PF wrap and both halves of the tilemap. This retains
the sine rowscroll but draws ten GP0 rectangles, not 224 separately warped rows.
"""
import struct
from f3_palette import packed_color
from playfield_tiles import flipped_tile, tile_rectangle


def pack_confetti(rom, regions, out):
    w,h,codes=tile_rectangle(rom,0x379b2)
    assert (w,h)==(18,2)
    tiles=[flipped_tile(regions,code,0xc430) for code in codes]
    waves=struct.unpack_from('>256H',rom,0x206a)
    phase=struct.unpack_from('>18h',rom,0x27368)
    runs={}
    maps=bytearray()
    for tick in range(27):
        # The Y latch reaches display RAM one tick before X. Offsets are
        # whole F3 pixels. The two repeated 18x2 writes overlap at col 14.
        origin=192-phase[2*(tick//3)]
        seam=288 if phase[2*(((tick+1)%27)//3)+1] else 224
        for x in range(0,320,32):
            data=bytearray()
            for y in range(224):
                s=waves[(((223-y)*0x276>>8)+192)&255]*0x700>>16
                u=origin+(s>>6)-bool(s&63)+x
                line=[]
                for j in range(32):
                    col=(u+j)&511
                    if col>=seam:col-=224
                    line.append(tiles[(y>>4&1)*18+(col>>4)][(y&15)*16+(col&15)])
                data.extend(a|(b<<4) for a,b in zip(line[::2],line[1::2]))
            maps.append(runs.setdefault(bytes(data),len(runs)))
    assert len(runs)==11
    levels=rom[0x336e:0x338e]
    pal=[0]+[packed_color(rom,0x33356+2*(0x300+i),levels) for i in range(1,16)]
    (out/'ic_confetti.bin').write_bytes(b''.join(runs)+struct.pack('<16H',*pal)+maps)
