"""1dc46 / 1e17e and the F3 FIX plane: the cabinet panels, not host text."""

# Pen rows are decoded from the same raw nibbles that 3ce copies to character RAM.
# The cabinet uses 82xx for lettering, 83xx (FIX flip X) for the watch.
# Station frames supply complete FIX words, including per-cell orientation.
def char_panel(rom, rows, attr=0, watch_font=False):
    w=8*len(rows[0]);h=8*len(rows);pixels=bytearray(w*h)
    for cy,row in enumerate(rows):
        for cx,word in enumerate(row):
            t=word&255
            flip=(word|attr)&0x100
            p=0x31356+32*t
            if watch_font and 0x40<=t<0x80:
                p=(0xfac8 if t<0x60 else 0xf6c8)+(t&31)*32
            for y in range(8):
                for x in range(8):
                    u=7-x if flip else x
                    pixels[(8*cy+y)*w+8*cx+x]=(rom[p+4*y+u//2]>>(4-4*(u&1)))&15
    return w,h,pixels
