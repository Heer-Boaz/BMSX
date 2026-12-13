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

def station_pens(rom):
    # World two-station configuration uses the last two 1e24c rows.
    # Preserve the individual FIX X-flip bit rather than reversing digits.
    frame=struct.unpack_from('>14H',rom,0x1e24c+5*28)
    rows=[[0]*5+[frame[0]],[0]*5+[frame[1]],frame[2:8],frame[8:14]]
    def fix(rows):
        w,h=8*len(rows[0]),8*len(rows);out=bytearray(w*h)
        for y,row in enumerate(rows):
            for x,t in enumerate(row):
                _,_,cell=char_panel(rom,[[t&255]],t)
                for j in range(8): out[(y*8+j)*w+x*8:(y*8+j)*w+x*8+8]=cell[8*j:8*j+8]
        return w,h,out
    yield 0x1ca0,0x149,*fix(rows)
    yield 0x1ca1,0x10b,*char_panel(rom,[rom[0x1e8ba:0x1e8c0]],0x8200)
    # 1e866 writes the two alternating FIX borders around the chosen flag.
    for i,base in enumerate((0x1e836,0x1e84e)):
        words=struct.unpack_from('>12H',rom,base)
        yield 0x1ca2+i,0x10b,*fix([words[:6],words[6:]])
