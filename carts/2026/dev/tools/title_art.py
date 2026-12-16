"""World title (39e42) and the separate credited start screen (1b4a2)."""
import struct
from indexed_art import sprite_record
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
        level=struct.unpack_from('>H',rom,0x1cf04+2*(zoom>>2))[0]>>12
        # 1cf94 sets row scroll about the centre. F3 samples ten pixels
        # early (screen_update -> scanline_draw), cancelling 10*zoom.
        lines+=struct.pack('<HHH',256-zoom,174*zoom,0x150+min(8,15-level))
    (out/'ic_start.bin').write_bytes(lines)

    rects = list(star_rectangles(rom))
    programs = bytearray()
    lengths = bytearray()
    for ptr in struct.unpack_from('>4I', rom, 0x3a854):
        frames = bytearray()
        while rom[ptr] != 255:
            hold, pose = rom[ptr:ptr+2]
            frames += bytes(rects[pose])*hold
            ptr += 2
        assert len(frames) <= 32*3
        lengths.append(len(frames)//3)
        programs += frames.ljust(32*3,b'\0')
    (out/'ic_title_stars.bin').write_bytes(lengths+programs)


def title_cluts(rom):
    levels=rom[0x336e:0x338e]
    # 3A958 / 2D32: the extra three star palettes replace gameplay inks on F3.
    for i,base in enumerate((0x348d6,0x3a760,0x3a780,0x3a7a0)):
        yield 0x159+i,[0]+[packed_color(rom,base+2*pen,levels) for pen in range(1,16)]
    # The player information font also uses this white ink at runtime.
    yield 0x14a,[0]+[packed_color(rom,0x33356+2*i,levels) for i in range(1,16)]
    for weight in range(2,9):
        # Alpha is applied to eight-bit DAC channels before BMSX BGR555.
        dac=bytes(v*weight//8 for v in levels)
        yield 0x150+weight,[0]+[packed_color(rom,0x333d6+2*i,dac) for i in range(1,16)]


def star_rectangles(rom):
    small = large = 0
    for graphic in range(0x14c6, 0x14d6):
        left, top, bank, _, cols, rows, _ = sprite_record(rom,graphic)
        assert left == top == -cols*8 and cols == rows and bank == 0x38
        if cols == 4:
            yield 64*large,64,64
            large += 1
        else:
            yield 32*(small%8),32*(small//8),32
            small += 1


def export_stars(art):
    # 3A854: four short programs share sixteen centred sprites. Keep all
    # drawings on a single page; the palette rotates per submission.
    sheet = bytearray(256*128)
    for graphic, (u,v,w) in enumerate(star_rectangles(art.rom),0x14c6):
        _, _, _, _, pixels, palette = art.sprite_group((graphic,))
        for row in range(w):
            start = (v+row)*256+u
            sheet[start:start+w] = pixels[row*w:(row+1)*w]
    art.save('title', 'title_stars', 'title_stars', (256,128), sheet, palette)
