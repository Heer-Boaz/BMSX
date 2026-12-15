"""Check stereo S16LE 48 kHz Libretro output over an explicit scene window.
Optionally compare with a time-aligned original WAV, without retiming notes.
"""
import argparse
from pathlib import Path

import numpy as np
from compare_audio import samples

RATE=48000


def timed_spectrum(pcm):
    # 42.7 ms Hann, 10 ms hop; energy in adjacent logarithmic frequency bands.
    # Remove each band's constant color; matching broadband noise or a
    # scale with the right timbre but the wrong notes should not score well.
    starts=np.geomspace(60,14000,43)
    bins=np.unique(np.rint(starts*2048/RATE).astype(int))
    data=np.lib.stride_tricks.sliding_window_view(pcm,2048)[::480]
    spec=np.abs(np.fft.rfft(data*np.hanning(2048),axis=1))
    bands=np.add.reduceat(spec[:,bins[0]:bins[-1]],bins[:-1]-bins[0],axis=1)
    bands=np.log1p(bands/2048)
    return bands-bands.mean(axis=0)


def corr(x,y):
    return float(np.sum(x*y)/np.sqrt(np.sum(x*x)*np.sum(y*y)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('start', type=float, help='seconds into the capture')
    parser.add_argument('duration', type=float, help='seconds to measure')
    parser.add_argument('--original', type=Path)
    parser.add_argument('--original-start', type=float, default=0)
    args = parser.parse_args()
    start, count = round(args.start*RATE), round(args.duration*RATE)
    pcm = np.memmap(args.capture, dtype='<i2', mode='r').reshape(-1,2)
    window = pcm[start:start+count].astype(float)
    assert len(window) == count
    peak = np.max(np.abs(window), axis=0)
    rms = np.sqrt(np.mean(window**2, axis=0))
    print('peak L/R:', peak, 'RMS L/R:', rms)
    assert np.all(window.std(axis=0) > 0) and np.all(peak < 32767)
    if args.original:
        original = samples(args.original, round(args.original_start*RATE), count)
        assert len(original) == count
        for channel in range(2):
            print('spectral correlation', channel, corr(timed_spectrum(window[:,channel]),
                                                      timed_spectrum(original[:,channel])))
