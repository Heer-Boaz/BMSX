#!/usr/bin/env python3
"""Package the reproducible source project, without bulk extracted/capture data.

This deliberately selects a bounded allowlist. It never walks captures or the
whole build tree, and does not read or recompress the old complete archive.
The user's ROM is an input to rebuild_from_rom.py, not a package dependency.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
from pathlib import Path
import shutil
import stat
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIRS = ('logic', 'powergoal', 'preview', 'scripts', 'tools', 'ghidra',
               'tests', 'data', 'docs', 'mame', 'evidence', 'examples', 'scenarios')
ROOT_FILES = ('README.md', 'CONTINUE-HERE.md', 'AGENTS.md', 'RECONSTRUCTION.md',
              'Makefile', 'requirements-analysis.txt', 'requirements-analysis.lock.txt')
REFERENCE_DIRS = ('reference/mame', 'reference/audio-mame', 'reference/tools',
                  'reference/m16-assembly-export', 'reference/native-m11-caller',
                  'reference/native-m12-boundaries', 'reference/native-m14-boundaries',
                  'reference/native-m15-boundaries/original-source',
                  'reference/native-m16-boundaries', 'reference/native-m17-boundaries',
                  'reference/native-m18-boundaries')
EXCLUDED_PARTS = {'__pycache__', 'node_modules', '.git', '.venv'}
EXCLUDED_SUFFIXES = {'.pyc', '.pyo', '.so', '.o', '.a', '.lock'}
GENERATED_NAMES = {'HANDOFF.json', 'START-HIER.html', 'SOURCE_BUNDLE.json', 'FILES.sha256'}
REQUIRED = (
    'scripts/rebuild_from_rom.py', 'scripts/check_source_bundle.py',
    'tools/build_resume_evidence.py',
    'docs/rebuild-from-rom.md', 'docs/resume-evidence.md',
    'docs/source-package.md', 'docs/next-scorer-context.md',
    'docs/scorer-variants.md', 'docs/scorer-variant-assets.md', 'docs/next-m17-boundaries.md',
    'scripts/capture_native_m17_boundaries.py', 'scripts/validate_m17_host.py',
    'docs/near-action.md', 'docs/scorer-fe08.md', 'docs/m18-assets.md',
    'docs/next-m18-boundaries.md', 'docs/next-m18-foul.md',
    'logic/recovered_near_action.c', 'logic/recovered_near_action.h',
    'preview/team_near_host.inc', 'powergoal/m18_animations.py',
    'scripts/capture_native_m18_boundaries.py', 'scripts/validate_m18_host.py',
    'scripts/validate_near_action.py', 'scripts/validate_scorer_fe08.py',
    'scripts/capture_m18_scorer.py', 'scripts/compact_m18_capture.py',
    'scripts/export_m18_boundaries.py', 'scripts/validate_m18_client.cjs',
    'reference/native-m17-boundaries/source-inventory.json',
    'docs/foul-controller.md', 'docs/keeper-ready-jump.md', 'docs/m19-assets.md',
    'docs/next-m19-boundaries.md',
    'logic/recovered_foul.c', 'logic/recovered_foul.h', 'preview/team_foul_host.inc',
    'powergoal/m19_animations.py', 'scripts/review_m19_assets.cjs',
    'scripts/capture_native_m19_boundaries.py', 'scripts/validate_m19_host.py',
    'scripts/validate_foul.py', 'scripts/validate_keeper_ready_jump.py',
    'scripts/capture_m19_foul.py', 'scripts/compact_m19_capture.py',
    'scripts/export_m19_boundaries.py', 'scripts/validate_m19_client.cjs',
    'reference/native-m18-boundaries/source-inventory.json',
    'evidence/index.json', 'evidence/summary.json', 'evidence/inputs.json',
    'evidence/contexts.json', 'evidence/functions.json',
    'build/pwrgoal/rebuilt-assembly/index.html', 'build/pwrgoal/rebuilt-assembly/powergoal-recovered.asm',
    'build/pwrgoal/rebuilt-assembly/routine-map.json', 'build/pwrgoal/rebuilt-assembly/routine-map.csv',
)


def sha(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def safe_relative(value):
    path = Path(value)
    require(not path.is_absolute() and '..' not in path.parts and str(path) not in ('', '.'),
            'Invalid project-relative path: ' + str(value))
    return path.as_posix()


def eligible(path):
    return (path.is_file() and not path.is_symlink()
            and not EXCLUDED_PARTS.intersection(path.relative_to(ROOT).parts)
            and path.suffix not in EXCLUDED_SUFFIXES
            and not path.name.endswith(('.lock~', '~')))


def select_files():
    names = set(ROOT_FILES)
    for relative in (*SOURCE_DIRS, *REFERENCE_DIRS):
        directory = ROOT / relative
        if directory.is_dir():
            names.update(p.relative_to(ROOT).as_posix() for p in directory.rglob('*') if eligible(p))
    for name in ('reference/native-m15-boundaries/source-inventory.json',
                 'reference/native-m15-boundaries/README.md'):
        if (ROOT / name).is_file():
            names.add(name)
    # Subsystem maps are selected by evidence/inputs.json below. Do not sweep
    # unrelated experimental/export output folders for extra maps.
    for relative in ('build/pwrgoal/assembly', 'build/pwrgoal/rebuilt-assembly',
                     'build/pwrgoal/m16-host/next-scorer-assembly',
                     'build/pwrgoal/m17-host/next-boundary-assembly',
                     'build/pwrgoal/m18-host/next-boundary-assembly',
                     'build/pwrgoal/m19-host/next-boundary-assembly'):
        for path in (ROOT / relative).rglob('*'):
            if eligible(path) and path.suffix in {'.asm', '.json', '.csv', '.html'}:
                name = path.relative_to(ROOT).as_posix()
                # The old HTML embeds all 45 full execution reports. Keep the
                # explicit small-evidence viewer instead, with the same ASM/C.
                if name != 'build/pwrgoal/assembly/index.html':
                    names.add(name)
    inputs = json.loads((ROOT / 'evidence/inputs.json').read_text())
    for item in inputs['inputs']:
        name = safe_relative(item['path'])
        path = ROOT / name
        require(eligible(path), 'Missing or unsafe selected input: ' + name)
        require(path.stat().st_size == item['bytes'], 'Selected input size changed: ' + name)
        require(sha(path) == item['sha256'], 'Selected input bytes changed: ' + name)
        names.add(name)
    names -= GENERATED_NAMES
    require(set(REQUIRED).issubset(names), 'Required source deliverables missing: ' + repr(sorted(set(REQUIRED) - names)))
    for name in names:
        require(eligible(ROOT / name), 'Missing source deliverable: ' + name)
        require(not name.startswith(('roms/', 'build/native/', 'build/ghidra-project/')),
                'Bulk or external input cannot enter the source bundle: ' + name)
        require(not name.startswith('captures/') or name in {x['path'] for x in inputs['inputs']},
                'Unselected capture cannot enter the source bundle: ' + name)
    return sorted(names), inputs


def source_handoff(inputs, max_source_bytes, max_archive_bytes):
    # The compact ledger is sufficient in a new conversation. Do not depend
    # on the old2MiB full-workspace HANDOFF or omitted raw validation reports.
    current = json.loads((ROOT / 'evidence/summary.json').read_text())
    assembly = current['assembly_recorded']
    counts = {'core_C_modules':current['core_C_modules'],
              'original_instruction_suites':current['instruction_suites'],
              'original_instruction_comparison_cases':current['original_instruction_comparison_cases_recorded'],
              'assembly_records':assembly['mapped_records'],
              'unique_original_instructions':assembly['unique_instructions'],
              'opcode_bytes_checked':assembly['unique_opcode_bytes'],
              'public_C_functions_mapped':assembly['mapped_public_functions'],
              'ROM_table_references':assembly['table_references'],
              'reviewed_ASM_C_block_links':assembly['reviewed_block_to_c_links']}
    return {
        'project': 'Taito Power Goal (Ver 2.5O 1994/11/03)',
        'milestone': current['milestone'],
        'deliverable_kind': 'reproducible_source_bundle',
        'goal': 'Reconstruct the original Power Goal logic, animation and sound with exact ROM assembly links.',
        'previous_chat_required': False,
        'separate_older_package_required': False,
        'ROM_included': False,
        'ROM_input': 'User-supplied pwrgoal.zip; exact chip checks are defined in data/romsets.json.',
        'read_first': ['CONTINUE-HERE.md', 'AGENTS.md', 'docs/rebuild-from-rom.md',
                       'docs/source-package.md', 'docs/resume-evidence.md',
                       'docs/foul-controller.md', 'docs/keeper-ready-jump.md',
                       'docs/m19-assets.md', 'docs/next-m19-boundaries.md'],
        'counts': counts,
        'count_scope': 'One selected exact report per instruction suite. Historical and newly executed evidence remain explicitly distinguished; native/asset/client checks add no instruction cases.',
        'current_boundaries': current.get('current_boundaries', current['next_boundaries']),
        'current_milestone_reports': current.get('current_milestone_reports', {}),
        'current_source_binding_summary': current.get('current_source_binding_summary', {}),
        'evidence': {'index': 'evidence/index.json', 'summary': 'evidence/summary.json',
                     'functions': 'evidence/functions.json', 'contexts': 'evidence/contexts.json',
                     'selected_inputs': 'evidence/inputs.json',
                     'full_historical_capture_payloads_included': False,
                     'historical_raw_equivalence_reports_included': False,
                     'historical_proof_identity_and_source_bindings_retained': True},
        'selected_input_files': len(inputs['inputs']),
        'selected_input_bytes': sum(row['bytes'] for row in inputs['inputs']),
        'rebuild': {'script': 'scripts/rebuild_from_rom.py', 'instructions': 'docs/rebuild-from-rom.md',
                    'dependencies': 'scripts/install_requirements.sh',
                    'initial_capture_bytes_are_explicit_inputs': True},
        'assembly': {'viewer': 'build/pwrgoal/rebuilt-assembly/index.html',
                     'listing': 'build/pwrgoal/rebuilt-assembly/powergoal-recovered.asm',
                     'map': 'build/pwrgoal/rebuilt-assembly/routine-map.json',
                     'compact_evidence_export_flag': '--evidence-index evidence/index.json'},
        'not_bundled': ['Game ROM', 'Extracted ROM regions and tile/sprite/atlas PNGs',
                        'Regenerable WAVs and audio traces', 'Bulk per-frame RAM/video dumps',
                        'Ghidra project database and tool installations',
                        'Full repeated historical validation trace arrays'],
        'package_budget': {'max_selected_bytes_before_compression': max_source_bytes,
                           'max_ZIP_bytes': max_archive_bytes},
        'packaging_contract': 'Only allowlisted source/evidence/small input files are read; no old full archive or bulk derived tree is recompressed.',
        'fresh_full_installation_or_complete_game_capture_test_required': False,
    }


def overview(handoff):
    counts = handoff['counts']
    milestone = html.escape(handoff['milestone'])
    links = [('CONTINUE-HERE.md', 'Hervatten en volgende routines'),
             ('docs/rebuild-from-rom.md', 'Geautomatiseerd opbouwen vanuit de ROM'),
             ('docs/source-package.md', 'Wat in dit bronpakket zit'),
             ('build/pwrgoal/rebuilt-assembly/index.html', 'Oorspronkelijke assembly naast C'),
             ('build/pwrgoal/rebuilt-assembly/powergoal-recovered.asm', 'Alle gereconstrueerde assembly'),
             ('build/pwrgoal/rebuilt-assembly/routine-map.csv', 'Routinekaart als CSV'),
             ('evidence/summary.json', 'Compact validatieoverzicht'),
             ('evidence/index.json', 'Oorspronkelijke rapportidentiteiten en bronbindingen'),
             ('docs/foul-controller.md', 'M19: overtredingscontroller 0xcdf0 en oorspronkelijke taakstack'),
             ('docs/keeper-ready-jump.md', 'M19: keepersprong 0x1c7e6, animatie en balcontact'),
             ('docs/m19-assets.md', 'M19: oorspronkelijke beeld- en geluidverwijzingen'),
             ('docs/next-m19-boundaries.md', 'Volgende grenzen: 0x16cfe en 0x14c26'),
             ('HANDOFF.json', 'Machineleesbare overdracht')]
    rows = ''.join('<li><a href="' + html.escape(path) + '">' + html.escape(label) + '</a></li>' for path, label in links)
    return (f'<!doctype html><html lang="nl"><meta charset="utf-8"><title>Power Goal — {milestone} bronpakket</title>'
            '<meta name="viewport" content="width=device-width,initial-scale=1"><style>'
            'body{font:18px/1.6 system-ui;max-width:950px;margin:50px auto;padding:0 24px;color:#18323f;background:#f8fafb}'
            'a{color:#075b91}li{margin:12px 0}code{background:#e6edf2;padding:3px 6px}h1{line-height:1.2}'
            f'</style><h1>Power Goal — {milestone}</h1><p>Een zelfstandig bron- en hervatpakket. '
            'Lever <code>pwrgoal.zip</code> aan en gebruik de rebuild-runner voor de afgeleide assets en analysebestanden.</p>'
            f'<p>{counts["core_C_modules"]} C-modules; {counts["original_instruction_comparison_cases"]:,} '
            'vastgelegde instructievergelijkingen. Het bewijsregister onderscheidt historische van nieuwe uitvoering.</p>'
            '<ul>' + rows + '</ul><p>De kleine oorspronkelijke beginfixtures, historische M16/M17/M18-grenzen, vier actuele M19-grenscheckpoints en verliesloos compacte originele scorer- en overtredingsopnamen zijn opgenomen. '
            'Grote assetexports, frame-dumps en de Ghidra-database worden niet meegestuurd. '
            'Volledige historische validaties hebben eigen aanvullende inputvereisten; die staan expliciet in het bewijsregister.</p></html>')


def package(out, receipt, max_source_bytes, max_archive_bytes, plan=False):
    out = out.resolve()
    require(not out.is_relative_to(ROOT), 'Write the archive outside the source project')
    if receipt:
        require(not receipt.resolve().is_relative_to(ROOT), 'Write the receipt outside the source project')
        require(receipt.resolve() not in (out, out.with_name(out.name + '.partial')),
                'Receipt cannot replace the ZIP or its temporary output')
    names, inputs = select_files()
    selected_bytes = sum((ROOT / name).stat().st_size for name in names)
    require(selected_bytes <= max_source_bytes,
            f'Selected {selected_bytes} bytes exceeds budget {max_source_bytes}; do not compress bulk data')
    selection = {'selected_files': len(names), 'selected_bytes': selected_bytes,
                 'selected_capture_files': sum(name.startswith('captures/') for name in names),
                 'max_source_bytes': max_source_bytes, 'max_archive_bytes': max_archive_bytes}
    if plan:
        return {'passed': True, 'plan_only': True, **selection, 'files': names}
    out.parent.mkdir(parents=True, exist_ok=True)
    partial = out.with_name(out.name + '.partial')
    with tempfile.TemporaryDirectory(prefix='powergoal-source-', dir=out.parent) as temp:
        stage = Path(temp) / 'powergoal-pilot'
        stage.mkdir()
        for name in names:
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
            target.chmod(stat.S_IMODE((ROOT / name).stat().st_mode))
        handoff = source_handoff(inputs, max_source_bytes, max_archive_bytes)
        (stage / 'HANDOFF.json').write_text(json.dumps(handoff, indent=2, ensure_ascii=False) + '\n')
        (stage / 'START-HIER.html').write_text(overview(handoff), encoding='utf-8')
        bundle = {'kind': 'reproducible_source_bundle', 'milestone': handoff['milestone'],
                  'ROM_included': False, 'old_complete_archive_recompressed': False,
                  'bulk_capture_data_included': False, **selection,
                  'source_packager_sha256': sha(Path(__file__)),
                  'required_files': [*ROOT_FILES, *REQUIRED, 'HANDOFF.json', 'START-HIER.html', 'SOURCE_BUNDLE.json']}
        (stage / 'SOURCE_BUNDLE.json').write_text(json.dumps(bundle, indent=2, ensure_ascii=False) + '\n')
        files = sorted(path for path in stage.rglob('*') if path.is_file())
        total_bytes = sum(path.stat().st_size for path in files)
        require(total_bytes <= max_source_bytes, 'Generated metadata exceeded source package budget')
        manifest = stage / 'FILES.sha256'
        manifest.write_text(''.join(f'{sha(path)}  {path.relative_to(stage).as_posix()}\n' for path in files))
        files.append(manifest)
        total_bytes += manifest.stat().st_size
        require(total_bytes <= max_source_bytes, 'Manifest exceeded source package budget')
        # A small package integrity check, without ROM extraction, native tests,
        # emulator execution, tool installation or a clean machine rebuild.
        import subprocess
        import sys
        validation = subprocess.run([sys.executable, str(stage / 'scripts/check_source_bundle.py'),
                                     '--root', str(stage)], capture_output=True, text=True)
        require(validation.returncode == 0, 'Source package integrity check failed:\n' + validation.stdout + validation.stderr)
        content_receipt = json.loads(validation.stdout)
        try:
            with zipfile.ZipFile(partial, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
                for path in files:
                    archive.write(path, 'powergoal-pilot/' + path.relative_to(stage).as_posix())
            require(partial.stat().st_size <= max_archive_bytes, 'ZIP exceeds small delivery budget')
            with zipfile.ZipFile(partial) as archive:
                require(archive.testzip() is None, 'Source ZIP CRC failed')
                require(len(archive.infolist()) == len(files), 'Source ZIP entry count differs')
            partial.replace(out)
        finally:
            partial.unlink(missing_ok=True)
    result = {'passed': True, 'milestone': handoff['milestone'], 'kind': 'reproducible_source_bundle',
              'file': out.name, 'bytes': out.stat().st_size, 'sha256': sha(out),
              'entries': len(files), 'uncompressed_bytes': total_bytes,
              'zip_crc_test_passed': True, 'source_manifest': 'powergoal-pilot/FILES.sha256',
              'selected_before_metadata': selection,
              'content_integrity': content_receipt,
              'full_raw_history_or_ROM_or_extracted_assets_included': False,
              'old_complete_archive_recompressed': False,
              'fresh_full_tool_installation_performed': False,
              'fresh_complete_game_rebuild_performed': False}
    if receipt:
        receipt.parent.mkdir(parents=True, exist_ok=True)
        receipt.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--receipt', type=Path)
    parser.add_argument('--max-source-bytes', type=int, default=64_000_000)
    parser.add_argument('--max-archive-bytes', type=int, default=15_000_000)
    parser.add_argument('--plan', action='store_true')
    args = parser.parse_args()
    result = package(args.out, args.receipt, args.max_source_bytes, args.max_archive_bytes, args.plan)
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
