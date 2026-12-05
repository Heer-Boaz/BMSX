"""Print independent 2.2O inputs and expected digests from capture_match.py --route right --trace-attack."""
import argparse
import csv
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('capture', type=Path)
out = parser.parse_args().capture
samples = {}
with (out / 'debug.log').open() as stream:
    for line in stream:
        if not line.startswith('IC_'):
            continue
        tag, *fields = line.split()
        tick, *values = (int(field, 16) for field in fields)
        slot = 0 if tag == 'IC_FLIGHT' else values.pop(0)
        samples.setdefault((tick, tag, slot), []).append(values)
with (out / 'frames.csv').open() as stream:
    frames = {int(row['tick']): row for row in csv.DictReader(stream)}

def reg(x):
    # At publication D2-D4 are SWAPped; integer halves are in their low words.
    return ((x << 16) | (x >> 16)) & 0xFFFFFFFF

def fold(h, values):
    for v in values:
        h = ((h ^ v) * 16777619) & 0xFFFFFFFF
    return h

def pose(t, slot):
    row = samples[t, 'IC_GK', slot][0]
    draws = samples.get((t, 'IC_KEEPER_DRAW', slot), [])
    return [*map(reg, row[:3]), row[3], len(draws), *(v[0] for v in draws)]

us, france = 0x40FF68, 0x410A68
h = 0x811C9DC5
for t in range(0x94E, 0xAD6):
    for slot in (us, france):
        h = fold(h, pose(t, slot))
print(f'opening: both keepers through {t:04x}: {h:08x}')

for release, contact, ball_end, end in ((0xC51,0xC63,0xC6E,0xC93),
                                          (0xD1B,0xD21,0xD3D,0xD46),
                                          (0xD53,0xD5B,0xD7D,0xD7D)):
    k = samples[release,'IC_GK',us][0]
    b = samples[release,'IC_FLIGHT',0][0]
    inputs = [reg(k[0]),reg(k[1]),k[3],k[4],*map(reg,b[:3]),b[3],
              int(frames[release]['heading']),samples[contact,'IC_TOUCH',us][0][0]]
    hk = hb = 0x811C9DC5
    for t in range(release+1,end+1):
        hk = fold(hk, pose(t,us))
        if t <= ball_end:
            row = samples[t,'IC_FLIGHT',0][0]
            hb = fold(hb, [*map(reg,row[:3]),row[3],
                           *(int(frames[t][k]) for k in ('speed','heading','ball_flags'))])
    print(f'{release:04x}:', *(f'{x:x}' for x in inputs), f'-> {hk:08x} {hb:08x}')
