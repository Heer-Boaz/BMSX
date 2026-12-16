"""World paid selection, 1b600 (members) and 1bda0/1c89a (countries)."""
import struct

from field_hud import char_panel
from f3_palette import packed_color


def export_selection(art):
    rom, banks = art.rom, art.banks
    names = art.palette(0x33396)
    # Both the team grid and the cup draw use the same flags and names.
    # Two countries share a displayed abbreviation; the team slot is unique.
    for team, ptr in enumerate(struct.unpack_from('>40I', rom, 0x1c6e2)):
        group = f'selection/teams/{team}'
        art.save(group, 'countries', f'flag_{team}', *art.rectangle(ptr), banks[0x106])
        name = rom[0x1c5e8+4*team:0x1c5ec+4*team]
        w, h, pixels = char_panel(rom, [name], 0x8400)
        art.save(group, 'countries', f'country_{team}', (w, h), pixels, names)

    art.save('selection', 'countries', 'opponent_title', *art.rectangle(0x39bdc), banks[0x105])
    for i in range(7):
        pair = struct.unpack_from('>2H', rom, 0x3778e+i*4)
        art.save('selection', 'countries', f'round_{i+1}', *art.playfield(2, 1, pair), banks[0x105])
    for i in range(10):
        tiles = [struct.unpack_from('>H', rom, p+2*i)[0] for p in (0x37952, 0x37966)]
        art.save('selection', 'picker', f'countdown_{i}', *art.playfield(1, 2, tiles), banks[0x141])
    for i, addr in enumerate((0x1b2a0, 0x1b2e0)):
        tiles = [struct.unpack_from('>H', rom, 0x37732+2*k)[0] for k in (i+1, 0x19)]
        art.save('selection', 'picker', f'seat_{i+1}', *art.playfield(2, 1, tiles), art.palette(addr))

    # 1CD4A / 1CE2E / 1CE76: compose each FIX notice once. World
    # charges one coin, so 1CDB4 clears the final S of " COINS".
    prompts = {
        'insert_coin': (rom[0x1cd76:0x1cd7c], b'      ', rom[0x1cd94:0x1cd99]+b' '),
        'push_select': (rom[0x1ce4c:0x1ce52], b'      ', rom[0x1ce6a:0x1ce70]),
        'wait': (rom[0x1ce94:0x1ce9a]+b' ', rom[0x1cea7:0x1ceae], rom[0x1ceba:0x1cec1]),
        'credit': (rom[0x1cede:0x1cee5],),
    }
    for name, rows in prompts.items():
        w, h, pixels = char_panel(rom, rows, 0x8200)
        art.save('selection', 'picker', f'prompt_{name}', (w, h), pixels, banks[0x10b])
    # CREDIT flashes over the pitch too; it must not page in the team picker.
    for i in range(10):
        w, h, pixels = char_panel(rom, [[0x30+i]], 0x8200)
        art.save('selection', 'hud', f'prompt_digit_{i}', (w, h), pixels, banks[0x10b])

    cursors = [(4, 'member_cursor_1'), (5, 'member_cursor_2'), (6, 'team_cursor_1'),
               (9, 'team_cursor_2'), (14, 'team_cursor_pair')]
    for graphic, name in cursors + [(0x27+i, f'spark_{i}') for i in range(8)]:
        art.save('selection', 'picker', name, *art.sprite(graphic))


def selection_cluts(rom):
    levels=rom[0x336e:0x338e]
    # 1c3e8 / 4582: bank 32/34 fades a selected flag by twelve DAC steps.
    for n in range(1,13):
        dark=bytes(max(0,v-6*n) for v in levels)
        yield 0x179+n,[0]+[packed_color(rom,0x33456+2*k,dark) for k in range(1,32)]


def pack_selection(rom,out):
    region,=struct.unpack_from('>H',rom,0x7fffe)
    grid=0x1c688+30*(region-1)
    data=bytearray(rom[grid:grid+30])
    # Normalize the self-relative word offsets, keep the count and triples
    # (spark X,Y,DBRA delay) directly accessible in mapped ROM.
    for n in range(8):
        p=0x1c97c+2*n
        data.append(p+struct.unpack_from('>H',rom,p)[0]-0x1c98c)
    data+=rom[0x1c98c:0x1c9b8]+rom[0x1c13a:0x1c146]
    data+=rom[0x1c954:0x1c964]+rom[0x1c9f4:0x1ca1b]+rom[0x1ca1b:0x1ca42]
    (out/'ic_select.bin').write_bytes(data)
