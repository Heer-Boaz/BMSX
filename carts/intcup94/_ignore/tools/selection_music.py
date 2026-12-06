"""Compile EN 03: a ROM score plus a reusable bank of individual stereo articulations.

The offline instrument bench feeds *one note* to the World EN firmware. Its
oscillator controls select and shape words from the private ES sample ROM.
It does not run the song, record cabinet audio or supply a playback timeline.
"""
import ctypes
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import wave

import numpy as np
from en_score import tracks, events
from sound_bank import gain_q12
from en_board_mix import mix_key, transfer
from powergoal.audio import CLOCK_HZ

TOOLS = Path(__file__).parent.resolve()
RATE = CLOCK_HZ // 512
PPQ = 96
PREFIX = 768  # one 49.76 Hz presentation plus the command submission window
VOICES = 14  # two independent cabinet effect voices remain available


def arrangement(en, seq):
    # EN C158a6: the conductor (directory +4) is distinct from the eight
    # instrument lanes (+8). Its E6 delay, NOT the last lane's E9, sets the bar loop.
    base = 0x120000
    score = base + struct.unpack_from('>I', en, base+8+4*seq)[0]
    conductor = score + struct.unpack_from('>I', en, score+4)[0]
    assert en[conductor+4:conductor+6] == b'\x80\xe6'
    length, = struct.unpack_from('>H', en, conductor+6)
    instruments = {}
    attacks, bent_lanes = [], set()
    for lane, (tempo, strip, data) in enumerate(tracks(en, seq)):
        program = strip[1]
        notes, wheels = [], []
        for tick, op, x, y in events(data):
            if op == 0xd9:
                program = y
            elif op == 0xb0:
                wheels.append((tick, y));bent_lanes.add(lane)
            elif op != 0xe9:
                assert op < 0x58
                notes.append((tick, program, op, x, y))
        for tick, program, key, x, y in notes:
            gate = ((x & 3) << 8) | y  # C148b2: two gate bits share the velocity byte.
            bend = 64
            gesture = []
            for at, val in wheels:
                if at <= tick:
                    bend = val
                # A released oscillator is still connected to its pitch wheel.
                elif at < tick + gate + PPQ:
                    gesture.append((at-tick, val))
            art = (lane, program, key, x, y, bend, tuple(gesture))
            if art not in instruments:
                instruments[art] = len(instruments)
            attacks.append((tick, lane, instruments[art]))
    return tempo, length, instruments, sorted(attacks), bent_lanes


def single_key(art):
    lane, patch, key, x, y, bend, gesture = art
    # Synthetic stimulus, no original bar or accompaniment. A long conductor
    # holds E9 out of reach, including during the note's release.
    events = [(2, 0xd9, 0, patch), (2, 0xb0, 0, bend), (2, key, x, y)]
    events.extend((2+at, 0xb0, 0, value) for at, value in gesture)
    body = bytearray(b'\x80\xe6\x00\x02')
    for i, (at, op, a, b) in enumerate(events):
        dt = events[i+1][0]-at if i+1<len(events) else 0
        body.extend((128+min(127, dt), op, a, b))
        if dt > 127:
            body.extend(struct.pack('>HH', 0x80e6, dt-127))
    body.extend(b'\x80\xe6\x40\x00\x80\xe9')
    # +0x2c auxiliary empty track; +4 conductor; +8..+24 performers.
    dirs = [0]*12
    dirs[11] = 48
    data = b'\x00\x00\x00\x06\x80\xe9'
    dirs[1] = 48+len(data)
    data += b'\x00\x00\x00\x0a\x80\xe6\x40\x00\x80\xe9'
    dirs[2+lane] = 48+len(data)
    data += struct.pack('>I', 4+len(body))+body
    dirs[0] = 48+len(data)
    return struct.pack('>12I', *dirs)+data


