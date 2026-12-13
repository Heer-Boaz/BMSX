"""Original 2.2O playfield rectangles for the score, coach panels and announcements."""
import struct

from powergoal.assets import decode_tile
from playfield_tiles import tile_words, tile_rectangle
from finish_art import finish_rects
from cup_art import caption_line, cup_shapes
from field_hud import hud_pens, char_panel

# Synthetic display-list indices AFTER the 2.2O sprite table. The packed cells
# and cached pens use the same presentation format; their palette is the F3 PF
# palette, not the sprite palette with the same bank number.
PANEL = 0x1800
BIG = 0x1880
CAPTION = 0x18a0


def score_shapes(rom,staff_shapes):
    # 2d0fc uses two halves. Only the left half carries F3 X-flip clear.
    for i,ptr in enumerate(struct.unpack_from('>14I',rom,0x2d0aa)):
        yield 0x1a30+i,0x143,*tile_rectangle(rom,ptr)
    for i,(ptr,bank) in enumerate(((0x39af6,0x144),(0x39b38,0x145),(0x379c0,0x146),(0x39b64,0x147))):
        yield 0x1a40+i,bank,*tile_rectangle(rom,ptr)
    yield from cup_shapes(rom)
    yield from staff_shapes
    for side in range(2):
        for frame,p in enumerate(struct.unpack_from('>48I',rom,0x224f2)):
            yield PANEL+64*side+frame,0x100+side,*tile_rectangle(rom,p)
    # 1db5c: big score glyphs are four columns read from a 24-word stride.
    for i,k in enumerate(struct.unpack_from('>11H',rom,0x1dba0)):
        tiles=[struct.unpack_from('>H',rom,0x371e6+2*(4*k+24*y+x))[0] for y in range(5) for x in range(4)]
        yield BIG+i,0x103,4,5,tiles

    # 23b70: a caption is a line of 1dae8 matrix glyphs. Space and I
    # consume a single column; the other letters consume two. Keep the
    # original line, including internal spaces, as one sparse PF rectangle.
    for i,program in enumerate((0x23726,0x23430,0x2344C,0x2349A,0x2369C,0x2362a,0x2367c,0x23488,0x23556)):
        w,tiles,_=caption_line(rom,program+6)
        yield CAPTION+i,0x105,w,3,tiles

    # 233bc: position each line independently; YELLOW / CARD is two
    # staggered rows in the World game, not a single centered string.
    for n,code in enumerate((6,7,8,9,3)):
        ptr,=struct.unpack_from('>I',rom,0x233bc+4*code)
        lines=struct.unpack_from('>H',rom,ptr+2)[0]+1
        ptr+=4
        for line in range(lines):
            w,tiles,ptr=caption_line(rom,ptr+2)
            yield 0x1b90+2*n+line,0x105,w,3,tiles

    # 1711e / 233bc: one PF scroll register moves all the lines together.
    # Preserve the World row/column for each word in one sparse composite.
    for i,code in enumerate((0x13,0x14)):
        ptr,=struct.unpack_from('>I',rom,0x233bc+4*code)
        lines=struct.unpack_from('>H',rom,ptr+2)[0]+1
        ptr+=4
        field=[0]*(20*14)
        for _ in range(lines):
            row,col=rom[ptr:ptr+2]
            w,tiles,ptr=caption_line(rom,ptr+2)
            for y in range(3):
                k=20*(13-row+y)+col
                field[k:k+w]=tiles[w*y:w*(y+1)]
        yield 0x1ba0+i,0x105,20,14,field

    # 239c0/239d6 print two independently scrolling rows without a header.
    for ident,p in ((0x1b9a,0x23526),(0x1b9b,0x2353e),(0x1b9c,0x23532)):
        w,tiles,_=caption_line(rom,p)
        yield ident,0x105,w,3,tiles

    # 1ffba..1ffd6: the opponent's defeated member uses strip 5; a
    # winner uses strip 3. FF is a jump, not the pose in that column.
    poses=set()
    for member in range(8):
        for expression in (3,5):
            p=0x1df7e+64*member+8*expression
            poses.update(rom[p+4+i] for i in range(4) if rom[p+i]!=255)
    for pose in sorted(poses):
        p,=struct.unpack_from('>I',rom,0x1dcbe+4*pose)
        yield 0x1900+pose,0x10f,*tile_rectangle(rom,p)
    for ident,p,bank in finish_rects(rom):
        yield ident,bank,*tile_rectangle(rom,p)
    # 1ff26/1ff46 use 1da42. TOTAL uses its separate double-height font.
    for i in range(10):
        yield 0x1a10+i,0x105,1,1,[struct.unpack_from('>H',rom,0x37732+2*i)[0]]
        yield 0x1a20+i,0x105,1,2,[struct.unpack_from('>H',rom,p+2*i)[0] for p in (0x377ae,0x377c2)]


def pack_goal(rom, regions, out):
    # Task 33, original tables 22476/225b8. Preserve each team's four
    # (hold,portrait) choices; zero hold means do not advance again.
    data=bytearray()
    for kind in range(3):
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
    # Two 48x32 resident panel slots. The seat uploads only on a changed
    # published pose. The 80 frames live in mapped ROM, never in the heap.
    faces=bytearray()
    for pose,p in enumerate(struct.unpack_from('>80I',rom,0x1dcbe)):
        pixels=bytearray(48*32)
        for i,t in enumerate(tile_words(rom,p+4,6)):
            pens=decode_tile(regions['tilemap'][128*t:128*t+128],regions['tilemap_hi'][64*t:64*t+64],'tilemap')
            for y in range(16):
                pos=(16*(i//3)+y)*48+16*(i%3)
                pixels[pos:pos+16]=bytes(k&31 for k in pens[y*16:y*16+16])
        faces+=pixels
    (out/'ic_faces.bin').write_bytes(rom[0x1df7e:0x1e17e]+faces)
    for port in range(2): glyph(48*port,192,48,32,0x10f if port==0 else 0x166)
    rectangle(144,224,3,tile_words(rom,0x39e18+4,6),0x10e)  # 1e226: inactive panel
    for x,y,bank,width,height,pixels in hud_pens(rom):
        glyph(x,y,width,height,bank)
        for row in range(height):
            start=(y+row)*256+x
            page[start:start+width]=pixels[row*width:(row+1)*width]
    # Free part of the already-resident HUD page, beside the two face slots.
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
