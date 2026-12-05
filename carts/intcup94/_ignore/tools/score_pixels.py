"""Compare settled native coach portraits directly to 2.2O ROM pens, not to the packed cart."""
import argparse
from pathlib import Path
import struct
import sys

from PIL import Image

ref = Path(__file__).resolve().parents[3] / 'powergoal/_ignore/reference'
sys.path[:0] = [str(ref), str(ref / 'tools')]
from update_manifest import parse_driver
from powergoal.roms import audit_roms, reconstruct
from powergoal.assets import decode_tile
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
        pens = decode_tile(regions['tilemap'][128*t:128*t+128], regions['tilemap_hi'][64*t:64*t+64], 'tilemap')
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
    spec = parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(), ['intcup94'])['intcup94']
    chips, audit = audit_roms([args.rom], 'intcup94', specification=spec)
    assert audit['valid'], audit
    regions, _ = reconstruct(chips, spec)
    with Image.open(args.screenshot) as shot:
        image = shot.convert('RGB').load()
        for side, (team, frame) in enumerate(zip((0x13, 0x06), args.panels)):
            good, total = compare(regions, image, frame, side, team)
            print(f'{"FRA" if side else "USA"} frame {frame:02x}: {good}/{total} nontransparent BGR555 pixels')
            assert good == total and total > 0
