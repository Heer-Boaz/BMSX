"""Compare the three- or six-goal World PF announcement above the actual pitch."""
import argparse
from pathlib import Path
import struct
import numpy as np
from PIL import Image

from score_pixels import parse_driver, audit_roms, reconstruct, ref
from caption_pixels import compare_caption_line

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('rom',type=Path)
parser.add_argument('world',type=Path,help='World capture_player_info.py --previous-goals 2 or 5')
parser.add_argument('cart',type=Path,help='320x240 cart screenshot, text at rest')
args=parser.parse_args()
spec=parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(),['intcup94'])['intcup94']
chips,audit=audit_roms([args.rom],'intcup94',specification=spec)
assert audit['valid'],audit
regions,_=reconstruct(chips,spec);rom=regions['maincpu']
events=[line.split() for line in (args.world/'debug.log').read_text().splitlines()]
code,=set(int(r[2],16) for r in events if r[:1]==['FIELD_TEXT'] and r[2] in ('13','14'))
ptr,=struct.unpack_from('>I',rom,0x233bc+4*code)
n=1+int.from_bytes(rom[ptr+2:ptr+4],'big')
src=np.asarray(Image.open(args.world/'milestone.png').convert('RGB'))>>3
dst=np.asarray(Image.open(args.cart).convert('RGB'))[8:232]>>3
assert src.shape==dst.shape==(224,320,3)
ptr+=4
for i in range(n):
    row,col=rom[ptr:ptr+2]
    ptr=compare_caption_line(regions,src,dst,ptr+2,col*16,(13-row)*16,f'PF {code:02X} line {i+1}')
