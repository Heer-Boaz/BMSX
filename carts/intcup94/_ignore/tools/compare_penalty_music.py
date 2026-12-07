"""Check the World PK transport, APU voices and audible music in physical release replays.

Use one spoken P.K. anchor for the actual match mix and one initial drum
for the music-only subtraction; never fit later events or loop boundaries.
"""
import argparse
import json
from pathlib import Path
import struct
import wave

import numpy as np
from compare_audio import locate,samples
from compare_field_whistle import whistle_reference, compare_whistle
from compare_selection_music import RATE,corr,timed_spectrum
from card_music_reference import read_csv
from music_bank import MusicBank
from music_bus import score_runs
from penalty_music_reference import ROUTES,TICK,world_transport,downbeats


def effect_lengths(assets):
    data=(assets/'ic_voices.bin').read_bytes()
    result={};p=2
    while p<len(data):
        cue,n,patch=struct.unpack_from('<3H',data,p)
        if cue in (0x0b,0x1a,0x1f,0x22,0x26):
            assert n==1
            with wave.open(str(assets/f'ic_note_{patch:02x}.wav')) as w:result[cue]=w.getnframes()
        p+=4+6*n
    return result


def transport(folder,assets,route):
    s=MusicBank(assets/'ic_penalty_music.bin')
    run,=score_runs(folder,s)
    origin,commands=run.origin,run.commands
    fx={cue:[r['output_frames']/RATE for r in commands if r['cmd']==1 and r['frames']==length and r['channels']==1]
        for cue,length in effect_lengths(assets).items()}
    assert len(fx[0x1a])==ROUTES[route][1] and len(fx[0x0b])==1
    assert abs(fx[0x0b][0]-origin-68*TICK)<.045
    field=route.startswith('field')
    if field:
        impact,=fx[0x26 if route=='field-goal' else 0x1f]
        assert not fx[0x1f if route=='field-goal' else 0x26] and not fx[0x22]
        fade=impact+(61 if route=='field-goal' else 1)*TICK
        assert abs(run.end-fade-211*TICK)<.045
    else:
        whistle,=fx[0x22]
        delay=0 if route=='versus-draw' else 52
        assert abs(run.end-whistle-delay*TICK)<.045
        fade=whistle-60*TICK
    groups,masters=run.fader(None if route=='versus-draw' else fade)
    if route!='versus-draw': assert 0 in masters
    return dict(attacks=run.count,full_loops=run.count//len(s.attacks),seconds=round(run.end-origin,4),
                max_issue_error_ms=round(run.error*1000,3),fade_publications=groups,
                kicks=len(fx[0x1a]),net=len(fx[0x26]),saves=len(fx[0x1f])),origin,fx


