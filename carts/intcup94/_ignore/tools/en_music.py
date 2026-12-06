"""Compile the World music scores and individual stereo instrument articulations.

The offline instrument bench feeds *one note* to the World EN firmware. Its
oscillator controls select and shape words from the private ES sample ROM.
For a one-shot, an independent original EN start measures just the first-attack
latency. The score events come from the ROM; no song audio or trace is packed.
"""
import ctypes
from itertools import groupby
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import wave

import numpy as np
from en_score import score_header, tracks, events
from sound_bank import gain_q12
from en_board_mix import mix_key, transfer
from powergoal.audio import CLOCK_HZ

TOOLS = Path(__file__).parent.resolve()
RATE = CLOCK_HZ // 512
PPQ = 96
PREFIX = 768  # one 49.76 Hz presentation plus the command submission window
# First two effect slots outside the score on both layouts; the field also
# retains its four crowd strips. The source program selects the track by cue.
SCORES = ((0x53, 'selection', 14), (0x65, 'foul', 10), (0x66, 'exit', 10))


def arrangement(en, seq):
    # EN C158a6: the conductor (directory +4) is distinct from the eight
    # instrument lanes (+8). Its E6 delay, NOT the last lane's E9, sets the bar loop.
    score, settings = score_header(en, seq)
    conductor = score + struct.unpack_from('>I', en, score+4)[0]
    assert en[conductor+4:conductor+6] == b'\x80\xe6'
    length, = struct.unpack_from('>H', en, conductor+6)
    repeat = bool(en[settings+1] & 2)
    instruments = {}
    attacks, bent_lanes = [], set()
    for lane, (tempo, strip, data) in enumerate(tracks(en, seq)):
        program = strip[1]
        notes, controls = [], []
        for tick, op, x, y in events(data):
            if op == 0xd9:
                program = y
            elif op in (0xb0, 0xb1):
                controls.append((tick, op, y))
                if op==0xb0: bent_lanes.add(lane)
            elif op != 0xe9:
                assert op < 0x58
                notes.append((tick, program, op, x, y))
        for tick, program, key, x, y in notes:
            gate = ((x & 3) << 8) | y  # C148b2: two gate bits share the velocity byte.
            # Preserve the lane's controls at key-on AND during release.
            # EXIT's bass sends B1 (modulation); it is not a rest or B0.
            initial = {0xb0:64}
            changes = []
            for at, op, val in controls:
                if at <= tick:
                    initial[op] = val
                elif op==0xb1 or at < tick + gate + PPQ:
                    # EXIT's modulated bass has a long second layer; retain
                    # the complete B1 strip rather than assuming wheel decay.
                    changes.append((at-tick, op, val))
            art = (lane, program, key, x, y, tuple(initial.items()), tuple(changes))
            if art not in instruments:
                instruments[art] = len(instruments)
            attacks.append((tick, lane, instruments[art]))
    return tempo, length, repeat, instruments, sorted(attacks), bent_lanes


def single_key(art):
    lane, patch, key, x, y, initial, changes = art
    # Synthetic stimulus, no original bar or accompaniment. A long conductor
    # holds E9 out of reach, including during the note's release.
    events = [(2, 0xd9, 0, patch), *((2, op, 0, v) for op, v in initial), (2, key, x, y)]
    events.extend((2+at, op, 0, value) for at, op, value in changes)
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


def pack_music(program, regions, out, rom, mame):
    en = regions['taito_en:audiocpu']
    env = dict(os.environ, SDL_AUDIODRIVER='dummy', SDL_VIDEODRIVER='dummy', QT_QPA_PLATFORM='offscreen')
    machine=[mame,'intcup94','-rompath',str(rom.resolve().parent),'-video','none','-nothrottle','-nosleep',
             '-frameskip','0','-skip_gameinfo','-noplugins','-autoboot_delay','0','-inipath','.',
             '-cfg_directory','.','-nvram_directory','.']
    with tempfile.TemporaryDirectory(prefix='intcup94-instruments-') as name:
        work = Path(name)
        kernels = transfer(work, machine, env, RATE)
        synth = compile_oscillator(work)
        volume_curve = np.array([gain_q12(v) for v in range(256)], dtype=np.uint16)
        for cue, stem, voices in SCORES:
            p, = struct.unpack_from('>I', program, 0x7f948+4*cue)
            kind, seq, volume = program[p:p+3]
            assert kind == 0
            fade = b''
            if cue == 0x53:
                p, = struct.unpack_from('>I', program, 0x7f948+4*0x97)
                assert program[p:p+5] == bytes((3,7,7,0x89,seq))
                fade = program[p+5:p+9]
                assert (fade[0],fade[1],fade[3]) == (volume,0,0)
            tempo,length,repeat,arts,attacks,bent = arrangement(en,seq)
            pack_score(work, machine, env, kernels, synth, volume_curve, regions['taito_en:ensoniq'], out, stem,
                       seq, volume, fade, tempo, length, repeat, voices, arts, attacks, bent)


