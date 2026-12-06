"""Cold-boot a real 2.2O cabinet. Observe natural P1 cards and their ensuing restarts."""
import argparse
import os
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame',required=True,type=Path)
parser.add_argument('--rom-dir',required=True,type=Path)
parser.add_argument('--out',required=True,type=Path)
parser.add_argument('--in-box',action='store_true',help='Controlled comparison: move only the first awarded spot to 1500/0e00 at 17d50.')
args=parser.parse_args()
out=args.out.resolve()
out.mkdir(parents=True,exist_ok=False)
lines=['focus maincpu','g']
for pc,label,fields in (
        (0x207da,'WHISTLE','a2,a3'),(0x1af66,'YELLOW','a3,b@(a2+d)'),(0x1b000,'RED','a3,b@(a2+d)'),
        (0x1b180,'EXIT','a3'),(0x17d1e,'RESTART','w@411f92,w@411f94'),
        (0x17fa0,'SPOT','a2,w@410b70,w@410b72,w@411916,w@411918,w@41191a'),
        (0x180fc,'KICK','a2,d0,d1'),(0x2c948,'PENALTY','w@411f92,w@411f94'),
        (0x1914a,'OUTCOME','b@4128cb,w@410e68,w@410e70'),(0x193aa,'CENTRE','w@410e68,w@410e70'),
        (0x191e8,'KEEPER','a4,w@410e68,w@410e70')):
    fmt=' '.join(['%X']*(2+fields.count(',')))
    lines.append(f'bpset {pc:x},1,{{printf "{label} {fmt}\\n",w@408114,{fields};g}}')
lines+=['bpset 1898,w@(sp+4)<7 || w@(sp+4)==4d,{printf "VOICE %X %X %X\\n",w@408114,w@(sp+4),d@sp;g}']
if args.in_box:
    lines+=['bpset 17d50,w@408114==fd2,{do w@411f92=1500;do w@411f94=e00;g}']
debug=out/'discipline.debug'
debug.write_text('\n'.join([*lines,'g','quit'])+'\n')
with (out/'mame.log').open('w') as stream:
    subprocess.run([str(args.mame.resolve()),'intcup94','-rompath',str(args.rom_dir.resolve()),
        '-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-skip_gameinfo','-noplugins',
        '-autoboot_delay','0','-autoboot_script',str(Path(__file__).with_suffix('.lua').resolve()),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','220'],
        cwd=out,env={**os.environ,'IC94_OUT':str(out)},stdout=stream,stderr=subprocess.STDOUT,check=True)
events=[line.split() for line in (out/'debug.log').read_text().splitlines() if not line.startswith('>')]
if args.in_box:
    assert ['PENALTY','FD3','1500','E00'] in events
    assert ['OUTCOME','11A2','4','0','0'] in events
else:
    cards=[(r[0],int(r[3],16)) for r in events if r and r[0] in ('YELLOW','RED')]
    assert cards[:6]==[('YELLOW',1),('YELLOW',2),('RED',3),('YELLOW',4),('YELLOW',5),('RED',6)],cards
    assert ['WHISTLE','E65','40F768','410668'] in events
    assert ['SPOT','1033','410668','33A','B71','40','98','158'] in events
    assert ['VOICE','1C42','4D','23CEE'] in events
print('Original field events:',*[r for r in events if r and r[0] in ('YELLOW','RED','KICK','OUTCOME')],sep='\n')
