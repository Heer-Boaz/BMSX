"""Original 2.2O playfield rectangles for the score, coach panels and announcements."""
import struct

from powergoal.assets import decode_tile
from playfield_tiles import tile_words

# Synthetic display-list indices AFTER the 2.2O sprite table. The packed cells
# and cached pens use the same presentation format; their palette is the F3 PF
# palette, not the sprite palette with the same bank number.
PANEL = 0x1800
BIG = 0x1880
CAPTION = 0x18a0


def score_shapes(rom):
    def rect(ident,p,bank):
        w,h=struct.unpack_from('>HH',rom,p);w+=1;h+=1
        return ident,bank,w,h,tile_words(rom,p+4,w*h)
    for side,team in enumerate((0x13,0x06)):
        kind=rom[0x225b8+team]
        for frame in range(16):
            p=struct.unpack_from('>I',rom,0x224f2+4*(kind*16+frame))[0]
            yield rect(PANEL+64*side+16*kind+frame,p,0x100+side)
    # 1db5c: big score glyphs are four columns read from a 24-word stride.
    for i,k in enumerate(struct.unpack_from('>11H',rom,0x1dba0)):
        tiles=[struct.unpack_from('>H',rom,0x371e6+2*(4*k+24*y+x))[0] for y in range(5) for x in range(4)]
        yield BIG+i,0x103,4,5,tiles

    # 23b70: a caption is a line of 1dae8 matrix glyphs. Space and I
    # consume a single column; the other letters consume two. Keep the
    # original line, including internal spaces, as one sparse PF rectangle.
    for i,program in enumerate((0x23726,0x23430,0x2344C,0x2349A,0x2369C)):
        rows=[[],[],[]]
        ptr=program+6
        while (code:=struct.unpack_from('>H',rom,ptr)[0])!=0xffff:
            ptr+=2
            if code==0x29:
                for row in rows: row.append(0)
            else:
                k=rom[0x1db34+code]
                width=1 if k==0x26 else 2
                for y,row in enumerate(rows):
                    row.extend(struct.unpack_from('>'+'H'*width,rom,0x3754e+4*k+40*y))
        yield CAPTION+i,0x105,len(rows[0]),3,sum(rows,[])


def pack_goal(rom, regions, out):
    # Task 33, original tables 22476/225b8. Preserve each team's four
    # (hold,portrait) choices; zero hold means do not advance again.
    data=bytearray()
    for team in (0x13,0x06):
        kind=rom[0x225b8+team]
        for action in range(1,7):
            p=struct.unpack_from('>I',rom,0x22476+action*4)[0]
            data+=rom[p:p+4]
            data+=rom[p+4+4*kind:p+8+4*kind]
    # The animated 384f8 rectangle fills the screen at 128x magnification.
    # A single indexed page can be sampled at clipped source UVs throughout
    # the zoom; no oversized polygon or resident RGBA image is needed.
    w,h=(n+1 for n in struct.unpack_from('>HH',rom,0x384f8))
    # The static HUD is read EVERY frame. Put its live digits on the same
    # page, instead of re-walking their 16x16 component lists each frame.
    page=bytearray(256*192)
    layouts=[(0,0,w,tile_words(rom,0x384fc,w*h))]
    for i,k in enumerate(rom[0x1dc2c:0x1dc36]):
        tiles=[struct.unpack_from('>H',rom,0x37112+2*(2*k+10*y+x))[0] for y in range(3) for x in range(2)]
        layouts.append(((i&7)*32,96+(i>>3)*48,2,tiles))
    for i,t in enumerate(struct.unpack_from('>11H',rom,0x371ba)):
        layouts.append((64+i*16,144,1,[t]))
    for side,team in enumerate((0x13,0x06)):
        for phase,ptr in enumerate(struct.unpack_from('>3I',rom,0x1eafe+24*team)):
            layouts.append((64+48*phase,160+16*side,3,tile_words(rom,ptr+4,3)))
    for glyph,(x,y,width,tiles) in enumerate(layouts):
        for i,t in enumerate(tiles):
            pixels=decode_tile(regions['tilemap'][128*t:128*t+128],regions['tilemap_hi'][64*t:64*t+64],'tilemap')
            for row in range(16):
                p=(y+(i//width)*16+row)*256+x+(i%width)*16
                page[p:p+16]=bytes(v&31 for v in pixels[row*16:row*16+16])
        if glyph:
            bank=0x103 if glyph<=10 else (0x104 if glyph<=21 else 0x106)
            data+=struct.pack('<HHI',x|(y<<8),bank,(width*16)|((16*len(tiles)//width)<<16))
    (out/'ic_goal.bin').write_bytes(data+page)

    # 2c6f2: the three word streams per force are self-relative pointers
    # (frame, duration, net displacement). They advance together. Preserve
    # the terminal word read by 2c7a8 while the ball exits the net.
    base=0x2c898
    words=list(struct.unpack_from('>81H',rom,base))
    for j in range(3,15):
        words[j]=j+words[j]//2
    (out/'ic_net.bin').write_bytes(struct.pack('<81H',*words))
