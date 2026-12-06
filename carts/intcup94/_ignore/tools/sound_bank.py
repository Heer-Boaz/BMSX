"""Pack fixed, forward World one-shots. Never reads a mixed recording or a match trace."""

import csv
from pathlib import Path
import struct
import wave

from powergoal.audio import CLOCK_HZ, preview_voice


def pack_effects(program, regions, out):
    region = regions['taito_en:ensoniq']
    effects = bytearray()
    with Path(__file__).with_name('effects.csv').open() as stream:
        notes = csv.DictReader(stream)
        for row in notes:
            cue, half, index, bank, pitch, acc, start, end, control, volume, k1, k2, active = map(int, row.values())
            descriptor, = struct.unpack_from('>I', program, 0x7f948 + 4*cue)
            assert program[descriptor] == 2 and control == 0xd04 and active == 31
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
            with wave.open(str(out/f'ic_sfx_{cue:02x}.wav'), 'wb') as wav:
                wav.setparams((1,2,rate,0,'NONE','not compressed'))
                wav.writeframes(filtered)
            # ES5505 compute_tables(8,4,4). One common output gain for
            # this F3 bus, calibrated against eight isolated MAME DAC events
            # (not an independent normalization of each instrument).
            level = ((16+(volume & 15))<<11) >> (16-(volume>>4))
            effects.extend(struct.pack('<HH', cue, (5*level+128)//256))
    (out/'ic_oneshots.bin').write_bytes(effects)
