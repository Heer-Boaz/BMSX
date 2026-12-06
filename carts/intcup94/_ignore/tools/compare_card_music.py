"""Paid yellow/yellow/red match: APU transport, official's voice and audible stereo music.

Synchronize each scene once on the same recorded *word* on the F3 and the
native core. No shift is fitted to any musical window. The other players
and stands in the two matches do not share positions or a random seed.
"""
import argparse
from pathlib import Path
import struct
import wave
import numpy as np
from compare_audio import locate
from compare_selection_music import RATE, timed_spectrum, corr
from card_music_reference import read_csv, transports
from compare_field_whistle import compare_whistle, whistle_reference


def original(path):
    with wave.open(str(path)) as w:
        assert (w.getframerate(),w.getnchannels(),w.getsampwidth())==(RATE,2,2)
        return np.frombuffer(w.readframes(w.getnframes()),'<i2').reshape(-1,2)


def score_rows(stem, directory):
    d=(directory/f'ic_{stem}_music.bin').read_bytes()
    period,_,_,n,count,prefix,rate,voices,nfade=struct.unpack_from('<9I',d)
    assert period==nfade==0 and voices==10
    p=36+2*((n+1)&~1);offsets=struct.unpack_from(f'<{n+1}I',d,p)
    track=struct.unpack_from(f'<{count}I',d,p+4*(n+1))
    rows=[]
    for event in track:
        k=(event>>20)&255
        rows.append((event&0xfffff,event>>28,offsets[k],offsets[k+1]))
    return rows,rate,prefix,voices


def commands(path,directory,red_ending):
    bus=[{k:int(v) for k,v in r.items()} for r in read_csv(path)]
    music={}
    for seq,name in ((9,'foul'),(10,'exit')):
        rows,rate,prefix,voices=score_rows(name,directory);_,slot,_,end=rows[0]
        sources={r['source'] for r in bus if r['cmd']==1 and r['channels']==2 and r['slot']==slot and r['frames']==end}
        assert len(sources)==1
        music[sources.pop()]=seq,rows,rate,prefix,voices
    windows=[]
    i=0
    while i<len(bus):
        first=bus[i]
        if first['cmd']!=1 or first['source'] not in music:
            i+=1; continue
        seq,rows,rate,prefix,voices=music[first['source']]
        origin=None;notes=0;worst=0
        while i<len(bus):
            r=bus[i]
            if r['cmd']==2 and r['slot']==0: break
            if r['cmd']==1 and r['source']==first['source']:
                tick,slot,start,end=rows[notes];notes+=1
                assert (r['frames'],r['slot'],r['channels'])==(end,slot,2)
                assert start<=r['start']<start+prefix+rate//40
                onset=r['output_frames']/RATE + (start+prefix-r['start'])/rate
                if origin is None: origin=onset-tick/44100
                worst=max(worst,abs(onset-origin-tick/44100))
            elif r['cmd']==1: assert r['slot']>=voices,(r,seq)
            i+=1
        stop=bus[i]['output_frames']/RATE
        assert [(r['cmd'],r['slot'],r['output_frames']) for r in bus[i:i+voices]]==[
            (2,j,bus[i]['output_frames']) for j in range(voices)]
        i+=voices
        assert (notes==len(rows))==(seq==9 or red_ending=='complete'),(seq,notes,len(rows))
        if notes<len(rows):
            assert rows[notes][0]/44100>stop-origin-.04
        assert worst<.045,(seq,worst)
        windows.append((seq,origin,stop))
        print(f'EN {seq:02x}: {notes}/{len(rows)} ordered APU attacks, stop at {stop-origin:.3f}s; '
              f'max issue-clock deviation {worst*1000:.2f} ms.')
    assert [s for s,_,_ in windows]==[9,9,10]
    return windows


