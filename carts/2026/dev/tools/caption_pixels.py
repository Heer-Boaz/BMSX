"""Compare visible World PF text pens to the same presentation on Libretro."""
import numpy as np
from cup_art import caption_line
from powergoal.assets import decode_tile


def compare_caption_line(regions, src, dst, p, x, y, label):
    cols,tiles,p=caption_line(regions['maincpu'],p)
    mask=np.zeros((48,16*cols),dtype=bool)
    for i,t in enumerate(tiles):
        pens=decode_tile(regions['tilemap'][128*t:128*t+128],regions['tilemap_hi'][64*t:64*t+64],'tilemap')
        cx,cy=16*(i%cols),16*(i//cols)
        mask[cy:cy+16,cx:cx+16]=(np.frombuffer(bytes(pens),np.uint8).reshape(16,16)&31)!=0
    h,w=mask.shape
    hit=np.all(src[y:y+h,x:x+w]==dst[y:y+h,x:x+w],axis=2)&mask
    print(f'{label} ({x},{y}): {hit.sum()}/{mask.sum()} opaque RGB555 pixels')
    assert hit.sum()==mask.sum() and mask.any()
    return p
