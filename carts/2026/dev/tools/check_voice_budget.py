"""Cold EN pressure pairs. Neither the ES trace nor its decisions enter the cart."""
import argparse
from collections import Counter, defaultdict, deque
import csv
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from intcup94 import load_regions
from sound_bank import RATE

TOOLS = Path(__file__).resolve().parent
# Chosen from the unmodified run, before sending the impact.
PAIRS = (('53', 1335, 1390), ('79', 901, 1200))


def capture(machine, root, score, frame, finish, rom, budget):
    work = root / (score + ('-impact' if frame else '-control'))
    work.mkdir()
    env = dict(os.environ, SDL_AUDIODRIVER='dummy', SDL_VIDEODRIVER='dummy',
               IC94_OUT=str(work), IC94_ISOLATE_BOARD='1', IC94_ES_BUS='1',
               IC94_COMMANDS='3c+6b+3d+3e+'+score, IC94_END_FRAME=str(finish),
               IC94_IMPACT_FRAME=str(frame) if frame else '')
    subprocess.run([*machine, '-seconds_to_run', str(finish//58+5)], cwd=work, env=env, check=True)
    with (work/'voices.csv').open('wb') as output:
        run = subprocess.run([budget, work/'es.bin'], input=rom, stdout=output,
                             stderr=subprocess.PIPE, check=True)
    running, gain, signal, starts, impact, busy, loud = map(int, run.stderr.split(b','))
    # Allocation precedes key-on; the firmware can key on a batch in another
    # order. Verify per physical oscillator, not by zipping the two files.
    queues = defaultdict(deque)
    with (work/'choices.csv').open() as f:
        for choice in csv.DictReader(f):
            queues[int(choice['slot'])].append(choice['source'])
    with (work/'voices.csv').open() as f:
        voices = sorted(({k: v if k=='reason' else int(v) for k,v in row.items()}
                         for row in csv.DictReader(f)), key=lambda r:r['begin'])
    for voice in voices:
        voice['choice'] = queues[voice['slot']].popleft()
    assert not any(queues.values())
    with (work/'effects.csv').open() as f:
        attacks = Counter((int(r['slot']),int(r['bank']),int(r['acc9']),int(r['pitch']))
                          for r in csv.DictReader(f) if r['cue']!='-1')
    assert attacks == Counter((v['slot'],v['bank'],v['acc'],v['pitch']) for v in voices)
    print(work.name, 'running/gain/signal/starts', running,gain,signal,starts,
          Counter(v['choice'] for v in voices))
    if frame:
        assert busy==32
        print('at impact:',impact,'running:',busy,'signal:',loud)
    return voices,impact


def compare(control, voices, impact):
    before = {(v['slot'],v['begin']):v for v in control}
    occupants = [v for v in voices if v['begin']<=impact<v['end']]
    assert len(occupants)==32
    assert sum(v['bank']==5 for v in occupants)==4
    assert all(v['end']>impact+RATE//5 for v in occupants if v['bank']==5)
    # 96: bank and Q9 attack addresses from the isolated instrument probe.
    hits = [v for v in voices if (v['bank'],v['acc']) in {(4,150760575),(7,478322303)}]
    assert len(hits)==6 and max(v['begin'] for v in hits)<min(v['end'] for v in hits)
    for hit in hits:
        slot=hit['slot']
        old=next(v for v in occupants if v['slot']==slot)
        ref=before[slot,old['begin']]
        assert (old['bank'],old['acc'],old['pitch'])==(ref['bank'],ref['acc'],ref['pitch'])
        if hit['choice']=='priority':
            assert old['reason']=='stop' and old['end']<ref['end']
        else:
            assert hit['choice']=='free' and old['reason']=='end' and old['end']==ref['end']
        print('slot',slot,hit['choice'],'old end/control/attack relative to impact:',
              old['end']-impact,ref['end']-impact,hit['begin']-impact,'last 10 ms:',old['last10ms'])


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rom',type=Path)
    parser.add_argument('mame',type=Path)
    parser.add_argument('out',type=Path)
    args=parser.parse_args()
    root=args.out.resolve()
    root.mkdir(parents=True,exist_ok=True)
    rom=load_regions(args.rom,'taito_en:ensoniq')[0]['taito_en:ensoniq']
    machine=[args.mame.resolve(),'intcup94','-rompath',args.rom.resolve().parent,
             '-video','none','-sound','none','-nothrottle','-nosleep','-frameskip','0',
             '-skip_gameinfo','-noplugins','-autoboot_delay','0','-inipath','.',
             '-cfg_directory','.','-nvram_directory','.','-autoboot_script',TOOLS/'probe_sound.lua']
    with TemporaryDirectory() as temp:
        budget=Path(temp)/'es_budget'
        subprocess.run([os.environ.get('CC','cc'),'-std=c99','-Wall','-Wextra','-Werror',
                        '-O2',TOOLS/'es_budget.c','-o',budget],check=True)
        for score,frame,finish in PAIRS:
            control,_=capture(machine,root,score,None,finish,rom,budget)
            voices,impact=capture(machine,root,score,frame,finish,rom,budget)
            compare(control,voices,impact)
