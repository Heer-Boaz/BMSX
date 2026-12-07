"""Read complete EN score performances from the release core's APU command latch."""
import csv
from compare_selection_music import RATE


class ScoreRun:
    def __init__(self,score,source,commands,end_frame):
        self.score,self.source,self.commands=score,source,commands
        self.end=end_frame/RATE
        s=score
        slots=list(range(s.voices))
        n=len(s.attacks)
        error=0.;issued=0
        for r in commands:
            if r['cmd']==2:assert r['slot']>=s.voices, 'early instrument stop'
            if r['cmd']!=1:continue
            if r['source']!=source:
                assert r['slot']>=s.voices, 'another sound stole an active conductor slot'
                continue
            lap,j=divmod(issued,n)
            tick,key,role=s.attacks[j]
            assert (r['slot'],r['frames'],r['channels'])==(slots[role],s.ends[key+1],2)
            offset=r['start']-s.ends[key]
            assert 0<=offset<s.prefix+s.rate//32
            onset=r['output_frames']/RATE+(s.prefix-offset)/s.rate
            epoch=onset-(lap*s.period+lap*s.carry//s.den+tick)/44100
            if not issued:self.origin=epoch
            error=max(error,abs(epoch-self.origin))
            issued+=1
            if j==n-1 and s.period:slots=[slots[k] for k in s.perm]
        self.count,self.error=issued,error
        assert error<.04,error
        # A valid prefix is not enough: no due attack may disappear before STOP.
        lap,j=divmod(issued,n)
        if s.period or issued<n:
            assert (lap*s.period+lap*s.carry//s.den+s.attacks[j][0])/44100>self.end-self.origin-.045
        else:assert issued==n

    def fader(self,at):
        s=self.score
        levels=[0]*s.voices;groups=issued=0;masters=[4096]
        for i,r in enumerate(self.commands):
            if r['cmd']==1 and r['source']==self.source:
                key=s.attacks[issued%len(s.attacks)][1];issued+=1
                levels[r['slot']]=s.gains[key]
                masters=[v for v in masters if r['gain']==s.gains[key]*v>>12]
                assert masters
            if r['cmd']!=3 or r['slot']!=0:continue
            assert at is not None, 'unexpected fade'
            batch=self.commands[i:i+s.voices];t=r['output_frames']/RATE-at
            assert [(a['cmd'],a['slot'],a['output_frames']) for a in batch]==[(3,j,r['output_frames']) for j in range(s.voices)]
            # Adjacent EN levels can quantize identically on silent or quiet
            # voices. A following key-on constrains the same held master level.
            masters=[v for j,(when,v) in enumerate(s.slew) if when/44100<t+.045 and
                     (j+1==len(s.slew) or s.slew[j+1][0]/44100>t-.045) and
                     all(a['gain']==levels[a['slot']]*v>>12 for a in batch)]
            assert masters,(t,[a['gain'] for a in batch],levels)
            groups+=1
        assert bool(groups)==(at is not None)
        return groups,masters


def score_runs(folder,s,*,natural_release=False):
    _,key,role=s.attacks[0]
    source=None;commands=None
    with (folder/'commands.csv').open() as file:
        rows=({k:int(v) for k,v in row.items()} for row in csv.DictReader(file))
        for r in rows:
            if (r['cmd'],r['channels'],r['slot'],r['frames'])==(1,2,role,s.ends[key+1]):
                if source is None:source=r['source']
                assert r['source']==source
            if commands is None:
                if r['cmd']==1 and r['source']==source:commands=[r]
            elif r['cmd']==2 and r['slot']==0:
                assert not natural_release, 'unexpected hard stop of a one-shot'
                end=r['output_frames']
                for slot in range(1,s.voices):
                    stop=next(rows)
                    assert (stop['cmd'],stop['slot'],stop['output_frames'])==(2,slot,end)
                yield ScoreRun(s,source,commands,end)
                commands=None
            else:commands.append(r)
    if natural_release:
        assert not s.period and commands is not None
        run=ScoreRun(s,source,commands,(folder/'output.raw').stat().st_size//4)
        assert run.count==len(s.attacks), 'one-shot did not finish'
        yield run
    else:assert source is not None and commands is None,'missing or unfinished score'
