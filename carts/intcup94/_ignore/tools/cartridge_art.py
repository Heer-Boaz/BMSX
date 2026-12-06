"""Pack full-size 2.2O composites and retain their original anchors and kit palettes."""

import struct
from itertools import chain
from title_art import title_pens, title_cluts
from powergoal.assets import decode_tile
from f3_palette import packed_color
from score_art import score_shapes
from finish_art import finish_pens, picture


def pack_players(program, regions, out):
    # c6ce/c73e/cde6 + 68ca use both art sets, not just fixed overhead LOD0.
    # Only pack graphics selected by this cartridge.
    bases = [(0xA1, 24), (0xB9, 80), (0x109, 80), (0x159, 56), (0x191, 200),
             (0x259, 80), (0x2B1, 64), (0x391, 120), (0x4EF, 0x62B-0x4EF), (0x62B, 96), (0x693, 8)]
    ids = {g + offset for start, n in bases for g in range(start, start + n) for offset in (0, 0x6E6)}
    # 20e48 / 20ef6: the referee uses his own 0xbb LOD displacement.
    ref = [*range(0x11F9, 0x1259), *range(0x1298, 0x12B4)]
    ids.update(g + lod for g in ref for lod in (0, 0xBB))
    # Keepers use their own three-layer stance, running and side-step sprites,
    # with no outfielder LOD displacement at 12c54 / 13374 / 13434.
    ids.update(range(0xE6D, 0x1105))
    ids.update(range(0x111D, 0x117F))  # keeper wait, bounce and eight directional throws
    ids.update(range(0x1191, 0x11D9))  # 12726: run-up/shoot and held-ball overlays
    ids.update(range(0x2F, 0x40 + 17))
    ids.update(range(0x138F, 0x13DD))  # 21b30: full-size and distant advertising boards
    # 24ac6, 251c6: goal runs, jumps and solo/team gestures. 140f is a
    # large stand-alone object (not a field sprite with a second LOD).
    ids.update(g+lod for g in range(0x6db,0x72f) for lod in (0,0x6e6))
    ids.update(range(0x1620,0x162b))
    ids.update(range(0x13dd,0x140f))  # 22b14 attendants: 25 near and 25 distant poses
    ids.update(range(0x140F, 0x141B))  # 232f4: the four substitutes on the benches
    ids.update(range(0x1528,0x154c))  # 17a36 overhead throws: close and distant use the same composites
    ids.update(range(0x1596,0x15a3))  # 2c7d4 net bulge, three sections and the full-width pose
    fixed = {0x11,*range(0x18,0x1e),*range(0x15ec,0x15f1)}  # 1fcd0 / e660: card, choices, watch
    ids.update(range(0x1550,0x1596))  # 18612 / 18824: shootout actors, neither uses field LOD
    fixed.update(range(0x15cc,0x15ec))  # meter, names and the two rows of attempts
    fixed.update([0x15f1,0x15f2,0x1618,0x161c])
    ids.update(range(0x51,0x70));ids.update((0x9f,0xa0))
    ids.update(fixed)
    ids.update((0x11ED, 0x1472, 0x1473, 0x154C))  # P1 marker (da12), left/right posts (e2f4)
    # Keep one copy per original 16x16 pen image. Mirroring and zoom use
    # per-composite flags in the datapath, not four pre-rendered atlases.
    cache = {}
    unique = {}
    runs = {}
    cells = bytearray()
    records = {}
    banks_used = set()

    def record(graphic,left,top,bank,flips,seq):
        key=bytes(seq)
        if key not in runs:
            runs[key]=len(cells)//4
            cells.extend(key)
        records[graphic]=struct.pack('<hhHHHBB',left,top,runs[key],len(key)//4,bank,flips,0)

    def tile(number,cache,region,mask):
        if number not in cache:
            pixels=decode_tile(regions[region][128*number:128*number+128],
                               regions[region+'_hi'][64*number:64*number+64],region)
            if mask!=63:pixels=bytes(p&mask for p in pixels)
            cache[number]=unique.setdefault(pixels,len(unique)) if any(pixels) else None
        return cache[number]

    for graphic in sorted(ids):
        ctl, dx, dy, p = struct.unpack_from('>HbbI', program, 0x3B4B0 + 8 * graphic)
        cw, rh, count = struct.unpack_from('>HHH', program, p)
        cols, rows = cw + 1, rh + 1
        assert count == cols * rows - rh
        tiles = struct.unpack_from('>' + str(cols * rows) + 'H', program, p + 6)
        fx = bool(ctl & 0x8000)
        fy = bool(ctl & 0x4000)
        flips = int(not (bool(ctl & 0x100) ^ fx)) | (int(not (bool(ctl & 0x200) ^ fy)) << 1)
        left = dx if fx else -dx - cols * 16
        top = dy if fy else -dy - rows * 16
        seq = bytearray()
        for cx in range(cols):
            for cy in range(rows):
                t = tiles[(cx if fx else cols - 1 - cx) * rows + (cy if fy else rows - 1 - cy)]
                slot=tile(t,cache,'sprites',63)
                if slot is not None:seq.extend(struct.pack('<BBH',cx,cy,slot))
        bank = ctl & 255
        if graphic in fixed: banks_used.add(bank)
        else: banks_used.update((bank + 2 * kit) & 255 for kit in (0, 1, 0x1C))
        if 0x13DD <= graphic < 0x140F:  # 22b14: the third attendant kit
            banks_used.add((bank + 4) & 255)
        record(graphic,left,top,bank,flips,seq)
    pf_cache={}
    for ident,bank,w,h,tiles in score_shapes(program):
        # 22760 uses 1d3ba instead of 38fa: reverse tile order AND pen
        # direction, about this particular frame's own width.
        right_panel = bank == 0x101
        seq = bytearray()
        for i, t in enumerate(tiles):
            slot = tile(t, pf_cache, 'tilemap', 31)
            if slot is not None:
                x = w - 1 - i % w if right_panel else i % w
                seq.extend(struct.pack('<BBH', x, i // w, slot))
        record(ident,0,0,bank,int(right_panel),seq)
    sign=picture(program,0xeac0)
    logo=picture(program,0x3a9e8)
    for ident,bank,w,h,pixels in chain(finish_pens(program,sign),title_pens(program,logo)):
        seq=bytearray()
        for y in range(0,h,16):
            for x in range(0,w,16):
                pen=bytearray(256)
                n=min(16,w-x)
                for j in range(min(16,h-y)):
                    offset=(j+y)*w+x
                    pen[16*j:16*j+n]=pixels[offset:offset+n]
                if any(pen):
                    k=unique.setdefault(bytes(pen),len(unique))
                    seq.extend(struct.pack('<BBH',x//16,y//16,k))
        record(ident,0,0,bank,0,seq)
    size=max(records)+1
    raw = bytearray(size * 12)
    for ident, row in records.items():
        raw[ident * 12 : ident * 12 + 12] = row
    (out / 'ic_players.bin').write_bytes(
        struct.pack('<III', len(unique), size, len(cells)) + raw + cells + b''.join(unique)
    )
    # Original 2.2O palette programs 3274 / 141ac..141f0. Base (USA/FRA),
    # and selected P1's seven alternate colours are read from the program.
    levels = program[0x336E:0x338E]
    table = []
    for slot in range(0x1000):
        addr = 0x341D6 + slot * 2
        if 0x80 <= slot < 0xA0:
            addr = 0x15AB2 + (slot - 0x80) * 2
        if 0xA0 <= slot < 0xC0:
            addr = 0x15772 + (slot - 0xA0) * 2
        if 0xE0 <= slot < 0x100:
            addr = 0x164B2 + (slot - 0xE0) * 2
        if 0x100 <= slot < 0x120:
            addr = 0x16172 + (slot - 0x100) * 2
        if 0x200 <= slot < 0x220:
            addr = 0x146B2 + (slot - 0x200) * 2
        if 0x400 <= slot < 0x420:
            pos = slot - 0x400
            patch = (11, 12, 13, 14, 25, 26, 27)
            addr = 0x13F90 + patch.index(pos) * 2 if pos in patch else 0x15AB2 + 2 * pos
        table.append(packed_color(program, addr, levels))
    palettes=bytearray()
    for bank in sorted(banks_used):
        palettes+=struct.pack('<I64H',bank,0,*[table[(bank<<4)|i] for i in range(1,64)])
    # PF banks C43C/C43E are overwritten by the team palettes at 22680.
    for i,base in enumerate((0x14bf2+64*0x13,0x14bf2+64*6,
                             0x33356+32*0x58,0x33356+32*0x6e,0x33356+32*0x70,0x33356+32*6,0x33356+32*8)):
        row=[packed_color(program,base+2*p,levels) for p in range(1,32)]
        palettes+=struct.pack('<I64H',0x100+i,0,*row,*([0]*32))
        if i<2:
            # 22436/462e: the 3-tick transition subtracts 16 from
            # each RGB channel down to that pen's own target.
            for step in range(15):
                floor=(levels[31]-16*step)>>3
                colors=[0x8000 | max(c&31,floor) | (max((c>>5)&31,floor)<<5)
                        | (max((c>>10)&31,floor)<<10) for c in row]
                palettes+=struct.pack('<I64H',0x110+step*2+i,0,*colors,*([0]*32))
    for i,slot in enumerate((0x40,0x36,0x38,0x3a,0x01)):
        row=[packed_color(program,0x33356+32*slot+2*p,levels) for p in range(1,32)]
        palettes+=struct.pack('<I64H',0x107+i,0,*row,*([0]*32))
    colors=sign[3]
    palettes+=struct.pack('<I64H',0x10c,*colors,*([0]*(64-len(colors))))
    # 13ad2 and the P1 portrait palette publish skin/hair, gradient and
    # the seven USA kit colours separately. These are ROM words, not pixels
    # sampled from a captured player face.
    for bank,base in ((0x143,0x33356+0x54*32),(0x144,0x33e16),(0x145,0x34c16),(0x146,0x34196),(0x147,0x34c96),(0x142,0x34dd6),(0x141,0x33356+4*32),(0x140,0x336d6),(0x10e,0x337d6),(0x10f,0x13b50)):
        addrs=[base+2*i for i in range(32)]
        if bank==0x10f:
            addrs[16:25]=[0x33496+2*i for i in range(16,25)]
            addrs[25:]=[0x13974+2*i for i in range(7)]
        pal=[packed_color(program,a,levels) for a in addrs[1:]]
        palettes+=struct.pack('<I64H',bank,0,*pal,*([0]*32))
    for bank,colors in title_cluts(program,logo):
        palettes+=struct.pack('<I64H',bank,*colors,*([0]*(64-len(colors))))
    (out/'ic_cluts.bin').write_bytes(palettes)
    return len(records),len(unique),len(cells)//4,len(palettes)//132
