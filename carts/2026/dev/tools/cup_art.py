"""World 2.2O round announcements and four-line victory caption."""
import struct


def caption_line(rom, p):
    rows = [[], [], []]
    while (code := struct.unpack_from('>H', rom, p)[0]) != 0xffff:
        p += 2
        if code == 0x29:
            for row in rows:
                row.append(0)
        else:
            k = rom[0x1db34+code]
            width = 1 if k == 0x26 else 2
            for y,row in enumerate(rows):
                row.extend(struct.unpack_from(f'>{width}H',rom,0x3754e+4*k+40*y))
    return len(rows[0]),sum(rows,[]),p+2


def cup_shapes(rom):
    for i in range(6):
        w,tiles,_=caption_line(rom,0x23744+i*30+6)
        yield 0x1b40+i,0x105,w,3,tiles
    p=0x23646+4
    for i in range(4):
        w,tiles,p=caption_line(rom,p+2)
        yield 0x1b46+i,0x105,w,3,tiles
