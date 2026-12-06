"""Compile finite World voices and the two-track special-shot shouts from the ROM."""

import csv
from pathlib import Path
import struct
import wave

from powergoal.audio import CLOCK_HZ, preview_voice


def gain_q12(volume):
    # ES5505 compute_tables(8,4,4); one calibrated gain for the F3 bus.
    level = ((16+(volume & 15))<<11) >> (16-(volume>>4))
    return (5*level+128)//256


def finite_voice(region, half, index, bank, pitch, acc, start, end, control, volume, k1, k2, active):
    assert control in (0xd04,0xf04) and active==31
    # The source directory has one pointer and a 12-character name per
    # instrument. The next 512K words select bit 28 of each Q9 address.
    base = half << 20  # byte address on the 16-bit bus
    entry = base + 2*(1 + 14*index)
    header = base + 2*int.from_bytes(region[entry:entry+4:2], 'big')
    attack, loop, stop = struct.unpack('>3I', region[header+4:header+28:2])
    half_bit = (half & 1) << 28
    assert (attack | half_bit, loop | half_bit, stop | half_bit) == (acc, start, end)
    # M19's ES5505 phase integrator (including the fractional first fetch).
    # The duration is computed from the instrument endpoints, never a trace.
    frames = (2*(end-acc))//pitch+1
    note = dict(accumulator_raw_9=attack|half_bit, start_raw_9=loop|half_bit,
                end_raw_9=stop|half_bit, bank_register=bank, frequency=pitch,
                initial_direction='forward', loop_mode='none', active_last=active)
    native = CLOCK_HZ // (16*(active+1))
    pcm, rate, truncated = preview_voice(region, note, (frames+1)/native)
    assert not truncated and len(pcm)==2*frames
    # All these controls select four low-pass poles. Truncate toward zero
    # as in ES5505 apply_filters; no filter runs per voice in game RAM.
    state = [0]*4
    filtered = bytearray(len(pcm))
    cutoffs = (k1>>4, k1>>4, k1>>4, k2>>4)
    for n, (value,) in enumerate(struct.iter_unpack('<h', pcm)):
        for j, k in enumerate(cutoffs):
            delta = (value-state[j])*k
            value = state[j] + ((delta+(4095 if delta<0 else 0))>>12)
            state[j] = value
        struct.pack_into('<h', filtered, 2*n, value)
    return filtered,rate


def write_voice(out,cue,pcm,rate,rest=0):
    with wave.open(str(out/f'ic_sfx_{cue:02x}.wav'), 'wb') as wav:
        wav.setparams((1,2,rate,0,'NONE','not compressed'))
        wav.writeframesraw(bytes(2*rest))
        wav.writeframes(pcm)


def pack_effects(program, regions, out):
    region = regions['taito_en:ensoniq']
    effects = bytearray()
    with Path(__file__).with_name('effects.csv').open() as stream:
        for row in csv.DictReader(stream):
            cue,*registers=map(int,row.values())
            descriptor,=struct.unpack_from('>I',program,0x7f948+4*cue)
            assert program[descriptor]==2
            pcm,rate=finite_voice(region,*registers)
            write_voice(out,cue,pcm,rate)
            effects+=struct.pack('<HH',cue,gain_q12(registers[8]))
    (out/'ic_oneshots.bin').write_bytes(effects)

    # These are type-0 *scores*, not type-2 commands. 16026 selects the
    # EN CPU directory at C20000. Two simultaneous tracks select the same
    # patch/key, with separate velocity and an initial rest on track two.
    # Compile that rest into the head of ONE shared source. APU START_SAMPLE
    # then dispatches both voices together without rounding to a video frame.
    en=regions['taito_en:audiocpu']
    directory=0x120000
    echoes=bytearray()
    with Path(__file__).with_name('shout_scores.csv').open() as stream:
        for row in csv.DictReader(stream):
            cue,*registers,patch,key,echo_volume=map(int,row.values())
            descriptor,=struct.unpack_from('>I',program,0x7f948+4*cue)
            kind,seq,vol=program[descriptor:descriptor+3]
            assert (kind,vol)==(0,0x73)
            score=directory+struct.unpack_from('>I',en,directory+4*seq)[0]
            lanes=struct.unpack_from('>II',en,score+8)
            starts=[]
            for lane,velocity in zip(lanes,(125,89)):
                p=score+lane
                length,=struct.unpack_from('>I',en,p)
                # The two bank selects, note, hold and E9 end are read
                # from each score lane (not from the mixed DAC waveform).
                assert length==26 and en[p+4:p+12]==bytes.fromhex('80e6000280d9007d')
                delay,ctl,zero,bank,now,note,vel,duration=en[p+12:p+20]
                assert (ctl,zero,bank,now,note,vel)==(0xd9,0,patch,0x80,key,velocity)
                assert en[p+24:p+26]==bytes.fromhex('80e9')
                starts.append(delay-0x80)
            assert starts[0]==0
            pcm,rate=finite_voice(region,*registers)
            # Default tempo 120, 96 pulses/quarter. Both instruments
            # reach their ROM endpoints before their score lanes stop.
            rest=(starts[1]*rate+96)//192
            write_voice(out,cue,pcm,rate,rest)
            echoes+=struct.pack('<4H',cue,gain_q12(registers[8]),rest,gain_q12(echo_volume))
    (out/'ic_echoes.bin').write_bytes(echoes)
