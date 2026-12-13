"""Compare cabinet music commands, public BMSX stereo and every score/FX APU voice."""
import argparse
import json
from pathlib import Path
from math import sqrt
from PIL import Image
import numpy as np
from compare_audio import locate,samples
from compare_selection_music import RATE,corr,timed_spectrum
from card_music_reference import read_csv
from music_bank import MusicBank
from music_bus import score_runs
from round_music_reference import TICK,world_rounds,ending


def compare(work,assets,native,p2):
    cup=native/'final-cup'
    world=world_rounds(work/'cup');clock=world_rounds(work/'timeout');pk=world_rounds(p2)
    assert len(world)==len(clock)==7 and [r['final'] for r in world]==[False]*6+[True]
    assert all(r['effects'][0]-r['start']==1013 for r in clock[:-1])
    assert len(pk)==1 and pk[0]['effects'][0]-pk[0]['start']==1023
    board=work/'isolated'
    es=[r for r in read_csv(board/'effects.csv') if r['bank']=='7' and r['cue']=='85']
    first=float(es[0]['time']);s=MusicBank(assets/'ic_round_clear_music.bin')
    period=(s.period+s.carry/s.den)/44100
    downbeats=[]
    for j in range(6):
        target=first+j*period
        kick,=[float(r['time']) for r in es if (int(r['acc9']),int(r['pitch']))==(0x1c829e7f,898)
               and abs(float(r['time'])-target)<.1]
        assert {0x15785e00,0x1f063a00,0x0303b600}<={int(r['acc9']) for r in es if -.01<float(r['time'])-kick<.015}
        downbeats.append(round(1000*(kick-target),3))
    l=round((first-.10)*RATE)
    head=samples(board/'original.wav',l,round(.3*RATE))
    ref_start=l+int(np.flatnonzero(np.any(head!=0,axis=1))[0])
    assert abs(ref_start/RATE-first)<.01
    drum=samples(board/'original.wav',ref_start,RATE//10)[:,0].astype('float64')
    fx={}
    for cue,folder in ((0x5f,work/'note5f'),(0x2a,work/'note2a'),(0x49,work/'note49')):
        at=next(float(r['time']) for r in read_csv(folder/'effects.csv') if int(r['cue'])==cue)
        fx[cue]=samples(folder/'original.wav',round(at*RATE),round((.24 if cue!=0x49 else 1.65)*RATE))[:,0]
    # Fixed pairs from the two cabinet clocks, including two strips moving
    # at different times. Compare the entire active area at F3 pen precision.
    photos=[(95,13045),(97,13046),(98,13047),(99,13048),(100,13049),
            (109,13056),(110,13057),(111,13058),(112,13059),(113,13060),
            (164,13103),(334,13246),(335,13247),(336,13248),(337,13249),(338,13250)]
    for age,frame in photos:
        with Image.open(p2/f'card-{age}.png') as a, Image.open(native/'final-versus/screenshots'/f'frame_{frame:05d}.png') as b:
            A=np.asarray(a.convert('RGB'))>>3;B=np.asarray(b.convert('RGB'))[8:232]>>3
            assert np.array_equal(A,B),(age,frame,np.count_nonzero(np.any(A!=B,axis=2)))
    results=[]
    for folder,arcade,games in [(cup,work/'cup',world),(native/'final-versus',p2,pk)]:
        attacks={'8e01071f64':0x5f,'8e0105246c':0x2a,'8e0102277e':0x49}
        packets={(int(r['tick']),attacks[r['packet']]):float(r['time']) for r in read_csv(arcade/'packets.csv') if r['packet'] in attacks}
        port=np.memmap(folder/'output.raw','<i2','r').reshape(-1,2)
        quiet=np.memmap(folder.with_name(folder.name+'-quiet')/'output.raw','<i2','r').reshape(-1,2)
        assert port.shape==quiet.shape
        for run,game in zip(score_runs(folder,s),games,strict=True):
            effects=[r for r in run.commands if r['cmd']==1 and r['source']!=run.source]
            final=game['final'];cues=(0x49,) if final else (0x5f,0x2a)
            assert all(r['channels']==1 and r['slot']>=s.voices for r in effects)
            proof={}
            for r,cue,tick in zip(effects,cues,game['effects'],strict=True):
                lo=r['output_frames']-RATE//12
                phrase=fx[cue]
                cc,_,_=locate(port[lo:lo+len(phrase)+RATE//4,0],phrase,0,len(phrase)+RATE//4)
                isolated,_,_=locate(quiet[lo:lo+len(phrase)+RATE//4,0],phrase,0,len(phrase)+RATE//4)
                mix=samples(arcade/'field.wav',round(packets[tick,cue]*RATE)-RATE//12,len(phrase)+RATE//4)[:,0]
                original,_,_=locate(mix,phrase,0,len(mix))
                proof[f'{cue:02x}']=[round(original,4),round(cc,4),round(isolated,4)]
                if cue==0x49:assert min(original,cc)>.75
                assert isolated>.65,(cue,isolated)
            when=effects[-1]['output_frames']/RATE
            fade=when+(120 if final else 60)*TICK
            assert abs(run.end-fade-(90 if final else 63)*TICK)<.045
            if final:assert abs(when-run.origin-401*TICK)<.045
            else:
                hit=effects[0]['output_frames']/RATE-run.origin
                assert 310*TICK-.03<=hit<=(1023 if folder!=cup else 1013)*TICK+.03
                if folder!=cup:assert abs(hit-1023*TICK)<.03
            groups,_=run.fader(fade)
            # One offset per performance, from the first isolated drum.
            # Do not realign later bars or use the loop seam as another anchor.
            lo=round((run.origin-.10)*RATE);hi=round((run.origin+.20)*RATE)
            early=port[lo:hi].astype('int32')-quiet[lo:hi]
            # Both runs are digitally silent in the preceding window. Anchor
            # on the very first nonzero callback sample, not the best-fitting
            # waveform in the opening chord (five instruments at one pulse).
            ix=int(np.flatnonzero(np.any(early!=0,axis=1))[0]);beat=lo+ix
            assert 0<beat/RATE-run.origin<.065
            match=corr(drum,early[ix:ix+len(drum),0].astype('float64'))
            windows=[]
            for a,b in ((.25,3.25),(3.25,6.25),(9.5,12.5),(15,18)):
                if beat/RATE+b>fade:continue
                l=beat+round(a*RATE);h=beat+round(b*RATE)
                sound=port[l:h].astype('int32')-quiet[l:h]
                ref=samples(board/'original.wav',ref_start+round(a*RATE),h-l)
                lr=[];mixed=[];wrong=[]
                for ch in range(2):
                    A,B=timed_spectrum(ref[:,ch]),timed_spectrum(sound[:,ch])
                    lr.append(round(corr(A,B),4));mixed.append(round(corr(A,timed_spectrum(port[l:h,ch])),4));wrong.append(round(corr(A,np.roll(B,31,axis=0)),4))
                assert min(lr)>.6 and min(np.array(lr)-wrong)>.22,(a,lr,wrong)
                windows.append(dict(seconds=[a,b],stereo=lr,mixed=mixed,shifted=wrong))
            rms=[]
            for a,b in ((fade-.40,fade-.12),(run.end-.18,run.end-.06),(run.end+.04,run.end+.20)):
                l,h=round(a*RATE),round(b*RATE);d=port[l:h].astype('float64')-quiet[l:h]
                rms.append(round(sqrt(np.mean(d*d)),2))
            assert rms[0]>10 and rms[1]<rms[0]*.5 and rms[2]==0,rms
            results.append(dict(final=final,attacks=run.count,full_loops=run.count//len(s.attacks),
                seconds=round(run.end-run.origin,3),max_issue_error_ms=round(1000*run.error,3),
                fade_writes_per_slot=groups,opening_waveform=round(match,4),first_pcm_after_command_ms=round((beat/RATE-run.origin)*1000,3),fx_world_bmsx_control=proof,windows=windows,rms_before_fade_stop_after=rms))
    return dict(original=dict(cup=world,timeout=clock,p2=pk,natural=ending(work/'cup',world[-1]['stop']),skipped=ending(work/'timeout',clock[-1]['stop'])),
                isolated_downbeats_ms=downbeats,native=results,identical_result_pictures=photos)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('work',type=Path);p.add_argument('assets',type=Path);p.add_argument('p2_source',type=Path)
    p.add_argument('--native',type=Path);p.add_argument('--json',type=Path)
    a=p.parse_args();result=compare(a.work,a.assets,a.native or a.work,a.p2_source)
    text=json.dumps(result,indent=2)+'\n';print(text,end='')
    if a.json:a.json.write_text(text)
