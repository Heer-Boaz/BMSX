"""World title (39e42) and the separate credited start screen (1b4a2)."""
import struct
from field_hud import char_panel

from f3_palette import packed_color


def title_pens(rom,logo):
    w,h,tex,_=logo  # 3a67a makes PIC pen 1 transparent before enabling the pivot.
    yield "title_publisher",0x148,w,h,bytes(0 if p==1 else p for p in reversed(tex))
    def string(p): return rom[p:rom.index(0,p)]
    for i,p in enumerate((0x3a648,0x3a665)):
        yield f"title_copyright_{i}",0x10b,*char_panel(rom,[string(p)],0x8200)
    # 1da00: D6 supplies the leading player number; the rest is ROM text.
    for i in range(2):
        yield f"menu_start_{i+1}",0x140+i*9,*char_panel(rom,[bytes([0x31+i])+string(0x1d96f)],0xb800)
    # 1d874: one World credit meter. Digit and label have the same FIX colour.
    yield "menu_credit",0x14a,*char_panel(rom,[string(0x1d88a)],0x8000)
    for i in range(10):
        yield f"menu_digit_{i}",0x14a,*char_panel(rom,[[0x30+i]],0x8000)


def pack_start(rom,out):
    lines=bytearray()
    for y in range(224):
        zoom=((2*(111-min(y,223-y)))**2)>>8
        level=struct.unpack_from('>H',rom,0x1cf02+2*(zoom>>2))[0]>>12
        # 1cf94 sets row scroll about the centre. F3 samples ten pixels
        # early (screen_update -> scanline_draw), cancelling 10*zoom.
        lines+=struct.pack('<HHH',256-zoom,174*zoom,0x150+min(8,15-level))
    (out/'ic_start.bin').write_bytes(lines)


def title_cluts(rom):
    levels=rom[0x336e:0x338e]
    # The player information font also uses this white ink at runtime.
    yield 0x14a,[0]+[packed_color(rom,0x33356+2*i,levels) for i in range(1,16)]
    for weight in range(2,9):
        # Alpha is applied to eight-bit DAC channels before BMSX BGR555.
        dac=bytes(v*weight//8 for v in levels)
        yield 0x150+weight,[0]+[packed_color(rom,0x333d6+2*i,dac) for i in range(1,16)]
