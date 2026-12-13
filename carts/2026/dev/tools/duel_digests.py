"""Fingerprint live 2.2O state from capture_match.py --route right --trace-kickoff (test expectations only)."""

import argparse
import csv
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('capture', type=Path)
out = parser.parse_args().capture
def fold(h, values):
    for value in values:
        h = ((h ^ value) * 16777619) & 0xFFFFFFFF
    return h

def records(name):
    with (out / name).open() as f:
        return [{k: int(v) for k, v in row.items()} for row in csv.DictReader(f)]

players = {(r['tick'], r['slot']): r for r in records('duel.csv')}
frames = {r['tick']: r for r in records('frames.csv')}
graphics = {}
for line in (out / 'debug.log').read_text().splitlines():
    if line.startswith('IC_DUEL_DRAW '):
        tick, address, graphic = map(lambda value: int(value, 16), line.split()[1:])
        graphics[tick, address] = graphic

for end in (0xA97, 0xABD):
    h = dict.fromkeys(('play', 'actors', 'poses', 'teams', 'official'), 0x811C9DC5)
    for tick in range(0xA40, end+1):
        ball = frames[tick]
        us = players[tick, 0]
        carrier = (ball['owner'] - 0x40F568) // 256
        h['play'] = fold(h['play'], [ball[k] for k in ('ball_flags','x','y','z','speed','heading','vz','scroll_x','scroll_y')]
                         + [carrier, us['selected']])
        for slot in (0,11):
            a = players[tick, slot]
            h['actors'] = fold(h['actors'], [a[k] for k in ('x','y','z','facing','target','dist','ball_angle')])
        if 0xA65 <= tick <= 0xA97:
            h['poses'] = fold(h['poses'], [graphics[tick,p] for p in (0x40F568,0x410068)])
        for slot in range(22):
            if slot % 11 != 10:
                a = players[tick,slot]
                h['teams'] = fold(h['teams'], [a[k] for k in ('x','y','facing','target','dist','ball_angle')])
        h['official'] = fold(h['official'], [us[k] for k in ('ref_x','ref_y','ref_face','rng')])
    print(f'{end-0xA40+1} ticks through {end:04x}: ' + ', '.join(f'{k}={v:08x}' for k,v in h.items()))
print(f'Original field-entry RNG input: {players[0x94d,0]["rng"]:04x}')
