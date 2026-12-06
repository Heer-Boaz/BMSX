"""Reproduce the two-player SUPER SHOOT on a one-human-player World cabinet.

The only changed setting is the operator's SPECIAL MENU switch, stored in the
93C46. Pass the NVRAM written by a factory capture_discipline.py boot.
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
args=parser.parse_args()
out=args.out.resolve()
out.mkdir(parents=True,exist_ok=False)
nvram=bytearray(args.factory_nvram.read_bytes())
assert nvram[0x14]==0x8d and sum(struct.unpack_from('<16H',nvram))&0xffff==0
nvram[0x14]&=~8
struct.pack_into('<H',nvram,30,-sum(struct.unpack_from('<15H',nvram))&0xffff)
(out/'intcup94').mkdir()
(out/'intcup94/eeprom').write_bytes(nvram)

# All breakpoints in play are read-only: choose the menu row, make the
# pass, debit four units, start the recipient's pose, shoot, resolve keeper.
points=(
    (0x2db18,'MENU','b@4114a1,b@4128dd,w@410e9c'),
    (0xd3ec,'TRIGGER','d0,a2,w@(a2+8),w@(a2+a),w@410e9c'),
    (0xd426,'ISSUE','a2,w@410e9c,b@411b3b'),
    (0xd432,'DEBIT','a2,w@410e9c,b@410e99'),
    (0x10af0,'ANIMATION','a2,b@411b3b'),
    (0x10b7c,'KICK','a2,w@410e9c'),
    (0x12ec2,'KEEPER','a2,w@410b68'),
)
lines=['focus maincpu','g']
for pc,label,fields in points:
    fmt=' '.join(['%X']*(2+fields.count(',')))
    lines.append(f'bpset {pc:x},1,{{printf "{label} {fmt}\\n",w@408114,{fields};g}}')
lines+=['bpset 1898,w@(sp+4)==61 || w@(sp+4)==5e || w@(sp+4)==60,{printf "VOICE %X %X %X\\n",w@408114,w@(sp+4),d@sp;g}','g','quit']
debug=out/'super.debug'
debug.write_text('\n'.join(lines)+'\n')
with (out/'mame.log').open('w') as stream:
    subprocess.run([str(args.mame.resolve()),'intcup94','-rompath',str(args.rom_dir.resolve()),
        '-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0','-skip_gameinfo','-noplugins',
        '-autoboot_delay','0','-autoboot_script',str(Path(__file__).with_suffix('.lua').resolve()),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','150'],
        cwd=out,env={**os.environ,'IC94_OUT':str(out),
                     'IC94_INPUT':str(Path(__file__).resolve().parents[1]/'replays/super-shoot-arcade.csv')},
        stdout=stream,stderr=subprocess.STDOUT,check=True)
events=[line.split() for line in (out/'debug.log').read_text().splitlines() if not line.startswith('>')]
for event in ('MENU DC3 85 5 5','ISSUE 1394 40F568 5 0','DEBIT 1394 40F568 1 FF',
              'ANIMATION 1394 40F768 0','KICK 1456 40F768 1','KEEPER 1487 410A68 1100',
              'VOICE 1394 61 10AF8','VOICE 1456 5E 10B84','VOICE 1487 60 12ED6'):
    assert event.split() in events,event
for r in events:
    if r and r[0] in ('MENU','ISSUE','DEBIT','ANIMATION','KICK','KEEPER'): print(' '.join(r))
