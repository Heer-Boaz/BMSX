"""World 2.2O end-of-match assets: the 9a42 PIC stream and e984 text-layer digits."""
import struct
from field_hud import char_panel


def picture(rom, p):
    # 9c60 shifts MSB first. The first run starts just before pixel zero.
    assert rom[p:p+3] == b'PIC'
    p = rom.index(0, rom.index(0x1a, p+3)+1)+5
    width, height = struct.unpack_from('>2H', rom, p)
    bit = (p+4)*8

    def read(n):
        nonlocal bit
        v = 0
        for _ in range(n):
            v = v*2 + ((rom[bit>>3] >> (7-(bit&7))) & 1)
            bit += 1
        return v

    pens=bytearray(width*height)
    palette=[0]
    pos=-1
    pen=0
    while True:
        n=1
        while read(1): n+=1
        run=(1<<n)+read(n)-1
        for _ in range(run-1):
            pos+=1
            if pos==len(pens): return width,height,pens,palette
            if pens[pos]: pen=pens[pos]
            else: pens[pos]=pen
        pos+=1
        if pos==len(pens): return width,height,pens,palette
        if read(1):
            pen=read(7)
        else:
            c=read(15)
            pen=len(palette)
            palette.append(0x8000 | ((c>>5)&31) | (((c>>10)&31)<<5) | ((c&31)<<10))
        pens[pos]=pen
        if read(1):
            follow=pos
            while True:
                k=read(2)
                if k: dx=k-2
                elif read(1): dx=2 if read(1) else -2
                else: break
                follow+=width+dx
                pens[follow]=pen


def finish_rects(rom):
    # ea88, ea96, eaae: two waiting poses, four refused and two accepted.
    for i,addr in enumerate((0x385a4,0x385d4,0x38680,0x386a6,0x386be,0x386dc,0x3860e,0x38646)):
        yield 0x18b0+i,addr,0x107
    # 29c30 uses the same three strips a second time, mirrored about midfield.
    for i,addr in enumerate((0x39348,0x39358,0x39360)):
        yield 0x18b8+i,addr,0x108+i

    # Round one: 1fb56 publishes these PF rows twice, in reverse address order.
    for i,addr in enumerate(reversed(struct.unpack_from('>14I',rom,0x1faae))):
        yield 0x1a00+i,addr,0x142
    yield 0x1a0e,0x37a16,0x105  # SCORE / FOUL and TOTAL
    yield 0x1a0f,0x37a1e,0x105


def finish_pens(rom, sign):
    # Four digit positions use bases 5f,62,6c,76; most share cells.
    for tile in range(0x5f,0x80):
        yield 0x18c0+tile-0x5f,0x10b,*char_panel(rom,[[tile],[tile-32]],0x8300,watch_font=True)
    w,h,pens,_=sign
    yield 0x18e1,0x10c,w,h,pens[::-1]
    # e8a6 / ea18: the original FIX selection rectangle around PK / NORMAL.
    yield 0x18f2,0x141,*char_panel(rom,[[0x18]+[0x1c]*11+[0x19],
        [0x1e]+[0]*11+[0x1f], [0x1b]+[0x1d]*11+[0x1a]],0x8800)