def spoken(probe,cue):
    rows=read_csv(probe/'effects.csv')
    r=next(r for r in rows if int(r['cue'])==cue)
    t=float(r['time']) if 'time' in r else int(r['frame'])*28296/1667875
    i=round((t+.1)*RATE)
    return original(probe/'original.wav')[i:i+RATE//5,0]


def side_spectrum(pcm):
    # The port keeps the music stereo while on-field one-shots are mono.
    # Read the actual L/R callback; do not mute a channel or use a debug mix.
    return timed_spectrum(pcm[:,0].astype(float)-pcm[:,1])


def compare(world,native,bus,directory,foul,exit,solo_foul,solo_exit,whistle,red_ending):
    referee=whistle_reference(whistle)
    orig=original(world/'field.wav')
    port=np.memmap(native,dtype='<i2',mode='r').reshape(-1,2)
    scenes=transports(world)[:3]
    cabinet=read_csv(world/'effects.csv')
    cheers=any(r['packet']=='812c' for r in read_csv(world/'packets.csv'))
    spans=commands(bus,directory,red_ending)
    field=[r for r in read_csv(bus) if int(r['output_frames'])>=spans[0][1]*RATE and r['cmd']=='1']
    assert any(int(r['slot'])>=12 for r in field)==cheers
    for (seq,a,b),(seq2,begin,end) in zip(scenes,spans,strict=True):
        assert seq==seq2
        voice=spoken(foul,3) if seq==9 else spoken(exit,0x4d)
        if seq==9:
            for name,signal,t in (('World field',orig,a),('Libretro field',port,begin)):
                i,j=round(t*RATE),round((t+.63)*RATE)
                compare_whistle(name,referee,signal[i:j,0],i)
        align=[]
        for pcm,at in ((orig,a),(port,begin)):
            sim,hit,gain=locate(pcm[:,0],voice,round((at+.5)*RATE),round((at+1.6)*RATE))
            assert sim>.75,(seq,sim,at)
            align.append(hit)
            print(f'  announcer {sim:.4f}, level {gain:.3f}')
        offset=align[1]-align[0]
        print(f'Word in both stereo mixes: {align[0]/RATE-a:.3f}s and {align[1]/RATE-begin:.3f}s after the controller.')
        for lo,hi in (((.02,.64),(1.30,2.38)) if seq==9 else ((.05,.65),(1.4,3.8),(4.,6.))):
            start=round((a+lo)*RATE);endwin=round((a+hi)*RATE)
            assert endwin<=round(b*RATE) and endwin+offset<=round(end*RATE)
            res=[];negative=[]
            for ch in range(2):
                src=timed_spectrum(orig[start:endwin,ch]);dst=timed_spectrum(port[start+offset:endwin+offset,ch])
                res.append(corr(src,dst));negative.append(corr(src,np.roll(dst,len(dst)//2,axis=0)))
            print(f'  {lo:.2f}..{hi:.2f}s: spectrum {res[0]:.4f}/{res[1]:.4f}; shifted {negative[0]:.4f}/{negative[1]:.4f}')
            # In the factory mix the complete L/R channels can be compared.
            # With CHEERS, unrelated moving field actors also drive their own
            # crowd; report the full mix but test the musical component below.
            if not cheers: assert min(res)>.5 and min(res)-max(negative)>.35,(seq,res,negative)
        solo=solo_foul if seq==9 else solo_exit
        clean=original(solo/'original.wav')
        start=next(float(r['time']) for r in read_csv(solo/'effects.csv') if r['bank']=='7' and int(r['frame'])>=650)
        field_start=next(float(r['time']) for r in cabinet if r['bank']=='7' and float(r['time'])>=a)
        solo_offset=round(RATE*(start-field_start))
        for lo,hi in (((.03,2.38),) if seq==9 else ((.03,3.),(3.,6.5))):
            i,j=round((a+lo)*RATE),round((a+hi)*RATE)
            assert j<=round(b*RATE) and j+offset<=round(end*RATE)
            key=side_spectrum(clean[i+solo_offset:j+solo_offset])
            live=side_spectrum(port[i+offset:j+offset])
            src=side_spectrum(orig[i:j])
            score,control=corr(key,live),corr(np.roll(key,31,axis=0),live)
            print(f'  {lo:.2f}..{hi:.2f}s L-R: APU/isolated {score:.4f}, 310 ms negative {control:.4f}; '
                  f'APU/field {corr(src,live):.4f}, F3/isolated {corr(src,key):.4f}')
            assert score>.72 and score-control>.6 and corr(src,live)>.58


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for a in ('world','native','bus','foul_voice','exit_voice','solo_foul','solo_exit','whistle'):p.add_argument(a,type=Path)
    p.add_argument('--assets',type=Path,default=Path(__file__).resolve().parents[1]/'generated')
    p.add_argument('--red-ending',choices=('complete','interrupted'),default='complete')
    a=p.parse_args();compare(a.world,a.native,a.bus,a.assets,a.foul_voice,a.exit_voice,a.solo_foul,a.solo_exit,a.whistle,a.red_ending)
