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
args.add_argument('--measurement',type=Path,default=Path(__file__).resolve().parents[1]/'plans/2026-12-06-wereldbeker-meting.json',
                  help='Frames, teams and both expected scores for the recorded input')
args.add_argument('--generated',type=Path,default=Path(__file__).resolve().parents[1]/'generated')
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
    # Read the prepared original HUD, not the trace, PNG labels, text OCR or
    # guest result object. Only opaque pens have a defined colour over the field.
    hud=(args.generated/'ic_goal.bin').read_bytes()
    atlas=hud[-65536:]
    cluts={row[0]:row[1:] for row in struct.iter_unpack('<I64H',(args.generated/'ic_cluts.bin').read_bytes())}
    flags=(args.generated/'ic_flags.bin').read_bytes()

    def match(frame,x,y,w,h,texture,offset,stride,bank):
        palette=cluts[bank]
        for j in range(h):
            for i,pen in enumerate(texture[offset+j*stride:offset+j*stride+w]):
                if pen and (palette[pen]&0x7fff)!=frame[(y+j)*320+x+i]:
                    return False
        return True

    def glyph(frame,index,x,y):
        uv,bank,w,h=struct.unpack_from('<4H',hud,144+8*index)
        return match(frame,x,y,w,h,atlas,uv,256,bank)

    def flag(frame,team,x):
        return any(match(frame,x,0,48,16,flags,2304*team+48*stage,144,0x106) for stage in range(3))

    # Capture on each whistle (end of 00:00). The digits and flags have
    # different backgrounds on every field. The shootout isn't used in this run.
    replay=json.loads(args.measurement.read_bytes())['native_replay']
    for i,(index,team,name,home,away) in enumerate(replay['whistles'],1):
        field=pixels(args.replay/f'frame_{index:05}.png',True)
        assert flag(field,19,0) and flag(field,team,272),(i,name)
        # 1f67c displays two independent score glyphs from ten onwards.
        # Ten is not glyph ten (the separate clock alphabet starts there).
        us,them=min(home,99),min(away,99)
        if us>=10: assert glyph(field,us//10,48,0) and glyph(field,us%10,80,0),(i,home)
        else: assert glyph(field,us,48,0),(i,home)
        if them>=10: assert glyph(field,them//10,208,0),(i,away)
        assert glyph(field,them%10,240,0),(i,away)
        assert all(glyph(field,10,x,16) for x in (128,160,176)),i
        print(f'{i}: USA {home}-{away} {name} at 0:00')
    board('champion',args.replay/f"frame_{replay['champion_frame']:05}.png")
