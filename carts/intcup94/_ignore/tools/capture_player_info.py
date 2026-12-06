"""Observe the World player's FIX panel on two paid cabinet routes."""
import argparse
import os
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame',required=True,type=Path)
parser.add_argument('--rom-dir',required=True,type=Path)
parser.add_argument('--out',required=True,type=Path)
parser.add_argument('--wav',action='store_true',help='Capture the actual mixed DAC and EN packets as well as the field.')
parser.add_argument('--route',choices=('cards','goal','us-goal'),required=True)
variant=parser.add_mutually_exclusive_group()
variant.add_argument('--previous-goals',type=int,choices=(2,5),help='Controlled comparison: change only the scorer goal byte before 16fae increments it.')
variant.add_argument('--japan-captain',action='store_true',
                    help='Controlled printer entry: Japan captain, member 4, role 0, personal bytes ff/64. Stop after the snapshot.')
args=parser.parse_args()
out=args.out.resolve()
out.mkdir(parents=True,exist_ok=False)
cards=args.route=='cards'
tools=Path(__file__).resolve().parent
team='410e72' if args.route=='goal' else '410e6a'
goal_tick=0xe21 if args.route=='us-goal' else 0x13b8
fixture=(f'do b@{team}=14;do b@(a2)=b@(a2)|2;do b@(a2+63)=4;do w@(a2+14)=0;'
         'do b@(a2+18)=ff;do b@(a2+19)=64;') if args.japan_captain else ''
breaks=['focus maincpu','g']
if args.previous_goals:
    assert not cards
    # The original 16fae resolves 411ab4, then 16fb2 increments the byte.
    breaks.append(f'bpset 16fb2,w@408114=={goal_tick:x},{{do b@(a0+18)={args.previous_goals};g}}')
    for pc,label,regs in ((0x17300,'POST','d0'),(0x23b70,'FIELD_TEXT','d7'),(0x23cd2,'VOICE','w@(a6+9e)'),
                          (0x23dd2,'VOICE','w@(a6+9e)'),(0x23d72,'ACK','w@4127ca'),(0x23e74,'ACK','w@4127ca')):
        breaks.append(f'bpset {pc:x},w@408114>={goal_tick:x} && w@408114<{goal_tick+0x400:x},{{printf "{label} %X %X\\n",w@408114,{regs};g}}')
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
     'IC94_OUT':str(out),'IC94_CHALLENGE':'grip','IC94_ROUTE':'flank-shot' if args.route=='us-goal' else 'right','IC94_TRACE':'1','IC94_STOP':'8700',
     'IC94_INPUT_SCRIPT':str(tools/('capture_discipline.lua' if cards else 'capture_match.lua')),
     'IC94_INFO_FIRST':'1' if args.japan_captain else '0',
     'IC94_MILESTONE':'1' if args.previous_goals else '0'}
driver=tools/'capture_player_info.lua'
if args.wav:
    env['IC94_FIELD_SWITCHES']=str(driver);driver=tools/'probe_sound.lua'
with (out/'mame.log').open('w') as stream:
    subprocess.run([str(args.mame.resolve()),'intcup94','-rompath',str(args.rom_dir.resolve()),
        '-video','none',*(['-sound','sdl','-wavwrite',str(out/'field.wav')] if args.wav else ['-sound','none']),'-nothrottle','-nosleep','-frameskip','0','-skip_gameinfo','-noplugins',
        '-autoboot_delay','0','-autoboot_script',str(driver),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','200'],
        cwd=out,env=env,stdout=stream,stderr=subprocess.STDOUT,check=True)
