"""One-time export of editable indexed PNGs for the standard GX atlas importer."""
import struct

from PIL import Image

from f3_palette import packed_color
from finish_art import picture, export_finish
from cup_art import export_announcements
from score_art import export_hud, export_shootout
from staff_roll import export_credits
from playfield_tiles import tile_rectangle
from arcade_hw.taito_f3 import decode_tile
from indexed_art import sprite_record
from title_art import title_pens, export_stars
from selection_art import export_selection


class Illustrations:
    def __init__(self, root, rom, regions, banks):
        self.root = root
        self.rom = rom
        self.regions = regions
        self.banks = banks
        self.levels = rom[0x336e:0x338e]

    def save(self, group, atlas, name, size, pixels, palette):
        target = self.root / group
        target.mkdir(exist_ok=True, parents=True)
        image = Image.frombytes('P', size, bytes(pixels))
        image.putpalette(bytes(((c >> shift) & 31)*255//31 for c in palette for shift in (0, 5, 10)))
        image.save(target / f'{name}@palette8@atlas={atlas}.png', transparency=0, bits=8)

    def _tile_grid(self, w, h, cells, region, mask, flips=0):
        regions = self.regions
        pixels = bytearray(w*h*256)
        for x, y, t in cells:
            data = decode_tile(regions, region, t)
            for j in range(16):
                offset = (y*16+j)*w*16+x*16
                row = (15-j if flips & 2 else j)*16
                line = data[row:row+16]
                if flips & 1:
                    line = line[::-1]
                pixels[offset:offset+16] = bytes(p & mask for p in line)
        return (w*16, h*16), pixels

    def playfield(self, w, h, tiles, flips=0):
        return self._tile_grid(w, h, ((i % w, i // w, t) for i, t in enumerate(tiles)), 'tilemap', 31, flips)

    def rectangle(self, ptr, flips=0):
        return self.playfield(*tile_rectangle(self.rom, ptr), flips=flips)

    def sprite(self, graphic):
        _, _, bank, flips, w, h, cells = sprite_record(self.rom, graphic)
        return (*self._tile_grid(w, h, cells, 'sprites', 63, flips), self.sprite_palette(bank))

    def sprite_group(self, graphics):
        # A painted figure can span several overlapping hardware sprites.
        # Keep distinct ink slots even if their preview colours coincide.
        layers = [sprite_record(self.rom, i) for i in graphics]
        x0 = min(x for x, *_ in layers)
        y0 = min(y for _, y, *_ in layers)
        width = max(x+w*16 for x, _, _, _, w, _, _ in layers)-x0
        height = max(y+h*16 for _, y, _, _, _, h, _ in layers)-y0
        pixels = bytearray(width*height)
        palette, offsets = [], {}
        for x, y, bank, flips, w, h, cells in layers:
            _, pens = self._tile_grid(w, h, cells, 'sprites', 63, flips)
            if bank not in offsets:
                offsets[bank] = len(palette)
                palette.extend(self.sprite_palette(bank))
            offset = offsets[bank]
            for i, pen in enumerate(pens):
                if pen:
                    row, col = divmod(i, w*16)
                    pixels[(y-y0+row)*width+x-x0+col] = offset+pen
        return x0, y0, layers[0][2], (width, height), pixels, palette

    def sprite_palette(self, bank):
        return [0]+[packed_color(self.rom, 0x341d6+2*((bank<<4) | pen), self.levels) for pen in range(1, 64)]

    def palette(self, addr):
        return [0]+[packed_color(self.rom, addr+2*i, self.levels) for i in range(1,32)]


def export_images(root, rom, regions, banks):
    art = Illustrations(root, rom, regions, banks)
    # Source-only palettes travel in the PNGs, not in the live kit table.
    for bank,addr in ((0x103,0x33356+32*0x6e), (0x105,0x33356+32*6),
                      (0x106,0x33356+32*8), (0x10b,0x33356+32),
                      (0x140,0x336d6), (0x141,0x33356+32*4)):
        banks[bank] = art.palette(addr)
    banks[0x149] = art.palette(0x336f6)[:16]

    def pointer(table, index):
        return struct.unpack_from('>I', rom, table+4*index)[0]

    # Preview colours for the editor. The game selects the two live seat
    # palettes independently, without duplicating any art for the second seat.
    for member in range(8):
        colors = art.palette(0x33496+64*member)
        def captain(atlas, action, ptr):
            art.save(f'captains/{member}', atlas, f'captain_{member}_{action}', *art.rectangle(ptr), colors)
        for action, table in (('icon',0x1c782),('preview',0x1c7a2),('chosen',0x1c7c2)):
            captain('members', action, pointer(table,member))
        # Two idle seats coexist with the scoreboard, even in the continue menu.
        captain('hud', 'idle', pointer(0x1dcbe,member))
        for row, (action, atlas) in enumerate((
            ('knockdown','hud_faces'), ('hit','hud_faces'),
            ('win','results'), ('cheer','results'), ('loss','results'),
            ('exhausted','hud_moves'), ('skill','hud_moves'),
        )):
            first = 8 + row*24
            for step in range(3):
                captain(f'{atlas}_{member//4}', f'{action}_{step}', pointer(0x1dcbe,first+8*step+member))

    poses = ['kickoff']+[f'{action}_{i}' for action in ('goal','two_down','celebrate','concede','disappointed') for i in range(3)]
    for kind in range(3):
        team = rom[0x225b8:0x225b8+40].index(kind)
        colors = art.palette(0x14bf2+64*team)
        for i, action in enumerate(poses):
            group = 'play' if i < 7 else 'celebrate' if i < 10 else 'loss'
            art.save(f'coaches/{kind}', f'coach_{kind}_{group}', f'coach_{kind}_{action}',
                 *art.rectangle(pointer(0x224f2,16*kind+i)), colors)

    # Keep the watch, menu and waiting referee on one GX page. Only the
    # selected outcome needs to enter VRAM alongside the frozen pitch.
    for action, atlas, poses in (
        ('wait', 'continue_ui', (0x385a4,0x385d4)),
        ('refused', 'continue_refused', (0x38680,0x386a6,0x386be,0x386dc)),
        ('accepted', 'continue_accepted', (0x3860e,0x38646)),
    ):
        for i, addr in enumerate(poses):
            art.save('referee', atlas, f'referee_{action}_{i}', *art.rectangle(addr), art.palette(0x33356+32*0x40))
    w,h,pixels,colors = picture(rom,0xeac0)
    art.save('referee', 'continue_ui', 'continue_sign', (w,h), pixels[::-1], colors)

    for name,ptr,addr in (('pattern',0x39af6,0x33e16),('logo',0x39b38,0x34c16),
                          ('player',0x379c0,0x34196),('year',0x39b64,0x34c96)):
        art.save('title', 'title', f'title_{name}', *art.rectangle(ptr), art.palette(addr))
    export_stars(art)
    w,h,pixels,colors = picture(rom,0x1a46c)
    art.save('title','publisher','publisher',(w,h),pixels[::-1],colors)
    _, _, _, size, pixels, colors = art.sprite_group((0x1639,))
    art.save("title", "visitor", "title_visitor", size, pixels, colors)
    w,h,pixels,colors = picture(rom,0x10652)
    art.save("hud", "replay", "replay", (w,h), bytes(0 if pen==2 else pen for pen in reversed(pixels)), colors)
    w,h,pixels,colors = picture(rom,0x8cda)
    art.save("title", "secret", "title_secret", (w,h), pixels[::-1], colors)
    logo = picture(rom,0x3a9e8)
    banks[0x148] = logo[3]
    for name,bank,w,h,pixels in title_pens(rom,logo):
        group = name.split('_')[0]
        art.save(group, group, name, (w,h), pixels, banks[bank])
    size, strip = art.rectangle(0x3786e)
    art.save('menu', 'ribbon', 'menu_background', size, bytes(p&15 for p in strip), banks[0x158])
    for name,ptr in (('members',0x38b24),('teams',0x39afe)):
        art.save('menu', 'members', f'select_{name}', *art.rectangle(ptr), banks[0x105])
    export_selection(art)
    for name, first, addr in (('opening',0,0x34dd6),('round',28,0x34f16)):
        bands = [art.rectangle(pointer(0x1faae,first+i))[1] for i in reversed(range(14))]
        art.save('result', f'card_{name}', f'result_{name}', (320,224), b''.join(bands), art.palette(addr))
    export_finish(art)
    export_announcements(art)
    export_hud(art)
    export_shootout(art)
    export_credits(art)
