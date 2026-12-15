"""Independent World main-CPU decisions, actual EN ring packets and ES downbeats."""
from card_music_reference import read_csv

TICK=28296/1667875
ROUTES={'field-goal':('box-goal',1),'field-save':('box-save',1),
        'series-win':('pk-win',8),'series-loss':('pk-loss',6),'versus-draw':('pk-draw',10),'versus-right':('pk-right',6)}


def world_transport(folder,route):
    debug=[]
    for line in (folder/'debug.log').read_text().splitlines():
        row=line.split()
        if row and row[0] in ('PLAY','STOP','FIELD','FIELD_END','SERIES','VERDICT','STRIKE','ACTORS','SAVE','NET','OFFER','RETURN','RETRY','CHOICE','QUALIFIED'):
            debug.append((row[0],*(int(x,16) for x in row[1:])))
    field=route.startswith('field')
    start,= [r[1] for r in debug if r[0]=='PLAY' and r[2:]==(0x7a,0x2c9ba if field else 0x2cae6)]
    stop_pc=0x19252 if field else 0x19536 if route=='versus-draw' else 0x194e6
    stop,=[r[1] for r in debug if r[0]=='STOP' and r[2:]==(0x7a,stop_pc)]
    assert ('ACTORS',start-1,0) in debug
    intro=next(r[1] for r in debug if r[0]==('FIELD' if field else 'SERIES'))
    assert start-intro==(48 if field else 3)
    assert sum(r[0]=='STRIKE' and start<=r[1]<stop for r in debug)==ROUTES[route][1]
    banner,=[r[1] for r in debug if r[0]=='PLAY' and r[2]==0x0b and start<=r[1]<stop]
    assert banner==start+68
    fade=[r[1] for r in debug if r[0]=='PLAY' and r[2]==0x9d and start<=r[1]<stop]
    if field:
        impact,=[r[1] for r in debug if r[0]==('NET' if route=='field-goal' else 'SAVE') and start<r[1]<stop]
        assert fade==[impact+(61 if route=='field-goal' else 1)] and stop==fade[0]+211
    else:
        verdict,=[r for r in debug if r[0]=='VERDICT' and start<r[1]<stop]
        assert ('PLAY',verdict[1]+60,0x22,0x19472) in debug
        if route=='versus-draw':
            assert not fade and verdict[2:]==(10,0,0xffffffff,0xffffffff) and stop==verdict[1]+60
            assert ('OFFER',stop+1,1,0x3da4) in debug
            assert any(r[0]=='RETRY' and r[1]>stop for r in debug)
            assert not any(r[0]=='CHOICE' and r[1]>stop for r in debug)
        else:
            assert fade==[verdict[1]] and stop==fade[0]+112
            if route=='versus-right':assert verdict[2:4]==(6,3) and ('QUALIFIED',stop+1,0,0) in debug
    packets=[(r['packet'],int(r['tick']),float(r['time'])) for r in read_csv(folder/'packets.csv') if start<=int(r['tick'])<=stop]
    expected=[('810f',start),('860f67',start),*(('890f67003300',t) for t in fade),('860f00',stop),('820f',stop)]
    assert [(q,t) for q,t,_ in packets if q in {e[0] for e in expected}|{'890f67003300'}]==expected
    first=next(time for q,_,time in packets if q=='810f')
    speech=next(time for q,_,time in packets if q=='8e01022c7e')
    es=next(float(r['time']) for r in read_csv(folder/'effects.csv') if r['bank']=='7' and float(r['time'])>=first)
    return dict(entry_tick=intro,start_tick=start,banner_tick=banner,fade_ticks=fade,stop_tick=stop),es,speech


def downbeats(folder):
    # The first dry percussion entry and two companions identify the start
    # of each bar cycle on the ES bus even when the detuned string attacks
    # change order. These observed registers are NOT inputs to the compiler.
    keys=[(float(r['time']),int(r['acc9']),int(r['pitch'])) for r in read_csv(folder/'effects.csv') if r['bank']=='7']
    first=keys[0][0];period=6144*60/(96*135)
    offsets=[]
    for j in range(4):
        target=first+j*period
        window=[(time,acc,pitch) for time,acc,pitch in keys if target-.02<time<target+.04]
        onset,=[time for time,acc,pitch in window if (acc,pitch)==(0x1c829e7f,898)]
        assert {(0x1d24b07f,1516),(0xa9e87f,1516)}<={(acc,pitch) for _,acc,pitch in window}
        assert abs(onset-target)<TICK
        offsets.append(round((onset-target)*1000,3))
    return first,offsets
