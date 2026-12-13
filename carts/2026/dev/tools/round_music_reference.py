"""Lifetimes of the two ROUND CLEAR branches on the unmodified World sound board."""
from card_music_reference import read_csv

TICK=28296/1667875


def world_rounds(folder):
    events=[]
    for line in (folder/'debug.log').read_text().splitlines():
        p=line.split()
        if p and p[0] in ('CUP','PLAY','STOP','QUALIFIED','PANEL'):
            events.append((p[0],*(int(v,16) for v in p[1:])))
    ring=read_csv(folder/'packets.csv')
    starts=[(i,r[1]) for i,r in enumerate(events) if r[0]=='PLAY' and r[2:]==(0x55,0x1f9d2)]
    result=[]
    for i,start in starts:
        qualified=next(r for r in reversed(events[:i]) if r[0]=='QUALIFIED' or r[0]=='CUP' and r[2]==0x1f932)
        entry=qualified[1]
        assert start-entry==76
        launch=next(r for r in events[i+1:] if r[0]=='STOP' and r[2]==0x55)
        end=launch[1];final=launch[3]==0x20100
        assert final or launch[3]==0x203c2
        sounds=[(r[2],r[3],r[1]) for r in events[i+1:] if r[0]=='PLAY' and r[1]<end]
        if final:
            assert sounds==[(0x49,0x200c2,start+401),(0x98,0x200e8,start+521)] and end==start+611
            assert any(r[:3]==('CUP',end,0x25c90) for r in events)
            notes=[('8d01024005',start+401),('8e0102277e',start+401)]
        else:
            assert [r[:2] for r in sounds]==[(0x5f,0x2028c),(0x2a,0x20324),(0x98,0x20376)]
            hit,chosen=sounds[0][2],sounds[1][2]
            wheels=[r[1] for r in events[i+1:] if r[0] in ('CUP','PANEL') and r[2]==0x20092 and r[1]<hit]
            wheel,=wheels
            assert wheel-entry in (349,359) and wheel+37<=hit<=wheel+740 and sounds[-1][2]==chosen+60 and end==chosen+123
            # The last penalty left a different note in EN part 07.
            notes=[('8f01071d',hit)] if qualified[0]=='QUALIFIED' else []
            notes += [('8d0107400d',hit),('8e01071f64',hit),('8f010524',chosen),('8d01054004',chosen),('8e0105246c',chosen)]
        fade=sounds[-1][2]
        packets=[(r['packet'],int(r['tick'])) for r in ring if start<=int(r['tick'])<=end]
        assert packets==[('8105',start),('860567',start),*notes,('890567003300',fade),('860500',end),('8205',end)]
        result.append(dict(entry=entry,start=start,effects=[v[2] for v in sounds[:-1]],fade=fade,stop=end,final=final))
    return result


def ending(folder,enter):
    rows=[(r['packet'],int(r['tick'])) for r in read_csv(folder/'packets.csv')]
    start,=[t for p,t in rows if p=='8110' and t>enter]
    end,=[t for p,t in rows if p=='8210' and t>start]
    over,=[t for p,t in rows if p=='8106' and t>end]
    fades=[t for p,t in rows if p=='89106e005200' and start<t<end]
    film,=[int(p[-1],16) for line in (folder/'debug.log').read_text().splitlines()
           if (p:=line.split()) and p[0]=='CUP' and p[2]=='25D8E' and enter<=int(p[1],16)<start]
    assert film in (1,2,3) and start==enter+(222 if film==3 else 218) and over==end+26
    # 272f8 initializes D7=1 for the timeout. A pad branches to 2730a
    # with the existing palette divider (1..8), even if 9E is now due.
    exit_loop=[(int(p[1],16),int(p[2],16)) for line in (folder/'debug.log').read_text().splitlines()
               if (p:=line.split()) and p[0]=='CUP' and p[2] in ('272F8','2730A') and start<=int(p[1],16)<end]
    action=exit_loop[0][1]==0x2730a
    if not action:assert end==start+0x1374+0x21c+67
    edge=next(t for t,pc in exit_loop if pc==0x2730a)
    assert 65<=end-edge<=72 and fades==([start+0x1374] if end>start+0x1374 else [])
    return dict(staff=start,fade=fades,stop=end,game_over=over,exit_edge=edge,action=action)
