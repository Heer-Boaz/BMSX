"""Linked PCM8 instruments. Store each reachable ES source byte only once."""
import struct

from arcade_hw.es5505 import DIR, BLE, LPE, BANK_WORDS, source_window


class Instruments:
    def __init__(self):
        self.patches = {}

    def add(self, bank, pitch, attack, low, high, control):
        # The source bus has four physical banks. Loop and attack coordinates
        # are Q9 words; the BMSX start and loop fractions have twelve bits.
        key = (bank & 3, pitch, attack, low, high, control & (DIR|BLE|LPE))
        return self.patches.setdefault(key, len(self.patches))

    def write(self, region, out):
        windows = []
        for bank, _, attack, low, high, mode in self.patches:
            first, last = source_window(mode, attack, low, high)
            base = bank*BANK_WORDS
            windows.append((base+first, base+last+1))
        ranges = []
        for start, end in sorted(windows):
            if ranges and start <= ranges[-1][1]:
                ranges[-1][1] = max(ranges[-1][1], end)
            else:
                ranges.append([start,end])
        from bisect import bisect_right
        bases, offsets = [], []
        with (out/'ic_waves.bin').open('wb') as f:
            for start,end in ranges:
                bases.append(start)
                offsets.append(f.tell()-start)
                raw = memoryview(region)[2*start:2*end]
                assert not any(raw[1::2])
                f.write(bytes(raw[::2]))
        with (out/'ic_patches.bin').open('wb') as f:
            for (start,end),(_,pitch,attack,low,high,mode) in zip(windows,self.patches,strict=True):
                offset = start+offsets[bisect_right(bases,start)-1]
                origin = (start % BANK_WORDS)<<9
                attack -= origin
                if mode & LPE:
                    low -= origin
                    high -= origin
                else:
                    low=high=0
                loop = (2 if mode & BLE else 1) if mode & LPE else 0
                step = pitch * (-64 if mode & DIR else 64)
                f.write(struct.pack('<6Ii2I',offset,0x86000000 | loop<<27,end-start,
                                    attack>>9,low>>9,high>>9,step,
                                    ((attack&511)<<3)|((low&511)<<19),(high&511)<<3))


def write_score(path, period, carry, denominator, notes, fade):
    # Absolute output-sample positions avoid drift. Equal times retain track
    # order. A layer owns neither a physical slot nor a baked stereo waveform.
    notes.sort(key=lambda note:note[0])
    with path.open('wb') as f:
        f.write(struct.pack('<5I',period,carry,denominator,len(notes),len(fade)))
        for note in notes:
            f.write(struct.pack('<4I',*note))
        for point in fade:
            f.write(struct.pack('<2I',*point))
