"""World 2.2O qualification boards, choice ring and four-line victory caption."""
import struct

from field_hud import char_panel
from playfield_tiles import tile_words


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
    def rect(ident,p,bank):
        w,h = (n+1 for n in struct.unpack_from('>2H',rom,p))
        return ident,bank,w,h,tile_words(rom,p+4,w*h)
    for i,p in enumerate(reversed(struct.unpack_from('>14I',rom,0x1faae+28*4))):
        yield rect(0x1b00+i,p,0x15a)
    for team,p in enumerate(struct.unpack_from('>40I',rom,0x1c6e2)):
        yield rect(0x1b10+team,p,0x106)
    yield rect(0x1b38,0x39bdc,0x105)
    for i in range(10):
        yield 0x1b80+i,0x141,1,2,[struct.unpack_from('>H',rom,p+2*i)[0] for p in (0x37952,0x37966)]
    for i in range(7):
        yield 0x1b39+i,0x105,2,1,struct.unpack_from('>2H',rom,0x3778e+i*4)
    for i in range(6):
        w,tiles,_=caption_line(rom,0x23744+i*30+6)
        yield 0x1b40+i,0x105,w,3,tiles
    p=0x23646+4
    for i in range(4):
        w,tiles,p=caption_line(rom,p+2)
        yield 0x1b46+i,0x105,w,3,tiles


def cup_pens(rom):
    for team in range(40):
        yield 0x1b50+team,0x15b,*char_panel(rom,[rom[0x1c5e8+4*team:0x1c5ec+4*team]],0x8400)
