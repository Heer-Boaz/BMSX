"""World 2.2O in-play HUD, animated goal banner and goal net."""
import struct

from powergoal.assets import decode_tile
from playfield_tiles import tile_words
from field_hud import hud_pens, char_panel


def pack_goal(rom, regions, out):
    data=bytearray()
    # The animated 384f8 rectangle fills the screen at 128x magnification.
    # A single indexed page can be sampled at clipped source UVs throughout
    # the zoom; no oversized polygon or resident RGBA image is needed.
    w,h=(n+1 for n in struct.unpack_from('>HH',rom,0x384f8))
    # The static HUD is read EVERY frame. Put its live digits on the same
    # page, instead of re-walking their 16x16 component lists each frame.
    page=bytearray(256*256)
    def glyph(x,y,w,h,bank):
        data.extend(struct.pack('<HHI',x|(y<<8),bank,w|(h<<16)))
    def rectangle(x,y,w,tiles,bank):
        for i,t in enumerate(tiles):
            pixels=decode_tile(regions['tilemap'][128*t:128*t+128],regions['tilemap_hi'][64*t:64*t+64],'tilemap')
            for row in range(16):
                p=(y+(i//w)*16+row)*256+x+(i%w)*16
                page[p:p+16]=bytes(v&31 for v in pixels[row*16:row*16+16])
        if bank: glyph(x,y,16*w,16*len(tiles)//w,bank)
    rectangle(0,0,w,tile_words(rom,0x384fc,w*h),0)
    for i,k in enumerate(rom[0x1dc2c:0x1dc36]):
        tiles=[struct.unpack_from('>H',rom,0x37112+2*(2*k+10*y+x))[0] for y in range(3) for x in range(2)]
        rectangle((i&7)*32,96+(i>>3)*48,2,tiles,0x103)
    for i,t in enumerate(struct.unpack_from('>11H',rom,0x371ba)):
        rectangle(64+i*16,144,1,[t],0x104)
    # Flag pixels are bound once on a team change, not read every field frame.
    for side in range(2):
        for phase in range(3):
            glyph(64+48*phase,160+16*side,48,16,0x106)
    flags=bytearray()
    for team in range(40):
        row=bytearray(144*16)
        for phase,ptr in enumerate(struct.unpack_from('>3I',rom,0x1eafe+24*team)):
            for col,t in enumerate(tile_words(rom,ptr+4,3)):
                pens=decode_tile(regions['tilemap'][128*t:128*t+128],regions['tilemap_hi'][64*t:64*t+64],'tilemap')
                for y in range(16):
                    pos=y*144+48*phase+16*col
                    row[pos:pos+16]=bytes(v&31 for v in pens[y*16:y*16+16])
        flags+=row
    (out/'ic_flags.bin').write_bytes(flags)
    rectangle(144,224,3,tile_words(rom,0x39e18+4,6),0x10e)  # 1e226: inactive panel
    for x,y,bank,width,height,pixels in hud_pens(rom):
        glyph(x,y,width,height,bank)
        for row in range(height):
            start=(y+row)*256+x
            page[start:start+width]=pixels[row*width:(row+1)*width]
    # Free part of the already-resident HUD page.
    # FIX codes 20..6f include the lowercase o written by the World "No.".
    width,height,pixels=char_panel(rom,[range(c,c+20) for c in range(32,112,20)],0x8000)
    for row in range(height):
        offset=(192+row)*256+96
        page[offset:offset+width]=pixels[row*width:(row+1)*width]
    (out/'ic_goal.bin').write_bytes(data+page)

    # 2c6f2: the three word streams per force are self-relative pointers
    # (frame, duration, net displacement). They advance together. Preserve
    # the terminal word read by 2c7a8 while the ball exits the net.
    base=0x2c898
    words=list(struct.unpack_from('>81H',rom,base))
    for j in range(3,15):
        words[j]=j+words[j]//2
    (out/'ic_net.bin').write_bytes(struct.pack('<81H',*words))
