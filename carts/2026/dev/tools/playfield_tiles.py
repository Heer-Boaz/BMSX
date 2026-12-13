"""38dc/38fa: literal, repeating and ascending tile runs in the 2.2O program."""
import struct

from powergoal.assets import decode_tile

def tile_words(rom, p, count):
    tiles=[]
    while len(tiles)<count:
        token=struct.unpack_from('>H',rom,p)[0];p+=2
        if token&0x8000:
            length=(token&0xfff)+1
            base=struct.unpack_from('>H',rom,p)[0];p+=2
            tiles.extend(range(base,base+length) if (token+1)&0x1000 else [base]*length)
        else:
            tiles.append(token)
    return tiles[:count]


def tile_rectangle(rom, p):
    w,h=(n+1 for n in struct.unpack_from('>2H',rom,p))
    return w,h,tile_words(rom,p+4,w*h)


def flipped_tile(regions, code, attr):
    """F3 PF cell seen on the flipped cabinet screen (get_tile_info / scanline_draw)."""
    t = code & 0x1fff
    pens = decode_tile(regions['tilemap'][128*t:128*t+128],
                       regions['tilemap_hi'][64*t:64*t+64], 'tilemap')
    mask = ((((attr >> 10) & 3) << 4) | 15) & ~((attr & 3) << 4)
    flip = (0 if attr & 0x8000 else 240) | (0 if attr & 0x4000 else 15)
    return bytes(pens[i ^ flip] & mask for i in range(256))
