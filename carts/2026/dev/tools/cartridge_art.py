"""Pack full-size 2.2O composites and retain their original anchors and kit palettes."""

import struct
from itertools import chain

from selection_art import selection_shapes, selection_pens, selection_cluts
from field_hud import station_pens
from title_art import title_pens, title_cluts
from powergoal.assets import decode_tile
from f3_palette import packed_color
from score_art import score_shapes
from cup_art import cup_pens
from staff_roll import compile_roll, staff_blue
from team_colors import pack_colors
from finish_art import finish_pens, picture


def pack_players(program, regions, out, portraits, portrait_colors):
    # c6ce/c73e/cde6 + 68ca use both art sets, not just fixed overhead LOD0.
    # Only pack graphics selected by this cartridge.
    bases = [(0xA1, 24), (0xB9, 80), (0x109, 80), (0x159, 56), (0x191, 200),
             (0x259, 80), (0x2A9, 0x32D-0x2A9), (0x433, 6), (0x4C1, 16), (0x391, 120), (0x4D1, 0x62B-0x4D1), (0x62B, 96), (0x693, 8)]
    ids = {g + offset for start, n in bases for g in range(start, start + n) for offset in (0, 0x6E6)}
    # 20e48 / 20ef6: the referee uses his own 0xbb LOD displacement.
    ref = [*range(0x11F9, 0x1259), *range(0x1288, 0x1290), *range(0x1298, 0x12B4)]
    ids.update(g + lod for g in ref for lod in (0, 0xBB))
    # Keepers use their own three-layer stance, running and side-step sprites,
    # with no outfielder LOD displacement at 12c54 / 13374 / 13434.
    ids.update(range(0xE6D, 0x1105))
    ids.update(range(0x111D, 0x117F))  # keeper wait, bounce and eight directional throws
    ids.update(range(0x117f, 0x11e5))  # 12726: run-up/shoot and held-ball overlays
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
    fixed = {0x6,0x7,0x11,0x12,*range(0x18,0x27),*range(0x15ec,0x15f1)}  # 1fcd0 / e660: card, choices, watch
    ids.update(range(0x1550,0x1596))  # 18612 / 18824: shootout actors, neither uses field LOD
    fixed.update(range(0x15cc,0x15ec))  # meter, names and the two rows of attempts
    fixed.update([0x15f1,0x15f2,0x15f3,0x1618,0x1619,0x161c,0x161d])
    ids.update(range(0x51,0x70));ids.update(range(0x9d,0xa1))
    # 10858, 10bfc: big actors do NOT use the 6e6 field LOD. World
    # stores four adjacent costume strips for each of the two pose programs.
    fixed.update(range(0x1642,0x16af))
    fixed.update(range(0x70,0x9d))  # 802c/8056 powered ball, three sizes
    fixed.update(range(0x136f,0x138f))  # 8658: ground spray in eight directions
    fixed.update(range(0x16af,0x16bf))  # 10d08/10d10/10dd8: torn goalmouth equipment
    fixed.update(range(0x10));fixed.update(range(0x27,0x2f))  # 1cba4 / 1cc2e / 1d52e
    ids.update(range(0x15f6,0x1618))  # awards, medal presenter and props
    ids.update(range(0x16e9,0x1721))  # 26fc8: four shirt-exchange strips, no field LOD
    ids.update(fixed)
    ids.update(range(0x11e5,0x11f9))  # da12: side, captain bit and physical port
    ids.update((0x1472,0x1473,0x154c))  # goalposts and ground shadow
    # Keep one copy per original 16x16 pen image. Mirroring and zoom use
    # per-composite flags in the datapath, not four pre-rendered atlases.
    cache = {}
    unique = {}
    runs = {}
    cells = bytearray()
    records = {}
    banks_used = {0x8e,0x90}  # 10cb6 boot ball and 8072 Hyper ball ink

    def record(graphic,left,top,bank,flips,seq):
        key=bytes(seq)
        if key not in runs:
            runs[key]=len(cells)//4
            cells.extend(key)
        # A dense portrait set can cross 65535 cells. Keep the 12-byte
        # descriptor, but address runs with a word, not a halfword.
        records[graphic]=struct.pack('<hhIHH',left,top,runs[key],len(key)//4,bank | flips << 14)

    def bitmap(ident,bank,w,h,pixels,left=0,top=0,mirror=False):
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
                    col=(w-1-x if mirror else x)//16
                    seq.extend(struct.pack('<BBH',col,y//16,k))
        record(ident,left,top,bank,int(mirror),seq)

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
        else: banks_used.update((bank + 2 * kit) & 255 for kit in (0, 1, 0x1C, 0x1D, 0x1E, 0x1F))
        if 0x13DD <= graphic < 0x140F:  # 22b14: the third attendant kit
            banks_used.add((bank + 4) & 255)
        record(graphic,left,top,bank,flips,seq)
    pf_cache={}
    script,staff=compile_roll(program)
    (out/"ic_staff.bin").write_bytes(script)
    for ident,bank,w,h,tiles in chain(score_shapes(program,staff),selection_shapes(program)):
        # 22760 uses 1d3ba instead of 38fa: reverse tile order AND pen
        # direction, about this particular frame's own width.
        right_panel = bank == 0x101
        if ident in portraits:
            image=portraits[ident]
            # Mirror around the original panel, including the transparent
            # tail of a non-tile-aligned final column.
            left=w*16-image.left-((image.width+15)&~15) if right_panel else image.left
            bitmap(ident,bank,image.width,image.height,image.pens,left,image.top,right_panel)
            continue
        seq = bytearray()
        for i, t in enumerate(tiles):
            slot = tile(t, pf_cache, 'tilemap', 31)
            if slot is not None:
                x = w - 1 - i % w if right_panel else i % w
                seq.extend(struct.pack('<BBH', x, i // w, slot))
        record(ident,0,0,bank,int(right_panel),seq)
    sign=picture(program,0xeac0)
    logo=picture(program,0x3a9e8)
    for ident,bank,w,h,pixels in chain(finish_pens(program,sign),title_pens(program,logo),cup_pens(program),station_pens(program),selection_pens(program)):
        bitmap(ident,bank,w,h,pixels)
    size=max(records)+1
    raw = bytearray(size * 12)
    for ident, row in records.items():
        raw[ident * 12 : ident * 12 + 12] = row
    (out / 'ic_players.bin').write_bytes(
        struct.pack('<III', len(unique), size, len(cells)) + raw + cells + b''.join(unique)
    )
    levels = program[0x336E:0x338E]
    table = [packed_color(program,0x341d6+slot*2,levels) for slot in range(0x1000)]
    # 34d2 -> 32f0 rotates pens 1..31 in bank 8a. One 64-byte
    # palette write per changed presentation; no new VRAM row per phase.
    cycle=table[0x8a1:0x8c0]
    (out/'ic_chroma.bin').write_bytes(b''.join(struct.pack('<32H',0,*(cycle[-n:]+cycle[:-n])) for n in range(31)))
    palettes=bytearray()
    for bank in sorted(banks_used):
        palettes+=struct.pack('<I64H',bank,0,*[table[(bank<<4)|i] for i in range(1,64)])
    # 209a0/209b6 write palette RAM entries 119b/119c directly.
    # Ref composites use bank 18: the F3 sprite bank mux is (bank<<4)|pen.
    # Preserve the other pens, including the referee’s uniform and skin.
    for ident,ink in ((0x164,(0xb5b500,0xe4e400)),(0x165,(0xb50000,0xe43200))):
        row=[0]+[table[(0x18<<4)|pen] for pen in range(1,64)]
        for pen in range(1,64):
            slot=(0x18<<4)|pen
            if slot in (0x19b,0x19c):
                rgb=ink[slot-0x19b]
                row[pen]=0x8000|((rgb>>19)&31)|((rgb>>6)&0x3e0)|((rgb<<7)&0x7c00)
        palettes+=struct.pack('<I64H',ident,*row)
    # The two coach rows and their 15 fade steps receive the active teams.
    for bank in (0x166,0x100,0x101,*range(0x110,0x12e)):
        palettes+=struct.pack('<I64H',bank,*([0]*64))
    for i,slot in enumerate((0x58,0x6e,0x70,6,8)):
        row=[packed_color(program,0x33356+32*slot+2*p,levels) for p in range(1,32)]
        palettes+=struct.pack('<I64H',0x102+i,0,*row,*([0]*32))
    for i,slot in enumerate((0x40,0x36,0x38,0x3a,0x01)):
        row=[packed_color(program,0x33356+32*slot+2*p,levels) for p in range(1,32)]
        extra=portrait_colors['referee'] if i==0 and 'referee' in portrait_colors else [0]*32
        palettes+=struct.pack('<I64H',0x107+i,0,*row,*extra)
    colors=sign[3]
    palettes+=struct.pack('<I64H',0x10c,*colors,*([0]*(64-len(colors))))
    # 13ad2 and the P1 portrait palette publish skin/hair, gradient and
    # the seven USA kit colours separately. These are ROM words, not pixels
    # sampled from a captured player face.
    palettes+=struct.pack('<I64H',0x160,0,*staff_blue(program),*([0]*32))
    for bank,base in ((0x161,0x34096),(0x162,0x34056),(0x163,0x341d6+0x58*32),(0x15b,0x33396),(0x15a,0x34f16),(0x143,0x33356+0x54*32),(0x144,0x33e16),(0x145,0x34c16),(0x146,0x34196),(0x147,0x34c96),(0x142,0x34dd6),(0x141,0x33356+4*32),(0x140,0x336d6),(0x10e,0x337d6),(0x10f,0x13b50)):
        addrs=[base+2*i for i in range(32)]
        if bank==0x10f:
            addrs[16:25]=[0x33496+2*i for i in range(16,25)]
            addrs[25:]=[0x13974+2*i for i in range(7)]
        pal=[packed_color(program,a,levels) for a in addrs[1:]]
        palettes+=struct.pack('<I64H',bank,0,*pal,*([0]*32))
    for bank,colors in chain(title_cluts(program,logo),selection_cluts(program,portrait_colors)):
        palettes+=struct.pack('<I64H',bank,*colors,*([0]*(64-len(colors))))
    (out/'ic_cluts.bin').write_bytes(palettes)
    pack_colors(program,palettes,out,portrait_colors)
    return len(records),len(unique),len(cells)//4,len(palettes)//132
