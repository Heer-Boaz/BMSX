"""Pack full-size 2.2O composites and retain their original anchors and kit palettes."""

import struct
from powergoal.assets import decode_tile
from f3_palette import packed_color


def pack_players(program, regions, out):
    # c6ce/c73e/cde6 + 68ca use both art sets, not just fixed overhead LOD0.
    # Only pack graphics selected by this cartridge.
    bases = [(0xA1, 24), (0xB9, 80), (0x109, 80), (0x159, 56), (0x191, 200),
             (0x259, 80), (0x2B1, 64), (0x391, 120), (0x4EF, 0x62B-0x4EF), (0x62B, 96), (0x693, 8)]
    ids = {g + offset for start, n in bases for g in range(start, start + n) for offset in (0, 0x6E6)}
    # 20e48 / 20ef6: the referee uses his own 0xbb LOD displacement.
    ref = [*range(0x11F9, 0x1259), *range(0x1298, 0x12A8), *range(0x12A9, 0x12B2)]
    ids.update(g + lod for g in ref for lod in (0, 0xBB))
    # Keepers use their own three-layer stance, running and side-step sprites,
    # with no outfielder LOD displacement at 12c54 / 13374 / 13434.
    ids.update(range(0xE6D, 0x1105))
    ids.update(range(0x111D, 0x117F))  # keeper wait, bounce and eight directional throws
    ids.update(range(0x1191, 0x11D9))  # 12726: run-up/shoot and held-ball overlays
    ids.update(range(0x2F, 0x40 + 17))
    ids.update(range(0x138F, 0x13DD))  # 21b30: full-size and distant advertising boards
    ids.update(range(0x140F, 0x141B))  # 232f4: the four substitutes on the benches
    ids.update((0x11ED, 0x1472, 0x1473, 0x154C))  # P1 marker (da12), left/right posts (e2f4)
    # Keep one copy per original 16x16 pen image. Mirroring and zoom use
    # per-composite flags in the datapath, not four pre-rendered atlases.
    cache = {}
    unique = {}
    runs = {}
    cells = bytearray()
    records = {}
    banks_used = set()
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
                if t not in cache:
                    pixels = decode_tile(
                        regions['sprites'][128 * t : 128 * t + 128],
                        regions['sprites_hi'][64 * t : 64 * t + 64],
                        'sprites',
                    )
                    if not any(pixels):
                        cache[t] = None
                    else:
                        slot = unique.get(pixels)
                        if slot is None:
                            slot = len(unique)
                            unique[pixels] = slot
                        cache[t] = slot
                if cache[t] is not None:
                    seq.extend(struct.pack('<BBH', cx, cy, cache[t]))
        key = bytes(seq)
        if key not in runs:
            runs[key] = len(cells) // 4
            cells.extend(seq)
        banks_used.add(ctl & 255)
        records[graphic] = struct.pack('<hhHHBB2x', left, top, runs[key], len(seq) // 4, ctl & 255, flips)
    size = max(ids) + 1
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
    banks = sorted({(bank + 2 * kit) & 255 for bank in banks_used for kit in (0, 1, 0x1C)})
    (out / 'ic_cluts.bin').write_bytes(
        b''.join(
            struct.pack('<I64H', bank, 0, *[table[(bank << 4) | i] for i in range(1, 64)]) for bank in banks
        )
    )
    return len(records), len(unique), len(cells) // 4, len(banks)
