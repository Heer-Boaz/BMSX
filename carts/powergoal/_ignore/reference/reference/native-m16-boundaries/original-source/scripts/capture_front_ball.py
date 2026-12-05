#!/usr/bin/env python3
"""Capture a naturally reached front-facing ball action and its real caller return.

No original game RAM, ROM or CPU-register writes.  Optional --human reuses
the retained ordinary input-port scenario and its NVRAM seed.  Every run has
both a wall-time limit and an emulated-frame limit; partial runs are retained.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from capture_ai import save
from validate_gameplay import parse_registers

ROOT = Path(__file__).resolve().parents[1]
FAMILIES = {'31810': (0x31810, 0x31818), '319ce': (0x319ce, 0x319d6)}
EVENT_NAMES = ('BODY', 'DIRECT', 'PROJECT', 'SPRITE', 'SHADOW', 'SOUND',
               'SOUNDSTOP', 'CLAIM', 'RELEASE', 'LAUNCH', 'CALLBACK', 'EFFECT',
               'TASKSTOP', 'TASKRESUME', 'MATCHWAKE', 'TASKCREATE', 'REGISTER')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def event(command, identity):
    address, fields = command
    name = fields[0]
    values = fields[1:]
    fmt = name + ' ENTRY=%08X ' + ' '.join(key + '=%08X' for key, _ in values)
    expressions = ['pc'] + [expression for _, expression in values]
    action = 'printf "' + fmt + '\\n",' + ','.join(expressions) + ';g'
    return f'bpset {address:x},{identity} && temp5==0,{{{action}}}'


def parse_events(text):
    found = []
    for line in text.splitlines():
        name = line.split(' ', 1)[0]
        if name in EVENT_NAMES:
            found.append({'kind': name, **{
                key.lower(): int(value, 16)
                for key, value in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)', line)
            }})
    return found


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mame', default='mame')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--family', choices=FAMILIES, required=True)
    parser.add_argument('--entry', type=lambda value: int(value, 0))
    parser.add_argument('--human', action='store_true')
    parser.add_argument('--gameplay-only', action='store_true',
                        help='Observe only entries with original dispatch word410126 zero; '
                             'exclude the interruptible scripted attract table')
    parser.add_argument('--frame', type=int, default=1000)
    parser.add_argument('--max-frame', type=int, default=36000)
    parser.add_argument('--updates', type=int, default=200)
    parser.add_argument('--timeout', type=int, default=180)
    args = parser.parse_args()
    if not 0 < args.frame < args.max_frame or not 1 <= args.updates <= 400:
        raise ValueError('Require 0 < frame < max-frame and 1..400 intervals')
    entries = FAMILIES[args.family]
    if args.entry is not None:
        if args.entry not in entries:
            raise ValueError('Selected entry does not belong to selected family')
        entries = (args.entry,)
    executable = shutil.which(args.mame)
    if executable is None:
        raise ValueError('MAME executable not found')
    executable = str(Path(executable).resolve())
    out = args.out.resolve()
    if out.exists() and any(out.iterdir()):
        raise ValueError('Use a new empty directory')
    for sub in ('config', 'nvram', 'snapshots'):
        (out / sub).mkdir(parents=True, exist_ok=True)

    identity = 'a2==temp2 && d@40e776==temp3'
    entry_condition = 'w@410126==0' if args.gameplay_only else '1'
    commands = ['focus maincpu', 'g'] + [f'bpset {entry:x},{entry_condition}' for entry in entries]
    commands += ['g', 'temp1=d@sp', 'temp2=a2', 'temp3=d@40e776',
                 'temp4=d@(sp+4)', 'temp5=0', 'bpclear']
    commands += save('ACTION_ENTRY')
    commands += ['printf "ENTRY_CONTEXT FRAME=%08X SLOT=%08X TASK=%08X RETURN=%08X OUTER=%08X LOD=%08X\\n",w@408114,temp3,w@(temp3+4),temp1,temp4,w@40fc48']
    finish = ';'.join(['temp5=1'] + save('FINISHED') + ['g'])
    caller_end = ';'.join(['trace off'] + save('CALLERAFTER') + ['quit'])
    caller_yield = ';'.join(['trace off'] + save('CALLERNEXTYIELD') + ['quit'])
    interrupted = ';'.join(['trace off'] + save('INTERRUPTED_RESUME') + ['quit'])
    rts = 0x3198c if args.family == '31810' else 0x31bae
    rts_event = ';'.join(save('ACTION_RTS') + [
        'trace caller-return.trace,maincpu,noloop', 'g'])
    common = [('FRAME', 'w@408114'), ('ACTOR', 'a2'), ('SLOT', 'd@40e776')]
    body = common + [('POSE', 'w@(a2+5a)'), ('COUNT', 'w@(a2+58)'),
                     ('X', 'w@(a2+6)'), ('Y', 'w@(a2+8)'), ('Z', 'w@(a2+a)'),
                     ('FACING', 'w@(a2+5e)'), ('LOD', 'w@40fc48'),
                     ('SCALE', 'd@(a2+54)'), ('D6', 'd6'), ('D7', 'd7')]
    events = [(pc, ['BODY', *body]) for pc in (0x31c1a, 0x31c32)]
    events += [(0x4580, ['PROJECT', *common, ('D2', 'd2'), ('D3', 'd3'), ('D4', 'd4')]),
               (0x45fa, ['PROJECT', *common, ('D2', 'd2'), ('D3', 'd3'), ('D4', 'd4')]),
               (0x177fa, ['SHADOW', *common, ('OFFSET', 'd5&ffff'),
                          ('X', 'w@(a2+6)'), ('Y', 'w@(a2+8)')])]
    for pc in (0x31a0, 0x3220):
        events.append((pc, ['SPRITE', *common, ('ID', 'd0&ffff'),
                          ('WORD', '(d0>>10)&ffff'), ('PX', 'd2&ffff'),
                          ('PY', 'd3&ffff'), ('DRAW', 'd4&ffff'),
                          ('SORT', 'a0&ffff'), ('RETURN', 'd@sp')]))
    for pc, name in ((0x1886, 'SOUND'), (0x1a4e, 'SOUNDSTOP'),
                     (0x9e4, 'TASKSTOP'), (0xa36, 'TASKRESUME'),
                     (0xaee, 'MATCHWAKE')):
        events.append((pc, [name, *common, ('ID', 'w@(sp+4)')]))
    ball = [('FLAGS', 'w@413b48'), ('OWNER', 'd@411b8a'),
            ('X', 'w@413b4e'), ('Y', 'w@413b50'), ('Z', 'w@413b52')]
    events.append((0x2b22a, ['CLAIM', *common, *ball]))
    for pc in (0x2afb4, 0x2b0f0, 0x2b288):
        events.append((pc, ['RELEASE', *common, *ball]))
    for pc in (0x32f42, 0x32f92):
        events.append((pc, ['LAUNCH', *common, ('D0', 'd0'), ('D1', 'd1'), ('D2', 'd2')]))
    events += [(0xb8a, ['CALLBACK', *common, ('ID', 'w@(sp+4)'), ('A0', 'a0')]),
               (0xb62, ['REGISTER', *common, ('A0', 'a0')]),
               (0xa8a, ['TASKCREATE', *common, ('ID', 'w@(sp+4)'), ('TARGET', 'd@(sp+6)')]),
               (0x52be, ['EFFECT', *common, ('ID', 'd0&ffff'), ('D2', 'd2'), ('D3', 'd3'), ('D4', 'd4')])]

    for update in range(args.updates):
        if update:
            commands += [
                f'bpset temp0,{identity} && w@408114==((temp6+1)&ffff)',
                f'bpset temp0,{identity} && w@408114!=((temp6+1)&ffff),{{{interrupted}}}',
                'g', 'bpclear']
        commands += save(f'BEFORE{update:04d}')
        commands += [f'bpset temp1,{identity} && temp5==0,{{{finish}}}',
                     f'bpset temp4,{identity} && temp5==1 && temp1!=14bfe && temp1!=14c10,{{{caller_end}}}',
                     f'bpset 14bf4,{identity} && temp5==1 && (temp1==14bfe || temp1==14c10),{{{caller_end}}}',
                     f'bpset 974,{identity} && temp5==0',
                     f'bpset 974,{identity} && temp5==1,{{{caller_yield}}}',
                     f'bpset {rts:x},{identity} && temp5==0,{{{rts_event}}}']
        commands += [event(item, identity) for item in events]
        if update < 2:
            commands.append(f'trace interval-{update:04d}.trace,maincpu,noloop')
        commands += ['g']
        if update < 2:
            commands += ['trace off']
        commands += ['bpclear'] + save(f'AFTER{update:04d}') + [
            'temp0=d@sp', 'temp6=w@408114']
    commands += ['quit', '']
    (out / 'probe.debug').write_text('\n'.join(commands))
    shutil.copyfile(__file__, out / 'capture-source.py')

    settings = {'SDL_VIDEODRIVER': 'dummy', 'SDL_AUDIODRIVER': 'dummy',
                'QT_QPA_PLATFORM': 'offscreen', 'PWRGOAL_TRACE_FRAME': str(args.frame),
                'PWRGOAL_TRACE_DIR': str(out), 'PWRGOAL_MAX_FRAME': str(args.max_frame),
                'PWRGOAL_CAPTURE_MAME_DIR': str(ROOT / 'mame')}
    seed_hashes = {}
    if args.human:
        shutil.copytree(ROOT / 'captures/nvram-seed-001', out / 'nvram', dirs_exist_ok=True)
        seed_hashes = {str(path.relative_to(out / 'nvram')): sha(path)
                       for path in (out / 'nvram').rglob('*') if path.is_file()}
        scenario = (ROOT / 'captures/player-control-001/scenario-resolved.lua').read_text()
        scenario = scenario.replace('["end_frame"]=2700', f'["end_frame"]={args.max_frame}')
        (out / 'scenario-source.lua').write_text(scenario)
        settings.update(PWRGOAL_SCENARIO=str(out / 'scenario-source.lua'),
                        PWRGOAL_SCENARIO_DIR=str(out))
    driver = '''local dir = assert(os.getenv("PWRGOAL_CAPTURE_MAME_DIR"))
if os.getenv("PWRGOAL_SCENARIO") then dofile(dir .. "/scenario.lua") end
dofile(dir .. "/trace_window.lua")
local machine = manager.machine
local screen = assert(machine.screens[":screen"])
local limit = assert(tonumber(os.getenv("PWRGOAL_MAX_FRAME")))
local out = assert(os.getenv("PWRGOAL_TRACE_DIR"))
_G.powergoal_front_ball_limit = emu.add_machine_frame_notifier(function()
    local value = screen.frame_number
    local frame = type(value) == "function" and screen:frame_number() or value
    if frame >= limit then
        local f = assert(io.open(out .. "/frame-limit.json", "wb"))
        f:write(string.format('{"screen_frame":%d,"reason":"bounded capture frame limit"}\\n', frame))
        f:close()
        machine:exit()
    end
end)
'''
    (out / 'capture-driver.lua').write_text(driver)
    env = os.environ.copy()
    env.update(settings)
    command = [executable, 'pwrgoal', '-window', '-resolution', '320x240',
               '-keyboardprovider', 'none', '-mouseprovider', 'none',
               '-lightgunprovider', 'none', '-joystickprovider', 'none',
               '-uifontprovider', 'none', '-midiprovider', 'none',
               '-networkprovider', 'none', '-output', 'none', '-noreadconfig', '-rompath', str(ROOT / 'roms'), '-video', 'none',
               '-sound', 'none', '-nothrottle', '-nosleep', '-frameskip', '0', '-debug',
               '-debugger', 'qt', '-debugscript', str(out / 'probe.debug'), '-debuglog',
               '-autoboot_delay', '0', '-autoboot_script', str(out / 'capture-driver.lua'),
               '-skip_gameinfo', '-noplugins', '-inipath', str(out / 'config'),
               '-cfg_directory', str(out / 'config'), '-nvram_directory', str(out / 'nvram'),
               '-snapshot_directory', str(out / 'snapshots')]
    report = {'complete': False, 'arguments': command, 'environment_overrides': settings,
              'mame': '0.276', 'family': args.family, 'requested_entries': [hex(v) for v in entries],
              'interval_limit': args.updates, 'frame_limit': args.max_frame,
              'wall_timeout_seconds': args.timeout, 'human_input_scenario': args.human,
              'entry_condition': entry_condition,
              'initial_nvram_sha256': seed_hashes,
              'program_sha256': sha(ROOT / 'build/pwrgoal/regions/maincpu.bin'),
              'runner_sha256': sha(Path(__file__)),
              'capture_helper_sha256': sha(ROOT / 'scripts/capture_ai.py'),
              'trace_lua_sha256': sha(ROOT / 'mame/trace_window.lua'),
              'scenario_lua_sha256': sha(ROOT / 'mame/scenario.lua') if args.human else None,
              'mutations': 'No game RAM, ROM or CPU-register writes. Debugger breakpoints/temporaries '
                           'only, plus retained ordinary input-port scenario when --human is selected.',
              'event_contract': 'BODY/DIRECT are original helper-entry candidates before their '
                                'projection/clip. SPRITE records actual queue calls with all six raw '
                                'arguments. SHADOW is the original helper request; its own clip may '
                                'still suppress the queue call. RAM is saved before/after every interval.'}
    error = None
    try:
        with (out / 'mame.log').open('w') as stream:
            result = subprocess.run(command, cwd=out, env=env, stdout=stream,
                                    stderr=subprocess.STDOUT, timeout=args.timeout)
        if result.returncode:
            raise AssertionError(f'MAME returned {result.returncode}')
        log = (out / 'debug.log').read_text()
        starts = list(re.finditer(r'^BEFORE\d{4} PC=', log, re.M))
        report['recorded_before_intervals'] = len(starts)
        if starts:
            observed = parse_registers(out / 'debug.log', 'ACTION_ENTRY')
            report.update(observed_entry=hex(observed['PC']), observed_actor=hex(observed['A2']))
        if re.search(r'^INTERRUPTED_RESUME PC=', log, re.M):
            report['interrupted_resume_registers'] = parse_registers(out / 'debug.log', 'INTERRUPTED_RESUME')
            raise AssertionError('The next matching resume address belongs to a later frame: '
                                 'the original one-update action was interrupted, not a continuous full capture')
        if not re.search(r'^FINISHED PC=', log, re.M):
            raise AssertionError('No complete original action return before the capture limit')
        intervals = []
        for index, match in enumerate(starts):
            before = parse_registers(out / 'debug.log', f'BEFORE{index:04d}')
            last = index == len(starts) - 1
            label = 'FINISHED' if last else f'AFTER{index:04d}'
            after = parse_registers(out / 'debug.log', label)
            end = re.search(r'^' + label + r' PC=', log[match.start():], re.M)
            if end is None:
                raise AssertionError(f'Missing original interval endpoint {label}')
            events_in_interval = parse_events(log[match.start():match.start() + end.start()])
            if before['A2'] != after['A2']:
                raise AssertionError('Actor changed across captured interval')
            if not last and after['PC'] != 0x974:
                raise AssertionError('Non-final interval did not end at original yield')
            if index:
                previous = (out / f'after{index-1:04d}-workram.bin').read_bytes()
                current = (out / f'before{index:04d}-workram.bin').read_bytes()
                previous_frame = int.from_bytes(previous[0x8114:0x8116], 'big')
                current_frame = int.from_bytes(current[0x8114:0x8116], 'big')
                if current_frame != (previous_frame + 1) & 0xffff:
                    raise AssertionError('Non-consecutive original frame between one-update yields')
            intervals.append({'update': index + 1, 'before_registers': before,
                              'after_registers': after, 'after_debug_label': label,
                              'events': events_in_interval})
        for region in ('workram', 'shared'):
            shutil.copyfile(out / f'finished-{region}.bin',
                            out / f'after{len(intervals)-1:04d}-{region}.bin')
        first = intervals[0]['before_registers']
        ram = (out / 'before0000-workram.bin').read_bytes()
        stack = first['SP'] - 0x400000
        return_pc = int.from_bytes(ram[stack:stack + 4], 'big')
        if first['PC'] not in entries or intervals[-1]['after_registers']['PC'] != return_pc:
            raise AssertionError('Entry or real stacked return does not match')
        original_rts = parse_registers(out / 'debug.log', 'ACTION_RTS')
        if original_rts['PC'] != rts or original_rts['SP'] != first['SP']:
            raise AssertionError('Did not preserve the actual action RTS and original stack')
        if intervals[-1]['after_registers']['SP'] != first['SP'] + 4:
            raise AssertionError('Final RTS did not consume exactly its stacked return')
        caller_label = 'CALLERAFTER' if re.search(r'^CALLERAFTER PC=', log, re.M) else 'CALLERNEXTYIELD'
        caller = parse_registers(out / 'debug.log', caller_label)
        report.update(complete=True, entry=hex(first['PC']), actor=hex(first['A2']),
                      caller_return_pc=hex(return_pc), finish_pc=hex(intervals[-1]['after_registers']['PC']),
                      caller_stack_words=[hex(int.from_bytes(ram[stack+i:stack+i+4], 'big'))
                                          for i in range(0, 48, 4)],
                      original_rts_registers=original_rts,
                      consecutive_original_frames=True,
                      caller_after_label=caller_label, caller_after_registers=caller,
                      intervals=intervals,
                      event_counts={name: sum(event['kind'] == name for interval in intervals
                                              for event in interval['events']) for name in EVENT_NAMES})
    except Exception as caught:
        error = caught
        report.update(complete=False, error=str(caught))
    finally:
        report['sha256'] = {path.relative_to(out).as_posix(): sha(path)
                            for path in out.rglob('*') if path.is_file() and path.name != 'run.json'}
        (out / 'run.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: report.get(key) for key in (
        'complete', 'family', 'entry', 'actor', 'caller_return_pc', 'finish_pc',
        'recorded_before_intervals', 'event_counts', 'error')}, indent=2))
    if error is not None:
        raise error


if __name__ == '__main__':
    main()
