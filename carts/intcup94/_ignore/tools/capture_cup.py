"""Cold-boot a World 2.2O cabinet and exercise its seven qualifying decisions."""
import argparse
import os
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame',required=True,type=Path)
parser.add_argument('--rom-dir',required=True,type=Path)
parser.add_argument('--out',required=True,type=Path)
parser.add_argument('--audio',action='store_true',help='observe both sound CPUs and the public stereo mix')
parser.add_argument('--skip-credits',nargs='?',type=int,const=400,metavar='FRAME',
                    help='press the participating member action this many scanouts after the ending choice (default: 400)')
parser.add_argument('--roulette-timeout',action='store_true')
args=parser.parse_args()
out=args.out.resolve()
out.mkdir(parents=True,exist_ok=False)
# Breakpoints observe the arcade's own controller. Only the match score
# and expired clock are injected; neither country, rounds nor RNG are set.
pcs=(0x1f868,0x1f8ee,0x3b36,0x3c40,0x1f932,0x20092,0x201ee,0x20282,
     0x202c2,0x20304,0x2034e,0x203e8,0x3dd4,0x25c90,0x25d8e,
     0x27220,0x27c46,0x272f8,0x2730a,0x25da0,0x3e5e,0x281c8)
fields='w@408114,pc,w@40f55c,b@410e6a,b@410e72,w@412928,b@41194a,w@40e85c,w@411f86,w@411f88,w@411f70,w@412864'
lines=['focus maincpu','g']+[f'bpset {pc:x},1,{{printf "CUP '+ ' '.join(['%X']*12)+'\\n",'+fields+';g}' for pc in pcs]
tools=Path(__file__).parent.resolve()
script=tools/'capture_cup.lua'
sound=['-sound','none']
if args.audio:
    for pc,tag in ((0x1898,'PLAY'),(0x1a58,'STOP')):
        lines.append(f'bpset {pc:x},1,{{printf "{tag} %X %X %X\\n",w@408114,w@(sp+4),d@sp;g}}')
    script=tools/'probe_sound.lua'
    sound=['-sound','sdl','-wavwrite',str(out/'field.wav')]
lines+=['bpset 3c48,w@40f55c>0 && w@40f55c<=7,{do w@411f06=0;do w@410e68=1;do w@410e70=0;g}',
        'bpset 20572,1,{printf "DECK %X %X %08X %08X %08X %08X\\n",w@408114,w@40f55c,d@411f76,d@411f7a,d@411f7e,d@411f82;g}','g','quit']
debug=out/'cup.debug'
debug.write_text('\n'.join(lines)+'\n')
env=os.environ.copy()
env.update(IC94_CUP_OUT=str(out),IC94_STOP=str(int(not args.roulette_timeout)),IC94_SKIP=str(args.skip_credits if args.skip_credits is not None else -1))
if args.audio:
    env.update(IC94_OUT=str(out),IC94_FIELD_SWITCHES=str(tools/'capture_cup.lua'))
with (out/'mame.log').open('w') as stream:
    subprocess.run([str(args.mame.resolve()),'intcup94','-rompath',str(args.rom_dir.resolve()),
        '-video','none',*sound,'-nothrottle','-nosleep','-frameskip','0','-skip_gameinfo','-noplugins',
        '-autoboot_delay','0','-autoboot_script',str(script),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','420'],
        cwd=out,env=env,stdout=stream,stderr=subprocess.STDOUT,check=True)
