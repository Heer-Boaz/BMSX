"""Credit artwork and film choreography, independent of the cart's Timeline."""
import struct


def export_credits(art):
    rom = art.rom
    # 27e0a writes whole tiles, including blanks. Each new cast list
    # replaces the preceding list; transparent glyphs never expose it.
    blocks = {
        'project': (0x2759c,0x275ce,0x275e8),
        'planner': (0x27612,), 'planner_names': (0x27634,),
        'characters': (0x2765e,), 'characters_a': (0x27680,0x2769a,0x276b4),
        'characters_b': (0x276e0,0x276fa,0x27714),
        'software': (0x2773e,), 'software_a': (0x27760,0x2777a,0x27794,0x277ae,0x277c8),
        'software_b': (0x277f4,0x2780e,0x27828),
        'design': (0x27852,), 'design_names': (0x27874,0x2788e),
        'sound': (0x278b8,), 'sound_names': (0x278da,0x278f4),
        'hardware': (0x2791e,), 'hardware_names': (0x27940,),
        'cast': (0x2796a,), 'players': (0x2798c,0x279a6),
        'manager': (0x279ce,0x279e8,0x27a02),
        'officials': (0x27a2a,0x27a44,0x27a5e,0x27a78),
        'medics': (0x27aa0,0x27aba,0x27ad4,0x27aee),
        'stunt': (0x27b1a,0x27b34),
        'assistant': (0x27b5e,), 'assistant_names': (0x27b80,),
        'director': (0x27baa,), 'director_names': (0x27bcc,0x27be6),
        'presented_by': (0x27c1a,),
    }
    inks = {0xc0:[0,*staff_blue(rom)], 0xe0:art.palette(0x34096), 0x68:art.palette(0x34056),
            'digits':art.banks[0x105][:32]}
    # Headings use a centred 16-column slot. Keep it page-local so a
    # heading and a full-width list fit alongside the film simultaneously.
    headings = ('planner','characters','software','design','sound',
                'hardware','cast','assistant','director','presented_by')
    for name,lines in blocks.items():
        first = max(rom[p] for p in lines)
        height = 32+16*(first-min(rom[p] for p in lines))
        pixels = bytearray(320*height)
        palette, offsets = [], {}
        # Keep C0 at pen zero for the shared moving highlight CLUTs.
        if name!='project' and any(rom[p+1]==0xc0 for p in lines):
            offsets[0xc0]=0
            palette.extend(inks[0xc0])
        for p in sorted(lines,key=lambda ptr:rom[ptr]):
            row,color = rom[p:p+2]
            for col,ch in enumerate(rom[p+2:p+22]):
                code = rom[0x2753c+ch]
                if code<0x27:
                    ink, glyph, font = color, rom[0x1daa8+code], (0x374ae,0x374c8)
                elif 0x80<=code<0x8a:
                    ink, glyph, font = 'digits', code&127, (0x377ae,0x377c2)
                else:
                    continue
                if ink not in offsets:
                    offsets[ink] = len(palette)
                    palette.extend(inks[ink])
                tiles = [struct.unpack_from('>H',rom,addr+2*glyph)[0] for addr in font]
                _,pens = art.playfield(1,2,tiles)
                origin = (first-row)*16*320+col*16
                for i,pen in enumerate(pens):
                    if pen:
                        pixels[origin+(i//16)*320+i%16] = offsets[ink]+pen
        if name in headings:
            strip = b''.join(pixels[i+32:i+288] for i in range(0,len(pixels),320))
            art.save('credits',f'staff_headings_{headings.index(name)//5}','credit_'+name,(256,height),strip,palette)
        else:
            art.save('credits','staff_'+name,'credit_'+name,(320,height),pixels,palette)
    art.save('credits','staff_publisher','credit_publisher',*art.rectangle(0x38712),art.palette(0x341d6+0x58*32))


def staff_blue(rom, level=0):
    # 27f86/28082/280b8: bank C0 is the first unwhitened gradient row.
    # This task writes linear RGB directly, *not* the 3274 resistor ramp.
    # 28108 tests bit 2 again for blue, and adds (not ORs) it at bit 1.
    weight=level*0x2a
    def component(value):
        return ((value*8*(256-weight)+255*weight)>>11)&31
    for pen in range(1,32):
        col,=struct.unpack_from('>H',rom,0x33996+2*pen)
        red=(col>>11&30)|(col>>3&1)
        green=(col>>7&30)|(col>>2&1)
        blue=(col>>3&30)+((col&4)>>1)
        yield 0x8000|component(red)|(component(green)<<5)|(component(blue)<<10)


def pack_film(rom, out):
    # 27f54: six successive 0x2a steps towards white after bank C0.
    (out/'ic_staff_glint.bin').write_bytes(b''.join(
        struct.pack('<32H',0,*staff_blue(rom,level)) for level in range(1,7)))
    # Five words per 26608 key: duration, angle, elevation, focal and
    # vertical framing. 265ba uses the current key's duration for pan too.
    (out/'ic_ending_lens.bin').write_bytes(b''.join(
        struct.pack(f'<{n}H',*struct.unpack_from(f'>{n}H',rom,p))
        for p,n in ((0x2618e,25),(0x26294,30),(0x263ec,45))))
    # 26b42 / 26dd2: both elevens consult one row per shirt number.
    # Following the routes are byte pairs (dwell, pose) exactly as the
    # three actor tasks consume them. No frame or per-film clock trace.
    data=bytearray()
    for p,n in ((0x269d4,11*8),(0x26736,10),(0x26cf0,4)):
        data.extend(struct.pack(f'<{n}H',*struct.unpack_from(f'>{n}H',rom,p)))
    for a,b in ((0x26a84,0x26b26),(0x26ee2,0x26f64),(0x27054,0x27062)):
        data.extend(rom[a:b])
    (out/'ic_ending_cast.bin').write_bytes(data)
