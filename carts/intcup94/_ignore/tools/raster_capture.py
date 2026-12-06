"""Read the active World raster at the native BMSX BGR555 precision."""
import numpy as np
from PIL import Image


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
