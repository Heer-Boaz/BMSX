"""Verify what is actually on screen, down to the World ROM's opaque pens."""
from argparse import ArgumentParser
from pathlib import Path
import struct
from PIL import Image

args=ArgumentParser(description=__doc__)
args.add_argument('mame',type=Path)
args.add_argument('cart',type=Path,help='cup_screen_assert captures')
args.add_argument('--replay',type=Path,help='native world-cup-input screenshots')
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


board('ring1',args.cart/'frame_00001.png')
board('champion',args.cart/'frame_00003.png')

if args.replay:
    # Read the prepared original HUD, not the trace, PNG labels, text OCR or
    # guest result object. Only opaque pens have a defined colour over the field.
    hud=(args.generated/'ic_goal.bin').read_bytes()
    atlas=hud[-65568:-32]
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
    rounds=[(9401,6,'FRA',3),(19336,21,'AUT',4),(27979,30,'BUL',1),(35227,11,'CIS',1),
            (44615,12,'CMR',3),(56023,15,'COL',5),(63731,4,'HOL',2)]
    for i,(index,team,name,score) in enumerate(rounds,1):
        field=pixels(args.replay/f'frame_{index:05}.png',True)
        assert flag(field,19,0) and flag(field,team,272),(i,name)
        assert glyph(field,score,48,0) and glyph(field,0,240,0),(i,score)
        assert all(glyph(field,10,x,16) for x in (128,160,176)),i
        print(f'{i}: USA {score}-0 {name} at 0:00')
    board('champion',args.replay/'frame_64173.png')
