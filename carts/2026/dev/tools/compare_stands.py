"""Compare the two isolated F3 DAC beds to one real paid-field Libretro mix.

Find one sync point per original sound board attack in the calibration window.
No time stretching, later re-alignment, gain fitting or generated cart assets.
"""
import argparse
import csv
from pathlib import Path
import wave
import numpy as np
from compare_audio import locate

RATE=48000


def original(probe,cue):
    with (probe/'effects.csv').open() as f:
        attack=next(r for r in csv.DictReader(f) if int(r['cue'])==cue)
    with wave.open(str(probe/'original.wav')) as w:
        assert (w.getframerate(),w.getnchannels(),w.getsampwidth())==(RATE,2,2)
        w.setpos(round(RATE*float(attack['time'])))
        return np.frombuffer(w.readframes(6*RATE),'<i2').reshape(-1,2)[:,0].astype(float)


def compare(probes,native,near):
    pcm=np.memmap(native,dtype='<i2',mode='r').reshape(-1,2)[:,0]
    sources=[original(p,cue) for p,cue in zip(probes,(0x3c,0x6b),strict=True)]
    off=round(2.5*RATE)
    starts=[]
    for src in sources:
        _,ix,_=locate(pcm,src[off:off+RATE//5],near+off-RATE//8,near+off+RATE//3)
        starts.append(ix-off)
    anchor=min(starts)
    rows=[]
    for seconds in (.06,1.8,2.1,2.8,3.1):
        a,b=round(seconds*RATE),round((seconds+.2)*RATE)
        expected=sum(s[anchor-x+a:anchor-x+b] for s,x in zip(sources,starts,strict=True))
        actual=pcm[anchor+a:anchor+b].astype(float)
        rows.append((seconds,float(np.corrcoef(expected,actual)[0,1]),float((expected@actual)/(expected@expected))))
    return starts,rows


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('left',type=Path);parser.add_argument('right',type=Path)
    parser.add_argument('native',type=Path)
    parser.add_argument('--near',type=float,required=True,help='expected seconds from start of native capture to first bed attack')
    a=parser.parse_args()
    starts,rows=compare((a.left,a.right),a.native,round(a.near*RATE))
    print('F3 to native onset samples:',*starts)
    for s,c,g in rows: print(f'at {s:.2f}s: correlation={c:.4f} gain={g:.3f}')
