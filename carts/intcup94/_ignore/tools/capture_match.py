"""Record a cold-boot match, controller inputs and ES5505 voices. State writes are confined to explicitly selected fixtures."""

import argparse
import os
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--mame', required=True, type=Path)
parser.add_argument('--rom-dir', required=True, type=Path)
parser.add_argument('--game', choices=('pwrgoal', 'intcup94'), default='intcup94')
parser.add_argument('--route', choices=('title', 'idle', 'right', 'shoot', 'pass', 'flank', 'flank-shot', 'touch-far', 'touch-us', 'touch-aim', 'wide-shot', 'corner'), required=True)
parser.add_argument(
    '--trace-kickoff',
    action='store_true',
    help='Read-only original 2.2O CPU observations during first P1 control',
)
parser.add_argument('--stadium', action='store_true', help='Read F3 video latches on the measured right, wide-shot or touch-far route.')
parser.add_argument('--trace-attack', action='store_true',
                    help='Observe both 2.2O keepers and the ball during the open-play attack, through tick 0xd7f.')
parser.add_argument('--celebration-variant',type=int,choices=range(1,8),
                    help='Controlled comparison ONLY: replace the regular goal variant at 16fae.')
parser.add_argument('--trace-sound',action='store_true',help='Observe accepted World sound commands, callers and caption cues through full time.')
parser.add_argument('--shootout',choices=('idle','played'),help='Controlled 1–1 at regulation expiry, physical paid shootout, observed at each contact and verdict.')
parser.add_argument('--trace-full-time', action='store_true',help='Follow the regulation clock at zero and the ordinary one-player result controller.')
parser.add_argument('--continue-input', choices=('none','credit','retry','normal','skip'),default='none',
                    help='Physical coin/start inputs at the continue screen. normal also selects a normal match on a tie.')
parser.add_argument('--result-fixture', choices=('win','draw'), help='Controlled comparison ONLY: set the team scores at 3c7c, after time expires.')
parser.add_argument('--trace-out', action='store_true',help='Observe the first World 2.2O out ball, its taker and the return to play.')
parser.add_argument('--trace-restart', action='store_true', help='Record the first goal, actor paths, live camera and conceding kickoff.')
parser.add_argument('--pass-fixture',choices=('regular','own','contested'),
                    help='World pass: change the initial delivery position/target, or give the ball to a rival before the queued release.')
parser.add_argument('--trace-goal', action='store_true',
                    help='Follow the first natural French goal through presentation and the next kickoff.')
parser.add_argument('--trace-service', choices=('high', 'low', 'air', 'france'),
                    help='High/low: two US catches; france: French keeper catches a US shot; air: controlled catch-roll on a French volley.')
parser.add_argument('--service-release', choices=('timeout','throw','kick'), default='timeout')
parser.add_argument('--service-aim', choices=('neutral','up','down','right','left'), default='neutral')
parser.add_argument('--captain-fixture', choices=('air','ground'),
                    help='Controlled comparison ONLY: set actor bit 9 at b352; ground also sets the entry facing at c028.')
parser.add_argument('--out', required=True, type=Path)
args = parser.parse_args()
if args.shootout:
    args.trace_full_time, args.result_fixture, args.continue_input = True, 'draw', 'retry'

if args.celebration_variant:
    assert args.trace_restart
if args.trace_goal:
    assert args.game=='intcup94' and args.route=='right' and not (args.trace_attack or args.trace_kickoff or args.captain_fixture or args.trace_service)
if args.trace_service:
    assert args.game=='intcup94' and args.route==('flank' if args.trace_service=='france' else 'right') and not (args.trace_attack or args.trace_kickoff or args.captain_fixture)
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
    '420' if args.trace_full_time or args.trace_sound else '220',
]
env = dict(
    os.environ, SDL_VIDEODRIVER='dummy', SDL_AUDIODRIVER='dummy', IC94_OUT=str(out), IC94_ROUTE=args.route
)
if args.stadium:
    assert args.game == 'intcup94' and args.route in ('right', 'wide-shot', 'touch-far')
    env['IC94_STADIUM'] = '1'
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
        # At 2f80c A0 has not yet been loaded. Use the actual receiver
        # pointer in the actor record, not A0 left by the preceding task.
        'bpset 2f810,w@408114>=b00 && w@408114<d80 && a0!=ffffffff,'
        '{printf "IC_CARRIER %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X %X\\n",'
        'w@408114,a2,w@(a2+8),w@(a2+a),w@(a2+6),w@(a2+42),w@(a2+44),w@(a2+84),w@(a2+88),a0,w@(a0+80),w@(a0+82),w@(a0+84),'
        'w@40e85c,w@411aba,w@40ff70,w@40ff72,w@40ff68,w@410b84,w@410b86,w@410b8c,w@410b8e,w@(a2+86);g}',
        'bpset 8520,w@408114>=b00 && w@408114<d80,{printf "IC_SHOT %X %X %X %X %X\\n",w@408114,a2,d0,d1,d@sp;g}',
        'bpset 8460,w@408114>=b00 && w@408114<d80,{printf "IC_PASS %X %X %X %X %X\\n",w@408114,a2,d0,d1,d@sp;g}',
        'bpset 2f7a,w@408114>=bbf && w@408114<d7e && (a2==410068 || a2==410368 || a2==410168),'
        '{printf "IC_ATTACK_DRAW %X %X %X\\n",w@408114,a2,d0&ffff;g}',
        'bpset 7ca8,w@408114==d80','g','bpclear','g','quit']
    (out / 'probe.debug').write_text('\n'.join(commands)+'\n')
    command += ['-debug','-debugger','qt','-debugscript',str(out/'probe.debug'),'-debuglog']
