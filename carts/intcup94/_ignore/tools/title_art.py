"""World title (39e42) and the separate credited start screen (1b4a2)."""
import struct
from powergoal.assets import decode_tile
from field_hud import char_panel

from f3_palette import packed_color
from playfield_tiles import tile_words


def title_pens(rom,logo):
    w,h,tex,_=logo  # 3a67a makes PIC pen 1 transparent before enabling the pivot.
    yield 0x1a44,0x148,w,h,bytes(0 if p==1 else p for p in reversed(tex))
    def string(p): return rom[p:rom.index(0,p)]
    for i,p in enumerate((0x3a648,0x3a665)):
        yield 0x1a45+i,0x10b,*char_panel(rom,[string(p)],0x8200)
    # 1da00: D6 supplies the leading player number; the rest is ROM text.
    for i in range(2):
        yield 0x1a47+i,0x140+i*9,*char_panel(rom,[bytes([0x31+i])+string(0x1d96f)],0xb800)
    # 1d874: one World credit meter. Digit and label have the same FIX colour.
    yield 0x1a49,0x14a,*char_panel(rom,[string(0x1d88a)],0x8000)
    for i in range(10):
        yield 0x1a4a+i,0x14a,*char_panel(rom,[[0x30+i]],0x8000)


def pack_start(rom,regions,out):
    # 1d0de selects the World two-row strip. Two adjacent 256x32 pages;
    # every line samples these same ROM pens with its own zoom and shade.
    p=0x3786e; assert struct.unpack_from('>2H',rom,p)==(31,1)
    strip=bytearray(16384)
    for i,t in enumerate(tile_words(rom,p+4,64)):
        x=(i&15)*16; y=(i>>5)*16+(i&16)*2
        pens=decode_tile(regions['tilemap'][128*t:128*t+128],regions['tilemap_hi'][64*t:64*t+64],'tilemap')
        for row in range(16):
            addr=(y+row)*256+x;strip[addr:addr+16]=bytes(p & 15 for p in pens[16*row:16*row+16])
    for y in range(224):
        zoom=((2*(111-min(y,223-y)))**2)>>8
        level=struct.unpack_from('>H',rom,0x1cf02+2*(zoom>>2))[0]>>12
        # 1cf94 sets row scroll about the centre. F3 samples ten pixels
        # early (screen_update -> scanline_draw), cancelling 10*zoom.
        strip+=struct.pack('<HHH',256-zoom,174*zoom,0x150+min(8,15-level))
    (out/'ic_start.bin').write_bytes(strip)


def title_cluts(rom,logo):
    yield 0x148,logo[3]
    levels=rom[0x336e:0x338e]
    for bank,p in ((0x149,0x336f6),(0x14a,0x33356)):
        yield bank,[0]+[packed_color(rom,p+2*i,levels) for i in range(1,16)]
    for weight in range(2,9):
        # Alpha is applied to eight-bit DAC channels before BMSX BGR555.
        dac=bytes(v*weight//8 for v in levels)
        yield 0x150+weight,[0]+[packed_color(rom,0x333d6+2*i,dac) for i in range(1,16)]
