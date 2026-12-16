"""One editable image per independently moving caption or score glyph."""
import struct


def caption_tiles(rom, codes):
    rows = [[], [], []]
    for code in codes:
        if code > 0x28:
            for row in rows:
                row.append(0)
            continue
        # 1dadc: the punctuation in P.K is a single column outside
        # the letter index at 1db34.
        if code == 0x28:
            base, width = 0x375e8, 1
        else:
            k = rom[0x1db34+code]
            base = 0x3754e+4*k
            width = 1 if k == 0x26 else 2
        for y,row in enumerate(rows):
            row.extend(struct.unpack_from(f'>{width}H',rom,base+40*y))
    return len(rows[0]),sum(rows,[])


def caption_line(rom, p):
    codes = []
    while (code := struct.unpack_from('>H', rom, p)[0]) != 0xffff:
        codes.append(code)
        p += 2
    return *caption_tiles(rom, codes), p + 2


def export_parody(art):
    # Stagger the two lines like YELLOW CARD. The complete sign occupies
    # a single texture page alongside the HUD and Piet's running poses.
    lines = []
    for col, word in ((0, 'NAAR'), (4, 'SPANJE')):
        width, tiles = caption_tiles(art.rom, (10 + ord(ch) - ord('A') for ch in word))
        lines.append((col, len(lines)*3, width, tiles))
    art.save('announcements', 'spain', 'announce_spain',
             *compose_caption(art, lines), art.palette(0x33356 + 32*6))


def caption_block(art, ptr):
    # The rows are positioned from the bottom. Assemble a single tight
    # canvas for words that always travel together, including staggered text.
    count = struct.unpack_from('>H', art.rom, ptr+2)[0]+1
    ptr += 4
    lines = []
    for _ in range(count):
        row, col = art.rom[ptr:ptr+2]
        width, tiles, ptr = caption_line(art.rom, ptr+2)
        lines.append((col, -row, width, tiles))
    return compose_caption(art, lines)


def compose_caption(art, lines):
    left = min(x for x, _, _, _ in lines)
    top = min(y for _, y, _, _ in lines)
    w = max(x+n for x, _, n, _ in lines)-left
    h = max(y+3 for _, y, _, _ in lines)-top
    field = [0]*(w*h)
    for x, y, n, tiles in lines:
        for i in range(3):
            start = w*(y-top+i)+x-left
            field[start:start+n] = tiles[n*i:n*(i+1)]
    return art.playfield(w, h, field)


def export_announcements(art):
    rom, colors = art.rom, art.banks[0x105]
    for i, k in enumerate(struct.unpack_from('>11H',rom,0x1dba0)):
        tiles = [struct.unpack_from('>H',rom,0x371e6+2*(4*k+24*y+x))[0] for y in range(5) for x in range(4)]
        name = f'score_{i}' if i<10 else 'score_separator'
        art.save('announcements/score', 'score', name, *art.playfield(4,5,tiles), art.banks[0x103])

    for i in range(7):
        art.save('announcements', f'round_title_{i+1}', f'announce_round_{i+1}', *caption_block(art,0x23726+30*i), colors)
    for name, ptr in (('kick_off',0x23430), ('goal_kick',0x2344c), ('corner_kick',0x2349a),
                      ('throw_in',0x2369c), ('time_up',0x2362a), ('pk',0x23488), ('goal',0x23556)):
        atlas = 'shootout' if name in ('pk','goal') else name
        art.save('announcements', atlas, 'announce_'+name, *caption_block(art,ptr), colors)
    for name, code in (('foul',6), ('yellow_card',7), ('red_card',8), ('exit',9), ('free_kick',3),
                       ('hat_trick',0x13), ('double_hat_trick',0x14), ('happening',0x15)):
        ptr = struct.unpack_from('>I',rom,0x233bc+4*code)[0]
        atlas = name if code>=0x13 else 'discipline'
        art.save('announcements', atlas, 'announce_'+name, *caption_block(art,ptr), colors)
    # These words do have independent motion.
    for name, ptr in (('super',0x23526), ('hyper',0x2353e), ('shoot',0x23532)):
        w, tiles, _ = caption_line(rom, ptr)
        art.save('announcements', 'special', 'announce_'+name, *art.playfield(w,3,tiles), colors)
    art.save('finish', 'game_over', 'announce_game_over', *caption_block(art,0x2367c), colors)
    art.save('finish', 'victory', 'announce_champion', *caption_block(art,0x23646), colors)
