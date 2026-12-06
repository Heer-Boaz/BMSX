"""Compare the opaque ROM announcement pens in independent MAME and Libretro presentations."""
import argparse
import json
from pathlib import Path
import struct
import numpy as np
from PIL import Image

from score_pixels import parse_driver, audit_roms, reconstruct, ref
from powergoal.assets import decode_tile
from cup_art import caption_line

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('rom',type=Path)
parser.add_argument('arcade',type=Path,help='capture_discipline.py natural cabinet run')
parser.add_argument('replay',type=Path,help='Cold Libretro run: input.json plus screenshots/')
args=parser.parse_args()
spec=parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(),['intcup94'])['intcup94']
chips,audit=audit_roms([args.rom],'intcup94',specification=spec)
assert audit['valid'],audit
regions,_=reconstruct(chips,spec)
rom=regions['maincpu']
frames={e['description']:e['frame'] for e in json.loads((args.replay/'input.json').read_text()) if e.get('capture')}
for code,arcade,label in ((6,'foul','FOUL'),(7,'yellow','YELLOW CARD'),(8,'red','RED CARD'),(3,'free','FREE KICK'),(9,'exit','EXIT')):
    p,=struct.unpack_from('>I',rom,0x233bc+4*code)
    lines=1+int.from_bytes(rom[p+2:p+4],'big')
    p+=4
    src=np.asarray(Image.open(args.arcade/f'{arcade}.png').convert('RGB'))>>3
    dst=np.asarray(Image.open(args.replay/'screenshots'/f'frame_{frames[label]:05d}.png').convert('RGB'))[8:232]>>3
    for _ in range(lines):
        y,x=rom[p:p+2]
        x*=16;y=(13-y)*16
        cols,tiles,p=caption_line(rom,p+2)
        mask=np.zeros((48,16*cols),dtype=bool)
        for i,t in enumerate(tiles):
            pens=decode_tile(regions['tilemap'][128*t:128*t+128],regions['tilemap_hi'][64*t:64*t+64],'tilemap')
            cx,cy=16*(i%cols),16*(i//cols)
            mask[cy:cy+16,cx:cx+16]=(np.frombuffer(bytes(pens),np.uint8).reshape(16,16)&31)!=0
        h,w=mask.shape
        hit=np.all(src[y:y+h,x:x+w]==dst[y:y+h,x:x+w],axis=2)&mask
        print(f'{label} ({x},{y}): {hit.sum()}/{mask.sum()} opaque RGB555 pixels')
        assert hit.sum()==mask.sum() and mask.any()
