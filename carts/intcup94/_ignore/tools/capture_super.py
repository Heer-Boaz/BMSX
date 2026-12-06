"""Reproduce the two-player SUPER SHOOT on a one-human-player World cabinet.

The ordinary run only sets the operator's SPECIAL MENU switch, stored in the
93C46. Optional controlled runs change one variant byte AFTER the paid pass.
Pass the NVRAM written by a factory capture_discipline.py boot.
"""
import argparse
import os
from pathlib import Path
import struct
import subprocess

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame',required=True,type=Path)
parser.add_argument('--rom-dir',required=True,type=Path)
parser.add_argument('--factory-nvram',required=True,type=Path)
parser.add_argument('--out',required=True,type=Path)
mode=parser.add_mutually_exclusive_group()
mode.add_argument('--factory-pass',action='store_true',help='WITHOUT operator menu; supply only formation and 0:20 on a real long pass')
mode.add_argument('--force-variant',type=int,choices=(1,2),help='Controlled comparison, not another recorded menu selection')
args=parser.parse_args()
v=args.force_variant or 0
out=args.out.resolve()
out.mkdir(parents=True,exist_ok=False)
nvram=bytearray(args.factory_nvram.read_bytes())
assert nvram[0x14]==0x8d and sum(struct.unpack_from('<16H',nvram))&0xffff==0
if not args.factory_pass: nvram[0x14]&=~8
struct.pack_into('<H',nvram,30,-sum(struct.unpack_from('<15H',nvram))&0xffff)
(out/'intcup94').mkdir()
(out/'intcup94/eeprom').write_bytes(nvram)

# Each breakpoint observes execution. Only --force-variant writes game state.
points=(
    (0x2db18,'MENU','b@4114a1,b@4128dd,w@410e9c'),
    (0xd3ec,'TRIGGER','d0,a2,w@(a2+8),w@(a2+a),w@410e9c'),
    (0xd426,'ISSUE','a2,w@410e9c,b@411b3b'),
    (0xd432,'DEBIT','a2,w@410e9c,b@410e99'),
    (0x10af0,'ANIMATION','a2,b@411b3b'),
    (0x10b8c,'KICK','a2,w@410e9c'),
    (0x12cb2 if v==2 else 0x12ec2,'KEEPER','a2,w@410b68'),
    (0x16e66,'GOAL','w@410b68'),
)
lines=['focus maincpu','g']
for pc,label,fields in points:
    fmt=' '.join(['%X']*(2+fields.count(',')))
    lines.append(f'bpset {pc:x},1,{{printf "{label} {fmt}\\n",w@408114,{fields};g}}')
if v:
    lines.append(f'bpset d42a,w@408114==1394,{{do b@411b3b={v};g}}')
lines+=['bpset 1898,w@408114>=1394 && w@408114<=1525,{printf "VOICE %X %X %X\\n",w@408114,w@(sp+4),d@sp;g}','g','quit']
if args.factory_pass:
    debug=Path(__file__).with_name('factory_pass.debug').resolve()
    tape='super-shoot-factory.csv'
else:
    debug=out/'super.debug'
    debug.write_text('\n'.join(lines)+'\n')
    tape='super-shoot-arcade.csv'
with (out/'mame.log').open('w') as stream:
    subprocess.run([str(args.mame.resolve()),'intcup94','-rompath',str(args.rom_dir.resolve()),
        '-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-skip_gameinfo','-noplugins',
        '-autoboot_delay','0','-autoboot_script',str(Path(__file__).with_suffix('.lua').resolve()),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','150'],
        cwd=out,env={**os.environ,'IC94_OUT':str(out),'IC94_VARIANT':str(v),
                     'IC94_INPUT':str(Path(__file__).resolve().parents[1]/'replays'/tape)},
        stdout=stream,stderr=subprocess.STDOUT,check=True)
events=[line.split() for line in (out/'debug.log').read_text().splitlines() if not line.startswith('>')]
if args.factory_pass:
    for event in ('DEADLINE B6B 14 40F768 40F568 800 E00 0 0',
                  'DECIDE B6B 40F768 40F568 211 0 FD80 E00 FD80 E00 0',
                  'ACCEPT B6B 40F768 40F568 1 14 0 0','GP1 B6C 40F568 1','KICK C48 40F568'):
        assert event.split() in events,event
        print(event)
    raise SystemExit(0)

# 10af0 (focus) follows the 41-tick Hyper aura; 10b8c is common
# to both strike instructions. Values below are World execution oracles.
focus=('1394','1394','13BD')[v]
shout=('13E5','13FF','140C')[v]
kick=('1456','1470','147D')[v]
keeper=('1487','149F','14A8')[v]
goal=('14FE','1514','1525')[v]
for event in ('MENU DC3 85 5 5','ISSUE 1394 40F568 5 0','DEBIT 1394 40F568 1 FF',
              f'ANIMATION {focus} 40F768 {v}',f'KICK {kick} 40F768 1',
              f'KEEPER {keeper} 410A68 '+('1300' if v==2 else '1100'),
              f'GOAL {goal} '+('880' if v==2 else '1880'),f'VOICE {focus} 61 10AF8',
              f'VOICE {shout} '+('92' if v==2 else '91')+' 239F0',
              f'VOICE {kick} '+('5D 10B72' if v==2 else '5E 10B84'),
              'VOICE 14C6 96 12D70' if v==2 else f'VOICE {keeper} 60 12ED6'):
    assert event.split() in events,event
for r in events:
    if r and r[0] in ('MENU','ISSUE','DEBIT','ANIMATION','KICK','KEEPER','GOAL'): print(' '.join(r))
