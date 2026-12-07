"""Observe World game and sound CPUs through a regulation penalty or a paid PK GAME."""
import argparse
import os
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame',required=True,type=Path);parser.add_argument('--rom-dir',required=True,type=Path)
parser.add_argument('--out',required=True,type=Path)
parser.add_argument('--route',required=True,choices=('field-goal','field-save','series-win','series-loss','versus-draw','versus-right'))
a=parser.parse_args()
out=a.out.resolve();out.mkdir(parents=True,exist_ok=False)
tools=Path(__file__).parent.resolve()
lines=['focus maincpu','g']
env={**os.environ,'IC94_OUT':str(out),'IC94_TRACE':'1'}
if a.route.startswith('field'):
    # Actual yellow card; only move its awarded location inside the area.
    lines.append('bpset 17d50,w@408114==fd2,{do w@411f92=1500;do w@411f94=e00;g}')
    env.update(IC94_CHALLENGE='grip',IC94_BOX_CAPTURE='1',IC94_FIELD_SWITCHES=str(tools/'capture_discipline.lua'))
    if a.route=='field-save':env['IC94_CENTRE_KEEPER']='1'
elif a.route.startswith('versus'):
    env.update(IC94_MULTI_ROUTE='pk-'+a.route.removeprefix('versus-'),IC94_FIELD_SWITCHES=str(tools/'capture_multiplayer.lua'))
else:
    # Let the regular match expire; change only the score before the
    # continue decision. Payment, switches, PKs and verdict then run unaltered.
    lines.append('bpset 3c7c,1,{do w@410e68=1;do w@410e70=1;g}')
    env.update(IC94_ROUTE='right',IC94_STOP='23000',IC94_FINISH='retry',IC94_PK='played' if a.route=='series-win' else 'idle',
               IC94_FIELD_SWITCHES=str(tools/'capture_match.lua'))
for pc,tag,data in ((0x2c948,'FIELD','w@410e68,w@410e70'),(0x2ca6e,'SERIES','w@410e68,w@410e70'),
                    (0x2cfac,'ACTORS','w@4128c6'),(0x18752,'STRIKE','w@4128be,b@411d52'),(0x1892a,'DIVE','d0,d1'),
                    (0x18b20,'SAVE','w@4128c6'),(0x18eba,'NET','w@4128c6'),
                    (0x1914a,'FIELD_END','b@4128cb'),
                    (0x2cba0,'ATTEMPT','w@4128c6,w@4128c8'),(0x2cc8a,'VERDICT','w@4128c6,w@4128c8,d@4128b6,d@4128ba'),
                    (0x3f12,'RETURN','w@410e68,w@410e70'),(0xe5e2,'OFFER','d0,d@sp'),
                    (0xe860,'CHOICE','w@410e68,w@410e70'),(0x3b36,'RETRY','w@410e68,w@410e70'),
                    (0x1f932,'QUALIFIED','w@410e68,w@410e70')):
    fmt=' '.join(['%X']*(2+data.count(',')))
    lines.append(f'bpset {pc:x},1,{{printf "{tag} {fmt}\\n",w@408114,{data};g}}')
if a.route=='versus-right':
    # Record selected members independently of the active-joystick bit.
    for pc,data in ((0x1fc3c,'a2,b@(a2+0xc),b@(a2+0x14)'),
                    (0x1ffd0,'a2,d7,d1'),(0x1ff00,'a2,d7,d2'),(0x1ff4c,'a2,d7,d2'),
                    (0x1fe90,'a2,d7,d2'),(0x20092,'a2,d7,d2')):
        lines.append(f'bpset {pc:x},1,{{printf "PANEL %X %X %X %X %X\\n",w@408114,pc,{data};g}}')
for pc,tag in ((0x1898,'PLAY'),(0x1a58,'STOP')):
    lines.append(f'bpset {pc:x},1,{{printf "{tag} %X %X %X\\n",w@408114,w@(sp+4),d@sp;g}}')
debug=out/'music.debug';debug.write_text('\n'.join([*lines,'g','quit'])+'\n')
with (out/'run.log').open('w') as f:
    subprocess.run([str(a.mame.resolve()),'intcup94','-rompath',str(a.rom_dir.resolve()),
        '-video','none','-sound','sdl','-wavwrite',str(out/'field.wav'),'-nothrottle','-nosleep','-frameskip','0',
        '-skip_gameinfo','-noplugins','-autoboot_delay','0','-autoboot_script',str(tools/'probe_sound.lua'),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','420'],
        cwd=out,env=env,stdout=f,stderr=subprocess.STDOUT,check=True)
