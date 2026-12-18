#!/usr/bin/env python3
"""Rebuild the working Power Goal assets/native preview from a supplied ROM.

The small source bundle retains four original boot inputs and an audio recipe.
It does not contain, or silently recreate, historical full execution evidence.
--plan is read-only. No tests, captures or tool installations run by default.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import wave
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
PROGRAM_SHA256 = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
BASE = 'build/pwrgoal'
PROGRAM = BASE + '/regions/maincpu.bin'
INDICES = BASE + '/assets/sprites/tiles.indices.bin'
PALETTE = 'captures/walk-controlled-001/frame-002580-palette.bin'
BOOT_INPUTS = {
    'captures/scenario-player-right-early-001/frame-002580-workram.bin':
        (131072, 'db2ae6089e2acd161f5fb165a554809599580477004567248072b7878b3e67d3'),
    'captures/keeper-native-setup-001/before-workram.bin':
        (131072, '1b8c346538ee3b4a0f1a4cbb879e61cd1ea93c31a6db0b02b3d97d7e14613ea9'),
    'captures/keeper-kick-001/before-workram.bin':
        (131072, '26b8e062e787ac240ab65a890529a61a8ceed4ad76d5a784755c6fe1ff4630a8'),
    PALETTE:
        (32768, '066b6c8e48c2151fa9a84f723aae76477f6da94527595fdfad7f1a045fc30993'),
}
AUDIO_CATALOG = 'data/rebuild/audio-assets.json'
AUDIO_ONSETS = 'data/rebuild/audio-preview-onsets.json'


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    temporary.replace(path)


def retained_report_bytes(root=ROOT):
    """Keep selected historical report identities intact during asset rebuilds.

    Some older exporters write validation.json as a side effect. Those new
    results may be useful, but must not silently replace the delivered proof.
    Only the explicitly selected report files are read, never a build sweep.
    """
    ledger=root/'evidence/inputs.json'
    if not ledger.is_file():return {}
    selected=json.loads(ledger.read_text())['inputs']
    records={}
    for item in selected:
        if item['category']!='current_original_report':continue
        name=item['path'];relative=Path(name)
        if relative.is_absolute() or '..' in relative.parts or relative.parts[0]!='build':
            raise ValueError('Unsafe selected report path: '+name)
        path=root/relative;data=path.read_bytes()
        if len(data)!=item['bytes'] or hashlib.sha256(data).hexdigest()!=item['sha256']:
            raise ValueError('Selected original report already differs; preserve/update its evidence explicitly: '+name)
        records[name]=data
    if sum(map(len,records.values()))>8_000_000:
        raise ValueError('Unexpected selected report size; no bulk proof backup is permitted')
    return records


def restore_recorded_reports(records,step,root=ROOT):
    """Archive new bytes and restore every original, even if archiving fails.

    Restoration is independent for each selected report. An archive/read
    error must neither leave that original overwritten nor skip later
    originals. Restoration failures are collected too, then surfaced with
    their exact report names; this never silently accepts lost proof.
    """
    result=[];errors=[]
    for name,original in records.items():
        path=root/name;restore=True;operation='read newly generated report'
        row={'original':name,'recorded_sha256':hashlib.sha256(original).hexdigest(),
             'recorded_bytes_restored':False}
        try:
            generated=path.read_bytes() if path.is_file() else None
            if generated==original:
                restore=False
                continue
            row['new_output_was_missing']=generated is None
            if generated is not None:
                operation='archive newly generated report'
                digest=hashlib.sha256(generated).hexdigest()
                destination=root/'build/rebuilt-evidence'/step/Path(name).relative_to('build')
                destination=destination.with_name(destination.stem+'-'+digest[:16]+destination.suffix)
                destination.parent.mkdir(parents=True,exist_ok=True);destination.write_bytes(generated)
                row.update(new_report=destination.relative_to(root).as_posix(),new_sha256=digest,
                    new_bytes=len(generated),new_result_not_imported_into_evidence_ledger=True)
        except Exception as error:
            errors.append((name,operation,error))
        finally:
            if restore:
                try:
                    path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(original)
                    row['recorded_bytes_restored']=True
                except Exception as error:
                    errors.append((name,'restore original report',error))
        result.append(row)
    if errors:
        details='; '.join(f'{name}: failed to {operation}: {type(error).__name__}: {error}'
                          for name,operation,error in errors)
        raise RuntimeError('Recorded report preservation failed after attempting every original: '+details) from errors[0][2]
    return result


def environment(prefix):
    env = dict(os.environ)
    env.pop('PYTHONPATH', None)
    env.pop('PYTHONHOME', None)
    env['PATH'] = str(prefix / 'bin') + os.pathsep + env.get('PATH', '')
    env['NODE_PATH'] = str(prefix / 'node_modules')
    return env


def python_command(prefix):
    launcher = prefix / 'bin/python3'
    return str(launcher) if launcher.is_file() else sys.executable


@dataclass
class Step:
    name: str
    description: str
    command: list[str]
    inputs: tuple[str, ...]
    outputs: tuple[str, ...]
    internal: bool = False


def steps_for(args, python):
    self_command = [python, 'scripts/rebuild_from_rom.py', '--rom', str(args.rom),
                    '--tools-prefix', str(args.tools_prefix), '--target', args.target]
    for parent in args.parent:
        self_command += ['--parent', str(parent)]
    prepare = Step('prepare-rom', 'Verify all 20 pinned chips and make roms/pwrgoal.zip available for MAME.',
                   [sys.executable, *self_command[1:], '--only', 'prepare-rom'], ('data/romsets.json',),
                   ('roms/pwrgoal.zip', BASE + '/rom-audit.json'), True)
    full_assets = args.target in ('preview', 'all')
    extraction = [python, '-m', 'powergoal', 'extract', 'roms/pwrgoal.zip', '--out', BASE]
    if not full_assets:
        extraction += ['--regions-only']
    extract = Step('extract', 'Reconstruct verified ROM regions' + (' and decode original tile indices/atlases.' if full_assets else '.'),
                   extraction, ('roms/pwrgoal.zip', 'data/romsets.json'),
                   (PROGRAM, BASE + '/regions/taito_en_ensoniq.bin') + ((INDICES,) if full_assets else ()))
    result = [prepare]
    if args.install_tools:
        # The unchanged pinned installer runs a small native tool smoke which
        # needs the program ROM. This bootstrap uses only Python's stdlib and
        # must precede the installer on a genuinely small source bundle.
        result.append(Step('bootstrap-regions', 'Reconstruct ROM regions with the existing Python before the installer needs maincpu.bin.',
                           [sys.executable, '-m', 'powergoal', 'extract', 'roms/pwrgoal.zip',
                            '--out', BASE, '--regions-only'],
                           ('roms/pwrgoal.zip', 'data/romsets.json'),
                           (PROGRAM, BASE + '/regions/taito_en_ensoniq.bin')))
        profile = 'analysis' if args.target in ('analysis', 'all') else 'native'
        result.append(Step('install-tools', 'Use the unchanged pinned installer, including its own bounded component/40-native-update smoke.',
                           ['bash', 'scripts/install_requirements.sh', '--prefix', str(args.tools_prefix), '--profile', profile],
                           (PROGRAM, 'scripts/install_requirements.sh', 'scripts/install_requirements.py',
                            'reference/tools/requirements-tools.json', 'reference/tools/requirements-mame.json',
                            'requirements-analysis.txt', 'requirements-analysis.lock.txt', 'preview/native_demo.c', *BOOT_INPUTS),
                           (str(args.tools_prefix / 'env.sh'),)))
    if not args.install_tools or full_assets:
        result.append(extract)
    common = ['--rom', PROGRAM, '--sprite-indices', INDICES, '--palette', PALETTE]
    if full_assets:
        result += [
            Step('walk', 'Build ordinary movement/ball atlas and gallery.',
                 [python, '-m', 'powergoal.walk_animations', *common,
                  '--out', BASE + '/walk-animations/atlases', '--gallery-dir', BASE + '/walk-animations'],
                 (PROGRAM, INDICES, PALETTE, 'powergoal/walk_gallery.html'),
                 (BASE + '/walk-animations/atlases/atlases.json', BASE + '/walk-animations/index.html')),
            Step('keeper', 'Build keeper/receive/goal-support atlas and gallery.',
                 [python, '-m', 'powergoal.keeper_animations', *common,
                  '--out', BASE + '/keeper-animations/atlases', '--gallery-dir', BASE + '/keeper-animations'],
                 (PROGRAM, INDICES, PALETTE, 'powergoal/keeper_gallery.html'),
                 (BASE + '/keeper-animations/atlases/atlases.json', BASE + '/keeper-animations/index.html')),
            Step('match', 'Build kickoff and receiver support from the two preceding atlases.',
                 [python, '-m', 'powergoal.match_animations'],
                 (PROGRAM, INDICES, PALETTE, BASE + '/walk-animations/atlases/atlases.json',
                  BASE + '/keeper-animations/atlases/atlases.json'),
                 (BASE + '/match-animations/atlases/atlases.json', BASE + '/match-animations/index.html')),
            Step('ai', 'Build AI, goal, high-ball and reaction atlas/timelines using the original tables and existing C helpers.',
                 [python, '-m', 'powergoal.ai_animations'],
                 (PROGRAM, INDICES, PALETTE, BASE + '/walk-animations/atlases/atlases.json',
                  BASE + '/keeper-animations/atlases/atlases.json', BASE + '/match-animations/atlases/atlases.json',
                  'powergoal/goal_gallery.html', 'powergoal/goal_slide_gallery.html'),
                 (BASE + '/ai-animations/atlases/atlases.json', BASE + '/ai-animations/index.html')),
            Step('field-action', 'Add the M15 moving-ball poses without repacking the base atlas.',
                 [python, '-m', 'powergoal.field_action_animations'],
                 (PROGRAM, INDICES, PALETTE, BASE + '/ai-animations/atlases/atlases.json'),
                 (BASE + '/field-action/animations.json', BASE + '/field-action/gallery.html')),
            Step('m16-reactions', 'Add standing/jumping front-ball and official-contact poses.',
                 [python, '-m', 'powergoal.m16_reaction_animations'],
                 (PROGRAM, INDICES, PALETTE, BASE + '/ai-animations/atlases/atlases.json',
                  BASE + '/field-action/animations.json'),
                 (BASE + '/front-ball/animations.json', BASE + '/official-contact/animations.json')),
            Step('scorer-variants', 'Add the two M17 scorer bodies and their original formation-return poses.',
                 [python, '-m', 'powergoal.scorer_variant_animations'],
                 (PROGRAM, INDICES, PALETTE, BASE + '/ai-animations/atlases/atlases.json'),
                 (BASE + '/scorer-variants/animations.json', BASE + '/scorer-variants/gallery.html',
                  BASE + '/scorer-variants/animation-validation.json')),
            Step('m18-assets', 'Add16142 proximity poses and all four FE08 animation programs without changing earlier atlas records.',
                 [python, '-m', 'powergoal.m18_animations'],
                 (PROGRAM, INDICES, PALETTE, BASE + '/ai-animations/atlases/atlases.json',
                  BASE + '/scorer-variants/animations.json'),
                 (BASE + '/m18-assets/animations.json', BASE + '/m18-assets/gallery.html',
                  BASE + '/m18-assets/animation-validation.json')),
        ]
    if full_assets or args.target == 'audio':
        result.append(Step('audio', 'Rebuild 166 original PCM windows and auditions from retained measured parameters; compare their exact WAV hashes.',
                           self_command + ['--only', 'audio'],
                           (PROGRAM, BASE + '/regions/taito_en_ensoniq.bin', AUDIO_CATALOG, AUDIO_ONSETS),
                           (BASE + '/audio/audio-assets.json', BASE + '/audio/index.html', BASE + '/audio/rebuild-receipt.json'), True))
    if full_assets:
        result.append(Step('m19-assets', 'Rebuild the ready-jump/foul inventory and gallery using existing exact keeper images and audio mappings.',
                           [python, '-m', 'powergoal.m19_animations'],
                           (PROGRAM, INDICES, PALETTE, BASE + '/keeper-animations/atlases/atlases.json',
                            BASE + '/audio/audio-assets.json'),
                           (BASE + '/m19-assets/inventory.json', BASE + '/m19-assets/gallery.html',
                            BASE + '/m19-assets/export-validation.json')))
        result.append(Step('native', 'Compile the current portable C host. This builds; it does not rerun game tests.',
                           ['make', 'preview'], ('Makefile', 'preview/native_demo.c', *BOOT_INPUTS),
                           ('build/native/libpowergoal_preview.so',)))
    if args.target in ('analysis', 'all'):
        result += [
            Step('static-analysis', 'Rebuild automatic control-flow candidates with Capstone; unverified indirect targets remain explicit.',
                 [python, '-m', 'powergoal', 'disassemble', PROGRAM, '--out', BASE + '/logic-rebuilt'],
                 (PROGRAM,), (BASE + '/logic-rebuilt/function-candidates.csv',)),
            Step('mapped-assembly', 'Decode original MAME instructions against current C and retained routine maps, with historical execution attestations explicitly labelled.',
                 [python, 'tools/export_assembly.py', '--program', PROGRAM,
                  '--out', BASE + '/rebuilt-assembly', '--mame', args.mame,
                  '--evidence-index', str(args.evidence_index)],
                 (PROGRAM, 'roms/pwrgoal.zip', str(args.evidence_index), 'tools/assembly_viewer.html'),
                 (BASE + '/rebuilt-assembly/index.html', BASE + '/rebuilt-assembly/routine-map.json',
                  BASE + '/rebuilt-assembly/validation.json')),
        ]
    if args.only:
        result = [step for step in result if step.name == args.only]
        if not result:
            raise ValueError(f'Step {args.only!r} is not part of target {args.target!r}. Use --plan to list it.')
    if args.from_step:
        names = [step.name for step in result]
        if args.from_step not in names:
            raise ValueError(f'Step {args.from_step!r} is not part of this target.')
        result = result[names.index(args.from_step):]
    return result


def capture_recipes(python, mame):
    recipes = [
        {'name': 'native-m19', 'scope': 'Current M19 public C API checkpoints and bounded foul/keeper traces in a new directory; not original MAME execution. Earlier native recorders require their exact historical sources.',
         'command': [python, 'scripts/capture_native_m19_boundaries.py', '--out', 'build/rebuilt-captures/native-m19']},
        {'name': 'foul-cdf0', 'scope': 'Bounded natural CDF0 recording with actual stack arguments at callback/task boundaries. The selected M19 recording contains313 intervals through B18; new captures are separate evidence.',
         'command': [python, 'scripts/capture_m19_foul.py', '--mame', mame, '--entry', '0xcdf0',
                     '--out', 'build/rebuilt-captures/foul-cdf0', '--max-frame', '16000',
                     '--updates', '900', '--timeout', '240', '--input-offset', '0']},
        {'name': 'scorer-fe08', 'scope': 'Bounded natural FE08 search. The preserved M18 capture completed508 intervals toF5F0; a new recording remains independently checked evidence.',
         'command': [python, 'scripts/capture_m18_scorer.py', '--mame', mame, '--entry', '0xfe08',
                     '--out', 'build/rebuilt-captures/scorer-fe08', '--max-frame', '16000',
                     '--updates', '900', '--timeout', '240', '--input-offset', '0']},
        {'name': 'front-standing', 'scope': 'Bounded natural attract search; completion must be read from its new run.json.',
         'command': [python, 'scripts/capture_front_ball.py', '--mame', mame, '--family', '31810',
                     '--out', 'build/rebuilt-captures/front-standing', '--frame', '1000', '--max-frame', '36000', '--updates', '200', '--timeout', '600']},
        {'name': 'front-jumping', 'scope': 'Bounded natural gameplay-dispatch search; partial attempts remain partial.',
         'command': [python, 'scripts/capture_front_ball.py', '--mame', mame, '--family', '319ce', '--gameplay-only', '--human',
                     '--out', 'build/rebuilt-captures/front-jumping', '--frame', '1000', '--max-frame', '36000', '--updates', '200', '--timeout', '600']},
        {'name': 'official-71ea', 'scope': 'Bounded natural reaction search. A new complete capture is new evidence, not restoration of the omitted old trace.',
         'command': [python, 'scripts/capture_official_contact.py', '--mame', mame, '--entry', '0x71ea',
                     '--out', 'build/rebuilt-captures/official-71ea', '--frame', '1000', '--max-frame', '36000', '--updates', '500', '--timeout', '600']},
    ]
    for entry in ('0x10296', '0x10118'):
        recipes.append({'name': 'scorer-' + entry[2:],
                        'scope': 'Bounded natural scorer search with named memory-region deltas and real callback/render/sound observations. A no-hit or interrupted search remains incomplete; no complete natural capture of either entry is yet established.',
                        'command': [python, 'scripts/capture_scorer_variants.py', '--mame', mame,
                                    '--entry', entry, '--out', 'build/rebuilt-captures/scorer-' + entry[2:],
                                    '--max-frame', '36000', '--updates', '900', '--timeout', '600']})
    return recipes


def prepare_rom(args):
    from powergoal.roms import audit_roms
    chips, report = audit_roms([args.rom, *args.parent], 'pwrgoal')
    if not report['valid']:
        failures = [row['file'] + ': ' + row['status'] for row in report['files'] if row['status'] != 'verified']
        raise ValueError('ROM does not match the pinned Power Goal 2.5O set: ' + '; '.join(failures))
    canonical = ROOT / 'roms/pwrgoal.zip'
    if canonical.exists():
        _, existing = audit_roms([canonical], 'pwrgoal')
        if not existing['valid']:
            raise ValueError('roms/pwrgoal.zip already exists but does not match. Move that file explicitly; it will not be overwritten.')
    else:
        canonical.parent.mkdir(parents=True, exist_ok=True)
        temporary = canonical.with_suffix('.zip.tmp')
        try:
            with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_STORED) as archive:
                for name, blob in sorted(chips.items()):
                    info = zipfile.ZipInfo(name, date_time=(1994, 11, 3, 0, 0, 0))
                    archive.writestr(info, blob)
            temporary.replace(canonical)
        finally:
            temporary.unlink(missing_ok=True)
    write_json(ROOT / BASE / 'rom-audit.json', report)
    return {'verified_chips': report['verified'], 'canonical_rom_sha256': sha(canonical),
            'scope': 'Exact pinned chip audit; no ROM download and no original input overwritten.'}


def wav_bytes(pcm, rate):
    output = io.BytesIO()
    with wave.open(output, 'wb') as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(rate)
        stream.writeframes(pcm)
    return output.getvalue()


def render_audio_waveform(region, record, onset):
    """Re-use the established decoder; reject a recipe that changes either WAV."""
    from powergoal.audio import source_pcm, preview_voice
    pcm = source_pcm(region, record['bank'], record['first_word'], record['last_word_inclusive'])
    if hashlib.sha256(pcm).hexdigest() != record['source_pcm_sha256']:
        raise ValueError('Source PCM differs: ' + record['id'])
    audition, rate, capped = preview_voice(region, onset)
    if (rate, capped) != (record['preview_native_rate'], record['preview_duration_capped']):
        raise ValueError('Audition parameters differ: ' + record['id'])
    result = []
    for key, data in [('pcm', wav_bytes(pcm, record['wav_header_rate'])), ('preview', wav_bytes(audition, rate))]:
        if hashlib.sha256(data).hexdigest() != record[key + '_sha256']:
            raise ValueError('Rebuilt WAV differs from its retained hash: ' + record[key])
        result.append((record[key], data))
    return result


def rebuild_audio():
    from powergoal.audio import sound_command_catalog, _write_gallery
    catalog_path, onset_path = ROOT / AUDIO_CATALOG, ROOT / AUDIO_ONSETS
    catalog = json.loads(catalog_path.read_text())
    recipe = json.loads(onset_path.read_text())
    if sha(catalog_path) != recipe['source_catalog']['sha256']:
        raise ValueError('Retained audio catalog hash does not match its recipe.')
    region = (ROOT / BASE / 'regions/taito_en_ensoniq.bin').read_bytes()
    if hashlib.sha256(region).hexdigest() != catalog['region_sha256']:
        raise ValueError('Sample ROM region differs from the original audio recipe.')
    if sha(ROOT / PROGRAM) != PROGRAM_SHA256:
        raise ValueError('Main program does not match the recovered Power Goal routines.')
    onsets = {row['id']: row['onset'] for row in recipe['waveforms']}
    if len(onsets) != len(catalog['waveforms']) or set(onsets) != {row['id'] for row in catalog['waveforms']}:
        raise ValueError('Audio recipe/window inventory differs.')
    out = ROOT / BASE / 'audio'
    files = {}
    for record in catalog['waveforms']:
        for relative, data in render_audio_waveform(region, record, onsets[record['id']]):
            path = out / relative
            if not path.resolve().is_relative_to(out.resolve()):
                raise ValueError('Audio output path escapes the generated audio directory.')
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            files[relative] = hashlib.sha256(data).hexdigest()
    out.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(catalog_path, out / 'audio-assets.json')
    write_json(out / 'sound-commands.json', sound_command_catalog((ROOT / PROGRAM).read_bytes()))
    _write_gallery(out / 'index.html', catalog)
    report = {'kind': 'ROM_audio_asset_rebuild', 'passed': True, 'waveforms': len(onsets),
              'wav_files_checked': len(files), 'files_sha256': files,
              'recipe_sha256': {AUDIO_CATALOG: sha(catalog_path), AUDIO_ONSETS: sha(onset_path)},
              'scope': 'New deterministic PCM/WAV identity checks against retained hashes. Historical register traces were not replayed; no music sequencer, envelope/filter/mixer or new original-instruction validation is claimed.'}
    write_json(out / 'rebuild-receipt.json', report)
    return report


def required_inputs(steps):
    generated = set()
    required = set()
    for step in steps:
        required.update(name for name in step.inputs if name not in generated)
        generated.update(step.outputs)
    return sorted(required)


def preview_files():
    files = [PROGRAM, *BOOT_INPUTS]
    for family in ('walk', 'keeper', 'match', 'ai'):
        path = ROOT / BASE / (family + '-animations') / 'atlases/atlases.json'
        manifest = json.loads(path.read_text())
        files.append(str(path.relative_to(ROOT)))
        files += [str((path.parent / page['file']).relative_to(ROOT)) for page in manifest['atlases']]
    catalog_path = ROOT / BASE / 'audio/audio-assets.json'
    catalog = json.loads(catalog_path.read_text())
    files.append(str(catalog_path.relative_to(ROOT)))
    files += [str((catalog_path.parent / row['preview']).relative_to(ROOT)) for row in catalog['waveforms'] if row['controlled_sound_ids']]
    missing = [name for name in files if not (ROOT / name).is_file()]
    if missing:
        raise ValueError('Native preview asset inputs are still missing: ' + ', '.join(missing))
    return {'required_files_present': len(set(files)), 'scope': 'File availability, not a game/client execution test.'}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rom', type=Path, default=ROOT / 'roms/pwrgoal.zip', help='Supplied ZIP or chip directory; never downloaded.')
    parser.add_argument('--parent', action='append', type=Path, default=[], help='Additional archive for split chips; repeat as necessary.')
    parser.add_argument('--target', choices=('preview', 'regions', 'audio', 'analysis', 'all'), default='preview')
    parser.add_argument('--tools-prefix', type=Path, default=ROOT.parent / 'powergoal-tools')
    parser.add_argument('--plan', action='store_true', help='List real commands, retained inputs and capture recipes without writes or downloads.')
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--install', '--install-tools', dest='install_tools', action='store_true', help='Bootstrap ROM regions, then use the existing pinned installer (native or analysis profile).')
    group.add_argument('--only', help='Run one named step; its prerequisite outputs must already exist.')
    group.add_argument('--from-step', help='Resume at this named step and run the remainder of the chosen target.')
    parser.add_argument('--mame', default='mame')
    parser.add_argument('--evidence-index', type=Path, default=ROOT / 'evidence/index.json')
    parser.add_argument('--receipt', type=Path, default=ROOT / 'build/rebuild-from-rom.json',
                        help='Default build/rebuild-from-rom.json, or a .json file below build/rebuild-receipts/.')
    args = parser.parse_args(argv)
    args.rom = args.rom.expanduser().resolve()
    args.parent = [path.expanduser().resolve() for path in args.parent]
    args.tools_prefix = args.tools_prefix.expanduser().resolve()
    args.evidence_index = args.evidence_index.expanduser().resolve()
    args.receipt = args.receipt.expanduser().resolve()
    default_receipt = (ROOT / 'build/rebuild-from-rom.json').resolve()
    receipt_directory = (ROOT / 'build/rebuild-receipts').resolve()
    if args.receipt.suffix != '.json' or (args.receipt != default_receipt and not args.receipt.is_relative_to(receipt_directory)):
        raise ValueError('Receipt must be build/rebuild-from-rom.json or a JSON file below build/rebuild-receipts/; source/input paths cannot be overwritten.')
    if args.receipt in (args.rom, *args.parent, args.evidence_index):
        raise ValueError('Receipt path overlaps a supplied ROM or evidence input.')
    profile = 'analysis' if args.target in ('analysis', 'all') else 'native'
    install = ['bash', 'scripts/install_requirements.sh', '--prefix', str(args.tools_prefix), '--profile', profile]
    env = environment(args.tools_prefix)
    python = (str(args.tools_prefix / 'bin/python3') if args.install_tools and profile == 'analysis'
              else python_command(args.tools_prefix))
    steps = steps_for(args, python)
    inputs = required_inputs(steps)
    if args.plan:
        print(json.dumps({'target': args.target, 'root': str(ROOT), 'read_only': True,
                          'installation': {'requested': args.install_tools, 'command': shlex.join(install),
                                           'read_only_inspection_command': shlex.join(install + ['--plan'])},
                          'required_retained_inputs': [{'path': name, 'present': (ROOT / name).is_file()} for name in inputs],
                          'supplied_rom_present': args.rom.exists(),
                          'steps': [{'name': s.name, 'purpose': s.description, 'command': shlex.join(s.command),
                                     'inputs': s.inputs, 'outputs': s.outputs} for s in steps],
                          'later_capture_recipes_not_run': capture_recipes(python, args.mame),
                          'scope': 'Rebuild plan only; no download, export, execution test, capture or evidence renewal.'}, indent=2))
        return 0
    missing = [name for name in inputs if not (ROOT / name).is_file()]
    if missing:
        raise ValueError('Required retained input or earlier step output missing: ' + ', '.join(missing))
    for name in inputs:
        if name in BOOT_INPUTS:
            length, expected = BOOT_INPUTS[name]
            if (ROOT / name).stat().st_size != length or sha(ROOT / name) != expected:
                raise ValueError('Original boot input differs: ' + name)
    if any(s.name == 'prepare-rom' for s in steps) and not args.rom.exists():
        raise ValueError('Supply the original pwrgoal.zip with --rom; the runner never downloads a ROM.')
    if not args.install_tools and any(s.name in ('ai', 'native') for s in steps):
        for executable in ('make', shlex.split(os.environ.get('CC', 'cc'))[0]):
            if not shutil.which(executable, path=env['PATH']):
                raise ValueError(f'Missing {executable}; use --install-tools or the existing pinned installer.')
    if not args.install_tools and any(s.name in ('static-analysis', 'mapped-assembly') for s in steps):
        subprocess.run([python, '-c', 'import capstone'], cwd=ROOT, env=env, check=True)
        if not shutil.which(args.mame, path=env['PATH']):
            raise ValueError('MAME missing; use the analysis installer profile or --mame.')
    report = {'kind': 'working_tree_rebuild', 'target': args.target, 'completed': False,
              'started_utc': datetime.now(timezone.utc).isoformat(),
              'runner_sha256': sha(Path(__file__)), 'steps': [],
              'installer_component_smoke_requested': args.install_tools,
              'scope': 'Asset/build operations; explicit --install retains the existing installer component checks and 40 native updates. No full clean-install test, original game regression suite or natural capture is run by this runner.'}
    recorded_reports=retained_report_bytes()
    report['selected_original_reports_preserved']=len(recorded_reports)
    try:
        for index in range(len(steps)):
            step = steps[index]
            print(f'[{step.name}] {step.description}\n  {shlex.join(step.command)}', flush=True)
            entry = {'name': step.name, 'command': step.command, 'completed': False}
            report['steps'].append(entry)
            write_json(args.receipt, report)
            try:
                if step.name == 'prepare-rom':
                    entry['result'] = prepare_rom(args)
                elif step.name == 'audio':
                    entry['result'] = rebuild_audio()
                else:
                    subprocess.run(step.command, cwd=ROOT, env=env, check=True)
            finally:
                # Also preserve recorded proof if an exporter fails halfway.
                entry['separate_new_reports']=restore_recorded_reports(recorded_reports,step.name)
            if step.name == 'install-tools':
                # All later Python/MAME commands use the newly installed
                # pinned launchers, without requiring shell activation here.
                python = python_command(args.tools_prefix)
                env = environment(args.tools_prefix)
                steps = steps_for(args, python)
            missing = [name for name in step.outputs if not (ROOT / name).is_file()]
            if missing:
                raise ValueError('Step ended without its declared outputs: ' + ', '.join(missing))
            entry['outputs_sha256'] = {name: sha(ROOT / name) for name in step.outputs}
            entry['completed'] = True
            write_json(args.receipt, report)
        if args.target in ('preview', 'all') and (not args.only or args.only == 'native'):
            report['preview_availability'] = preview_files()
        report['completed'] = True
        report['finished_utc'] = datetime.now(timezone.utc).isoformat()
    except Exception as error:
        report['error'] = str(error)
        raise
    finally:
        write_json(args.receipt, report)
    print('Rebuild completed. Receipt: ' + str(args.receipt))
    if args.target in ('preview', 'all'):
        print('Start the native preview: ' + shlex.join([python, 'scripts/play_pilot.py', '--mode', 'team']))
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print('Rebuild stopped: ' + str(error), file=sys.stderr)
        raise SystemExit(2)