if args.trace_goal:
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_STOP='6550')
    script = Path(__file__).with_name('goal_trace.debug').resolve()
    command.extend(['-debug','-debugger','qt','-debugscript',str(script),'-debuglog'])
if args.trace_restart:
    assert args.game=='intcup94' and not (args.trace_goal or args.trace_service or args.trace_kickoff or args.trace_attack)
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_RESTART='1', IC94_STOP='6800')
    script = Path(__file__).with_name('restart_trace.debug').resolve()
    if args.celebration_variant:
        content=script.read_text().replace('bpset 16fae,1,{',f'bpset 16fae,1,{{do b@4127d1={args.celebration_variant};')
        script=out/'controlled-variant.debug'
        script.write_text(content)
    command.extend(['-debug','-debugger','qt','-debugscript',str(script),'-debuglog'])
if args.trace_out:
    assert args.game=='intcup94'
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_OUT_PLAY='1', IC94_STOP='5000')
    script = Path(__file__).with_name('setpiece_trace.debug').resolve()
    command.extend(['-debug','-debugger','qt','-debugscript',str(script),'-debuglog'])
if args.trace_full_time:
    assert args.game == 'intcup94'
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_FINISH=args.continue_input, IC94_STOP='23000')
    if args.shootout:
        env['IC94_PK'] = args.shootout
    script = Path(__file__).with_name('shootout_trace.debug' if args.shootout else 'full_time_trace.debug')
    if args.result_fixture or args.trace_sound:
        source=script.read_text()
        if args.result_fixture:
            goals = '1;do w@410e70=' + ('0' if args.result_fixture=='win' else '1')
            source=source.replace('bpset 3c7c,1,{', 'bpset 3c7c,1,{do w@410e68='+goals+';')
        if args.trace_sound:
            probes=Path(__file__).with_name('sound_trace.debug').read_text().splitlines()[2:-2]
            source=source.removesuffix('g\nquit\n')+'\n'.join(probes)+'\ng\nquit\n'
        script=out/'result.debug';script.write_text(source)
    command += ['-debug','-debugger','qt','-debugscript',str(script.resolve()),'-debuglog']
else:
    assert not args.result_fixture and args.continue_input=='none'
if args.trace_sound and not args.trace_full_time:
    assert args.game=='intcup94' and '-debug' not in command
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_FINISH='none', IC94_STOP='23000')
    command.extend(['-debug','-debugger','qt','-debugscript',str(Path(__file__).with_name('sound_trace.debug').resolve()),'-debuglog'])
if args.pass_fixture:
    assert args.route=='pass' and args.game=='intcup94' and '-debug' not in command
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_STOP='3500')
    mode=args.pass_fixture
    if mode=='contested':
        # Complete rival possession (7c2a/7c4a/7c52); don't edit the ball
        # trajectory, return address, issuing player or the award/decision.
        setup='do b@40f569=b@40f569 & bf;do b@410069=b@410069 | 40;do d@411ab4=410068;do w@411ab8=ffff;do w@410b68=c001'
    else:
        x,tx=('e620','e400') if mode=='regular' else ('19e0','1c00')
        setup=f'do w@410b70={x};do w@410b72=c20;do d0={tx}0023;do d1=c20'
    regs='w@408114,a2,d@411ab4,w@410b68,w@410b70,w@410b72,w@410b74,w@410e68,w@410e70,w@410b6c,d@410b80'
    fmt=' '.join(['%X']*11)
    lines=['focus maincpu','g',f'bpset 846a,w@408114==a66,{{{setup};printf "ISSUE {fmt}\\n",{regs};g}}']
    for pc,label in ((0x8470,'REJECT'),(0x8472,'PASS'),(0x16f04,'OWN'),(0x16fae,'REGULAR'),
                     (0x24ac6,'CELEBRATE'),(0x173e0,'LAMENT'),(0x2a148,'PLAYER_INFO')):
        lines.append(f'bpset {pc:x},1,{{printf "{label} {fmt}\\n",{regs};g}}')
    script=out/'probe.debug'
    script.write_text('\n'.join([*lines,'g','quit'])+'\n')
    command.extend(['-debug','-debugger','qt','-debugscript',str(script),'-debuglog'])
if args.trace_service:
    from service_capture import observe
    observe(args.trace_service, args.service_release, args.service_aim, out, env, command)
with (out / 'mame.log').open('w') as log:
    subprocess.run(command, cwd=out, env=env, stdout=log, stderr=subprocess.STDOUT, check=True)
if args.pass_fixture:
    events=[line.split() for line in (out/'debug.log').read_text().splitlines()]
    first=next(e[1:] for e in events if e[:1]==['ISSUE'])
    if mode=='contested':
        assert first[:4]==['A66','40F568','410068','C001']
        assert ['REJECT',*first] in events
        assert not any(e[:2]==['PASS','A66'] for e in events)
    else:
        regular=mode=='regular'
        branch,actor,plane,home,away=('REGULAR','40F568','E5FD','1','0') if regular else ('OWN','410068','1A03','0','1')
        assert ['PASS',*first] in events
        assert any(e[:10]==[branch,'A66',actor,'40F568','3880',plane,'C20','A',home,away] for e in events)
        assert any(e[:4]==[('CELEBRATE' if regular else 'LAMENT'),'A85','40F568','40F568'] for e in events)
        assert any(e[:1]==['PLAYER_INFO'] for e in events)==regular
print((out / 'complete.csv').read_text(), end='')
