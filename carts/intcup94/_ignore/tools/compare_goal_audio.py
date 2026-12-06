"""Check all goal keys on the APU bus, and score and speech against the World DAC.

The public callback includes the stadium. Also run the same inputs with only
the respective key gains muted; subtract after mixing. No match state is
modified and no DAC recording is an input to the cart's asset build.
"""
import argparse
import json
import struct
import wave
from pathlib import Path

import numpy as np
from compare_audio import locate
from card_music_reference import read_csv
from compare_selection_music import RATE,corr,timed_spectrum

# goal score, independent stereo shouts, and the spare PA pair before music
PROGRAMS={'goal':(0x54,'goal',0,8),'goal2':(0x79,'goal2',0,8),
          'goal_call':(0x7d,'goal_call',8,2),'even':(0x7e,'even_goal',10,2),
          'special':(0x7f,'super_goal',10,2)}
PARTS={'goal_call':[(.05,.60),(1.2,2.),(4.05,4.78)],
       'even':[(.05,.60),(.64,1.10)],'special':[(.06,.85),(.90,1.52),(1.75,2.1)]}


def decode(directory,stem,first,voices):
    raw=(directory/f'ic_{stem}_music.bin').read_bytes()
    period,_,_,n,count,prefix,rate,v,nfade=struct.unpack_from('<9I',raw)
    assert period==nfade==0 and v==voices
    gains=struct.unpack_from(f'<{n}H',raw,36)
    j=36+2*((n+1)&~1);offsets=struct.unpack_from(f'<{n+1}I',raw,j)
    words=struct.unpack_from(f'<{count}I',raw,j+4*(n+1))
    notes=[]
    for word in words:
        k=(word>>20)&255
        notes.append((word&0xfffff,(word>>28)+first,offsets[k]+prefix,offsets[k+1],gains[k]))
    return notes,rate


def score_windows(bus,assets):
    windows=[]
    for name,(_,stem,first,voices) in PROGRAMS.items():
        rows,rate=decode(assets,stem,first,voices)
        sources={q['source'] for q in bus if q['cmd']==1 and q['channels']==2 and
                 (q['slot'],q['frames'],q['gain'])==(rows[0][1],*rows[0][3:])}
        if not sources:continue
        source,=sources
        times=[]
        for i,q in enumerate(bus):
            now=q['output_frames']/RATE
            if q['cmd']==1 and q['source']==source:
                tick,slot,start,end,gain=rows[len(times)]
                assert (q['slot'],q['frames'],q['gain'])==(slot,end,gain) and abs(q['start']-start)<rate//30
                if not times:natural_end=now
                times.append(now+(start-q['start'])/rate-tick/44100)
                if voices==2:
                    # In particular the rear-net impact must not take over
                    # the main voice while its echo continues on another slot.
                    end_of_key=now+(end-q['start'])/rate
                    natural_end=max(natural_end,end_of_key)
                    other=next((x for x in bus[i+1:] if x['slot']==slot and x['cmd'] in (1,2)),None)
                    if other: assert other['output_frames']/RATE+.022>=end_of_key,(name,slot,other,end_of_key)
                if first!=10 or len(times)<len(rows):continue
                until=natural_end
            elif times and first!=10 and q['cmd']==2 and q['slot']==first:
                assert all((e['cmd'],e['slot'],e['output_frames'])==(2,first+k,q['output_frames'])
                           for k,e in enumerate(bus[i:i+voices])) and len(bus[i:i+voices])==voices
                until=now
                if len(times)<len(rows):assert rows[len(times)][0]/44100>until-times[0]-.045
            else:continue
            deviation=max(abs(t-times[0]) for t in times);assert deviation<.04,(name,deviation)
            print(f'{name}: {len(times)}/{len(rows)} keys; end +{until-times[0]:.3f}s, worst issue clock {1000*deviation:.2f}ms')
            windows.append(dict(name=name,at=times[0],end=until,keys=len(times),issue_ms=1000*deviation))
            times=[]
        assert not times,(name,'incomplete capture')
    return sorted(windows,key=lambda w:w['at'])


def original(directory,cue):
    note=next(r for r in read_csv(directory/'effects.csv') if int(r['cue'])==cue)
    with wave.open(str(directory/'original.wav')) as w:
        assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(RATE,2,2)
        w.setpos(round(float(note['time'])*RATE))
        return np.frombuffer(w.readframes(6*RATE),'<i2').reshape(-1,2)


