"""Compare complete settled World boards in the BMSX's 5-bit RGB space."""
from argparse import ArgumentParser
from pathlib import Path
from PIL import Image

args=ArgumentParser(description=__doc__)
args.add_argument('mame',type=Path)
args.add_argument('cart',type=Path)
args=args.parse_args()
for name,frame in [('ring1',1),('champion',3)]:
    arcade=Image.open(args.mame/f'{name}.png').convert('RGB')
    guest=Image.open(args.cart/f'frame_{frame:05}.png').convert('RGB').crop((0,8,320,232))
    assert arcade.size==guest.size
    a=arcade.tobytes();b=guest.tobytes()
    equal=sum(all((a[i+j]>>3)==(b[i+j]>>3) for j in range(3)) for i in range(0,len(a),3))
    print(f'{name}: {equal}/71680')
    assert equal==71680
