"""Verify the Super/Hyper and Shoot PF rows, independent of player/kit and game state."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

from score_pixels import parse_driver, audit_roms, reconstruct, ref
from caption_pixels import compare_caption_line

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('rom',type=Path)
parser.add_argument('shot',choices=('super','hyper'))
parser.add_argument('arcade',type=Path,help='capture_super.py output (Hyper: --force-variant 2)')
parser.add_argument('replay',type=Path,help='Release Libretro replay with input.json and screenshots/')
parser.add_argument('--frame',type=int,help='Exact host presentation in a different paid match.')
args=parser.parse_args()
spec=parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(),['intcup94'])['intcup94']
chips,audit=audit_roms([args.rom],'intcup94',specification=spec)
assert audit['valid'],audit
regions,_=reconstruct(chips,spec)
frame=args.frame
if frame is None:
    frame=next(e['frame'] for e in json.loads((args.replay/'input.json').read_text()) if e.get('description')==args.shot.upper()+' SHOOT')
src=np.asarray(Image.open(args.arcade/'caption.png').convert('RGB'))>>3
dst=np.asarray(Image.open(args.replay/'screenshots'/f'frame_{frame:05d}.png').convert('RGB'))[8:232]>>3
compare_caption_line(regions,src,dst,0x2353e if args.shot=='hyper' else 0x23526,33,64,args.shot.upper())
compare_caption_line(regions,src,dst,0x23532,129,112,'SHOOT')
