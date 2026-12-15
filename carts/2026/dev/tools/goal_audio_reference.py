"""Check 68020 goal decisions against packets delivered to the independent EN CPU."""
import argparse
from pathlib import Path
from card_music_reference import read_csv

# First goal on each route. F3 issue time (in game ticks), cue, return PC.
ROUTES={
 'odd':(0x13b8,0x17b1,[(0x13b8,0x7d,0x17022),(0x1671,0x54,0x171c0)]),
 'even':(0x13b8,0x17b1,[(0x13b8,0x7e,0x17022),(0x13f5,0x7d,0x17100),(0x1671,0x54,0x171c0)]),
 'late':(0x13b8,0x16c1,[(0x13b8,0x7d,0x17022),(0x14ef,0x79,0x171c0)]),
 'own':(0x13b8,0x16bf,[]),
 'super':(0x14fe,0x1912,[(0x14fe,0x7f,0x17006),(0x17ad,0x79,0x171c0)]),
 'hyper':(0x1525,0x1867,[(0x1525,0x7f,0x17006),(0x171c,0x54,0x171c0)]),
}
# sequence, master volume (1884), return PC of the corresponding stop (1a58)
SOUND={0x54:(4,0x67,0x172ca),0x79:(14,0x66,0x172ca),0x7d:(18,0x73,0x172a2),
       0x7e:(19,0x73,0x172ac),0x7f:(20,0x73,0x172b6)}


def verify(directory,route):
    start,stop,expected=ROUTES[route]
    log=[l.split() for l in (directory/'debug.log').read_text().splitlines() if l and not l.startswith('>')]
    rows=[(r[0],*(int(v,16) for v in r[1:])) for r in log
          if r[0] in ('PLAY','STOP','GOAL_SIGN','RESUME','PLANE') and start<=int(r[1],16)<=stop]
    assert [r[1:] for r in rows if r[0]=='PLAY' and r[2] in SOUND]==expected
    if route=='even':assert ('GOAL_SIGN',0x13f5-30,255) in rows
    if route in ('super','hyper'):
        assert any(tag=='PLANE' and flags&0x300==0 and latch==255 for tag,_,flags,latch in (r for r in rows if r[0]=='PLANE'))
    assert [r[1] for r in rows if r[0]=='RESUME']==[stop]
    packets=[(int(r['tick']),r['packet']) for r in read_csv(directory/'packets.csv') if start<=int(r['tick'])<=stop]
    bits={f'{seq:02x}' for seq,_,_ in SOUND.values()}
    chosen=[(t,p) for t,p in packets if p[:2] in ('81','82','86') and p[2:4] in bits]
    want=[]
    for tick,cue,_ in expected:
        seq,gain,_=SOUND[cue];want.extend(((tick,f'81{seq:02x}'),(tick,f'86{seq:02x}{gain:02x}')))
    for cue in (0x7d,0x7e,0x7f,0x54,0x79):
        if any(c==cue for _,c,_ in expected):
            seq,_,pc=SOUND[cue];assert ('STOP',stop,cue,pc) in rows
            want.extend(((stop,f'86{seq:02x}00'),(stop,f'82{seq:02x}')))
    assert chosen==want,(chosen,want)
    print(route,':',' '.join(f'{cue:02X}@{tick:04X}' for tick,cue,_ in expected) or 'no scorer PA or goal music',
          f'; kickoff acknowledgement {stop:04X}; {len(chosen)} EN packets matched')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('directory',type=Path);a=p.parse_args()
    for route in ROUTES:verify(a.directory/route,route)
