"""Ending and GAME OVER: World CPU/EN transport, public stereo and independent APU keys."""
import argparse
import json
from pathlib import Path

import numpy as np
from compare_audio import locate,samples
from compare_selection_music import RATE,corr,timed_spectrum
from card_music_reference import read_csv
from music_bank import MusicBank
from music_bus import score_runs
from raster_capture import pixels
from round_music_reference import TICK,world_rounds,ending


def cabinet(folder):
    clocks=ending(folder,world_rounds(folder)[-1]['stop'])
    game=clocks['game_over']
    packets=[(r['packet'],int(r['tick'])-game) for r in read_csv(folder/'packets.csv') if int(r['tick'])>=game]
    assert packets[:6]==[('8106',0),('860667',0),('811d',42),('861d73',42),('861d00',342),('821d',342)]
    assert not any(p=='8206' for p,_ in packets)
    return clocks


def refusal(folder):
    obs=[]
    for line in (folder/'debug.log').read_text().splitlines():
        p=line.split()
        if p and p[0] in ('END','CMD'):obs.append((p[0],*(int(v,16) for v in p[1:])))
    i=next(i for i,e in enumerate(obs) if e[0]=='END' and e[2]==0xe732)
    stamp=lambda tag,v:next(e[1] for e in obs[i:] if e[0]==tag and e[2]==v)
    stadium,start,voice,off,end=stamp('END',0x281c8),stamp('CMD',0x56),stamp('CMD',0x88),stamp('END',0x23e92),stamp('END',0x3ebc)
    assert (stadium-obs[i][1],start-stadium,voice-start,off-voice,end-off)==(109,18,42,300,1)
    return dict(stadium=stadium,start=start,voice=voice,voice_stop=off,attract=end)


