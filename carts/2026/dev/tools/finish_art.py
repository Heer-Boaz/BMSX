"""World 2.2O end-of-match assets: the 9a42 PIC stream and e984 text-layer digits."""
import struct
from field_hud import char_panel
from f3_palette import packed_color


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


def continue_cluts(rom):
    # E896 starts task 43. 5CDE queues 32E0 with D3=5: six copies,
    # then write the saved first pen to the seventh. Pen 8 stays fixed.
    levels = rom[0x336e:0x338e]
    pens = [packed_color(rom, 0x333d6+2*i, levels) for i in range(1, 9)]
    for phase in range(7):
        yield 0x180+phase, [0]+pens[phase:7]+pens[:phase]+pens[7:]


def export_finish(art):
    rom = art.rom
    # The two choice animations use different pivots but the same letters.
    for name, graphic in (('pk',0x15ec), ('normal',0x15ed), ('watch',0x15f0)):
        art.save('finish', 'continue_ui', 'continue_'+name, *art.sprite(graphic))
    w, h, pixels = char_panel(rom, [[0x18]+[0x1c]*11+[0x19],
        [0x1e]+[0]*11+[0x1f], [0x1b]+[0x1d]*11+[0x1a]], 0x8800)
    art.save('finish', 'continue_ui', 'continue_border', (w,h), pixels, art.banks[0x141])
    # Each column includes a different part of the dial.
    for column, base in zip(('tens', 'seconds', 'tenths', 'hundredths'), (0x5f, 0x62, 0x6c, 0x76)):
        for digit in (range(1,3) if column=='tens' else range(10)):
            tile = base+digit
            w, h, pixels = char_panel(rom, [[tile],[tile-32]], 0x8300, watch_font=True)
            art.save('finish/watch', 'continue_ui', f'watch_{column}_{digit}', (w,h), pixels, art.banks[0x10b])

    # The three strips have independent palettes and mirror at midfield.
    # Crop the cabinet overscan, not the source of a future replacement.
    stadium, palette = bytearray(), []
    for i, ptr in enumerate((0x39348, 0x39358, 0x39360)):
        (w,h), pens = art.rectangle(ptr)
        strip = bytes(p+len(palette) if p else 0 for p in pens)
        palette.extend(art.palette(0x33356+32*(0x36+2*i)))
        for y in range(h):
            row = strip[y*w:(y+1)*w]
            stadium.extend(row+row[::-1])
    art.save('finish', 'stadium', 'game_over_stadium', (320,224), stadium[8*320:-8*320], palette)

    for i, (first, end) in enumerate(((0x18,0x1e), (0x1e,0x21), (0x21,0x24), (0x24,0x27))):
        name = f'result_player_{i+1}'
        _, _, _, size, pixels, palette = art.sprite_group(range(first, end))
        art.save('finish', f'figure_{i+1}', name, size, pixels, palette)
    colors = art.banks[0x105]
    for name, ptr in (('stats',0x37a16), ('total',0x37a1e)):
        art.save('finish', 'card_scores', 'result_'+name, *art.rectangle(ptr), colors)
    for port in range(2):
        art.save('finish', 'card_scores', f'result_seat_{port+1}', *art.sprite(0x11+port))
    for i in range(10):
        for name, rows in (('stat', (0x37732,)), ('total', (0x377ae,0x377c2))):
            tiles = [struct.unpack_from('>H',rom,p+2*i)[0] for p in rows]
            art.save('finish/scores', 'card_scores', f'result_{name}_{i}', *art.playfield(1,len(rows),tiles), colors)
