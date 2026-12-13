"""Read the documented original runs. Print tick-by-tick test digests; never write cartridge inputs."""

import argparse
import csv
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('runs', type=Path, help='parent of the right/, shoot/ and pass/ MAME captures')
args = parser.parse_args()
for route, count in (('right', 6), ('shoot', 48), ('pass', 48)):
    with (args.runs / route / 'frames.csv').open() as stream:
        samples = [r for r in csv.DictReader(stream) if 2897 <= int(r['frame']) < 2897 + count]
    assert [int(r['tick']) for r in samples] == list(range(0xA65, 0xA65 + count))
    results = []
    for fields in (('ball_flags', 'x', 'y', 'z', 'speed', 'heading', 'vz'), ('scroll_x', 'scroll_y')):
        h = 0x811C9DC5
        for row in samples:
            for field in fields:
                h = ((h ^ int(row[field])) * 16777619) & 0xFFFFFFFF
        results.append(f'{h:08x}')
    print(f'{route}: {count} ticks; ball {results[0]}; camera {results[1]}')
