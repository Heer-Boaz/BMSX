"""Compare the opaque ROM announcement pens in MAME, guest and Libretro captures."""
import argparse
import json
from pathlib import Path
import struct

from intcup94 import load_regions
from caption_pixels import compare_caption_line
from raster_capture import pixels
from player_info_pixels import Fix

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('rom',type=Path)
parser.add_argument('arcade',type=Path,help='capture_discipline.py natural cabinet run')
parser.add_argument('capture',type=Path,help='Libretro replay directory or guest captures with --guest')
parser.add_argument('--guest',action='store_true',help='discipline_screen_assert.lua against capture_player_info.py World cards, including FIX panels')
args=parser.parse_args()
regions, _ = load_regions(args.rom, 'maincpu', 'tilemap', 'tilemap_hi')
rom=regions['maincpu']
foul=(6,'foul','FOUL')
yellow=(7,'yellow','YELLOW CARD')
red=(8,'red','RED CARD')
free=(3,'free','FREE KICK')
leave=(9,'exit','EXIT')
if args.guest:
    folder=args.capture
    shots=enumerate((foul,yellow,free,(6,'panel-3-on','FOUL'),red,leave,free),1)
    fix=Fix(args.arcade/'panel-1-on')
else:
    folder=args.capture/'screenshots'
    frames={e['description']:e['frame'] for e in json.loads((args.capture/'input.json').read_text()) if e.get('capture')}
    shots=((frames[shot[2]],shot) for shot in (foul,yellow,red,free,leave))
for frame,(code,arcade,label) in shots:
    p,=struct.unpack_from('>I',rom,0x233bc+4*code)
    lines=1+int.from_bytes(rom[p+2:p+4],'big')
    p+=4
    src=pixels(args.arcade/f'{arcade}.png',False)
    dst=pixels(folder/f'frame_{frame:05d}.png',True)
    if args.guest:
        # YELLOW CARD covers part of the shirt number; compare the
        # visible FIX glyphs, not the obscured contents of character RAM.
        rows=fix.read(src)
        shown=fix.read(dst)
        assert shown==rows,(frame,shown,rows)
        print(f'{label} FIX:',*(row.decode() for row in shown))
    for _ in range(lines):
        y,x=rom[p:p+2]
        x*=16;y=(13-y)*16
        p=compare_caption_line(regions,src,dst,p+2,x,y,label)
