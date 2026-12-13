"""13744 and 22436: live home/away F3 colour windows compiled to partial CLUT uploads."""
import struct
from itertools import groupby

from f3_palette import packed_color


def pack_colors(rom, palettes, out, portrait_colors):
    levels=rom[0x336e:0x338e]
    ops=bytearray()
    data=bytearray()
    shared={}

    def append(row,x,source,variants):
        # GP0 consumes an integral number of DMA words even for a 3-pen strip.
        count=len(variants[0])
        fmt=struct.Struct(f'<{count}H'+('2x' if count&1 else ''))
        blob=b''.join(fmt.pack(*colors) for colors in variants)
        if blob not in shared:
            shared[blob]=len(data)
            data.extend(blob)
        ops.extend(struct.pack('<4HI',row,x,count,source,shared[blob]))

    # Countries and member/dye strips have separate owners in 13ad2,
    # 13f50 and 14190. Do not cartesian-expand 40 teams x 8 members x 2 dyes.
    def member_table(addr):
        return [addr+2*m+struct.unpack_from('>h',rom,addr+2*m)[0] for m in range(8)]
    face_tables=member_table(0x13b40)
    field_tables=member_table(0x13f80)
    members=[(m,dye,False) for m in range(8) for dye in range(2)]+[(m,0,True) for m in range(8)]
    captain_colors=[portrait_colors.get(f'captain/{m}') for m,_,_ in members]
    coach_colors=[portrait_colors.get(f'coach/{kind}') for kind in rom[0x225b8:0x225b8+40]]
    # Both sides and all fade steps use the same team palettes.
    coach_palettes=[]
    custom_coaches=any(coach_colors)
    for team in range(40):
        palette=[packed_color(rom,0x14bf2+64*team+2*i,levels) for i in range(1,32)]
        if custom_coaches:
            palette.extend(coach_colors[team] or (0,)*32)
        coach_palettes.append(palette)
    sources=((0x80,0x155f2,0),(0xa0,0x155f2,1),(0xe0,0x15ff2,0),(0x100,0x15ff2,1),
             (0x200,0x141f2,0),(0x220,0x141f2,1),(0xc20,0x155f2,0),(0xc40,0x155f2,1),
             (0x400,0x155f2,4),(0x420,0x155f2,4),(0x440,0x155f2,5),(0x460,0x155f2,5))
    changes=(11,12,13,14,25,26,27)
    for row in range(len(palettes)//132):
        bank,=struct.unpack_from('<I',palettes,row*132)
        if bank<256:
            for x in range(0,64,16):
                slot=(bank<<4)|x
                for first,base,source in sources:
                    if not first<=slot<first+32:
                        continue
                    start=slot-first
                    for dye,group in groupby(range(start,start+16),lambda k: source>=4 and k in changes):
                        ks=list(group)
                        at=x+ks[0]-start
                        if dye:
                            variants=[[packed_color(rom,field_tables[m]+16*d+2*changes.index(k),levels)
                                       for k in ks] for m,d,_ in members]
                            append(row,at,source-2,variants)
                        else:
                            variants=[[packed_color(rom,base+64*team+2*k,levels) if x+k-start else 0
                                       for k in ks] for team in range(40)]
                            if source>=4: variants.extend([variants[0]]*8)  # picker, no field actor yet
                            append(row,at,source,variants)
        elif bank in (0x10f,0x166):
            port=int(bank==0x166)
            variants=[]
            for m,dye,preview in members:
                gradient=0x33496+64*m
                face=gradient if preview else face_tables[m]+32*dye
                variants.append([0]+[packed_color(rom,(face if k<16 else gradient)+2*k,levels) for k in range(1,25)])
            append(row,0,2+port,variants)
            kit_addresses=[0x13844+16*t for t in range(40)]+[0x33496+64*m+50 for m in range(8)]
            append(row,25,4+port,[[packed_color(rom,p+2*k,levels) for k in range(7)] for p in kit_addresses])
            if any(captain_colors):
                append(row,32,2+port,[colors or (0,)*32 for colors in captain_colors])
        elif bank in (0x100,0x101) or 0x110<=bank<0x12e:
            step=(bank-0x110)//2
            floor=(levels[31]-16*step)>>3 if step>=0 else 0
            variants=[]
            for palette in coach_palettes:
                inks=[0]
                for c in palette:
                    inks.append(0x8000|max(c&31,floor)|(max((c>>5)&31,floor)<<5)|(max((c>>10)&31,floor)<<10))
                variants.append(inks)
            append(row,0,bank&1,variants)
    (out/'ic_colors.bin').write_bytes(struct.pack('<I',len(ops)//12)+ops+data)