def pack_selection_music(program, regions, out, rom, mame):
    en = regions['taito_en:audiocpu']
    p, = struct.unpack_from('>I', program, 0x7f948+4*0x53)
    kind, seq, volume = program[p:p+3]
    assert kind == 0
    tempo, length, arts, attacks, bent = arrangement(en, seq)
    p, = struct.unpack_from('>I', program, 0x7f948+4*0x97)
    assert program[p:p+5] == bytes((3,7,7,0x89,seq))
    start, target, fade, fine = program[p+5:p+9]
    assert (start,target,fine)==(volume,0,0)
    with tempfile.TemporaryDirectory(prefix='intcup94-instruments-') as name:
        work = Path(name)
        with (work/'keys.bin').open('wb') as f:
            f.write(struct.pack('>BBHBBBB', seq, volume, len(arts), start, target, fade, fine))
            for art in arts:
                single = single_key(art)
                gate = ((art[3]&3)<<8) | art[4]
                # Wait for the real key-off plus two seconds of release before
                # sending STOP. No preceding or following key can enter this patch.
                frames = (gate*60*60 + PPQ*tempo-1)//(PPQ*tempo)+120
                f.write(struct.pack('>HH', len(single), frames)+single)
        env = dict(os.environ, SDL_AUDIODRIVER='dummy', SDL_VIDEODRIVER='dummy', QT_QPA_PLATFORM='offscreen')
        machine=[mame,'intcup94','-rompath',str(rom.resolve().parent),'-video','none','-nothrottle','-nosleep',
                 '-frameskip','0','-skip_gameinfo','-noplugins','-autoboot_delay','0','-inipath','.',
                 '-cfg_directory','.','-nvram_directory','.']
        subprocess.run([*machine,'-sound','none','-autoboot_script',str(TOOLS/'en_instrument.lua'),
                        '-seconds_to_run',str(60 + 8*len(arts))],cwd=work,env=env,check=True)
        kernels=transfer(work,machine,env,RATE)
        waves=render_keys(work,regions['taito_en:ensoniq'],arts,bent,tempo,kernels)
        # Last-to-next-loop tails compete for the same real voices. Bind all
        # key-ons once, at build time; a chord is never flattened to one sample.
        slots, perm, used = voice_slots(tempo, length, arts, attacks, waves)
        gains, boundaries = [], [0]
        # An instrument atlas in patch order, NOT in playback order. One
        # shared BADP seek table; the APU frame-count register ends each
        # independently pitched/gated note before the next key's prefix.
        with wave.open(str(out/'ic_selection_keys.wav'),'wb') as bank:
            bank.setparams((2,2,RATE,0,'NONE','not compressed'))
            for pcm, frames in zip(waves,used,strict=True):
                pcm=pcm[:frames]
                peak=int(np.abs(pcm).max())
                g=(peak+32766)//32767
                gains.append(g)
                bank.writeframesraw(bytes(4*PREFIX))
                bank.writeframesraw((pcm//g).astype('<i2').tobytes())
                boundaries.append(boundaries[-1]+PREFIX+len(pcm))
        slew = master_fade(work)
    # Absolute sample offsets within one conductor period. Preserve the
    # remainder across repeats, independent of BLua32 word rollover.
    den = PPQ*tempo
    loop, carry = divmod(length*60*44100, den)
    with (out/'ic_selection_music.bin').open('wb') as f:
        f.write(struct.pack('<9I',loop,carry,den,len(arts),len(attacks),PREFIX,RATE,
                            VOICES,len(slew)))
        for g in gains: f.write(struct.pack('<H',g))
        if len(arts)&1: f.write(b'\0\0')
        f.write(struct.pack(f'<{len(boundaries)}I',*boundaries))
        f.write(bytes(perm)+bytes((-len(perm))%4))
        for (tick, _, ix), slot in zip(attacks,slots,strict=True):
            f.write(struct.pack('<I',tick*60*44100//den | ix<<20 | slot<<28))
        for at, level in slew: f.write(struct.pack('<I',at | level<<19))
    print('selection music: BPM, loop pulses, articulations, attacks, slots, stereo frames:',
          tempo,length,len(arts),len(attacks),VOICES,sum(used)+len(arts)*PREFIX)


def render_keys(work, region, arts, bent, tempo, kernels):
    # No extra sample-ROM copy; Python owns it for the duration of the build.
    lib = work/'es_key.so'
    subprocess.run([os.environ.get('CC','cc'),'-std=c99','-O2','-fPIC','-shared',
                    str(TOOLS/'es_instrument.c'),'-o',lib],check=True)
    synth = ctypes.CDLL(str(lib)).es_key
    synth.argtypes = [ctypes.c_char_p,ctypes.c_uint,ctypes.c_void_p,ctypes.c_char_p,ctypes.c_size_t,ctypes.c_void_p]
    synth.restype = None
    d = (work/'oscillators.bin').read_bytes()
    records = np.frombuffer(d, dtype=[('at','<u4'),('slot','u1'),('reg','u1'),('word','<u2')])
    ends, = np.nonzero(records['slot']==255)
    assert len(ends)==len(arts) and ends[-1]==len(records)-1, 'incomplete isolated EN instrument bank'
    waves, transforms = [], {}
    gains=np.array([gain_q12(v) for v in range(256)],dtype=np.uint16)
    first = 0
    for art,last in zip(arts,ends,strict=True):
        if art[0] in bent:
            # Prove the source wheel window covers the ENTIRE oscillator
            # release, not just its notated gate. The DSP tail takes no FC.
            events=records[first:last]
            controls=events[events['reg']==0]
            gate=((art[3]&3)<<8)|art[4]
            for slot in np.unique(controls['slot']):
                off=controls[controls['slot']==slot][-1]
                assert off['word']&3 and int(off['at'])*PPQ*tempo <= (gate+PPQ)*60*RATE
        frames = int(records[last]['at'])
        ports = np.zeros((frames,8),dtype=np.int32)
        synth(region,len(region)//(2<<20)-1,gains.ctypes.data,d[8*first:8*(last+1)],int(last-first+1),ports.ctypes.data)
        pcm=mix_key(ports,kernels,transforms)
        first = last+1
        # Values below one output PCM unit round to silence at normal bus gain.
        audible, = np.nonzero(np.any(np.abs(pcm)>=4096, axis=1))
        waves.append(pcm[:audible[-1]+1].copy())
    return waves


def voice_slots(tempo, length, arts, attacks, waves):
    # The original has 32 oscillators; the APU has 16 stereo voices. The
    # two ES layers of one instrument share a stereo key, but NOT a voice
    # with another key. When full, reclaim the quietest *released tail*,
    # never a key held by the score. Rank on remaining peak bus amplitude.
    starts = [p*60*RATE//(PPQ*tempo) for p,_,_ in attacks]
    period = length*60*RATE//(PPQ*tempo)
    tails = [np.maximum.accumulate(np.abs(pcm).max(axis=1)[::-1])[::-1] for pcm in waves]
    gates = [(((x&3)<<8)|y)*60*RATE//(PPQ*tempo) for _,_,_,x,y,_,_ in arts]
    n = len(starts)
    keep = [len(waves[k]) for _,_,k in attacks]
    active = []
    for loop in range(3):
        for i, (_,_,key) in enumerate(attacks):
            at = loop*period+starts[i]-PREFIX
            active = [(j,s,k) for j,s,k in active if at<s+len(waves[k])]
            if len(active)==VOICES:
                _,j,s,k = min((int(tails[k][at-s]),j,s,k) for j,s,k in active if at>=s+gates[k])
                if loop>0: keep[j]=min(keep[j], at-s)
                active.remove((j,s,k))
            active.append((i,at+PREFIX,key))
    # Linear coloring is optimal for these intervals. Tails crossing E9
    # occupy the first slots at the left boundary. Return the permutation
    # taking those roles to their physical slots at the right boundary.
    intervals=[(s-PREFIX, s+d) for s,d in zip(starts,keep,strict=True)]
    left=intervals[0][0]
    crossing=[i for i,(_,end) in enumerate(intervals) if end-period>left]
    busy=[intervals[i][1]-period for i in crossing]+[left]*(VOICES-len(crossing))
    slots=[]
    for begin,end in intervals:
        slot=next(j for j,t in enumerate(busy) if t<=begin)
        busy[slot]=end;slots.append(slot)
    perm=[slots[i] for i in crossing]
    perm.extend(sorted(set(range(VOICES))-set(perm)))
    used=[0]*len(arts)
    for (_,_,k),d in zip(attacks,keep,strict=True): used[k]=max(used[k],d)
    return slots,perm,used


def master_fade(work):
    # Drive 89 on a flat sustained EN strip, not on the music. Its stereo
    # volume latch gives the normalized transfer curve for the APU mixer.
    raw=(work/'fader.bin').read_bytes()
    points=list(struct.iter_unpack('<IB',raw))
    initial=gain_q12(points[0][1])
    curve=[]
    for at,v in points:
        gain=gain_q12(v)*4096//initial
        if not curve or gain!=curve[-1][1]: curve.append((at,gain))
    assert curve[0]==(0,4096) and curve[-1][1]==0
    return curve
