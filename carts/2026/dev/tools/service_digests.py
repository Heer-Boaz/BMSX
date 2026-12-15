"""Extract keeper fixtures and offline comparison digests from --trace-service observations."""
import argparse
import csv
from collections import defaultdict
from pathlib import Path

def swapped(x):
    return ((x<<16)|(x>>16))&0xffffffff

def fold(h, values):
    for v in values:
        h=((h^v)*16777619)&0xffffffff
    return h

def records(out, tags):
    with (out / 'debug.log').open() as stream:
        for line in stream:
            words=line.split()
            if words and words[0] in tags:
                yield words[0],*(int(word,16) for word in words[1:])

def samples(out):
    keep,draw,ball,cam,issue={},{},{},{},defaultdict(list)
    for tag,t,*v in records(out, {'KEEP','DRAW','BALL','CAM','ISSUE'}):
        if tag=='KEEP':keep[t]=v
        elif tag=='DRAW':draw.setdefault(t,[]).append(v[0])
        elif tag=='BALL':ball[t]=v
        elif tag=='CAM':cam[t]=v
        else:issue[v[0]].append(t)
    # The airborne probe starts at the shot; other probes start at collection.
    start=issue[0x7b90][0] if issue[0x7b90] else min(keep)
    end=issue[0x12a34][0]
    with (out/'frames.csv').open() as stream:
        frames={int(f['tick']):f for f in csv.DictReader(stream) if start<=int(f['tick'])<end}
    setup=keep[start];b=ball[start];f=frames[start]
    fields=('speed','heading','ball_flags')
    inputs=(start,*map(swapped,setup[:2]),setup[3],setup[4],*map(swapped,b[:3]),b[3],*(int(f[k])for k in fields),setup[13],int(f['scroll_x']),int(f['scroll_y']),*cam[start][1:4])
    hk=hb=0x811c9dc5
    for t in range(start+1,end):
        k=keep[t];g=draw.get(t,[]);f=frames[t]
        if t in ball:b=ball[t]
        # While stopped the task retains D2-D4's fraction, but the
        # record's integer halves and speed remain writable by the keeper.
        values=[(int(f[k])<<16)|(v>>16) for k,v in zip(('x','y','z'),b[:3])]
        bv=[*values,int(f['vz']),*(int(f[k]) for k in fields),int(t not in ball)]
        kv=[*map(swapped,k[:3]),k[3],k[8],k[9],k[10]]
        kv.extend([len(g),*g])
        hk=fold(hk,kv);hb=fold(hb,bv)
        yield t,kv,bv,hk,hb,inputs

def field_rng(out):
    # ROLL contains the caller PC and its A2, not the result of the roll.
    # Only external reads *between two keeper decisions* can affect the latter.
    keeper=None
    pending=[];reads=[];published=None
    for tag,t,*v in records(out, {'ROLL','KEEP','ISSUE'}):
        if tag=='ISSUE' and v[0]==0x12a34:break
        if tag=='KEEP':published=t
        elif tag=='ROLL':
            actor,caller,word=v
            if caller in (0x126fa,0x1262e,0x12864):
                if keeper is None:keeper=actor;reads=[t,word]
                reads.extend(pending);pending.clear()
            elif keeper is not None and actor!=keeper:
                pending.append(t+(published==t))
    return reads

def regroup(out, end):
    # Compare in actor dispatch order, from its own lane assignment until
    # READY or the actual end of this restart. No later steps enter the hash.
    actors={}
    for tag,t,*v in records(out, {'LANE','PLACE','STEP','READY'}):
        if t>=end:break
        actor,*values=v
        if tag=='LANE':
            actors[actor]=([],False);continue
        if actor not in actors:continue
        rows,done=actors[actor]
        if done:continue
        if tag=='PLACE':rows.append((tag,[values[0]>>16,values[0]&65535]))
        elif tag=='STEP':rows.append((tag,values))
        else:
            rows.append((tag,values[:2]));actors[actor]=(rows,True)
    h=0x811c9dc5;steps=0;ready=0
    for rows,done in actors.values():
        for tag,values in rows:
            h=fold(h,values);steps+=tag=='STEP'
        ready+=done
    return len(actors),steps,ready,h

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('capture',type=Path);args=ap.parse_args()
    for t,k,b,hk,hb,start in samples(args.capture): pass
    print('input:',*(f'{x:x}' for x in start),f'; through {t:x}: keeper {hk:08x}, ball {hb:08x}')
    reads=field_rng(args.capture)
    if reads:print('RNG at first decision; external reads before subsequent decisions:',*(f'{x:x}' for x in reads))
    count,steps,ready,h=regroup(args.capture,t+1)
    if count:print(f'formation: {count} destinations, {steps} steps, {ready} arrived: {h:08x}')
