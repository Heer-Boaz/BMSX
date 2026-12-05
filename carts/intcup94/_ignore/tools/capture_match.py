"""Observe a cold-boot match with original inputs, unmodified game state and programmed ES5505 voices."""

import argparse
import os
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame', required=True, type=Path)
parser.add_argument('--rom-dir', required=True, type=Path)
parser.add_argument('--game', choices=('pwrgoal', 'intcup94'), default='intcup94')
parser.add_argument('--route', choices=('idle', 'right', 'shoot', 'pass'), required=True)
parser.add_argument(
    '--trace-kickoff',
    action='store_true',
    help='Read-only original 2.2O CPU observations during first P1 control',
)
parser.add_argument('--trace-attack', action='store_true',
                    help='Observe both 2.2O keepers and the ball during the open-play attack, through tick 0xd7f.')
parser.add_argument('--captain-fixture', choices=('air','ground'),
                    help='Controlled comparison ONLY: set actor bit 9 at b352; ground also sets the entry facing at c028.')
parser.add_argument('--out', required=True, type=Path)
args = parser.parse_args()
if args.trace_attack:
    assert args.game=='intcup94' and not args.trace_kickoff and not args.captain_fixture
if args.captain_fixture:
    assert args.trace_kickoff and args.game=='intcup94' and args.route=='right'
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=False)
for sub in ('config', 'nvram', 'snap'):
    (out / sub).mkdir()
command = [
    str(args.mame.resolve()),
    args.game,
    '-rompath',
    str(args.rom_dir.resolve()),
    '-video',
    'none',
    '-sound',
    'sdl',
    '-nothrottle',
    '-nosleep',
    '-frameskip',
    '0',
    '-skip_gameinfo',
    '-noplugins',
    '-autoboot_delay',
    '0',
    '-autoboot_script',
    str(Path(__file__).with_suffix('.lua').resolve()),
    '-inipath',
    str(out / 'config'),
    '-cfg_directory',
    str(out / 'config'),
    '-nvram_directory',
    str(out / 'nvram'),
    '-snapshot_directory',
    str(out / 'snap'),
    '-seconds_to_run',
    '220',
]
env = dict(
    os.environ, SDL_VIDEODRIVER='dummy', SDL_AUDIODRIVER='dummy', IC94_OUT=str(out), IC94_ROUTE=args.route
)
if args.trace_kickoff:
    assert args.game == 'intcup94'
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1')
    start = 'w@408114>=a60 && w@408114<a76'
    ball = ',w@408114,a2,d2,d3,d4,w@410b68,w@410b6c,w@410b6e,d@410b80,d@410b88,d@410b8c'
    commands = ['focus maincpu', 'g']
    for addr, tag in ((0x7CA8, 'IN'), (0x7CAC, 'OUT')):
        commands.append(
            f'bpset {addr:x},{start},{{printf "IC_BALL_{tag} %04X %08X %08X %08X %08X %04X %04X %04X %08X %08X %08X\\n"{ball};g}}'
        )
    for addr in (0xBDD2, 0x6760, 0x67D2, 0x733C, 0x7416):
        commands.append(
            f'bpset {addr:x},({start}) && a2==40f568,{{printf "IC_P1 %04X %06X %06X %08X %04X %04X %04X %04X\\n",w@408114,pc,d@sp,a2,d0&ffff,d1&ffff,w@(a2+6),w@(a2+42);g}}'
        )
    commands.append(
        f'bpset 1884,({start}),{{printf "IC_SOUND %04X %06X %04X\\n",w@408114,d@sp,w@(sp+4);g}}'
    )
    commands.append(
        'wpset 410070,4,w,w@408114>=a40 && w@408114<a76,{printf "IC_FRA_XY %04X %06X %06X %06X %04X %04X\\n",w@408114,pc,d@sp,d@(sp+4),d2&ffff,d3&ffff;g}'
    )
    last_draw = 'ab0' if args.captain_fixture else 'a98'
    commands.append(
        f'bpset 2f7a,w@408114>=a65 && w@408114<{last_draw} && (a2==40f568 || a2==410068),'
        '{printf "IC_DUEL_DRAW %04X %06X %04X\\n",w@408114,a2,d0&ffff;g}'
    )
    if args.captain_fixture:
        commands += [
            'bpset b352,w@408114==a6e && a2==410068,{do w@(a2)=w@(a2)|200;g}',
            'bpset cdde,w@408114>=a70 && w@408114<ab0 && a2==40f568,'
            '{printf "IC_LIFT %04X %04X\\n",w@408114,d4&ffff;g}',
        ]
        if args.captain_fixture=='ground':
            commands.append('bpset c028,w@408114==a70 && a2==40f568,{do w@(a2+6)=w@41006e;g}')
    commands += [f'bpset 7ca8,w@408114=={last_draw}', 'g', 'bpclear', 'wpclear', 'g', 'quit']
    (out / 'probe.debug').write_text('\n'.join(commands) + '\n')
    command += ['-debug', '-debugger', 'qt', '-debugscript', str(out / 'probe.debug'), '-debuglog']
if args.trace_attack:
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_ATTACK='1')
    k='(a2==40ff68 || a2==410a68)'
    span='w@408114>=94e && w@408114<d80'
    commands=['focus maincpu','g',
        f'bpset 1354e,({span}) && {k},{{printf "IC_GK %X %X %X %X %X %X %X %X %X %X %X\\n",w@408114,a2,d2,d3,d4,w@(a2+6),w@(a2+58),w@(a2+6c),d@(a2+44),d@(a2+48),d@(a2+4c);g}}',
        f'bpset 2f7a,({span}) && {k},{{printf "IC_KEEPER_DRAW %X %X %X\\n",w@408114,a2,d0&ffff;g}}',
        f'bpset 7cac,{span},{{printf "IC_FLIGHT %X %X %X %X %X\\n",w@408114,d2,d3,d4,d@410b80;g}}',
        f'bpset 11fba,{span},{{printf "IC_TOUCH %X %X %X %X\\n",w@408114,a2,w@40e85c,w@(a2+28);g}}',
        'bpset 7ca8,w@408114==d80','g','bpclear','g','quit']
    (out / 'probe.debug').write_text('\n'.join(commands)+'\n')
    command += ['-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog']
with (out / 'mame.log').open('w') as log:
    subprocess.run(command, cwd=out, env=env, stdout=log, stderr=subprocess.STDOUT, check=True)
print((out / 'complete.csv').read_text(), end='')
