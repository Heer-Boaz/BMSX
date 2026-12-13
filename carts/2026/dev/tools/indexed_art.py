"""Shared writers for the mapped pose directory, pen tiles and cell runs."""
import struct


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
