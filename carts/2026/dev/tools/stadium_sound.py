"""World KANSEI sequencer instruments: a single filtered loop for each stand."""
import json
import struct
from music_bank import write_score
from en_score import tracks, events
from sound_bank import gain_q12, instrument

# EN patch, sample-directory entry, programmed control/K1/K2 and the
# ES5505 mixer level for each of the World 86h volume operands in this strip.
# Isolated 81/86 commands, including successive ball-zone changes.
MIX = {
    7: (0,0x30c,0xffb0,0xff00,{0:35,58:177,61:182,70:188,75:192,81:195}),
    10:(8,0xb0c,0xffb0,0xffb0,{48:184,52:190,56:195,61:202,68:207,75:212}),
    8: (2,0xb0c,0xffb0,0xffb0,{76:213,64:204}),
    9: (4,0xb0c,0xffb0,0xffb0,{66:206}),
}


def pack_stands(program,regions,out,instruments):
    en,region=regions['taito_en:audiocpu'],regions['taito_en:ensoniq']
    commands=(*range(0x3c,0x40),*range(0x6a,0x77))
    strips={}
    channels = {0x2c: 'terrace', 0x2d: 'play', 0x2e: 'cheer', 0x2f: 'break'}
    presets = [None] * max(commands)
    for cue in commands:
        p,=struct.unpack_from('>I',program,0x7f948+4*cue)
        kind=program[p]
        if kind==0:
            seq,volume=program[p+1:p+3]
        else:
            assert program[p:p+4]==bytes((3,4,4,0x86))
            seq,volume=program[p+4:p+6]
        if seq not in strips:
            (_,tempo,_,track),=tracks(en,seq)
            attacks=[]
            for pulse,op,x,y in events(track):
                if op==0xd9:patch=y
                if op==0xe9 or op<0x58:
                    assert op==0xe9 or op==39 and x==125
                    attacks.append(pulse*60*44100//(96*tempo))
            index,control,_,_,_=MIX[patch]
            attack,start,end=instrument(region,en,2,index)
            voice=instruments.add(5,632,attack&~511,start&~31,end&~31,control)
            # Each attack replaces its predecessor. The final time is E9.
            name = 'crowd_' + channels[seq]
            notes = [(at, voice, end - at, 4096, 0x40004000)
                     for at, end in zip(attacks, attacks[1:])]
            write_score(out, name, notes, priority=4, release=0)
            strips[seq] = (name, patch)
        name, patch = strips[seq]
        presets[cue - 1] = dict(channel=channels[seq], gain=gain_q12(MIX[patch][4][volume]),
                                audio={'$asset': 'audio:' + name})
    (out / 'stands.json').write_text(json.dumps(presets) + '\n')
