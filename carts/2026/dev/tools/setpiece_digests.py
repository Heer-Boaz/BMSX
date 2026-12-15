"""Recompute the original task-entry inputs and frame-end observations from --trace-out."""
import argparse
import csv
import json
from pathlib import Path
from service_digests import fold, records, swapped


def observe(path):
    events = list(records(path, {'STATE','TAKE','MOVE','RUN','FLIGHT','PICK','PAIR','SINGLE','OPTION'}))
    controller = next(e for e in events if e[0] == 'STATE' and e[2] == 0x17578)
    start, spot = controller[1], controller[6]
    dispatch = next(e for e in events if e[1] >= start and e[0] in ('TAKE','STATE') and e[2] in (0x17796,0x17648))
    actor = dispatch[3]
    slot = (actor - 0x40f568) // 256
    run = next(e for e in events if e[0]=='RUN' and e[1]>dispatch[1] and e[2]==actor)
    placed = next(e[1] for e in events if e[1]>=run[1] and e[0] in ('TAKE','MOVE') and e[2] in (0x1786e,0x17b28,0x1308c))
    award = next(e for e in events if e[0]=='TAKE' and e[2]==0x8578 and e[1]==run[1] and e[3]==actor)
    release = next(e for e in events if e[0]=='TAKE' and e[1]>=placed and e[2]==0x846a and e[3]==actor)
    whistle = next(e[1] for e in events if e[0]=='STATE' and e[1]>=placed and e[2]==0x17a6c)
    roll = next((e[-1] for e in events if e[0] in ('TAKE','MOVE') and placed<=e[1]<=release[1] and e[2] in (0x17906,0x17bd0,0x131e4)),0)
    # The other field and keeper tasks, bench and officials own the other
    # RNG calls. The isolated actor test takes the word BEFORE its decision.
    with (path/'setpiece.csv').open() as f:
        actors={(int(r['tick']),int(r['slot'])): {k:int(v) for k,v in r.items()} for r in csv.DictReader(f)}
    with (path/'frames.csv').open() as f:
        frames={int(r['tick']):{k:int(v) for k,v in r.items()} for r in csv.DictReader(f)}
    approach=0x811c9dc5
    for t in range(run[1],placed):
        r=actors[t,slot];approach=fold(approach,[r[k] for k in ('x','y','facing')])
    candidates=[]
    aim=next((e[1] for e in events if e[0]=='PICK' and e[-2]==0x1793e and placed<=e[1]<=whistle),0)
    for tick in (dispatch[1],aim):
        if not tick or (slot%11==10): continue
        row=[]
        for e in events:
            if e[0]=='OPTION' and e[1]==tick:
                _,_,i,flags,x,y=e
                row.extend((x,y,int(0<flags<32768)))
        assert len(row)==30, '177b0: ten field slots per choice'
        candidates.append(row)
    commands=[];old=-1
    for t in range(placed,whistle+1):
        command=actors[t,slot]['command'] & 63
        if command!=old:commands.append([t,command]);old=command
    before=next(e for e in events if e[0]=='FLIGHT' and e[1]==placed-1)
    flight={e[1]:e for e in events if e[0]=='FLIGHT'}
    h=0x811c9dc5
    for t in range(release[1],release[1]+6):
        e=flight[t];f=frames[t]
        h=fold(h,[*(swapped(v) for v in e[2:5]),f['vz'],f['speed'],f['heading'],f['ball_flags']])
    # A keeper's 131ba run-up has a latched graphic angle. Its separate
    # facing word also consumes 2f7a's sprite-list D1; keep this open
    # register comparison distinct from footwork and visible composites.
    singles={e[1] for e in events if e[0]=='SINGLE' and e[2]==actor}
    facing=stance=0x811c9dc5
    for t in range(placed,release[1]+1):
        r=actors[t,slot];stance=fold(stance,[r['x'],r['y']])
        if slot%11!=10 or t not in singles: stance=fold(stance,[r['facing']])
        else: facing=fold(facing,[r['facing']])
    pose=0x811c9dc5
    for e in events:
        if e[0] in ('PAIR','SINGLE') and e[2]==actor and placed<=e[1]<=release[1]:
            pose=fold(pose,e[3:-1])
    receive=next(r for (t,i),r in actors.items() if t>release[1] and i==0 and r['ball_flags']&0x8000)
    f=actors[release[1],slot]
    return dict(stop=start,spot=spot,slot=slot,owner=(award[-2]-0x40f568)//256,flags=award[-3],
        entry=run[1],fx=swapped(run[5]),fy=swapped(run[6]),facing=run[7],placed=placed,
        fractional=[v>>16 for v in before[2:5]],roll=roll,whistle=whistle,release=release[1],
        land=[f[k] for k in ('land_x','land_y')],approach=approach,stance=stance,keeper_run_facing=facing,pose=pose,flight=h,
        first=[receive['tick'],(receive['owner']-0x40f568)//256],commands=commands,picks=candidates)


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('capture',nargs='+',type=Path)
    print(json.dumps({p.name:observe(p) for p in ap.parse_args().capture},indent=2))
