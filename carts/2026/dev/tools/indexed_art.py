"""Shared writers for the mapped pose directory, pen tiles and cell runs."""
import struct


def sprite_record(program, graphic):
    """F3 sprite table in screen order. The cabinet screen itself is flipped."""
    ctl, dx, dy, p = struct.unpack_from('>HbbI', program, 0x3B4B0 + 8 * graphic)
    cw, rh, count = struct.unpack_from('>HHH', program, p)
    cols, rows = cw + 1, rh + 1
    assert count == cols * rows - rh
    tiles = struct.unpack_from(f'>{cols * rows}H', program, p + 6)
    fx, fy = bool(ctl & 0x8000), bool(ctl & 0x4000)
    flips = int(not (bool(ctl & 0x100) ^ fx)) | (int(not (bool(ctl & 0x200) ^ fy)) << 1)
    left = dx if fx else -dx - cols * 16
    top = dy if fy else -dy - rows * 16
    cells = ((x, y, tiles[(x if fx else cols-1-x)*rows + (y if fy else rows-1-y)])
             for x in range(cols) for y in range(rows))
    return left, top, ctl & 255, flips, cols, rows, cells


class Composites:
    header = struct.Struct('<III')
    pose = struct.Struct('<hhIHH')
    cell = struct.Struct('<BBH')

    def __init__(self):
        self.tiles = {}
        self.runs = {}
        self.cells = bytearray()
        self.records = {}

    def record(self, graphic, left, top, bank, flips, seq):
        key = bytes(seq)
        if key not in self.runs:
            self.runs[key] = len(self.cells)//self.cell.size
            self.cells.extend(key)
        self.records[graphic] = self.pose.pack(
            left, top, self.runs[key], len(key)//self.cell.size, bank | flips << 14)

    def bitmap(self, ident, bank, w, h, pixels):
        seq = bytearray()
        for y in range(0, h, 16):
            for x in range(0, w, 16):
                pen = bytearray(256)
                n = min(16, w-x)
                for j in range(min(16, h-y)):
                    offset = (j+y)*w+x
                    pen[16*j:16*j+n] = pixels[offset:offset+n]
                if any(pen):
                    tile = self.tiles.setdefault(bytes(pen), len(self.tiles))
                    seq.extend(self.cell.pack(x//16, y//16, tile))
        self.record(ident, 0, 0, bank, 0, seq)
