"""Private null-test ROMs: change only key gains for the selected original goal programs."""
import argparse
from pathlib import Path
import struct

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('class_',choices=('shout','echo','fanfare'))
p.add_argument('cart',type=Path);p.add_argument('out',type=Path)
p.add_argument('--assets',type=Path,default=Path(__file__).resolve().parents[1]/'generated')
args=p.parse_args()
assert args.cart.resolve()!=args.out.resolve()
raw=bytearray(args.cart.read_bytes())
groups={'shout':('goal_call',),'echo':('even_goal','super_goal'),'fanfare':('goal','goal2')}
for stem in groups[args.class_]:
    program=(args.assets/f'ic_{stem}_music.bin').read_bytes()
    assert raw.count(program)==1
    n,=struct.unpack_from('<I',program,12)
    at=raw.index(program)+36
    raw[at:at+2*n]=bytes(2*n)
args.out.write_bytes(raw)
