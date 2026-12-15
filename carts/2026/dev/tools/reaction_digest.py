"""Fingerprint the explicit --captain-fixture capture; never use as a natural match trace."""

import argparse
import csv
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('capture', type=Path)
out = parser.parse_args().capture
pose, lift = {}, {}
for line in (out / 'debug.log').read_text().splitlines():
    if line.startswith('IC_DUEL_DRAW '):
        tick, actor, graphic = (int(s,16) for s in line.split()[1:])
        if actor==0x40F568:
            pose[tick] = graphic
    elif line.startswith('IC_LIFT '):
        tick, z = (int(s,16) for s in line.split()[1:])
        lift[tick] = z

h, count = 0x811C9DC5, 0
with (out / 'duel.csv').open() as f:
    for row in csv.DictReader(f):
        tick = int(row['tick'])
        if int(row['slot'])==0 and 0xA70 <= tick < 0xAB0:
            for v in [int(row[k]) for k in ('x','y','z','facing','target')] + [lift.get(tick, 0), pose[tick]]:
                h = ((h ^ v) * 16777619) & 0xFFFFFFFF
            count += 1
assert count==64
print(f'{count} resume ticks, victim: {h:08x}, airborne draws: {len(lift)}')