def compare(probes,native,assets,expected,shout,echo,fanfare):
    bus=[{k:int(v) for k,v in r.items()} for r in read_csv(native/'commands.csv')]
    windows=score_windows(bus,assets)
    print('field:',[(round(w['at'],3),w['name']) for w in windows])
    assert [w['name'] for w in windows]==expected
    live=np.memmap(native/'output.raw','<i2','r').reshape(-1,2)
    controls={}
    for group,path in [('shout',shout),('echo',echo),('fanfare',fanfare)]:
        if path:
            ctl=controls[group]=np.memmap(path,'<i2','r').reshape(-1,2)
            assert ctl.shape==live.shape
    levels={}
    for name in dict.fromkeys(expected):
        event=next(w for w in windows if w['name']==name)
        start,stop=event['at'],event['end']
        cue=PROGRAMS[name][0];ref=original(probes/f'note{cue:02x}',cue)
        lead=round((start-.10)*RATE)
        field=live[lead:min(len(live),round((start+6.15)*RATE))]
        group='shout' if name=='goal_call' else 'echo' if name in PARTS else 'fanfare'
        signal=field.astype('int32')-controls[group][lead:lead+len(field)]
        # Align the first transient ONCE. Do not separately re-time later
        # attacks or syllables. Keep the unaltered field mix on the same clock.
        i,k=round(.05*RATE),round(.20*RATE)
        anchor,at,gain=locate(signal[:,0],ref[i:i+k,0],0,round(.50*RATE))
        origin=at-i
        print(f'{name} first attack: {(lead+origin)/RATE:.3f}s, corr {anchor:.4f}, level {gain:.3f}')
        if name in PARTS:assert anchor>.80 and .7<gain<1.3,(name,anchor,gain)
        parts=PARTS.get(name,[(.04,1.2),(1.2,2.4),(2.4,min(3.65,stop-(lead+origin)/RATE-.07))])
        if name=='goal2' and stop-(lead+origin)/RATE>5:parts=[*parts,(3.75,4.9)]
        level=levels[name]=dict(at=(lead+origin)/RATE,attack_corr=anchor,attack_gain=gain,parts=[])
        for lo,hi in parts:
            a,b=round(lo*RATE),round(hi*RATE)
            metrics=[]
            for ch in range(2):
                x=signal[origin+a:origin+b,ch];y=ref[a:b,ch]
                X,Y=timed_spectrum(x),timed_spectrum(y)
                spectrum=corr(X,Y);rot=corr(X,np.roll(Y,len(Y)//2,axis=0))
                whole=corr(timed_spectrum(field[origin+a:origin+b,ch]),Y)
                metrics.append([spectrum,rot,whole])
            print(f'  {lo:.2f}..{hi:.2f}s: L/R spectrum '+', '.join(
                  f'{v:.4f} (shift {neg:.4f}; field {mix:.4f})' for v,neg,mix in metrics))
            assert all(v>(.75 if name in PARTS else .55) and v-neg>.40 for v,neg,_ in metrics),(name,lo,metrics)
            if name not in PARTS:assert all(mix>.55 for _,_,mix in metrics),(name,'field',metrics)
            power=np.sqrt(np.mean(signal[origin+a:origin+b].astype(float)**2,axis=0)/np.mean(ref[a:b].astype(float)**2,axis=0))
            assert np.all((power>.7)&(power<1.3)),(name,lo,power)
            level['parts'].append(dict(seconds=[lo,hi],spectrum_shift_field=metrics,rms_ratio=power.tolist()))
    return dict(events=windows,comparison=levels)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('probes',type=Path);p.add_argument('native',type=Path)
    p.add_argument('expected',nargs='+',choices=list(PROGRAMS))
    p.add_argument('--assets',type=Path,default=Path(__file__).resolve().parents[1]/'generated')
    p.add_argument('--shout-control',type=Path);p.add_argument('--echo-control',type=Path)
    p.add_argument('--fanfare-control',type=Path,required=True);p.add_argument('--json',type=Path)
    a=p.parse_args();result=compare(a.probes,a.native,a.assets,a.expected,a.shout_control,a.echo_control,a.fanfare_control)
    if a.json:a.json.write_text(json.dumps(result,indent=2)+'\n')
