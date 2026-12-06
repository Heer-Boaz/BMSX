"""13744 and 22436: live home/away F3 colour windows compiled to partial CLUT uploads."""
import struct

from f3_palette import packed_color


def pack_colors(rom, palettes, out):
    levels=rom[0x336e:0x338e]
    ops=bytearray()
    data=bytearray()
    shared={}

    def append(row,x,source,variants):
        blob=b''.join(struct.pack(f'<{len(colors)}H',*colors) for colors in variants)
        count=len(variants[0])
        if blob not in shared:
            shared[blob]=len(data)
            data.extend(blob)
        ops.extend(struct.pack('<4HI',row,x,count,source,shared[blob]))

    sources=((0x80,0x155f2,0),(0xa0,0x155f2,1),(0xe0,0x15ff2,0),(0x100,0x15ff2,1),
             (0x200,0x141f2,0),(0x220,0x141f2,1),(0xc20,0x155f2,0),(0xc40,0x155f2,1),
             (0x400,0x155f2,2))
    changes=(11,12,13,14,25,26,27)
    for row in range(len(palettes)//132):
        bank,=struct.unpack_from('<I',palettes,row*132)
        if bank<256:
            for x in range(0,64,16):
                slot=(bank<<4)|x
                for first,base,source in sources:
                    if not first<=slot<first+32:
                        continue
                    variants=[]
                    for team in range(40):
                        for member in range(8 if source==2 else 1):
                            inks=[]
                            for i in range(16):
                                k=slot-first+i
                                addr=base+64*team+k*2
                                if source==2 and k in changes:
                                    entry=0x13f80+2*member
                                    addr=entry+struct.unpack_from('>h',rom,entry)[0]+2*changes.index(k)
                                inks.append(packed_color(rom,addr,levels) if x+i else 0)
                            variants.append(inks)
                    append(row,x,source,variants)
        elif bank in (0x100,0x101) or 0x110<=bank<0x12e:
            step=(bank-0x110)//2
            floor=(levels[31]-16*step)>>3 if step>=0 else 0
            variants=[]
            for team in range(40):
                inks=[0]
                for i in range(1,32):
                    c=packed_color(rom,0x14bf2+64*team+2*i,levels)
                    inks.append(0x8000|max(c&31,floor)|(max((c>>5)&31,floor)<<5)|(max((c>>10)&31,floor)<<10))
                variants.append(inks)
            append(row,0,bank&1,variants)
    (out/'ic_colors.bin').write_bytes(struct.pack('<I',len(ops)//12)+ops+data)
