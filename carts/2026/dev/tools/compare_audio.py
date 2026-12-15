"""Find an original F3 DAC phrase in real Libretro output, not in the packed asset.

Example: compare_audio.py <probe directory> <stereo S16LE 48 kHz SDL disk file> 0x09
Use a single-command MAME probe when previous long notes could overlap the reference.
"""
import argparse
import csv
from pathlib import Path
import wave

import numpy as np


def samples(file,start,count):
    with wave.open(str(file)) as w:
        assert (w.getframerate(),w.getnchannels(),w.getsampwidth())==(48000,2,2)
        w.setpos(start)
        return np.frombuffer(w.readframes(count),'<i2').reshape(-1,2)


def locate(pcm, phrase, start, end):
    # Normalized cross-correlation, DC removed. Search bounded four-second
    # chunks even when the file contains an entire paid match.
    y = phrase.astype(np.float64)
    y -= y.mean()
    count = len(y)
    block = 4*48000
    size = 1 << (block+2*count-2).bit_length()
    kernel = np.fft.rfft(y[::-1], n=size)
    best = (-1., 0, 0.)
    for pos in range(start, end-count+1, block):
        x = pcm[pos:min(end,pos+block+count-1)].astype(np.float64)
        n = len(x)-count+1
        dots = np.fft.irfft(np.fft.rfft(x,n=size)*kernel, n=size)[count-1:count-1+n]
        prefix = np.r_[0.,x.cumsum()]
        squares = np.r_[0.,(x*x).cumsum()]
        energy = squares[count:]-squares[:-count]-(prefix[count:]-prefix[:-count])**2/count
        corr = dots / np.sqrt(np.maximum(energy,1.)*(y@y))
        ix = int(corr.argmax())
        if corr[ix]>best[0]:
            best = float(corr[ix]), pos+ix, float(dots[ix]/(y@y))
    return best


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('probe', type=Path)
    parser.add_argument('native', type=Path, help='48 kHz stereo S16LE from the core or the SDL sink')
    parser.add_argument('cue', type=lambda v:int(v,0))
    parser.add_argument('--attack-clock',choices=('frame','es'),default='frame',
                        help='Use the end-of-video-frame observation or the ES voice register timestamp from probe_sound.lua.')
    parser.add_argument('--after-attack', type=float, default=.05, help='Position of the reference phrase in the original note (seconds).')
    parser.add_argument('--duration',type=float,default=.25,help='Length of the reference phrase in seconds.')
    parser.add_argument('--from-second', type=float, default=0.)
    parser.add_argument('--until-second', type=float)
    args = parser.parse_args()
    with (args.probe/'effects.csv').open() as stream:
        note = next(r for r in csv.DictReader(stream) if int(r['cue'])==args.cue)
    with wave.open(str(args.probe/'original.wav')) as wav:
        rate=wav.getframerate()
        assert (rate,wav.getsampwidth(),wav.getnchannels())==(48000,2,2)
        attack=float(note['time']) if args.attack_clock=='es' else int(note['frame'])*28296/1667875
        wav.setpos(round(rate*(attack+args.after_attack)))
        phrase=np.frombuffer(wav.readframes(round(rate*args.duration)),'<i2').reshape(-1,2)[:,0]
    pcm=np.memmap(args.native,dtype='<i2',mode='r').reshape(-1,2)
    end=len(pcm) if args.until_second is None else min(len(pcm),round(rate*args.until_second))
    corr, offset, gain=locate(pcm[:,0],phrase,round(rate*args.from_second),end)
    print(f'cue={args.cue:02x} native_sample={offset} time={offset/rate:.3f}s corr={corr:.4f} gain={gain:.3f}')
    assert corr>.9, 'no matching phrase of original DAC output'
