import json
from pathlib import Path
import struct
import tempfile
import unittest
import zlib

from powergoal.frame_assets import export_frame_assets, parse_sprite_list


def sprite_ram(rows, bank1=None):
    data = bytearray(65536)
    for bank, source in ((0, rows), (1, bank1 or {})):
        for index, words in source.items():
            struct.pack_into('>8H', data, bank * 32768 + index * 16, *words)
    return bytes(data)


def rgba_png(path):
    data=path.read_bytes()
    p=8
    compressed=b''
    while p<len(data):
        size=struct.unpack_from('>I',data,p)[0]
        tag=data[p+4:p+8]
        chunk=data[p+8:p+8+size]
        if tag==b'IHDR':
            width,height,depth,color,_,_,_=struct.unpack('>IIBBBBB',chunk)
            assert depth==8 and color==6
        if tag==b'IDAT': compressed+=chunk
        p+=size+12
    raw=zlib.decompress(compressed)
    rgba=b''.join(raw[y*(1+4*width)+1:(y+1)*(1+4*width)] for y in range(height))
    return width,height,rgba


class FrameAssetTests(unittest.TestCase):
    def test_mask_bank_lock_and_chained_coordinates(self):
        ram=sprite_ram({
            0:[0,0,0,0x8000,0,0x0100,0,0],
            1:[1,0,60,50,0x0801,0,0,0],
            2:[2,0,0,0,0xC4FF,0,0,0],
            3:[0,0,0,0,0,0,0x8003,0],
        })
        parsed=parse_sprite_list(ram)
        a,b=parsed['sprites']
        self.assertEqual(parsed['pen_mask'],31)
        self.assertEqual(parsed['stop_reason'],'self_jump')
        self.assertEqual((a['palette_bank'],b['palette_bank']),(1,1))
        self.assertEqual(a['x_fixed'],60*256)
        self.assertEqual(b['x_fixed'],76*256)
        self.assertEqual(a['block_id'],b['block_id'])

    def test_blank_positioning_descriptor_starts_new_block(self):
        ram=sprite_ram({
            0:[0,0,0,0x8000,0,0x0300,0,0],
            1:[1,0,60,50,0,0,0,0],
            2:[0,0,90,70,0x0801,0,0,0],
            3:[2,0,0,0,0xC401,0,0,0],
            4:[0,0,0,0,0,0,0x8004,0],
        })
        a,b=parse_sprite_list(ram)['sprites']
        self.assertNotEqual(a['block_id'],b['block_id'])
        self.assertEqual((b['x_fixed'],b['y_fixed']),(106*256,70*256))

    def test_bank_switch_and_jump(self):
        ram=sprite_ram({0:[0,0,0,0x8000,0,0x0301,0x8004,0]},
                       {4:[2,0,100,80,2,0,0,0],5:[0,0,0,0,0,0,0x8005,0]})
        parsed=parse_sprite_list(ram)
        # A command's bit0 also supplies tile bit16 in MAME; that diagnostic
        # command record can exist but the intended bank1 tile must be followed.
        actual=next(s for s in parsed['sprites'] if s['bank']==1)
        self.assertEqual(actual['descriptor'],4)
        self.assertEqual(actual['tile_id'],2)
        self.assertEqual(parsed['final_bank'],1)

    def test_state_required_before_content(self):
        with self.assertRaises(ValueError):
            parse_sprite_list(sprite_ram({0:[1,0,60,50,0,0,0,0]}))

    def test_palette_correct_native_block_and_transparency(self):
        ram=sprite_ram({
            0:[0,0,0,0x8000,0,0x0100,0,0],
            1:[1,0,60,50,0x0801,0,0,0],
            2:[2,0,0,0,0xC401,0,0,0],
            3:[0,0,0,0,0,0,0x8003,0],
        })
        palette=bytearray(32768)
        palette[0x1011*4:0x1011*4+4]=bytes((0,10,20,30))
        indices=bytes(256)+bytes([0,1])+bytes([1])*254+bytes([17])*256
        with tempfile.TemporaryDirectory() as tmp:
            output=Path(tmp)
            report=export_frame_assets(indices,palette,ram,output)
            blocks=[b for b in report['blocks'] if b['assembled']]
            self.assertEqual(len(blocks),1)
            width,height,rgba=rgba_png(output/blocks[0]['file'])
            self.assertEqual((width,height),(32,16))
            self.assertEqual(rgba[:4],bytes(4))
            self.assertEqual(rgba[4:8],bytes((10,20,30,255)))
            self.assertEqual(rgba[16*4:17*4],bytes((10,20,30,255)))
            self.assertEqual(json.loads((output/'frame-assets.json').read_text()),report)


if __name__=='__main__':
    unittest.main()
