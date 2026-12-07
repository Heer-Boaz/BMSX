"""Probe the two B6 edges on single ending keys, not on a prerecorded song."""
import argparse
import json
import os
from pathlib import Path
import struct
import subprocess
import sys

ref=Path(__file__).resolve().parents[3]/'powergoal/_ignore/reference'
sys.path[:0]=[str(ref),str(ref/'tools')]
from powergoal.roms import audit_roms,reconstruct
from update_manifest import parse_driver
from en_music import TOOLS,RATE,single_key
from en_score import tracks,events


def compare(rom,mame,out):
    specs=parse_driver((ref/'reference/mame/taito_f3.cpp').read_text(),['intcup94'])['intcup94']
    specs['regions']=[r for r in specs['regions'] if r['name']=='taito_en:audiocpu']
    chips,audit=audit_roms([rom],'intcup94',specification=specs)
    assert audit['valid']
    en=reconstruct(chips,specs)[0]['taito_en:audiocpu']
    lane,_,strip,data=next(t for t in tracks(en,16) if t[0]==2)
    wheel,program=64,strip[1]
    keys={};pedal=[]
    for tick,op,x,y in events(data):
        if op==0xd9:program=y
        elif op==0xb0:wheel=y
        elif op==0xb6:pedal.append((tick,y))
        elif op<0x58 and tick in (8018,8594):keys[tick]=(lane,program,op,x,y,((0xb0,wheel),(0xb6,pedal[-1][1])))
    assert pedal==[(8018,127),(8595,0)] and list(keys)==[8018,8594]
    report={}
    for tick,key in keys.items():
        changes=((8595-tick,0xb6,0),)
        series={}
        for name,initial,after in [('source',key[-1],changes),('off',((0xb0,key[-1][0][1]),(0xb6,0)),changes),('held',key[-1],())]:
            d=out/f'{tick}-{name}';d.mkdir(parents=True)
            data=single_key((*key[:5],initial,after))
            (d/'keys.bin').write_bytes(struct.pack('>BBHBBHH',16,110,1,0,0,len(data),360)+data)
            subprocess.run([str(mame),'intcup94','-rompath',str(rom.parent),'-inipath','.','-cfg_directory','.',
                '-nvram_directory','.','-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
                '-skip_gameinfo','-noplugins','-autoboot_delay','0','-autoboot_script',str(TOOLS/'en_instrument.lua'),
                '-seconds_to_run','23'],cwd=d,env=dict(os.environ,SDL_AUDIODRIVER='dummy',SDL_VIDEODRIVER='dummy'),check=True)
            rows=list(struct.iter_unpack('<IBBH',(d/'oscillators.bin').read_bytes()))
            starts=[slot for _,slot,reg,word in rows if reg==0 and not word&3]
            stops=[at for at,slot,reg,word in rows if reg==0 and word&3]
            assert starts and len(stops)==(0 if name=='held' else len(starts))
            series[name]=stops
        # Same ROM key/velocity/gate and same cold board in every cell.
        # The long chord releases only after B6=0. On the next bass key,
        # lifting before note-off agrees with never having pressed the pedal.
        if tick==8018:assert min(series['source'])-max(series['off'])>.80*RATE
        else:assert series['source']==series['off']
        report[tick]=series
    return report


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('rom','mame','out'):p.add_argument(name,type=Path)
    a=p.parse_args()
    print(json.dumps(compare(a.rom.resolve(),a.mame.resolve(),a.out.resolve()),indent=2))
