"""Pack full-size 2.2O composites and retain their original anchors and kit palettes."""

import struct
from itertools import chain

from PIL import Image

from finish_art import continue_cluts
from selection_art import selection_cluts
from title_art import title_cluts
from illustrations import Illustrations
from f3_palette import channels, packed_color, rgb555
from team_colors import pack_colors


class PoseSheet:
    """One indexed ROM sheet. Each frame occupies contiguous DMA rows."""

    record = struct.Struct('<IiiHHHH')

    def __init__(self):
        self.records = bytearray(self.record.size * 0x1a3e)
        self.pixels = bytearray()
        self.originals = {}
        self.max_stride = self.max_height = 0

    def add(self, graphic, left, top, bank, size, pixels):
        # The anchor describes the uncropped image, even for mirrored art.
        frame = Image.frombytes('L', size, bytes(pixels))
        bounds = frame.getbbox()
        if not bounds:
            return
        frame = frame.crop(bounds)
        key = frame.size, frame.tobytes()
        mirror = frame.size, frame.transpose(Image.Transpose.FLIP_LEFT_RIGHT).tobytes()
        flip = 0
        if key in self.originals:
            offset = self.originals[key]
        elif mirror in self.originals:
            offset = self.originals[mirror]
            flip = 1
        else:
            offset = self.originals[key] = len(self.pixels)
            stride = (frame.width + 3) & ~3
            self.max_stride = max(self.max_stride, stride)
            self.max_height = max(self.max_height, frame.height)
            self.pixels.extend(frame.tobytes('raw', 'L', stride))
        self.record.pack_into(self.records, graphic*self.record.size, offset,
                              left+bounds[0], top+bounds[1], frame.width, frame.height, bank, flip)

    def write(self, out):
        assert self.max_stride <= 512 and self.max_height <= 256
        with (out/'ic_players.bin').open('wb') as stream:
            stream.write(struct.pack('<III', self.max_stride//2, self.max_height, len(self.records)))
            stream.write(self.records)
            stream.write(self.pixels)


def referee_blush(program, levels):
    # 21126 / 21166: move each DAC channel by four every four turns.
    # The return trip is not the reverse of the same ramp: channels
    # that reached their targets early immediately start moving back.
    normal = [channels(program, 0x344d6+2*i, levels) for i in range(32)]
    blush = [channels(program, 0x20b3e+2*i, levels) for i in range(32)]
    for base, start, end in ((0x1a0, normal, blush), (0x1af, blush, normal)):
        for n in range(15):
            step = 4*(n+1)
            row = [0]
            for source, target in zip(start[1:], end[1:]):
                r, g, b = (max(a-step, min(a+step, b)) for a, b in zip(source, target))
                row.append(0x8000 | rgb555((r << 16) | (g << 8) | b))
            yield base+n, row


def pack_players(program, regions, out):
    # c6ce/c73e/cde6 + 68ca use both art sets, not just fixed overhead LOD0.
    # Only pack graphics selected by this cartridge.
    # C2A0: the 24 poses between 355 and 36C receive moving balls at three heights.
    ids = {g + offset for g in range(0xA1, 0x69B) for offset in (0, 0x6E6)}
    # 20e48 / 20ef6: the referee uses his own 0xbb LOD displacement.
    ref = range(0x11F9, 0x12B4)
    ids.update(g + lod for g in ref for lod in (0, 0xBB))
    # Keepers use their own three-layer stance, running and side-step sprites,
    # with no outfielder LOD displacement at 12c54 / 13374 / 13434.
    ids.update(range(0xE6D, 0x1111))  # through both six-pose challenges at 12AFC
    ids.update(range(0x111D, 0x117F))  # keeper wait, bounce and eight directional throws
    ids.update(range(0x117f, 0x11e5))  # 12726: run-up/shoot and held-ball overlays
    ids.update(range(0x2F, 0x40 + 17))
    ids.update(range(0x138F, 0x13DD))  # 21b30: full-size and distant advertising boards
    # 24ac6, 251c6: goal runs, jumps and solo/team gestures. 140f is a
    # large stand-alone object (not a field sprite with a second LOD).
    ids.update(g+lod for g in range(0x6d3,0x72f) for lod in (0,0x6e6))
    ids.update(g+lod for g in range(0x743,0x749) for lod in (0,0x6e6))  # D174: teammate assists a fallen player
    ids.update(g+lod for g in range(0x749,0x769) for lod in (0,0x6e6))  # 17C80: kick
    ids.update(range(0x1620,0x162b))
    ids.update(range(0x13dd,0x140f))  # 22b14 attendants: 25 near and 25 distant poses
    ids.update(range(0x140F, 0x141B))  # 232f4: the four substitutes on the benches
    ids.update(range(0x141b,0x1472))  # 22da8..2320c: medical crew, stretcher and patient
    # World task 32 starts at 25868, bypassing the alternate entrance.
    for first, stop in ((6,12), (26,40)):
        ids.update(range(0x149c+first,0x149c+stop))
    ids.update(range(0x1528,0x154c))  # 17a36 overhead throws: close and distant use the same composites
    ids.update(range(0x1596,0x15a3))  # 2c7d4 net bulge, three sections and the full-width pose
    ids.update(range(0x1550,0x1596))  # 18612 / 18824: shootout actors, neither uses field LOD
    ids.update(range(0x51,0x70));ids.update(range(0x9d,0xa1))
    # 10858, 10bfc: big actors do NOT use the 6e6 field LOD. World
    # stores four adjacent costume strips for each of the two pose programs.
    fixed = set(range(0x1642,0x16af))
    for base in (0x14d6,0x14ff):  # 25A2C: waving, impact, detached flag, shadow and base
        fixed.update(range(base,base+22))
        fixed.update(range(base+28,base+38))
        fixed.add(base+40)
    fixed.update(range(0x769,0x781))  # 18520: three eight-frame boots, no kit or field LOD
    fixed.update(range(0x70,0x9d))  # 802c/8056 powered ball, three sizes
    fixed.update(range(0x136f,0x138f))  # 8658: ground spray in eight directions
    fixed.update(range(0x16af,0x16bf))  # 10d08/10d10/10dd8: torn goalmouth equipment
    ids.update(range(0x15f6,0x1618))  # awards, medal presenter and props
    ids.update(range(0x16e9,0x1721))  # 26fc8: four shirt-exchange strips, no field LOD
    ids.update(fixed)
    ids.update(range(0x11e5,0x11f9))  # da12: side, captain bit and physical port
    ids.update((0x1472,0x1473,0x154c))  # goalposts and ground shadow
    # Front, middle and back always move together in a stance. Only keep
    # the loose parts that also occur elsewhere (sack, whistle, ball hold).
    poses = {i: (i,) for i in ids}
    for base, lod in ((0xa1, 0x6e6), (0x11f9, 0xbb)):
        for start in (base, base+lod):
            for octant in range(8):
                back = start+octant
                del poses[back], poses[back+8]
                combined = back+16 if base == 0xa1 else back+8
                poses[combined] = (back+16, back+8, back)
    # 214DA / 2152A: card and protest each have a fixed body per direction.
    for lod in (0, 0xBB):
        for body in range(0x1288+lod, 0x1298+lod, 4):
            del poses[body]
            for pose in range(body+1, body+4):
                poses[pose] = (body, pose)
    poses[0xa7] = (0xa7,)  # head over the sack
    # BB68: the tired player keeps the standing legs for all five gestures.
    for lod in (0, 0x6E6):
        for pose in range(0x69B, 0x6C3):
            poses[pose+lod] = (0xB1+(pose-0x69B)%8+lod, pose+lod)
        for pose in range(0x6C3, 0x6D3):
            poses[pose+lod] = (pose+lod,)
    for i in range(0xe85, 0xefd):
        del poses[i]
    for octant in range(8):
        # Keeper's far arm goes behind the body (13368 / 12c34).
        order = (2, 0, 1) if 1 <= octant <= 3 else (2, 1, 0)
        poses[0xe75+octant] = tuple(0xe6d+octant+8*i for i in order)
        for gesture in range(5):
            first = 0xe85+15*octant+gesture
            poses[0xe85+5*octant+gesture] = tuple(first+5*i for i in order)

    art = Illustrations(out, program, regions, {})
    frames = PoseSheet()
    # Replay history counts original submissions, not packed GPU draws.
    merged = bytearray(max(poses) + 1)
    banks_used = {0x8e, 0x90}  # 10cb6 boot ball and 8072 Hyper ball ink
    for graphic, layers in sorted(poses.items()):
        merged[graphic] = len(layers) - 1
        left, top, bank, size, pixels, palette = art.sprite_group(layers)
        assert len(palette) == 64
        frames.add(graphic, left, top, bank, size, pixels)
        if graphic in fixed: banks_used.add(bank)
        else: banks_used.update((bank + 2 * kit) & 255 for kit in (0, 1, 0x1C, 0x1D, 0x1E, 0x1F))
        if 0x13DD <= graphic < 0x140F:  # 22b14: the third attendant kit
            banks_used.add((bank + 4) & 255)
    for index, ptr in enumerate(struct.unpack_from('>14I', program, 0x2d0aa)):
        # 2d104: C454 and 8454 differ in the horizontal cell flip.
        # Both maps are already in column order. Anchor the uncropped
        # halves at their common seam before PoseSheet trims the margins.
        right = index & 1
        size, pixels = art.rectangle(ptr, flips=right)
        frames.add(0x1a30+index, 0 if right else -size[0], -160, 0x143, size, pixels)
    frames.write(out)
    (out/'ic_replay_layers.bin').write_bytes(merged)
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
    for bank,base in ((0x143,0x33356+0x54*32),(0x10f,0x13b50)):
        addrs=[base+2*i for i in range(32)]
        if bank==0x10f:
            addrs[16:25]=[0x33496+2*i for i in range(16,25)]
            addrs[25:]=[0x13974+2*i for i in range(7)]
        pal=[packed_color(program,a,levels) for a in addrs[1:]]
        palettes+=struct.pack('<I64H',bank,0,*pal,*([0]*32))
    for bank,colors in chain(title_cluts(program),selection_cluts(program),continue_cluts(program),
                             referee_blush(program, levels)):
        palettes+=struct.pack('<I64H',bank,*colors,*([0]*(64-len(colors))))
    (out/'ic_cluts.bin').write_bytes(palettes)
    pack_colors(program,palettes,out)
    return len(poses)+14, len(frames.originals), len(palettes)//132
