"""38dc/38fa: literal, repeating and ascending tile runs in the 2.2O program."""
import struct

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
