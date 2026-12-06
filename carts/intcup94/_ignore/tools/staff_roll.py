"""Decode the World ending's PF script (27c46/27c8c) into mapped operations.

Rows are made from the ROM's matrix font, including the separate two-tile
decimal font. The timed commands, not screenshots or timestamped frames,
drive the guest roll.
"""
import struct

from playfield_tiles import tile_words

# Control-flow destinations in the ROM script. Arguments are still the
# arcade operands (line, extent, zoom centre, delay), not sampled state.
opcodes=(0x27e0a,0x27c9a,0x27ece,0x27eb0,0x27e78,0x27d64,0x27d8e,
         0x27cc0,0x27de4,0x27ee0,0x27f10,0x27c94)


def compile_roll(rom):
    shapes=[]
    ops=bytearray()
    def emit(op,a=0,b=0):
        ops.extend(struct.pack('<3H',op,a,b))
    def line(p):
        row,color=rom[p:p+2]
        text=rom[p+2:rom.index(0,p+2)]
        bank={0xc0:0x160,0xe0:0x161,0x68:0x162}[color]
        letters=[[0]*len(text) for _ in range(2)]
        digits=[[0]*len(text) for _ in range(2)]
        for col,ch in enumerate(text):
            code=rom[0x2753c+ch]
            if code<0x27:
                k=rom[0x1daa8+code]
                for y,addr in enumerate((0x374ae,0x374c8)):
                    letters[y][col]=struct.unpack_from('>H',rom,addr+2*k)[0]
            elif 0x80<=code<0x8a:
                for y,addr in enumerate((0x377ae,0x377c2)):
                    digits[y][col]=struct.unpack_from('>H',rom,addr+2*(code&127))[0]
        ident=0x1c00+len(shapes)
        shapes.append((ident,bank,len(text),2,sum(letters,[])))
        emit(0,row,ident)
        if any(digits[0]):
            shapes.append((ident+1,0x105,len(text),2,sum(digits,[])))
            emit(12,row,ident+1)
        return p+4+len(text)
    line(0x2759c)  # 27c80: World variant, not the Hat Trick Hero text.
    p=0x275cc
    while True:
        target=p+struct.unpack_from('>h',rom,p)[0]
        op=opcodes.index(target);p+=2
        if op==0:
            p=line(p)
        elif op in (1,4):
            emit(op,struct.unpack_from('>H',rom,p)[0]);p+=2
        elif op in (2,3,9):
            emit(op,*struct.unpack_from('>2H',rom,p));p+=4
        elif op in (5,7,8):
            emit(op,*rom[p:p+2]);p+=2
        else:
            emit(op)
        if op==11: break
    assert p==0x27c46
    p=0x38712
    w,h=(v+1 for v in struct.unpack_from('>HH',rom,p))
    shapes.append((0x1c40,0x163,w,h,tile_words(rom,p+4,w*h)))
    return ops,shapes
