"""Measure the World ES5510 stereo transfer, without running a musical score.

Opposite one-sample stimuli cancel the idle DAC level. The eight responses
belong to board input ports, NOT to a track, a key, or a time in the tune.
"""
import csv
from pathlib import Path
import subprocess
import wave

import numpy as np


def transfer(work, mame_args, env, rate):
    for polarity in ('positive','negative'):
        d=work/polarity;d.mkdir()
        subprocess.run([*mame_args,'-sound','sdl','-samplerate',str(rate),'-wavwrite','impulses.wav',
                        '-autoboot_script',str(Path(__file__).with_name('en_mix_impulse.lua').resolve()),
                        '-seconds_to_run','35'],cwd=d,env=dict(env,IC94_POLARITY=polarity),check=True)
    return load_transfer(work/'positive',work/'negative',rate)


def load_transfer(positive,negative,rate):
    def impulses(d):
        with wave.open(str(d/'impulses.wav')) as w, (d/'pulses.csv').open() as f:
            assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(rate,2,2)
            result=[]
            for row in csv.DictReader(f):
                # ES input is latched at the next pump sample.
                t=float(row['time'])*rate
                w.setpos(int(np.ceil(t)))
                result.append(np.frombuffer(w.readframes(rate),'<i2').astype('int32').reshape(-1,2))
            return result
    responses=[p-n for p,n in zip(impulses(positive),impulses(negative),strict=True)]
    assert len(responses)==8
    ref=int(responses[0][0,0])  # unprocessed Aux impulse (no invented stereo width)
    kernels=[]
    for h in responses:
        # +/- outputs are integer DAC values. Below two differential DAC
        # counts the late tail is indistinguishable from quantization.
        ix,=np.nonzero(np.any(np.abs(h)>=4,axis=1))
        kernels.append(h[:ix[-1]+1].astype(float)/ref)
    return kernels


def mix_key(buses, kernels, cache):
    # The ES channel address, not the lane number, chooses Aux, FX1, FX2 or
    # Dry. Convolve one key only. No PCM from the cabinet/score enters here.
    channels=[]
    for ch,h in enumerate(kernels):
        used,=np.nonzero(buses[:,ch])
        if len(used): channels.append((ch,used[-1]+1,h))
    frames=max(n+len(h)-1 for _,n,h in channels)
    size=1<<(int(frames)-1).bit_length()
    dst=np.zeros((size//2+1,2),dtype=np.complex128)
    for ch,n,h in channels:
        k=(ch,size)
        if k not in cache: cache[k]=np.fft.rfft(h,n=size,axis=0)
        dst+=np.fft.rfft(buses[:n,ch],n=size)[:,None]*cache[k]
    return np.rint(np.fft.irfft(dst,n=size,axis=0)[:frames]).astype('int32')
