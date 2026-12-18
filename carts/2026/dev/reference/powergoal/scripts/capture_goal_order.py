#!/usr/bin/env python3
"""Passively record original goal task/callback order until its next kickoff.

No input, RAM, ROM or CPU-register mutation. Debugger temporaries only.
The recorded original execution is distinct from the M12 native fixture.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from capture_ai import save

ROOT = Path(__file__).resolve().parents[1]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--mame', default='mame')
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--frame', type=int, default=1000)
    p.add_argument('--gameplay', action='store_true',
                   help='Use the recorded ordinary coin/start/button inputs')
    p.add_argument('--timeout', type=int, default=300)
    args = p.parse_args()
    out = args.out.resolve()
    if out.exists() and any(out.iterdir()):
        raise ValueError('Use a new empty directory')
    executable = shutil.which(args.mame)
    assert executable
    for folder in ('config', 'nvram', 'snapshots'):
        (out / folder).mkdir(parents=True, exist_ok=True)
    common = ('FRAME=%04X PC=%08X ACTOR=%08X SLOT=%08X TASK=%04X '
              'MATCH=%04X ANN=%04X ARRIVED=%04X RESULT=%04X D6=%08X')
    values = ('w@408114,pc,a2,d@40e776,w@(d@40e776+4),'
              'w@410090,w@410162,w@4106de,w@4106c4,d6')

    def trace(pc, kind='ORDER', condition='1'):
        return f'bpset {pc:x},{condition},{{printf "{kind} {common}\\n",{values};g}}'

    cmds = ['focus maincpu', 'g', 'bpset ca22', 'g', 'bpclear']
    cmds += save('GOAL_ORIGIN')
    cmds += ['temp4=w@408114']
    for pc in (0x2bef6, 0x2a410, 0x557c, 0x829a, 0xcd64, 0xcd76,
               0xc636, 0xc6bc, 0xc7ea, 0xc92c, 0xc9aa):
        cmds.append(trace(pc))
    for pc in (0xf550, 0x10344, 0x1044e, 0x10584, 0x10608, 0x106be,
               0x1086e, 0xf670, 0x14604):
        cmds.append(trace(pc, 'ACTOR_ENTRY'))
    cmds += [
        'bpset b8a,1,{printf "CALLBACK FRAME=%04X SLOT=%08X TASK=%04X ID=%04X A0=%08X A2=%08X RETURN=%08X\\n",w@408114,d@40e776,w@(d@40e776+4),w@(sp+4),a0,a2,d@sp;g}',
        'bpset b7e,1,{printf "REGISTER FRAME=%04X SLOT=%08X TASK=%04X A0=%08X ENTRY=%08X RETURN=%08X\\n",w@408114,d@40e776,w@(d@40e776+4),a0,d@(sp+4),d@sp;g}',
        'bpset 974,1,{printf "WAIT FRAME=%04X SLOT=%08X TASK=%04X A2=%08X RETURN=%08X COUNT=%04X ANN=%04X ARRIVED=%04X RESULT=%04X D6=%08X\\n",w@408114,d@40e776,w@(d@40e776+4),a2,d@sp,w@(sp+4),w@410162,w@4106de,w@4106c4,d6;g}',
        'bpset 10748', 'g', 'bpclear']
    cmds += save('KICKOFF_BEGIN') + ['temp2=a2', 'temp3=d@40e776']
    cmds += [trace(0x2bef6), trace(0x2a410), trace(0x557c)]
    finish = ';'.join(save('FINISHED') + ['quit'])
    cmds += [f'bpset 14ba8,a2==temp2 && d@40e776==temp3,{{{finish}}}', 'g', 'quit', '']
    (out / 'probe.debug').write_text('\n'.join(cmds))
    shutil.copyfile(__file__, out / 'capture-source.py')
    settings = {'SDL_VIDEODRIVER': 'dummy', 'SDL_AUDIODRIVER': 'dummy',
        'QT_QPA_PLATFORM': 'offscreen', 'PWRGOAL_TRACE_FRAME': str(args.frame),
        'PWRGOAL_TRACE_DIR': str(out)}
    lua = ROOT/'mame/trace_window.lua'
    if args.gameplay:
        lua = ROOT/'mame/announcement_probe.lua'
        settings['PWRGOAL_ANNOUNCEMENT_DIR'] = str(out)
    shutil.copyfile(lua, out/'input-source.lua')
    env = os.environ.copy()
    env.update(settings)
    cmd = [str(Path(executable).resolve()), 'pwrgoal', '-rompath', str(ROOT/'roms'),
        '-video', 'none', '-sound', 'none', '-nothrottle', '-nosleep', '-frameskip', '0',
        '-debug', '-debugger', 'qt', '-debugscript', str(out/'probe.debug'), '-debuglog',
        '-autoboot_delay', '0', '-autoboot_script', str(lua),
        '-skip_gameinfo', '-noplugins', '-inipath', str(out/'config'),
        '-cfg_directory', str(out/'config'), '-nvram_directory', str(out/'nvram'),
        '-snapshot_directory', str(out/'snapshots')]
    report = {'arguments': cmd, 'environment_overrides': settings,
        'mutations': ('No RAM, ROM or CPU-register writes. Ordinary coin/start/button input events are recorded in inputs.csv.' if args.gameplay else
                      'No RAM, ROM, CPU register or input writes. Debugger breakpoints/temporaries only.'),
        'input_source_sha256': sha(lua),
        'program_sha256': sha(ROOT/'build/pwrgoal/regions/maincpu.bin'),
        'runner_sha256': sha(Path(__file__))}
    try:
        with (out/'mame.log').open('w') as log:
            run = subprocess.run(cmd, cwd=out, env=env, stdout=log,
                                 stderr=subprocess.STDOUT, timeout=args.timeout)
        assert run.returncode == 0
        log = (out/'debug.log').read_text()
        assert re.search(r'^FINISHED PC=00014BA8', log, re.M)
        events = []
        for line in log.splitlines():
            if line.startswith(('ORDER ', 'ACTOR_ENTRY ', 'CALLBACK ', 'REGISTER ', 'WAIT ')):
                events.append({'kind': line.split()[0], **{k: int(v, 16)
                    for k, v in re.findall(r'([A-Z][A-Z0-9]*)=([0-9A-F]+)', line)}})
        report.update(complete=True, events=events)
    except Exception as error:
        report.update(complete=False, error=str(error))
        raise
    finally:
        report['sha256'] = {str(f.relative_to(out)): sha(f) for f in out.rglob('*')
            if f.is_file() and f.name not in ('run.json', 'mame.log')}
        (out/'run.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({'complete': True, 'events': len(events), 'out': str(out)}))


if __name__ == '__main__':
    main()