def pack_score(work, machine, env, kernels, synth, volume_curve, region, out, stem,
               seq, volume, fade, tempo, length, repeat, voices, arts, attacks, bent):
    # Never assume a fixed gate-to-release length. Some layers of 3C keep
    # decaying seconds after their partner has stopped. Reobserve only keys
    # still audible at the end of their window, not the song or whole bank.
    forms = list(arts)
    waves = [None]*len(forms)
    pending = list(range(len(forms)))
    frames = []
    for _,_,_,x,y,_,changes in forms:
        span = max(((x&3)<<8)|y, changes[-1][0] if changes else 0)
        frames.append((span*3600 + PPQ*tempo-1)//(PPQ*tempo)+120)
    slew = []
    den = PPQ*tempo
    dispatch = 0
    probe = not repeat
    while pending:
        with (work/'keys.bin').open('wb') as f:
            f.write(struct.pack('>BBHBB', seq, volume, len(pending), len(fade), probe)+fade)
            for i in pending:
                single = single_key(forms[i])
                f.write(struct.pack('>HH', len(single), frames[i])+single)
        limit = 60+sum(frames[i]+10 for i in pending)//58
        subprocess.run([*machine,'-sound','none','-autoboot_script',str(TOOLS/'en_instrument.lua'),
                        '-seconds_to_run',str(limit)],cwd=work,env=env,check=True)
        if probe:
            first, = struct.unpack('<I', (work/'attack_clock.bin').read_bytes())
            dispatch = first - attacks[0][0]*60*44100//den
            probe = False
        if fade:
            slew = master_fade(work)
            fade = b''
        remaining = []
        for i,pcm in zip(pending,render_keys(work,region,[forms[i] for i in pending],bent,tempo,kernels,synth,volume_curve),strict=True):
            if pcm is None:
                frames[i]*=2
                remaining.append(i)
            else: waves[i]=pcm
        pending=remaining
    # Last-to-next-loop tails compete for the same real voices. Bind all
    # slot lifetimes once, at build time.
    key_count = len(attacks)
    waves, gates, attacks = instrument_chords(tempo, voices, arts, attacks, waves)
    slots, perm, used = voice_slots(tempo, length, repeat, voices, gates, attacks, waves)
    gains, boundaries = [], [0]
    # An instrument atlas in patch order, NOT in playback order. One
    # shared BADP seek table; the APU frame-count register ends each
    # independently pitched/gated note before the next key's prefix.
    with wave.open(str(out/f'ic_{stem}_keys.wav'),'wb') as bank:
        bank.setparams((2,2,RATE,0,'NONE','not compressed'))
        for pcm, frames in zip(waves,used,strict=True):
            pcm=pcm[:frames]
            peak=int(np.abs(pcm).max())
            g=(peak+32766)//32767
            gains.append(g)
            bank.writeframesraw(bytes(4*PREFIX))
            bank.writeframesraw((pcm//g).astype('<i2').tobytes())
            boundaries.append(boundaries[-1]+PREFIX+len(pcm))
    # Absolute sample offsets within one conductor period. Preserve the
    # remainder across repeats, independent of BLua32 word rollover.
    loop, carry = divmod(length*60*44100, den)
    if not repeat: loop, carry = 0, 0
    with (out/f'ic_{stem}_music.bin').open('wb') as f:
        f.write(struct.pack('<9I',loop,carry,den,len(waves),len(attacks),PREFIX,RATE,
                            voices,len(slew)))
        for g in gains: f.write(struct.pack('<H',g))
        if len(waves)&1: f.write(b'\0\0')
        f.write(struct.pack(f'<{len(boundaries)}I',*boundaries))
        f.write(bytes(perm)+bytes((-len(perm))%4))
        for (tick, _, ix), slot in zip(attacks,slots,strict=True):
            f.write(struct.pack('<I',(dispatch+tick*60*44100//den) | ix<<20 | slot<<28))
        for at, level in slew: f.write(struct.pack('<I',at | level<<19))
    print(stem, 'music: BPM, pulses, keys, patches, issued attacks, slots, stereo frames:',
          tempo,length,key_count,len(waves),len(attacks),voices,sum(used)+len(waves)*PREFIX, 'EN dispatch samples:',dispatch)


def compile_oscillator(work):
    # No extra sample-ROM copy; Python owns it for the duration of the build.
    lib = work/'es_key.so'
    subprocess.run([os.environ.get('CC','cc'),'-std=c99','-O2','-fPIC','-shared',
                    str(TOOLS/'es_instrument.c'),'-o',lib],check=True)
    synth = ctypes.CDLL(str(lib)).es_key
    synth.argtypes = [ctypes.c_char_p,ctypes.c_uint,ctypes.c_void_p,ctypes.c_char_p,ctypes.c_size_t,ctypes.c_void_p]
    synth.restype = ctypes.c_uint32
    return synth


def render_keys(work, region, arts, bent, tempo, kernels, synth, volume_curve):
    d = (work/'oscillators.bin').read_bytes()
    records = np.frombuffer(d, dtype=[('at','<u4'),('slot','u1'),('reg','u1'),('word','<u2')])
    ends, = np.nonzero(records['slot']==255)
    assert len(ends)==len(arts) and ends[-1]==len(records)-1, 'incomplete isolated EN instrument bank'
    transforms = {}
    first = 0
    for art,last in zip(arts,ends,strict=True):
        frames = int(records[last]['at'])
        ports = np.zeros((frames,8),dtype=np.int32)
        stopped=synth(region,len(region)//(2<<20)-1,volume_curve.ctypes.data,d[8*first:8*(last+1)],int(last-first+1),ports.ctypes.data)
        # A non-looping ES layer ends on phase crossing END, even when
        # the firmware never writes STOP. Include that path as well as key-off.
        if art[0] in bent:
            gate=((art[3]&3)<<8)|art[4]
            assert stopped*PPQ*tempo <= (gate+PPQ)*60*RATE, (art, stopped, gate)
        pcm=mix_key(ports,kernels,transforms)
        first = last+1
        if stopped==frames and np.abs(pcm[frames-2048:]).max(initial=0)>=4096:
            yield None
            continue
        # Values below one output PCM unit round to silence at normal bus gain.
        audible, = np.nonzero(np.any(np.abs(pcm)>=4096, axis=1))
        yield pcm[:audible[-1]+1].copy()


def instrument_chords(tempo, voices, arts, attacks, waves):
    # A key may not be stolen while held. The next key must also be able to
    # occupy a slot during its silent lead. When these intervals don't fit,
    # render only simultaneous keys of the SAME instrument lane as one
    # chord. Distinct times/lanes remain distinct PLAYs, not a sampled bar.
    gates = [(((x&3)<<8)|y)*60*RATE//(PPQ*tempo) for _,_,_,x,y,_,_ in arts]
    changes = []
    for pulse,_,key in attacks:
        at = pulse*60*RATE//(PPQ*tempo)
        changes.extend(((at-PREFIX,1),(at+gates[key],-1)))
    held = 0
    for _,delta in sorted(changes):
        held += delta
        if held > voices: break
    else:
        return waves, gates, attacks
    bank, holds, score, groups = [], [], [], {}
    for (pulse,lane), group in groupby(attacks, key=lambda a:a[:2]):
        chord = tuple(k for _,_,k in group)
        if chord not in groups:
            groups[chord] = len(bank)
            if len(chord) == 1:
                bank.append(waves[chord[0]])
            else:
                pcm = np.zeros((max(len(waves[k]) for k in chord),2), dtype=np.int32)
                for k in chord: pcm[:len(waves[k])] += waves[k]
                bank.append(pcm)
            holds.append(max(gates[k] for k in chord))
        score.append((pulse,lane,groups[chord]))
    return bank, holds, score


def voice_slots(tempo, length, repeat, voices, gates, attacks, waves):
    # Reclaim the quietest released tail, never a held key or chord.
    starts = [p*60*RATE//(PPQ*tempo) for p,_,_ in attacks]
    period = length*60*RATE//(PPQ*tempo)
    tails = [np.maximum.accumulate(np.abs(pcm).max(axis=1)[::-1])[::-1] for pcm in waves]
    keep = [len(waves[k]) for _,_,k in attacks]
    active = []
    for loop in range(3 if repeat else 1):
        for i, (_,_,key) in enumerate(attacks):
            at = loop*period+starts[i]-PREFIX
            active = [(j,s,k) for j,s,k in active if at<s+len(waves[k])]
            if len(active)==voices:
                _,j,s,k = min((int(tails[k][at-s]),j,s,k) for j,s,k in active if at>=s+gates[k])
                if loop>0 or not repeat: keep[j]=min(keep[j], at-s)
                active.remove((j,s,k))
            active.append((i,at+PREFIX,key))
    # Linear coloring is optimal for these intervals. Tails crossing E9
    # occupy the first slots at the left boundary. Return the permutation
    # taking those roles to their physical slots at the right boundary.
    intervals=[(s-PREFIX, s+d) for s,d in zip(starts,keep,strict=True)]
    left=intervals[0][0]
    crossing=[i for i,(_,end) in enumerate(intervals) if repeat and end-period>left]
    busy=[intervals[i][1]-period for i in crossing]+[left]*(voices-len(crossing))
    slots=[]
    for begin,end in intervals:
        slot=next(j for j,t in enumerate(busy) if t<=begin)
        busy[slot]=end;slots.append(slot)
    perm=[slots[i] for i in crossing]
    if repeat: perm.extend(sorted(set(range(voices))-set(perm)))
    used=[0]*len(waves)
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
