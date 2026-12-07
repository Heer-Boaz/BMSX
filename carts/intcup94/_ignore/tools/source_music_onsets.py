"""Check the score reader against every actual ES attack on four natural F3 repeats.

The independent oscillator keygroups below are observations of the seven
individual EN presets. They classify reference output; the game and its
asset compiler never consume this file.
"""
import argparse
import csv
from pathlib import Path
import struct
import sys
import numpy as np
from en_score import tracks, events

ref=Path(__file__).resolve().parents[3]/'powergoal/_ignore/reference'
sys.path[:0]=[str(ref),str(ref/'tools')]
from powergoal.roms import audit_roms, reconstruct
from update_manifest import parse_driver

# Preset: (oscillators per key, attack accumulators in ES word.Q9).
LAYERS={
    81:(1,(0x1b01da7f,0x1b77d800,0x1d24b07f,0x1d5fe87f,0x1d9c2a7f,0x00a9e87f)),
    60:(2,(0x15d07000,)),
    23:(2,(0x1a000800,0x1a00ac00,0x0d345600,0x0d57e600)),
    78:(2,(0x1841d400,0x1870f800)),
    47:(2,(0x1046c000,0x10706400,0x108bba00,0x10bdae00,0x03180800)),
    41:(2,(0x0303b600,0x0f19ea00)),
    84:(1,(0x1d09127f,0x075a287f,0x0f6d907f)),
}


def compare(rom,probe):
    spec=parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(),['intcup94'])['intcup94']
    spec['regions']=[r for r in spec['regions'] if r['name']=='taito_en:audiocpu']
    chips,audit=audit_roms([rom],'intcup94',specification=spec);assert audit['valid']
    regions,_=reconstruct(chips,spec);en=regions['taito_en:audiocpu']
    track=0x120000+struct.unpack_from('>I',en,0x120014)[0]
    clock=track+struct.unpack_from('>I',en,track+4)[0]
    pulses,=struct.unpack_from('>H',en,clock+6)
    authored={}
    for _,tempo,strip,data in tracks(en,3):
        notes=authored[strip[1]]=[]
        for at,op,x,y in events(data):
            if op==0xd9: program=y
            if op<0x58:
                assert program==strip[1]
                notes.append(at)
    with (probe/'effects.csv').open() as f:
        rows=[r for r in csv.DictReader(f) if r['bank']=='7']
    first=float(rows[0]['time']);first_pulse=min(v[0] for v in authored.values())
    clock=60/(96*tempo);loop=pulses*clock
    accs={acc:patch for patch,(_,addresses) in LAYERS.items() for acc in addresses}
    actual={patch:[] for patch in LAYERS}
    for r in rows:
        t=float(r['time'])-first
        if t>=4*loop-.017: break
        actual[accs[int(r['acc9'])]].append(t)
    for patch,notes in authored.items():
        expected=np.array([(n-first_pulse+j*pulses)*clock for j in range(4) for n in notes])
        expected=np.repeat(expected,LAYERS[patch][0])
        assert len(actual[patch])==len(expected)
        error=(actual[patch]-expected)*1000
        print(f'{patch:02x}: {len(notes)} keys/period, {len(expected)} ES attacks, '
              f'min/median/max from score {min(error):.2f}/{np.median(error):.2f}/{max(error):.2f} ms')
        assert abs(error).max()<32
    print('All four periods:',sum(map(len,actual.values())),'original oscillator attacks')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('rom',type=Path);p.add_argument('probe',type=Path)
    a=p.parse_args();compare(a.rom,a.probe)
