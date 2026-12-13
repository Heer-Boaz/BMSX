"""Compare settled native coach portraits directly to 2.2O ROM pens, not to the packed cart."""
import argparse
from pathlib import Path
import struct

from PIL import Image

from intcup94 import load_regions
from arcade_hw.taito_f3 import decode_tile
from f3_palette import packed_color
from playfield_tiles import tile_words


def compare(regions, image, frame, side, team):
    program = regions['maincpu']
    addr, = struct.unpack_from('>I', program, 0x224f2 + 4*frame)
    cols, rows = (n+1 for n in struct.unpack_from('>HH', program, addr))
    tiles = tile_words(program, addr+4, cols*rows)
    levels = program[0x336e:0x338e]
    palette = [packed_color(program, 0x14bf2 + 64*team + 2*i, levels) for i in range(32)]
    hits = count = 0
    for i, t in enumerate(tiles):
        pens = decode_tile(regions, 'tilemap', t)
        for j, p in enumerate(pens):
            pen = p & 31
            if pen == 0:
                continue
            x = (i % cols)*16 + j%16
            x = 224 + cols*16-1-x if side else 16+x
            y = 152 + (i // cols)*16 + j//16
            r, g, b = image[x, y]
            hits += palette[pen] == (0x8000 | (r>>3) | ((g>>3)<<5) | ((b>>3)<<10))
            count += 1
    return hits, count


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rom', type=Path)
    parser.add_argument('screenshot', type=Path, help='320x240 native output, no CRT or dithering')
    parser.add_argument('panels', type=lambda s: int(s, 0), nargs=2, metavar='FRAME', help='USA and France portrait IDs in screen order')
    args = parser.parse_args()
    regions, _ = load_regions(args.rom, 'maincpu', 'tilemap', 'tilemap_hi')
    with Image.open(args.screenshot) as shot:
        image = shot.convert('RGB').load()
        for side, (team, frame) in enumerate(zip((0x13, 0x06), args.panels)):
            good, total = compare(regions, image, frame, side, team)
            print(f'{"FRA" if side else "USA"} frame {frame:02x}: {good}/{total} nontransparent BGR555 pixels')
            assert good == total and total > 0