def compare(work,assets,world_path,native,route):
    original,es,banner=world_transport(world_path,route)
    receipt,origin,fx=transport(native,assets,route)
    port=np.memmap(native/'output.raw','<i2','r').reshape(-1,2)
    speech=work/'note0b'
    attack=next(float(r['time']) for r in read_csv(speech/'effects.csv') if r['cue']=='11')
    phrase=samples(speech/'original.wav',round(attack*RATE),RATE//2)[:,0]
    start=round((banner-.22)*RATE)
    field=samples(world_path/'field.wav',start,RATE)
    c,sw,_=locate(field[:,0],phrase,0,len(field))
    mid=round(fx[0x0b][0]*RATE)
    d,sg,_=locate(port[:,0],phrase,mid-RATE//5,mid+4*RATE//5)
    assert min(c,d)>.7,(route,c,d)
    core=sg-(sw+start-round(es*RATE))
    source=work/'isolated'
    first,offsets=downbeats(source)
    ref=round(RATE*first)
    quiet=np.memmap(native.with_name(native.name+'-quiet')/'output.raw','<i2','r').reshape(-1,2)
    assert port.shape==quiet.shape
    # Second independent calibration: the initial drum in the difference
    # between two identical inputs. The finite prefix precedes all player
    # actions. Never recenter later notes, the fades or the conductor seams.
    before=round((origin-.15)*RATE);after=round((origin+.40)*RATE)
    drum=samples(source/'original.wav',ref,round(.12*RATE))[:,0]
    isolated=port[before:after,0].astype('int32')-quiet[before:after,0]
    drum_corr,delta,_=locate(isolated,drum,0,len(isolated))
    beat=before+delta
    assert drum_corr>.45 and abs(core-beat)<.045*RATE
    results=[]
    for at,duration in ((0,3),(3,3),(12,4),(21,4),(27,5),(38,6),(53,6),(82,5)):
        if at+duration>receipt['seconds']-(3.7 if route.startswith('field') else 2.):continue
        a=samples(source/'original.wav',ref+at*RATE,duration*RATE)
        l=beat+at*RATE;u=l+duration*RATE
        music=port[l:u].astype('int32')-quiet[l:u]
        field=port[core+at*RATE:core+(at+duration)*RATE]
        lr=[];rot=[];mixed=[];rotmix=[]
        for ch in range(2):
            A=timed_spectrum(a[:,ch]);B=timed_spectrum(music[:,ch]);F=timed_spectrum(field[:,ch])
            lr.append(corr(A,B));rot.append(corr(A,np.roll(B,31,axis=0)))
            mixed.append(corr(A,F));rotmix.append(corr(A,np.roll(F,31,axis=0)))
        power=np.sqrt(np.mean(music.astype(float)**2,axis=0)/np.mean(a.astype(float)**2,axis=0))
        assert min(lr)>.70 and min(lr)-max(rot)>.4 and np.all((power>.7)&(power<1.3)),(at,lr,rot,power)
        # Speech and score are issued on different arcade ticks, which may
        # fall on different sides of a BMSX presentation. Report the full
        # field mix as heard, including this skew; don't optimize its lag.
        assert all(genuine>shifted for genuine,shifted in zip(mixed,rotmix,strict=True)),(at,mixed,rotmix)
        results.append(dict(at=at,duration=duration,isolated=[round(i,4) for i in lr],
                        shifted_isolated=[round(i,4) for i in rot],field=[round(i,4) for i in mixed],
                        shifted_field=[round(i,4) for i in rotmix],field_margin_025=min(mixed)-max(rotmix)>.25,rms_ratio=np.round(power,3).tolist()))
    assert results
    # Is the audible release a fade or a hard cut? The null run differs
    # only in this score's key gains; the whistle and stadium keep playing.
    stop=round((origin+receipt['seconds'])*RATE)
    def energy(left,right):
        left=stop+round(left*RATE);right=stop+round(right*RATE)
        part=port[left:right].astype(float)-quiet[left:right]
        return float(np.sqrt(np.mean(part*part)))
    early,last=energy(-4,-3.6),energy(-.20,-.01)
    assert early>0
    if route=='versus-draw': assert last>.5*early and energy(.09,.21)==0
    else: assert last==0
    if fx[0x22]:
        start=round(RATE*(fx[0x22][0]-.12))
        compare_whistle(route,whistle_reference(work/'note22'),port[start:start+RATE//2,0],start)
    return dict(original=original,original_downbeats_ms=offsets,native=receipt,pk_speech_world_core=[round(c,4),round(d,4)],
                opening_drum=round(drum_corr,4),speech_minus_drum_ms=round(1000*(core-beat)/RATE,3),
                closing_rms=[round(early,3),round(last,3)],spectrum=results)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('work',type=Path);p.add_argument('assets',type=Path);p.add_argument('route',choices=ROUTES)
    p.add_argument('--json',type=Path)
    a=p.parse_args()
    native=a.work/ROUTES[a.route][0]
    result=compare(a.work,a.assets,a.work/a.route,native,a.route)
    print(json.dumps(result,indent=2))
    if a.json:a.json.write_text(json.dumps(result,indent=2)+'\n')
