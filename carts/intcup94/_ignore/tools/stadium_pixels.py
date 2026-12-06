"""Measure the two BMSX goals and far stand against actual World 2.2O raster output.

The mask is not box art or an expected cart image. Read PF2/PF3 as in MAME's
taito_f3_v.cpp (get_pf_scroll, read_line_ram, scanline_draw), and keep only
nontransparent pixels where the real MAME screenshot shows that plane's colour.
Other sprites, the scoreboard and the capture's current game state can occlude it.
"""
import argparse
from functools import cache
from pathlib import Path
import struct
import sys

import numpy as np
from PIL import Image

ref = Path(__file__).resolve().parents[3] / 'powergoal/_ignore/reference'
sys.path[:0] = [str(ref), str(ref/'tools')]
from update_manifest import parse_driver
from powergoal.roms import audit_roms, reconstruct
from playfield_tiles import flipped_tile


def rgb555(rgb):
    return ((rgb >> 19) & 31) | ((rgb >> 6) & 0x3e0) | ((rgb << 7) & 0x7c00)


def pixels(path, guest):
    im = Image.open(path).convert('RGB')
    if guest:
        assert im.size == (320,240)
        im = im.crop((0,8,320,232))
    assert im.size == (320,224)
    r,g,b = np.moveaxis(np.asarray(im,dtype=np.int32),2,0)
    return rgb555(r<<16 | g<<8 | b)


def sample(prefix, pf, cell):
    regs = struct.unpack('>8H', prefix.with_suffix('.ctrl').read_bytes())
    ram = np.fromfile(prefix.with_suffix('.line'),'>u2')
    mapram = np.fromfile(prefix.with_suffix('.pf'),'>u2').reshape((8,32,32,2))
    pal = rgb555(np.fromfile(prefix.with_suffix('.pal'),'>u4').astype(np.int32))
    yq = (regs[4+pf]+128)*2
    base = (((regs[pf]+((1064-4*pf)<<6))<<2)^252)
    planes = []
    for group in (pf,pf+2):
        tex = np.empty((512,512),dtype=np.int32)
        for j in range(32):
            for i in range(32):
                attr,code = map(int,mapram[group,31-j,31-i])
                tex[j*16:j*16+16,i*16:i*16+16] = cell(attr,code)
        planes.append(tex)
    layer = np.zeros((224,320),dtype=np.int32)
    rows = np.zeros(224,dtype=np.int32)
    alternate = np.zeros(224,dtype=bool)
    col,scroll,dx,dy = 0,0,256,256
    axis = np.arange(320)
    for scan in range(255):
        y = 255-scan
        def latch(section,sub,held):
            flags = int(ram[section*256+y])
            address = 0x2000+section*0x800+sub*256+y
            if (flags>>(sub+4))&1: return int(ram[address+1024])
            if (flags>>sub)&1: return int(ram[address])
            return held
        col = latch(0,pf,col)
        dx = 256-(latch(4,pf,(256-dx)<<8)>>8)
        dy = 2*(latch(4,2 if pf==2 else 1,dy//2)&255)
        scroll = latch(6,pf,scroll)
        if scan>=31:
            v = ((yq>>8)+(col&511))&511
            phase = base+(scroll>>6)*256-(scroll&63)*4+10*(dx-256)
            alt = (col>>9)&1
            rows[scan-31],alternate[scan-31]=v,alt
            layer[scan-31]=planes[alt][v,((phase+axis*dx)>>8)&511]
        if scan: yq+=dy
    return layer,pal[layer],rows,alternate


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rom',type=Path)
    parser.add_argument('mame',type=Path,help='right, wide-shot, touch-far capture_match.py --stadium directories')
    parser.add_argument('guest',type=Path,help='stadium_screen_assert.lua capture directory')
    args=parser.parse_args()
    spec=parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(),['intcup94'])['intcup94']
    chips,audit=audit_roms([args.rom],'intcup94',specification=spec)
    assert audit['valid']
    regions,_=reconstruct(chips,spec)
    @cache
    def cell(attr,code):
        pens=np.frombuffer(flipped_tile(regions,code,attr),np.uint8).reshape((16,16)).astype(np.int32)
        return np.where(pens,((attr&511)<<4)|pens,0)
    for route,f,n,plane in [('right',3904,1,3),('wide-shot',3863,2,3),
                             ('touch-far',3548,3,2),('touch-far',4241,5,2)]:
        src=args.mame/route/f'{f:05d}'
        arcade=pixels(src.with_suffix('.png'),False)
        bmsx=pixels(args.guest/f'frame_{n:05d}.png',True)
        indices,colours,ys,alt=sample(src,plane,cell)
        visible=(indices!=0)&(arcade==colours)
        parts={'goal mesh':(visible,.95,.99)} if plane==3 else {
            'spectators':(visible&(alt&(ys>=352)&(ys<496))[:,None],.70,.95),
            'printed stand':(visible&(alt&(ys>=496))[:,None],.75,.93),
            'field and track':(visible&~alt[:,None],.70,.93)}
        padded=np.pad(bmsx,1,mode='edge')
        for label,(mask,exact_fraction,near_fraction) in parts.items():
            yy,xx=np.where(mask)
            expected=colours[mask]
            exact=np.count_nonzero(bmsx[mask]==expected)
            near=np.count_nonzero(np.logical_or.reduce(
                [padded[yy+v,xx+u]==expected for v in range(3) for u in range(3)]))
            print(f'{route}/{f} {label}: {exact} exact; {near} within 1 px; {len(xx)} original pixels')
            assert len(xx)>500 and exact>=exact_fraction*len(xx) and near>=near_fraction*len(xx)

if __name__=='__main__':
    main()
