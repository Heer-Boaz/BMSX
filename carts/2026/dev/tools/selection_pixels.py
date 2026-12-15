"""Compare both paid boards and the resulting field HUDs on the stock WSL host."""
from argparse import ArgumentParser
from pathlib import Path

import numpy as np
from raster_capture import pixels

parser=ArgumentParser(description=__doc__)
parser.add_argument('mame',type=Path,help='capture_selection.lua directories: versus and coop')
parser.add_argument('host',type=Path,help='parent of sdl-versus and sdl-coop timeline directories')
args=parser.parse_args()


def compare(route,original,native,areas):
    arcade=pixels(args.mame/route/f'{original}.png',False)
    guest=pixels(args.host/f'sdl-{route}'/'screenshots'/f'frame_{native:05}.png',True)
    for name,(x,y,w,h) in areas.items():
        window=np.s_[y:y+h,x:x+w]
        equal=np.count_nonzero(guest[window]==arcade[window])
        print(f'{route}/{name}: {equal}/{w*h}')
        assert equal==w*h


# Includes every coloured and black pixel, both cursors and original FIX
# country abbreviations. No pen mask, resizing or moving a window to fit.
compare('versus',1650,440,{'eight member tiles':(32,96,256,48)})
compare('versus',2120,870,{'thirty flags':(64,56,192,120)})
for route in ('versus','coop'):
    compare(route,3100,1660,{'field face 1P':(6,17,35,23),'field face 2P':(278,17,35,23)})
