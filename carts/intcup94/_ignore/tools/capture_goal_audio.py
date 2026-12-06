"""Observe the World goal conductor and EN queue, not merely the calls in the ROM.

Ordinary and Super use switch inputs only; Super uses the operator's menu.
The four controlled variations change only the prior team total, match time,
last touch or selected shot variant at the corresponding original decision.
"""
import argparse
import os
from pathlib import Path
import struct
import subprocess

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--mame',required=True,type=Path)
p.add_argument('--rom-dir',required=True,type=Path)
p.add_argument('--out',required=True,type=Path)
p.add_argument('--route',choices=('odd','even','late','own','super','hyper'),required=True)
p.add_argument('--factory-nvram',type=Path,help='Factory World EEPROM, required for the Super menu.')
args=p.parse_args()
out=args.out.resolve();out.mkdir(parents=True,exist_ok=False)
tools=Path(__file__).resolve().parent
special=args.route in ('super','hyper')
env={**os.environ,'IC94_OUT':str(out),'IC94_ROUTE':'right','IC94_TRACE':'1','IC94_STOP':'6600'}
lines=['focus maincpu','g']
if special:
    nv=bytearray(args.factory_nvram.read_bytes())
    assert nv[0x14]==0x8d and sum(struct.unpack_from('<16H',nv))&65535==0
    nv[0x14]&=~8
    struct.pack_into('<H',nv,30,-sum(struct.unpack_from('<15H',nv))&65535)
    (out/'intcup94').mkdir();(out/'intcup94/eeprom').write_bytes(nv)
    tape=out/'controls.csv'
    tape.write_text((tools.parent/'replays/super-shoot-arcade.csv').read_text()+'7800,0\n')
    env.update(IC94_INPUT=str(tape),IC94_VARIANT='2' if args.route=='hyper' else '0')
    if args.route=='hyper':lines.append('bpset d42a,w@408114==1394,{do b@411b3b=2;g}')
elif args.route=='even':
    lines.append('bpset 16ea0,w@408114==13b8,{do w@(a0)=1;g}')
elif args.route=='late':
    lines.append('bpset 16ec4,w@408114==13b8,{do w@411f06=14;g}')
elif args.route=='own':
    lines.append('bpset 16eec,w@408114==13b8,{do d@411ab4=40f568;g}')
for pc,tag,data in ((0x16e42,'PLANE','w@410b68,b@411d4a'),(0x16eb2,'SCORE','w@(a0),w@(a1)'),
                    (0x16f04,'OWN','d@411ab4'),(0x16ff8,'CHOICE','b@411d4a,b@(a6+4)'),
                    (0x170e8,'GOAL_SIGN','b@(a6+4)'),(0x17176,'CELEBRATION','w@4127cc,b@4127d1'),
                    (0x17288,'KICK_WAIT','w@4127c8'),(0x1729a,'RESUME','w@4127cc'),
                    (0x1884,'PLAY','w@(sp+4),d@sp'),(0x1a58,'STOP','w@(sp+4),d@sp')):
    cond='w@408114>=1380 && w@408114<1c00'
    if tag=='KICK_WAIT':cond+=' && w@4127c8==0'
    line=' '.join(['%X']*(2+data.count(',')))
    lines.append(f'bpset {pc:x},{cond},{{printf "{tag} {line}\\n",w@408114,{data};g}}')
debug=out/'probe.debug';debug.write_text('\n'.join([*lines,'g','quit'])+'\n')
env.update(QT_QPA_PLATFORM='offscreen',SDL_VIDEODRIVER='dummy',SDL_AUDIODRIVER='dummy',
           IC94_FIELD_SWITCHES=str(tools/('capture_super.lua' if special else 'capture_match.lua')))
with (out/'mame.log').open('w') as stream:
    subprocess.run([str(args.mame.resolve()),'intcup94','-rompath',str(args.rom_dir.resolve()),
        '-video','none','-sound','sdl','-wavwrite',str(out/'field.wav'),'-nothrottle','-nosleep','-frameskip','0',
        '-skip_gameinfo','-noplugins','-autoboot_delay','0','-autoboot_script',str(tools/'probe_sound.lua'),
        '-cfg_directory',str(out),'-nvram_directory',str(out),'-inipath',str(out),'-snapshot_directory',str(out),
        '-debug','-debugger','qt','-debugscript',str(debug),'-debuglog','-seconds_to_run','150'],
        cwd=out,env=env,stdout=stream,stderr=subprocess.STDOUT,check=True)
