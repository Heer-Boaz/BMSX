"""Check the real stereo Libretro output and the ordinary APU bus of a paid selection.

Calibrate ONE time offset on the coin attack (not on the music); retain that
clock across the extra credit, score loops and Start. The measure is the
time-varying spectrum, not a correlation of the underlying PCM samples.
"""
import argparse
from collections import Counter
import csv
from pathlib import Path
import struct
import wave

import numpy as np
from compare_audio import locate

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


def registers(commands, score):
    with commands.open() as f:
        bus=[dict((k,int(v)) for k,v in row.items()) for row in csv.DictReader(f)]
    data=score.read_bytes()
    period,rem,den,n,nel,prefix,rate,voices,nfade=struct.unpack_from('<9I',data)
    p=36+2*((n+1)&~1)
    ends=struct.unpack_from(f'<{n+1}I',data,p)
    p+=4*(n+1)
    perm=data[p:p+voices]
    track=struct.unpack_from(f'<{nel}I',data,p+((voices+3)&~3))
    bank=Counter(x['source'] for x in bus if x['cmd']==1).most_common(1)[0][0]
    played=[x for x in bus if x['source']==bank and x['cmd']==1]
    mapping=list(range(voices))
    # No matched subsequence: require every attack, in order, from the very
    # first note, including overlapping keys AND the changing slot permutation.
    for i,rec in enumerate(played):
        v=track[i%nel];key=(v>>20)&255
        assert rec['frames']==ends[key+1] and rec['channels']==2 and rec['slot']==mapping[v>>28],i
        assert ends[key]<=rec['start']<ends[key]+prefix+rate//50,i
        if i%nel==nel-1: mapping=[mapping[j] for j in perm]
    first,last=played[0]['output_frames'],played[-1]['output_frames']
    mark=[x for x in bus if x['output_frames']<first and x['cmd']==1]
    assert len(mark)==2 and mark[0]['source']!=mark[1]['source'] # cold title, then one coin
    extra=[x for x in bus if first<x['output_frames']<last and x['cmd']==1 and x['source']!=bank]
    assert extra[0]['source']==mark[1]['source'] and all(x['slot']>=voices for x in extra)
    assert len(set(x['source'] for x in extra))==2 # second coin and World 2A
    fade=next(x['output_frames'] for x in bus if x['cmd']==3)
    stop=[x for x in bus if x['cmd']==2 and x['output_frames']>=last][:voices]
    assert [x['slot'] for x in stop]==list(range(voices))
    assert stop[0]['output_frames']==stop[-1]['output_frames'] and stop[0]['output_frames']-fade>RATE
    assert len(played)>4*nel and any(x['cmd']==1 for x in bus if x['output_frames']>stop[0]['output_frames'])
    print(f'{len(played)} ordered stereo attacks: {len(played)//nel} whole periods + {len(played)%nel} notes. '
          f'{len(extra)-1} confirmations, one extra credit; {voices} final STOPs.')
    # The first non-unity register write follows the 89 command by the
    # first non-unity point in the measured envelope (plus VBlank quantization).
    ramps=struct.unpack_from(f'<{nfade}I',data,p+((voices+3)&~3)+4*nel)
    fade-=round(RATE*(ramps[1]&0x7ffff)/44100)
    return mark[1]['output_frames'],fade,stop[0]['output_frames'],extra


