"""Verify the World card controller, EN packets and actual oscillator attacks.

A cold match supplies controller/packet lifetimes. An isolated command runs
past E9 to check every note, including the end the player can interrupt.
Neither trace is an asset source.
"""
import argparse
from collections import defaultdict
import csv
from pathlib import Path
import numpy as np
from source_music_onsets import ref, parse_driver, audit_roms, reconstruct
from en_score import tracks, events

# ES5505 sample attack accumulator per preset. EXIT's two percussion
# strips share program 54; FOUL uses a different kit (57). 45 has three layers.
LAYERS={
    9:{0x57:(1,(0x1b01da7f,0x075a287f,0x0661fe7f)),0x54:(1,(0x1d09127f,)),
       0x3c:(2,(0x15d07000,)),0x2f:(2,(0x03180800,0x1046c000,0x10706400,0x1029ae00,0x0fe27000)),
       0x29:(2,(0x0303b600,0x0f19ea00)),0x45:(3,(0x01293c00,0x06b2f000))},
    10:{0x54:(1,(0x00a9e87f,0x02ac2e7f,0x065c4c7f,0x075a287f,0x0f6d907f,0x175a527f,0x1d09127f,0x1d24b07f)),
        0x3c:(2,(0x15d07000,)),0x18:(2,(0x1ef63000,0x1efa2e00,0x1efe3400,0x1f003600,0x1f023800,0x1f063a00,0x1f0a4400,0x1f0c4800)),
        0x29:(2,(0x0303b600,0x0f19ea00)),0x4e:(2,(0x1841d400,0x1870f800))},
}


def read_csv(path):
    with path.open() as stream: return list(csv.DictReader(stream))


def source_keys(en, seq, probe):
    notes=defaultdict(list)
    for _,tempo,strip,data in tracks(en,seq):
        program=strip[1]
        for tick,op,x,y in events(data):
            if op==0xd9: program=y
            if op<0x58: notes[program].append(tick)
    patch={a:p for p,(_,accs) in LAYERS[seq].items() for a in accs}
    rows=[r for r in read_csv(probe/'effects.csv') if r['bank']=='7' and int(r['frame'])>=650]
    actual=defaultdict(list)
    for r in rows: actual[patch[int(r['acc9'])]].append(float(r['time']))
    first=float(rows[0]['time'])
    worst=0.
    for p,t in notes.items():
        expected=np.repeat(sorted(t),LAYERS[seq][p][0])
        observed=np.array(actual[p])-first
        assert len(expected)==len(observed),(p,len(expected),len(observed))
        error=(observed-(expected-2)*60/(96*tempo))*1000
        worst=max(worst,float(np.max(np.abs(error))))
    assert worst<35,worst
    print(f'EN {seq:02x}: {sum(map(len,notes.values()))} keys, {len(rows)} ES attacks, maximum onset error {worst:.2f} ms; no second pass.')


def transports(world):
    packets=read_csv(world/'packets.csv')
    debug=[r.split() for r in (world/'debug.log').read_text().splitlines() if r and not r.startswith('>')]
    previous=None
    windows=[]
    for i,r in enumerate(packets):
        if r['packet'] in ('8109','810a'):
            seq=r['packet'][2:];t=int(r['tick']);cue=0x65 if seq=='09' else 0x66
            assert previous is None and packets[i+1]['packet']=='86'+seq+'67'
            assert ['PLAY',f'{t:X}',f'{cue:X}','1AFA4' if seq=='09' else '1B10A'] in debug
            if seq=='09':
                assert any(x[:2]==['YELLOW',f'{t:X}'] for x in debug)
                assert ['VOICE',f'{t+40:X}','3','23CEE'] in debug
            else:
                assert ['VOICE',f'{t+40:X}','4D','23CEE'] in debug
                red=next(i for i in range(len(debug)-1,-1,-1) if debug[i][0]=='RED' and int(debug[i][1],16)<t)
                assert any(x[0]=='VOICE' and x[2]=='6' and int(x[1],16)<t for x in debug[red:])
            previous=r
        elif r['packet'] in ('8209','820a'):
            seq=r['packet'][2:];t=int(r['tick'])
            assert previous and previous['packet']=='81'+seq and packets[i-1]['packet']=='86'+seq+'00'
            assert ['STOP',f'{t:X}','65' if seq=='09' else '66','1AFFA' if seq=='09' else '1B18E'] in debug
            if seq=='09': assert t-int(previous['tick'])==309
            else: assert any(x[:2]==['EXIT',f'{t:X}'] for x in debug)
            assert any(x[:2] in (['RESTART',f'{t+30:X}'],['PENALTY',f'{t+31:X}']) for x in debug)
            windows.append((int(seq,16),float(previous['time']),float(r['time'])))
            previous=None
    assert [s for s,_,_ in windows[:3]]==[9,9,10]
    return windows


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for a in ('rom','foul','exit','factory','cheers'): p.add_argument(a,type=Path)
    a=p.parse_args()
    spec=parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(),['intcup94'])['intcup94']
    spec['regions']=[r for r in spec['regions'] if r['name']=='taito_en:audiocpu']
    chips,audit=audit_roms([a.rom],'intcup94',specification=spec);assert audit['valid']
    en=reconstruct(chips,spec)[0]['taito_en:audiocpu']
    for seq,probe in ((9,a.foul),(10,a.exit)):source_keys(en,seq,probe)
    for enabled,path in ((False,a.factory),(True,a.cheers)):
        windows=transports(path);packets=read_csv(path/'packets.csv')
        for line in (path/'debug.log').read_text().splitlines():
            if line.startswith('RED '):
                red=int(line.split()[1],16)
                caption=[p['packet'] for p in packets if int(p['tick'])==red+124 and p['packet'][:2] in ('81','86')]
                assert caption==(['812f','862f42','812c','862c3a','812d','862d30'] if enabled else [])
                walk=next(i for i,p in enumerate(packets) if int(p['tick'])>red and p['packet']=='810a')
                stops=[p['packet'] for p in packets[:walk] if p['tick']==packets[walk]['tick'] and p['packet']=='822f']
                assert stops==(['822f'] if enabled else [])
        print('CHEERS',enabled,'complete card transports',[(s,round(b-a,3)) for s,a,b in windows])
