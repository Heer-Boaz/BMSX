"""Build ROM-resident instruments and finite World APU scores, never mixed recordings."""
import csv
from pathlib import Path
import struct
import subprocess
import tempfile
import wave

from powergoal.audio import CLOCK_HZ, preview_voice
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


def finite_voice(region, bank, pitch, acc, start, end, k1, k2):
    # M19's ES5505 phase integrator, including the fractional first fetch.
    frames = (2*(end-acc))//pitch+1
    note = dict(accumulator_raw_9=acc, start_raw_9=start, end_raw_9=end, bank_register=bank,
                frequency=pitch, initial_direction='forward', loop_mode='none', active_last=31)
    native = CLOCK_HZ // 512
    pcm, rate, truncated = preview_voice(region, note, (frames+1)/native)
    assert not truncated and len(pcm)==2*frames
    state = [0]*4
    filtered = bytearray(len(pcm))
    cutoffs = (k1>>4, k1>>4, k1>>4, k2>>4)
    for n, (value,) in enumerate(struct.iter_unpack('<h', pcm)):
        for j,k in enumerate(cutoffs):
            delta = (value-state[j])*k
            value = state[j] + ((delta+(4095 if delta<0 else 0))>>12)
            state[j] = value
        struct.pack_into('<h', filtered, 2*n, value)
    return filtered,rate


def write_voice(path,pcm,rate,rest=0):
    with wave.open(str(path), 'wb') as wav:
        wav.setparams((1,2,rate,0,'NONE','not compressed'))
        wav.writeframesraw(bytes(2*rest))
        wav.writeframes(pcm)


def released_note(machine,env,cue,gate,pcm,rate):
    # This PF program always releases the note 82 arcade ticks after key-on.
    # The longer DOUBLE sample is still speaking at that point. Take the
    # EN's actual logarithmic volume steps, NOT an arbitrary linear fade or
    # any DAC audio. Other, shorter one-shots end on their own ES END field.
    import numpy as np
    with tempfile.TemporaryDirectory(prefix='intcup94-note-') as name:
        work=Path(name)
        subprocess.run([*machine,'-sound','none','-autoboot_script',str(Path(__file__).with_name('probe_sound.lua').resolve()),
                        '-seconds_to_run','20'],cwd=work,check=True,env={**env,'IC94_OUT':name,'IC94_COMMANDS':f'{cue:x}',
                        'IC94_NOTE_GATE':str(gate),'IC94_END_FRAME':str(650+gate+32)})
        steps=list(struct.iter_unpack('<IB',(work/'levels.bin').read_bytes()))
    assert rate==CLOCK_HZ//512 and steps[0][0]==0 and steps[-1][1]==0
    data=np.frombuffer(pcm,'<i2')[:steps[-1][0]].copy()
    level=gain_q12(steps[0][1])
    for (begin,vol),(end,_) in zip(steps,steps[1:]):
        if vol!=steps[0][1]:
            data[begin:end]=np.rint(data[begin:end].astype(np.int32)*gain_q12(vol)/level).astype('<i2')
    return data.tobytes()


def pack_effects(program, regions, out, machine, env):
    region, en = regions['taito_en:ensoniq'], regions['taito_en:audiocpu']
    scores, prefixes = {}, {}
    with Path(__file__).with_name('effects.csv').open() as stream:
        for row in csv.DictReader(stream):
            cue,half,index,bank,pitch,acc,start,end,control,vol,k1,k2,active = map(int,row.values())
            descriptor, = struct.unpack_from('>I',program,0x7f948+4*cue)
            assert program[descriptor]==2 and control in (0xd04,0xf04) and active==31
            assert instrument(region,en,half,index)==(acc,start,end)
            wave_key = (bank,pitch,acc,start,end,k1,k2,cue if cue==0x4a else 0)
            prefixes[wave_key]=0
            scores[cue]=[(0,wave_key,vol)]

    tones = {}
    with Path(__file__).with_name('score_tones.csv').open() as stream:
        for row in csv.DictReader(stream):
            patch,key,vel,lane_gain,song_gain,volume,pitch,bank,half,index = map(int,row.values())
            tones[patch,key,vel,lane_gain,song_gain] = (
                (bank,pitch,*instrument(region,en,half,index),0xfbf0,0xfbf0,0), volume)
    for cue in (0x7e,0x7f,*range(0x88,0x8f),0x90,0x91,0x92,0x95,0x96):
        descriptor, = struct.unpack_from('>I',program,0x7f948+4*cue)
        kind,seq,volume = program[descriptor:descriptor+3]
        assert kind==0
        notes = []
        for tempo,strip,track in tracks(en,seq):
            patch = strip[1]
            for at,op,x,y in events(track):
                if op==0xd9:
                    patch=y
                elif op!=0xe9:
                    wave_key,gain=tones[patch,op,x,strip[2],volume]
                    notes.append((at,wave_key,gain))
        # The audio timer, not vblank, determines the gaps. A finite cue
        # can launch all its voices together, seeking past unused rest in
        # each source. No polling and no PCM duplication for the echoes.
        first=min(n[0] for n in notes)
        score=[]
        for at,wave_key,gain in sorted(notes):
            ms=(at-first)*60000//(96*tempo)
            delay=(ms*(CLOCK_HZ//512)+500)//1000
            prefixes[wave_key]=max(prefixes.get(wave_key,0),delay)
            score.append((delay,wave_key,gain))
        scores[cue]=score

    wave_ids={}
    for i,(key,prefix) in enumerate(prefixes.items()):
        wave_ids[key]=i
        pcm,rate=finite_voice(region,*key[:-1])
        if key[-1]: pcm=released_note(machine,env,key[-1],82,pcm,rate)
        write_voice(out/f'ic_note_{i:02x}.wav',pcm,rate,prefix)
    data=bytearray(struct.pack('<H',len(wave_ids)))
    for cue,notes in sorted(scores.items()):
        data+=struct.pack('<2H',cue,len(notes))
        for delay,key,gain in notes:
            data+=struct.pack('<3H',wave_ids[key],gain_q12(gain),prefixes[key]-delay)
    (out/'ic_voices.bin').write_bytes(data)
