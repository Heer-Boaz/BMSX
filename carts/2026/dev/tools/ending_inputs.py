"""Reproduce the three ending exits with physical buttons on the paid release replay."""
import argparse
import gzip
import json
from pathlib import Path

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('out',type=Path)
p.add_argument('--paid',type=Path,default=Path(__file__).resolve().parents[1]/'replays/aftiteling-beker-input.json.gz')
p.add_argument('--film',type=int,choices=(1,2,3),default=3,
               help='ending chosen on this paid replay (the stored aftiteling replay chose 3)')
args=p.parse_args()
with (gzip.open(args.paid) if args.paid.suffix=='.gz' else args.paid.open()) as f:game=json.load(f)
paid=[r for r in game if 'event' in r]
entry,=[r['frame'] for r in game if r.get('description')=='staff roll']
title,=[r['frame'] for r in game if r.get('description')=='title after cup']
with gzip.open(Path(__file__).resolve().parents[1]/'replays/winstkaart-beker-input.json.gz') as f:
    loss=[r for r in json.load(f) if 'event' in r and r['frame']<952]
# Input events use host presentations. The game's own tick clock remains
# 1667875/28296 on the 49.76-Hz BMSX preset; neither clock is sped up.
start=222 if args.film==3 else 218

def press(tick):
    at=entry+round(tick*49.76*28296/1667875)
    return [dict(frame=f,event=dict(type='button',deviceId='keyboard:0',code='KeyX',down=d))
            for f,d in ((at,True),(at+4,False))]

for name,events,marks in [
    ('cup',paid,[(entry,'staff entrance'),(entry+800,'ending music'),(entry+2500,'sustained keys'),(entry+4540,'ending fade'),(title-150,'GAME OVER'),(title+60,'title')]),
    ('skip',paid+press(start+180),[(entry,'staff entrance'),(entry+330,'before skip'),(entry+590,'GAME OVER'),(entry+790,'title')]),
    ('late',paid+press(start+4950),[(entry,'staff entrance'),(entry+4350,'before skip'),(entry+4550,'GAME OVER'),(entry+4800,'title')]),
    ('loss',loss,[(1300,'first paid field'),(7300,'no continue'),(7570,'GAME OVER'),(10500,'attract')])]:
    inputs=sorted(events+[dict(frame=f,capture=True,description=s) for f,s in marks],key=lambda r:r['frame'])
    for suffix in ('','-quiet'):
        dest=args.out/(name+suffix);dest.mkdir(parents=True,exist_ok=True)
        (dest/'input.json').write_text(json.dumps(inputs,separators=(',',':')))
