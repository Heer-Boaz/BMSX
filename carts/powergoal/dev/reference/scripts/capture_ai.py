#!/usr/bin/env python3
"""Capture unchanged original AI yields and human selector task intervals.

Receiver captures use the first attract-mode kickoff receiver. Selector/order
captures replay the retained human input scenario with its original NVRAM seed.
Only ordinary input ports, debugger breakpoints and debugger temporaries change.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from validate_gameplay import parse_registers

ROOT = Path(__file__).resolve().parents[1]
REGS = ('pc', 'sr', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7',
        'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'sp')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def registers(label):
    return ('printf "' + label + ' ' +
            ' '.join(n.upper() + '=%08X' for n in REGS) +
            '\\n",' + ','.join(REGS))


def save(label):
    return [registers(label),
            f'save {label.lower()}-workram.bin,400000:maincpu,20000',
            f'save {label.lower()}-shared.bin,c00000:maincpu,800']


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--mame', default='mame')
    p.add_argument('--rom-dir', type=Path, default=ROOT / 'roms')
    p.add_argument('--kind', choices=('receiver', 'attack', 'action', 'selector', 'order', 'formation', 'defense', 'set_piece'), required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--frame', type=int)
    p.add_argument('--updates', type=int, default=24)
    p.add_argument('--timeout', type=int, default=120)
    args = p.parse_args()
    out = args.out.resolve()
    if out.exists() and any(out.iterdir()):
        raise ValueError('Use a new empty directory')
    if not 1 <= args.updates <= 240:
        raise ValueError('updates must be 1..240')
    exe = shutil.which(args.mame)
    if exe is None:
        raise ValueError('MAME executable not found')
    exe = str(Path(exe).resolve())
    for sub in ('config', 'nvram', 'snapshots'):
        (out / sub).mkdir(parents=True, exist_ok=True)
    human = args.kind in ('selector', 'order')
    frame = args.frame if args.frame is not None else (2503 if human else 1000)
    settings = {'SDL_VIDEODRIVER': 'dummy', 'SDL_AUDIODRIVER': 'dummy',
                'QT_QPA_PLATFORM': 'offscreen', 'PWRGOAL_TRACE_FRAME': str(frame),
                'PWRGOAL_TRACE_DIR': str(out), 'PWRGOAL_AI_CAPTURE_KIND': args.kind}
    seed_hashes = {}
    if human:
        shutil.copytree(ROOT / 'captures/nvram-seed-001', out / 'nvram', dirs_exist_ok=True)
        seed_hashes = {str(f.relative_to(out / 'nvram')): sha(f)
                       for f in (out / 'nvram').rglob('*') if f.is_file()}
        shutil.copyfile(ROOT / 'captures/player-control-001/scenario-resolved.lua',
                        out / 'scenario-source.lua')
        settings.update(PWRGOAL_SCENARIO=str(out / 'scenario-source.lua'),
                        PWRGOAL_SCENARIO_DIR=str(out))
    commands = ['focus maincpu', 'g']
    if args.kind in ('receiver', 'attack', 'action'):
        commands += ['bpset 10748', 'g', 'temp5=a2', 'bpclear',
                     'bpset 2f758,(b@(a2+1)&40)!=0 && w@410090==0 && a2!=temp5',
                     'g', 'temp2=a2', 'temp3=a6', 'bpclear']
        if args.kind=='action':
            commands += ['bpset 157b8,a2==temp2 && a6==temp3','g','bpclear']
        for update in range(args.updates):
            if args.kind == 'attack':
                commands += ['bpset 30c48,a2==temp2 && a6==temp3', 'g', 'bpclear']
            elif update:
                commands += ['bpset temp0,a2==temp2 && a6==temp3', 'g', 'bpclear']
            commands += save(f'BEFORE{update:04d}')
            ends = (0x17aa4, 0x14cd4, 0x15442, 0x159d4, 0x159ea, 0x159f4, 0x157b8) if args.kind == 'attack' else (0x974,)
            for pc in ends:
                commands += [f'bpset {pc:x},a2==temp2 && a6==temp3']
            if args.kind=='action':
                finish=';'.join(save('FINISHED')+['quit'])
                commands += [f'bpset 14ba8,a2==temp2 && a6==temp3,{{{finish}}}']
            if update < 3:
                commands += [f'trace interval-{update:04d}.trace,maincpu,noloop']
            commands += ['g']
            if update < 3:
                commands += ['trace off']
            commands += ['bpclear'] + save(f'AFTER{update:04d}')
            commands += ['temp0=d@sp']
    elif args.kind == 'selector':
        for update in range(args.updates):
            commands += ['bpset 2bef6,a2==4139c8', 'g', 'temp2=a2', 'temp3=a6',
                         'temp0=sp', 'bpclear']
            commands += save(f'BEFORE{update:04d}')
            commands += ['bpset 2c508,a2==temp2 && a6==temp3 && sp==temp0']
            if update < 2:
                commands += [f'trace interval-{update:04d}.trace,maincpu,noloop']
            commands += ['g']
            if update < 2:
                commands += ['trace off']
            commands += ['bpclear'] + save(f'AFTER{update:04d}')
    elif args.kind == 'order':
        # Observe one complete task sweep. The first team-controller entry
        # anchors the window; its next entry closes it. These log-only actions
        # do not modify any original CPU register or memory location.
        commands += ['bpset 2bef6,a2==4139c8', 'g', 'bpclear']
        commands += save('BEFORE0000')
        for pc in (0x2b924, 0x2bef6, 0x14bf4, 0x2f758, 0x2f77e, 0x14c18, 0x2a410, 0x974):
            event = ('printf "ORDER PC=%08X A2=%08X A6=%08X SP=%08X TASK=%04X\\n",'
                     'pc,a2,a6,sp,w@(d@40e776+4)')
            condition = 'a2!=4139c8' if pc == 0x2bef6 else '1'
            commands += [f'bpset {pc:x},{condition},{{{event};g}}']
        commands += ['bpset 2bef6,a2==4139c8', 'g', 'bpclear']
        commands += save('AFTER0000')
    else:
        entry={'formation':0x33002,'defense':0x3127e,'set_piece':0x33236}[args.kind]
        condition=',w@410090==0' if args.kind=='formation' else ''
        commands += [f'bpset {entry:x}{condition}','g','temp0=sp','temp1=d@sp','temp2=a2','temp3=a6','bpclear']
        commands += save('BEFORE')
        if args.kind=='formation':
            commands += ['bpset temp1,sp==temp0+4 && a2==temp2']
        else:
            near = [int.from_bytes((ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[p:p+4],'big') for p in range(0x303a6,0x303ba,4)]
            ends=({0x17aa4,0x2fb0a,0x32ddc,0x32e78} if args.kind=='set_piece' else
                  {0x2f9f0,0x2fa30,0x2fb0a,0x33236,0x15442,0x15b18,*near})
            for pc in sorted(ends):commands += [f'bpset {pc:x},a2==temp2 && a6==temp3']
        commands += ['trace interval.trace,maincpu,noloop','g','trace off','bpclear']+save('AFTER')
    commands += ['quit', '']
    script = out / 'probe.debug'
    script.write_text('\n'.join(commands))
    shutil.copyfile(Path(__file__), out / 'capture-source.py')
    command = [exe, 'pwrgoal', '-rompath', str(args.rom_dir.resolve()),
               '-video', 'none', '-sound', 'none', '-nothrottle', '-nosleep',
               '-frameskip', '0', '-debug', '-debugger', 'qt', '-debugscript', str(script),
               '-debuglog', '-autoboot_delay', '0', '-autoboot_script', str(ROOT / 'mame/ai_capture.lua'),
               '-skip_gameinfo', '-noplugins', '-inipath', str(out / 'config'),
               '-cfg_directory', str(out / 'config'), '-nvram_directory', str(out / 'nvram'),
               '-snapshot_directory', str(out / 'snapshots')]
    environment = os.environ.copy()
    environment.update(settings)
    receipt = {'kind': args.kind, 'arguments': command, 'environment_overrides': settings,
               'initial_nvram_sha256': seed_hashes, 'mame': '0.276',
               'program_sha256': hashlib.sha256((ROOT / 'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]).hexdigest(),
               'runner_sha256': sha(Path(__file__)), 'lua_sha256': sha(ROOT / 'mame/ai_capture.lua'),
               'mutations': 'No game RAM or CPU registers changed. Receiver: no inputs. Selector/order: retained ordinary input-port scenario. Debugger temporaries and breakpoints only.'}
    try:
        with (out / 'mame.log').open('w') as log:
            result = subprocess.run(command, cwd=out, env=environment,
                                    stdout=log, stderr=subprocess.STDOUT, timeout=args.timeout)
        if result.returncode:
            raise RuntimeError('MAME failed; see mame.log')
        intervals = []
        count = args.updates if args.kind in ('receiver','attack','selector') else 1
        if args.kind=='action':
            text=(out/'debug.log').read_text()
            count=len(re.findall(r'^BEFORE\d{4} PC=',text,re.M))
            assert re.search(r'^FINISHED PC=',text,re.M),'Action did not reach its original reset'
            for region in ('workram','shared'):
                shutil.copyfile(out/f'finished-{region}.bin',out/f'after{count-1:04d}-{region}.bin')
        for update in range(count):
            helper=args.kind in ('formation','defense','set_piece')
            before = parse_registers(out / 'debug.log', 'BEFORE' if helper else f'BEFORE{update:04d}')
            after_label='FINISHED' if args.kind=='action' and update==count-1 else 'AFTER' if helper else f'AFTER{update:04d}'
            after = parse_registers(out / 'debug.log', after_label)
            assert before['A2'] == after['A2'] and before['A6'] == after['A6']
            if helper:
                assert before['PC']==entry
                if args.kind=='formation':assert after['SP']==before['SP']+4
                else:assert after['PC'] in ends
            elif args.kind == 'receiver':
                assert after['PC'] == 0x974
            elif args.kind == 'action':
                assert after['PC']==(0x14ba8 if update==count-1 else 0x974)
            elif args.kind == 'attack':
                assert before['PC'] == 0x30c48 and after['PC'] in (0x17aa4, 0x14cd4, 0x15442, 0x159d4, 0x159ea, 0x159f4, 0x157b8)
            else:
                assert before['PC'] == 0x2bef6
                assert after['PC'] == (0x2bef6 if args.kind == 'order' else 0x2c508)
                assert before['SP'] == after['SP']
            intervals.append({'update': update + 1, 'before_registers': before,
                              'after_registers': after,'after_debug_label':after_label})
        receipt.update(exit_code=result.returncode, complete=True, intervals=intervals)
        if args.kind in ('formation','defense','set_piece'):
            receipt.update(before_registers=intervals[0]['before_registers'],after_registers=intervals[0]['after_registers'])
        receipt['sha256'] = {str(f.relative_to(out)): sha(f) for f in out.iterdir()
                            if f.is_file() and f.name not in ('mame.log', 'run.json')}
    except Exception as error:
        receipt.update(complete=False, error=str(error))
        raise
    finally:
        (out / 'run.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({'complete': True, 'kind': args.kind, 'intervals': len(intervals),
                      'first_actor': hex(intervals[0]['before_registers']['A2']),
                      'out': str(out)}, indent=2))


if __name__ == '__main__':
    main()
