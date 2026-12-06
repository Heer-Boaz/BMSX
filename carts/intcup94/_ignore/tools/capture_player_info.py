"""Observe the World player's FIX panel on two paid cabinet routes."""
import argparse
import os
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame',required=True,type=Path)
parser.add_argument('--rom-dir',required=True,type=Path)
parser.add_argument('--out',required=True,type=Path)
parser.add_argument('--route',choices=('cards','goal'),required=True)
parser.add_argument('--japan-captain',action='store_true',
                    help='Controlled printer entry: Japan captain, member 4, role 0, personal bytes ff/64. Stop after the snapshot.')
args=parser.parse_args()
out=args.out.resolve()
out.mkdir(parents=True,exist_ok=False)
cards=args.route=='cards'
tools=Path(__file__).resolve().parent
team='410e6a' if cards else '410e72'
fixture=(f'do b@{team}=14;do b@(a2)=b@(a2)|2;do b@(a2+63)=4;do w@(a2+14)=0;'
         'do b@(a2+18)=ff;do b@(a2+19)=64;') if args.japan_captain else ''
breaks=['focus maincpu','g']
for pc,label,regs in (
        (0x2a148,'SHOW','d@sp,a2,w@(a2),w@(a2+14),b@(a2+63),b@(a2+18),b@(a2+19),b@410e6a,b@410e72'),
        (0x2a1fe,'NAME','d@sp'),(0x2a252,'CLEAR','d@sp'),
        (0x1af66,'YELLOW','a3'),(0x1b000,'RED','a3'),(0x16fae,'GOAL','d@411ab4'),
        (0x16f04,'OWN','d@411ab4'),(0x172e6,'ANNOUNCE','d0')):
    fmt=' '.join(['%X']*(2+regs.count(',')))
    breaks.append(f'bpset {pc:x},1,{{{fixture if label=="SHOW" else ""}printf "{label} {fmt}\\n",w@408114,{regs};g}}')
debug=out/'probe.debug'
debug.write_text('\n'.join([*breaks,'g','quit'])+'\n')
env={**os.environ,'QT_QPA_PLATFORM':'offscreen','SDL_AUDIODRIVER':'dummy','SDL_VIDEODRIVER':'dummy',
     'IC94_OUT':str(out),'IC94_CHALLENGE':'grip','IC94_ROUTE':'right','IC94_TRACE':'1','IC94_STOP':'8700',
     'IC94_INPUT_SCRIPT':str(tools/('capture_discipline.lua' if cards else 'capture_match.lua')),
     'IC94_INFO_FIRST':'1' if args.japan_captain else '0'}
with (out/'mame.log').open('w') as stream:
    subprocess.run([str(args.mame.resolve()),'intcup94','-rompath',str(args.rom_dir.resolve()),
        '-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-skip_gameinfo','-noplugins',
        '-autoboot_delay','0','-autoboot_script',str(tools/'capture_player_info.lua'),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','200'],
        cwd=out,env=env,stdout=stream,stderr=subprocess.STDOUT,check=True)
