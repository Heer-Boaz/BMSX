"""Build ROM-resident instruments and finite World APU scores, never mixed recordings."""
import csv
import json
from pathlib import Path
import struct

from music_bank import write_score
from en_score import tracks, events


def gain_q12(volume):
    # ES5505 compute_tables(8,4,4); one calibrated gain for the F3 bus.
    level = ((16+(volume & 15))<<11) >> (16-(volume>>4))
    return (5*level+128)//256


def instrument(region, en, half, index):
    if half == -1:
        # The factory percussion bank has no directory on the sample bus:
        # its three full Q9 addresses are in the EN program itself (C1B452).
        return struct.unpack_from('>3I', en, 0x100000+index)
    base = half << 20
    entry = base + 2*(1+14*index)
    header = base + 2*int.from_bytes(region[entry:entry+4:2], 'big')
    return tuple(word | ((half&1)<<28) for word in struct.unpack('>3I', region[header+4:header+28:2]))


def pack_effects(program, regions, out, instruments):
    region, en = regions['taito_en:ensoniq'], regions['taito_en:audiocpu']
    scores = {}
    with Path(__file__).with_name('effects.csv').open() as stream:
        for row in csv.DictReader(stream):
            cue,half,index,bank,pitch,acc,start,end,control,vol,k1,k2,active = map(int,row.values())
            descriptor, = struct.unpack_from('>I',program,0x7f948+4*cue)
            assert program[descriptor]==2 and control in (0xd04,0xf04) and active==31
            assert instrument(region,en,half,index)==(acc,start,end)
            patch=instruments.add(bank,pitch,acc,start,end,control)
            # DOUBLE is released 82 arcade turns after key-on.
            gate=82*28296*44100//1667875 if cue==0x4a else 0
            scores[cue]=[(0,patch,gate,gain_q12(vol))]

    tones = {}
    with Path(__file__).with_name('score_tones.csv').open() as stream:
        for row in csv.DictReader(stream):
            patch,key,vel,lane_gain,song_gain,volume,pitch,bank,half,index = map(int,row.values())
            tones[patch,key,vel,lane_gain,song_gain] = (
                instruments.add(bank,pitch,*instrument(region,en,half,index),0), volume)
    for cue in (*range(0x88,0x8f),0x90,0x91,0x92,0x95,0x96):
        descriptor, = struct.unpack_from('>I',program,0x7f948+4*cue)
        kind,seq,volume = program[descriptor:descriptor+3]
        assert kind==0
        notes = []
        for _,tempo,strip,track in tracks(en,seq):
            patch = strip[1]
            for at,op,x,y in events(track):
                if op==0xd9:
                    patch=y
                elif op!=0xe9:
                    wave_key,gain=tones[patch,op,x,strip[2],volume]
                    notes.append((at,wave_key,gain))
        first=min(n[0] for n in notes)
        scores[cue]=[((at-first)*60*44100//(96*tempo),patch,0,gain_q12(gain))
                     for at,patch,gain in sorted(notes,key=lambda note:note[0])]

    # Cue ids are one-based in the dispatch table consumed by the game.
    sources = [None] * max(scores)
    for cue, notes in scores.items():
        name = f'cue_{cue:02x}'
        write_score(out, name, [(*note, 0x40004000) for note in notes], priority=2)
        sources[cue - 1] = {'$asset': 'audio:' + name}
    (out / 'effects.json').write_text(json.dumps(sources) + '\n')
