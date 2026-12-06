"""1dc46 / 1e17e and the F3 FIX plane: the cabinet panels, not host text."""
import struct

# Pen rows are decoded from the same raw nibbles that 3ce copies to character RAM.
# The cabinet uses 82xx for lettering, 83xx (FIX flip X) for the watch.
def char_panel(rom, rows, attr, watch_font=False):
    w=8*len(rows[0]);h=8*len(rows);pixels=bytearray(w*h)
    for cy,row in enumerate(rows):
        for cx,t in enumerate(row):
            p=0x31356+32*t
            if watch_font and 0x40<=t<0x80:
                p=(0xfac8 if t<0x60 else 0xf6c8)+(t&31)*32
            for y in range(8):
                for x in range(8):
                    u=7-x if attr&0x100 else x
                    pixels[(8*cy+y)*w+8*cx+x]=(rom[p+4*y+u//2]>>(4-4*(u&1)))&15
    return w,h,pixels


def field_faces(rom,first,end):
    poses={v for expr in range(first,end) for v in rom[0x1df82+8*expr:0x1df86+8*expr]}
    for pose in sorted(poses):
        p,=struct.unpack_from('>I',rom,0x1dcbe+4*pose)
        yield pose,p


def hud_pens(rom):
    # 1e300 writes the first tile of rows 0 and 1 and two full rows.
    t=[v&255 for v in struct.unpack_from('>14H',rom,0x1e24c)]
    yield 96,224,0x140,*char_panel(rom,[[t[0],0,0,0,0,0],[t[1],0,0,0,0,0],t[2:8],t[8:14]],0xb800)
    def line(p): return list(rom[p:p+6])
    yield 192,224,0x10b,*char_panel(rom,[line(0x1e8c8),line(0x1e8cf)],0x8200)
    yield 192,240,0x10b,*char_panel(rom,[line(0x1e8e3),line(0x1e8ea)],0x8200)
    # 1ead2: CREDIT on top, two digits below. Digits are separate draw cells.
    yield 208,160,0x10b,*char_panel(rom,[line(0x1e8f1)],0x8200)
    for i in range(10): yield 208+8*(i%6),168+8*(i//6),0x10b,*char_panel(rom,[[0x30+i]],0x8200)
