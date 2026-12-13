"""Verify what is actually on screen, down to the World ROM's opaque pens."""
from argparse import ArgumentParser
from pathlib import Path
import json
import struct
from PIL import Image

args=ArgumentParser(description=__doc__)
args.add_argument('mame',type=Path)
args.add_argument('cart',type=Path,help='cup_screen_assert captures')
args.add_argument('--roulette-tick',type=int,help='Exact timer printed by cup_screen_assert; use capture_cup.py --roulette-timeout as the reference.')
args.add_argument('--replay',type=Path,help='native world-cup-input screenshots')
args.add_argument('--route',default='wereldbeker',help='Cup input name in replays/cup-results.json')
args.add_argument('--images',type=Path,default=Path(__file__).resolve().parents[2]/'res/img')
args=args.parse_args()


def pixels(path, letterboxed):
    image=Image.open(path).convert('RGB')
    if letterboxed:
        assert image.size==(320,240)
        image=image.crop((0,8,320,232))
    assert image.size==(320,224)
    return [(r>>3)|((g>>3)<<5)|((b>>3)<<10) for r,g,b in struct.iter_unpack('BBB',image.tobytes())]


def board(name, path):
    arcade=pixels(args.mame/f'{name}.png',False)
    guest=pixels(path,True)
    equal=sum(a==b for a,b in zip(arcade,guest))
    print(f'{name}: {equal}/71680')
    assert equal==71680


board('ring1' if args.roulette_tick is None else f'wheel-{args.roulette_tick}',args.cart/'frame_00001.png')
board('champion',args.cart/'frame_00003.png')

if args.replay:
    # Each source owns both the opaque silhouette and its palette.
    def match(frame,group,name,x,y):
        path, = (args.images/group).glob(name+'@*.png')
        with Image.open(path) as image:
            for i,(r,g,b,a) in enumerate(struct.iter_unpack('4B',image.convert('RGBA').tobytes())):
                if a and (r>>3 | (g>>3)<<5 | (b>>3)<<10)!=frame[(y+i//image.width)*320+x+i%image.width]:
                    return False
        return True

    def flag(frame,team,x):
        return any(match(frame,f'hud/flags/{team}',f'hud_flag_{team}_{stage}',x,0) for stage in range(3))

    # Capture on each whistle (end of 00:00). The digits and flags have
    # different backgrounds on every field. The shootout isn't used in this run.
    expected=Path(__file__).resolve().parents[1]/'replays/cup-results.json'
    replay=json.loads(expected.read_bytes())[args.route]
    for i,(index,team,name,home,away) in enumerate(replay['whistles'],1):
        field=pixels(args.replay/f'frame_{index:05}.png',True)
        assert flag(field,19,0) and flag(field,team,272),(i,name)
        us,them=min(home,99),min(away,99)
        for place,digit in enumerate(str(us)):
            assert match(field,'hud','hud_score_'+digit,48+32*place,0),(i,home)
        for place,digit in enumerate(reversed(str(them))):
            assert match(field,'hud','hud_score_'+digit,240-32*place,0),(i,away)
        assert all(match(field,'hud','hud_clock_0',x,16) for x in (128,160,176)),i
        print(f'{i}: USA {home}-{away} {name} at 0:00')
    board('champion',args.replay/f"frame_{replay['champion_frame']:05}.png")