def compare(arcade, native, quiet_native, commands, score, confirm):
    coin,fade,stop,extra=registers(commands,score)
    with wave.open(str(arcade/'original.wav')) as w:
        assert (w.getframerate(),w.getnchannels(),w.getsampwidth())==(RATE,2,2)
        original=np.frombuffer(w.readframes(w.getnframes()),'<i2').reshape(-1,2)
    port=np.memmap(native,dtype='<i2',mode='r').reshape(-1,2)
    with (arcade/'effects.csv').open() as f:
        notes=list(csv.DictReader(f))
    source_coin=round(RATE*float(next(x['time'] for x in notes if x['bank']=='5')))
    source_song=round(RATE*float(next(x['time'] for x in notes if x['bank']=='7')))
    # Use the narrow isolated part of the coin before the first score attack.
    hit,idx,gain=locate(port[:,0],original[source_coin:source_coin+RATE//10,0],coin-RATE//8,coin+RATE//5)
    assert hit>.9,(hit,gain)
    lag=idx-source_coin
    print(f'coin correlation {hit:.4f}; offset {lag/RATE:.6f}s. No score retiming.')
    for sec,duration in ((1,9),(12,4),(20,7),(30,5),(39,4)):
        start=source_song+sec*RATE; end=start+duration*RATE
        a,b=original[start:end].astype(float),port[start+lag:end+lag].astype(float)
        xy=[];rot=[]
        for ch in range(2):
            orig,guest=timed_spectrum(a[:,ch]),timed_spectrum(b[:,ch])
            xy.append(corr(orig,guest));rot.append(corr(orig,np.roll(guest,37,axis=0)))
        power=np.sqrt((b*b).mean(axis=0)/(a*a).mean(axis=0))
        side=lambda x: np.sqrt(np.mean((x[:,0]-x[:,1])**2))
        print(f'{sec:2}..{sec+duration:2}s spectrum L/R {xy[0]:.4f}/{xy[1]:.4f}; '
              f'370ms negative control {max(rot):.3f}; RMS ratio {power[0]:.3f}/{power[1]:.3f}; stereo side ratio {side(b)/side(a):.3f}')
        assert min(xy)>.76 and min(xy)-max(rot)>.34 and np.all((power>.7)&(power<1.4))
        assert .5<side(b)/side(a)<1.9
    # Independently confirm the two selection actions in the audible mix
    # with the isolated 2A phrase. Bus timing only bounds the search window.
    ref=load_confirm(confirm)
    control=np.memmap(quiet_native,dtype='<i2',mode='r').reshape(-1,2)
    co=[]
    for x in (extra[1],extra[-1]):
        at=x['output_frames']
        first,end=at-RATE//5,at+RATE//2
        delta=port[first:end,0].astype('int32')-control[first:end,0]
        c,_,_=locate(delta,ref,0,len(delta))
        co.append(c)
    print(f'2A, paid minus no-confirmation mix: {co[0]:.4f}, {co[1]:.4f}.')
    assert min(co)>.7
    # Compare pre-exit music with itself, one period earlier. This tests
    # the attenuation independent of which beat was playing at the fade.
    with (arcade/'packets.csv').open() as f:
        marks=list(csv.DictReader(f))
    source_fade=round(RATE*float(next(x['time'] for x in marks if x['packet']=='890367003300')))
    for name,p,at in (('F3',original,source_fade),('APU',port,fade)):
        levels=[]
        for t in (0,.4,.8,1.2):
            a=at+round(t*RATE); n=RATE//5; before=a-round(32*60*RATE/166)
            levels.append(np.sqrt((p[a:a+n].astype(float)**2).mean()/(p[before:before+n].astype(float)**2).mean()))
        print(name,'fade ratios',*[round(float(x),3) for x in levels])
        assert all(x>y for x,y in zip(levels,levels[1:])) and levels[-1]<.2


def load_confirm(probe):
    with (probe/'effects.csv').open() as f:
        at=float(next(x['time'] for x in csv.DictReader(f) if int(x['cue'])==0x2a))
    with wave.open(str(probe/'original.wav')) as w:
        w.setpos(round((at+.05)*RATE))
        return np.frombuffer(w.readframes(round(.2*RATE)),'<i2').reshape(-1,2)[:,0]


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('arcade',type=Path);p.add_argument('native',type=Path);p.add_argument('no_confirm',type=Path)
    p.add_argument('bus',type=Path);p.add_argument('confirm',type=Path)
    p.add_argument('--score',type=Path,default=Path(__file__).resolve().parents[1]/'generated/ic_selection_music.bin')
    a=p.parse_args()
    compare(a.arcade,a.native,a.no_confirm,a.bus,a.score,a.confirm)