def original(directory,cue):
    rows=[r for r in read_csv(directory/'effects.csv') if int(r['cue'])==cue]
    at=float(rows[0]['time'])
    begin=round((at-.06)*RATE)
    window=samples(directory/'original.wav',begin,RATE//7)
    first=begin+int(np.flatnonzero(np.any(window!=0,axis=1))[0])
    assert abs(first/RATE-at)<.012
    return first,len(rows),float(rows[-1]['time'])-at


def stereo(run,port,quiet,reference,ref_start,windows):
    start=round((run.origin-.04)*RATE)
    d=port[start:start+RATE//5].astype('int32')-quiet[start:start+RATE//5]
    first=start+int(np.flatnonzero(np.any(d!=0,axis=1))[0])
    assert abs(first/RATE-run.origin)<.055
    result=[]
    for a,b in windows:
        l=round(first+a*RATE);h=round(first+b*RATE)
        ref=samples(reference/'original.wav',ref_start+round(a*RATE),h-l)
        sample=port[l:h].astype('int32')-quiet[l:h]
        correlation=[];shifted=[]
        for ch in range(2):
            x,y=timed_spectrum(ref[:,ch]),timed_spectrum(sample[:,ch])
            correlation.append(round(corr(x,y),4))
            shifted.append(round(corr(x,np.roll(y,31,axis=0)),4))
        result.append(dict(seconds=[a,b],stereo=correlation,shifted=shifted))
    return first,result


def compare(work,assets,source):
    boards={'cup':cabinet(source/'cup'),'skip':cabinet(source/'timeout'),'late':cabinet(work/'cup-late'),'loss':refusal(work/'loss-world')}
    assert not boards['cup']['action'] and boards['skip']['action'] and not boards['skip']['fade']
    assert boards['late']['exit_edge']<boards['late']['fade'][0]<boards['late']['stop']
    ending_score=MusicBank(assets/'ic_ending_music.bin');over=MusicBank(assets/'ic_game_over_music.bin')
    assert (len(ending_score.attacks),ending_score.period,over.period)==(3143,0,0)
    staff=source/'original-staff';game=work/'original-over';spoken=work/'original-speech'
    staff_ref=original(staff,0x7b);game_ref=original(game,0x56);speech_ref=original(spoken,0x88)
    voice=samples(spoken/'original.wav',speech_ref[0],int(1.55*RATE))[:,0]
    # Actual stereo under the main CPU's 9E, divided by the uncut
    # isolated score at the same musical time. One ES attack anchors the
    # whole recording; there is no alignment to individual bars.
    field=source/'cup'
    packets=read_csv(field/'packets.csv')
    trigger=next(float(r['time']) for r in packets if r['packet']=='8110')
    first=next(float(r['time']) for r in read_csv(field/'effects.csv') if float(r['time'])>=trigger)
    levels={}
    for t in (2,44.9,82,86,88,91.5,94):
        off=round(t*RATE)
        a=samples(field/'field.wav',round(first*RATE)+off,RATE//2).astype('float64')
        b=samples(staff/'original.wav',staff_ref[0]+off,RATE//2).astype('float64')
        levels[t]=round(float(np.sqrt(np.sum(a*a)/np.sum(b*b))),4)
    assert .8<levels[82]<1.2 and levels[86]>levels[88]>levels[91.5]>levels[94]>0
    speech_tick=next(float(r['time']) for r in packets if r['packet']=='811d' and int(r['tick'])==boards['cup']['game_over']+42)
    section=samples(field/'field.wav',round((speech_tick-.05)*RATE),len(voice)+RATE//4)[:,0]
    world_voice=round(locate(section,voice,0,len(section))[0],4)
    assert world_voice>.65
    stadium=pixels(work/'loss-world/12360.png',False)
    result={}
    for name in ('cup','skip','late','loss'):
        folder=work/name;mute=work/(name+'-quiet')
        port=np.memmap(folder/'output.raw','<i2','r').reshape(-1,2)
        quiet=np.memmap(mute/'output.raw','<i2','r').reshape(-1,2)
        assert quiet.shape==port.shape
        marks=[r for r in json.loads((folder/'input.json').read_bytes()) if r.get('capture')]
        for r in marks:
            p=folder/'screenshots'/('frame_%05d.png'%r['frame'])
            assert p.read_bytes()==(mute/'screenshots'/p.name).read_bytes()
        over_frame,=[r['frame'] for r in marks if r['description']=='GAME OVER']
        screen=pixels(folder/'screenshots'/('frame_%05d.png'%over_frame),True)
        assert np.array_equal(screen,stadium),(name,over_frame)
        out=result[name]=dict(identical_pictures=len(marks),game_over_world_pixels=screen.size)
        last=None
        if name!='loss':
            last,=score_runs(folder,ending_score)
            w=boards[name];natural=not w['action']
            duration=last.end-last.origin
            difference=duration-(w['stop']-w['staff'])*TICK
            # The film (not its audio task) still lacks the palette divider
            # on a late action. Report this unclosed differential rather
            # than bless 65 ticks as the expected outcome of that route.
            if name!='late':assert abs(difference)<.065
            fade=last.origin+0x1374*TICK if w['fade'] else None
            groups,_=last.fader(fade)
            windows=[(.25,2.25)]
            if natural:windows += [(12,15),(35,38),(44.8,47.8),(48,51),(72,75),(80.5,83.5)]
            first,cc=stereo(last,port,quiet,staff,staff_ref[0],windows)
            assert all(min(r['stereo'])>.55 and min(np.array(r['stereo'])-r['shifted'])>.15 for r in cc),cc
            rms=[]
            spans=([(fade-.35,fade-.12),(last.end-.3,last.end-.06)] if natural else [(last.end-.30,last.end-.06)])
            for a,b in [*spans,(last.end+.06,last.end+.30)]:
                l,h=round(a*RATE),round(b*RATE)
                x=port[l:h].astype('float64')-quiet[l:h]
                rms.append(round(float(np.sqrt(np.mean(x*x))),3))
            assert rms[-2]>0 and rms[-1]==0
            if natural:assert rms[1]<rms[0]
            out['ending']=dict(keys=last.count,seconds=round(duration,3),stop_minus_world_ms=round(1000*difference,3),fade_batches=groups,
                max_issue_error_ms=round(1000*last.error,3),stereo=cc,rms=rms)
        run,=score_runs(folder,over,natural_release=True)
        if last:assert abs(run.origin-last.end-26*TICK)<.045
        early=[r for r in run.commands if r['cmd']==1 and r['source']!=run.source and r['output_frames']/RATE<run.origin+3]
        assert [(r['slot'],r['gain'],r['start'],r['frames']) for r in early]==[(15,210,3720,53705),(14,19,0,53705)]
        t=early[0]['output_frames']
        assert t==early[1]['output_frames'] and abs(t/RATE-run.origin-42*TICK)<.04
        lo=t-RATE//12
        phrase=[round(locate(p[lo:lo+len(voice)+RATE//4,0],voice,0,len(voice)+RATE//4)[0],4) for p in (port,quiet)]
        assert phrase[1]>.8,phrase
        _,cc=stereo(run,port,quiet,game,game_ref[0],[(.15,1.65),(1.65,3.15),(3.25,4.75)])
        assert all(min(r['stereo'])>.5 and min(np.array(r['stereo'])-r['shifted'])>.12 for r in cc),cc
        out['game_over']=dict(keys=run.count,voice_after_ms=round(1000*(t/RATE-run.origin),3),
            mix_and_isolated_voice=phrase,stereo=cc,max_issue_error_ms=round(1000*run.error,3))
    return dict(world=boards,world_fade_gain_vs_uncut=levels,world_mixed_voice=world_voice,isolated_es=dict(ending=staff_ref,game_over=game_ref,speech=speech_ref),native=result)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('work','assets','world_cup_captures'):p.add_argument(name,type=Path)
    p.add_argument('--json',type=Path)
    a=p.parse_args();text=json.dumps(compare(a.work,a.assets,a.world_cup_captures),indent=2)+'\n'
    print(text,end='')
    if a.json:a.json.write_text(text)
