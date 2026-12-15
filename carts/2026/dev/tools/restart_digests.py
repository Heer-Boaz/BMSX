"""Hash frame-end words and CPU draw submissions observed in the original World 2.2O ROM."""
import argparse
import csv
import json
from pathlib import Path


def fold(h, *words):
    for word in words:
        h = ((h ^ word) * 16777619) & 0xffffffff
    return h


def observe(path):
    tags = {tag: [] for tag in ('SCENE', 'HOME', 'POSEFRAME', 'SPOT', 'DISPLAY', 'PLAY', 'BENCHDRAW', 'STAFFDRAW')}
    for line in (path / 'debug.log').read_text().splitlines():
        fields = line.split()
        if fields and fields[0] in tags:
            tags[fields[0]].append(tuple(int(word, 16) for word in fields[1:]))
    start, owner, kind, _, _ = tags['SCENE'][0]
    slot = (owner - 0x40f568) // 256
    # In the row the centre player starts task 7 at 24ffc, not 2505c.
    # Both branches fetch his home immediately afterwards.
    back = next(t for t, actor, *_ in tags['HOME'] if actor == owner)
    spot = tags['SPOT'][0][0]
    display = next(t for t, _, caller in tags['DISPLAY'] if caller == 0x17288)
    play = tags['PLAY'][0][0]
    prime = 0x811c9dc5
    run = gesture = lens = pan = centre = homes = prime
    with (path / 'restart.csv').open() as f:
        for record in csv.DictReader(f):
            t, i = int(record['tick']), int(record['slot'])
            if t > play:
                break
            if t == play and i % 11 != 10:
                homes = fold(homes, int(record['x']), int(record['y']))
            if i != slot or t < start:
                continue
            if t < back:
                run = fold(run, int(record['x']), int(record['y']), int(record['facing']))
                lens = fold(lens, int(record['tilt']), int(record['focus']))
                pan = fold(pan, int(record['panx']), int(record['pany']))
            elif t < back + 64:
                centre = fold(centre, int(record['ball_x']), int(record['ball_y']), int(record['tilt']), int(record['focus']))
    poses = [(t, frame) for t, actor, frame in tags['POSEFRAME'] if actor == owner and start <= t < back]
    for t, frame in poses:
        gesture = fold(gesture, t, frame)
    draws = {}
    for key, base in [('BENCHDRAW', 0x412340), ('STAFFDRAW', 0x412400)]:
        h, count = prime, 0
        for t, actor, frame in tags[key]:
            if start <= t <= play:
                h = fold(h, t, (actor - base) // 32, frame)
                count += 1
        draws[key] = {'count': count, 'hash': f'{h:08x}'}
    with (path / 'frames.csv').open() as f:
        touch = next(row for row in csv.DictReader(f) if int(row['tick']) == play + 1)
    return dict(kind=kind, scorer=f'{owner:06x}', scene=start, back=back, spot=spot, display=display,
                play=play, pose_first=poses[0][0], pose_last=poses[-1][0], pose_count=len(poses),
                fnv32={k: f'{v:08x}' for k, v in [('run', run), ('gesture', gesture), ('lens', lens),
                           ('pan', pan), ('centre64', centre), ('homes20', homes)]}, draws=draws,
                touch={k: int(touch[k]) for k in ('tick', 'owner', 'ball_flags', 'x', 'y', 'heading', 'speed', 'vz')})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', nargs='+', type=Path)
    print(json.dumps({p.name: observe(p) for p in parser.parse_args().capture}, indent=2))
