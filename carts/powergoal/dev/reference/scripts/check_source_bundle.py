#!/usr/bin/env python3
"""Check a small source bundle without extracting the ROM or replaying the game.

Run once after unzipping, before modifying source files. Generated build files
may coexist with the package; only its own manifest is checked. This is a byte
integrity check, not a new equivalence test or a complete installation test.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def safe_path(root, relative):
    path = Path(relative)
    require(not path.is_absolute() and '..' not in path.parts and str(path) not in ('', '.'),
            'Invalid manifest path: ' + str(relative))
    result = root / path
    require(not result.is_symlink() and result.resolve().is_relative_to(root.resolve()),
            'Unsafe manifest target: ' + str(relative))
    return result


def sha(path):
    value = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def verify(root):
    root = root.resolve()
    bundle = json.loads((root / 'SOURCE_BUNDLE.json').read_text())
    require(bundle['kind'] == 'reproducible_source_bundle', 'This checker requires the small source bundle')
    require(bundle['ROM_included'] is False, 'Unexpected bundled ROM')
    manifest_path = root / 'FILES.sha256'
    manifest = {}
    for line in manifest_path.read_text().splitlines():
        digest, name = line.split('  ', 1)
        require(re.fullmatch('[0-9a-f]{64}', digest), 'Invalid SHA-256 in manifest')
        require(name not in manifest and name != 'FILES.sha256', 'Duplicate or self-referential manifest entry')
        manifest[name] = digest
    require({'SOURCE_BUNDLE.json', 'HANDOFF.json', 'evidence/index.json',
             'evidence/inputs.json', 'scripts/check_source_bundle.py'}.issubset(manifest),
            'Source-bundle metadata/checker must be covered by the manifest')
    total_bytes = manifest_path.stat().st_size
    for name, digest in manifest.items():
        path = safe_path(root, name)
        require(path.is_file(), 'Missing package file: ' + name)
        total_bytes += path.stat().st_size
        require(sha(path) == digest, 'Changed package file: ' + name)
    require(total_bytes <= bundle['max_source_bytes'], 'Selected bytes exceed the declared small-package budget')
    require(set(bundle['required_files']).issubset(manifest), 'Required files are absent from the source manifest')
    for name in bundle['required_files']:
        require(safe_path(root, name).stat().st_size > 0, 'Empty required file: ' + name)
    require(not any(name.startswith(('roms/', 'build/ghidra-project/', 'build/native/')) for name in manifest),
            'Unexpected external/bulk derived files in source package')
    inputs = json.loads((root / 'evidence/inputs.json').read_text())
    input_names = set()
    for item in inputs['inputs']:
        name = item['path']
        require(name not in input_names, 'Duplicate selected input: ' + name)
        input_names.add(name)
        path = safe_path(root, name)
        require(name in manifest and manifest[name] == item['sha256'], 'Selected input hash differs: ' + name)
        require(path.stat().st_size == item['bytes'], 'Selected input length differs: ' + name)
    capture_names = {name for name in manifest if name.startswith('captures/')}
    require(capture_names == {name for name in input_names if name.startswith('captures/')},
            'An unselected capture entered the source bundle')
    handoff = json.loads((root / 'HANDOFF.json').read_text())
    require(handoff['deliverable_kind'] == 'reproducible_source_bundle', 'Wrong handoff scope')
    require(handoff['previous_chat_required'] is False and handoff['separate_older_package_required'] is False,
            'The source bundle must be independently resumable with the supplied ROM')
    require(handoff['evidence']['full_historical_capture_payloads_included'] is False,
            'Historical capture inclusion scope is incorrect')
    require(handoff['evidence']['historical_raw_equivalence_reports_included'] is False,
            'Historical execution report inclusion scope is incorrect')
    for name in handoff['read_first']:
        require(name in manifest, 'Missing continuation document: ' + name)
    # This verifies the retained ledger and its actual source/input hashes.
    # It does not open absent raw reports, install tools or execute game code.
    ledger_tool = root / 'tools/build_resume_evidence.py'
    require('tools/build_resume_evidence.py' in manifest, 'Missing compact-evidence verifier')
    spec = importlib.util.spec_from_file_location('powergoal_bundle_evidence', ledger_tool)
    ledger = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ledger)
    evidence_integrity = ledger.verify(root / 'evidence')
    require(evidence_integrity['passed'], 'Compact evidence integrity failed: ' + repr(evidence_integrity['errors']))
    return {
        'passed': True,
        'method': 'Hashes, selected input provenance, small-package budget and continuation material only.',
        'manifest_files_checked': len(manifest),
        'package_files_including_manifest': len(manifest) + 1,
        'package_bytes_including_manifest': total_bytes,
        'selected_input_files_checked': len(input_names),
        'selected_capture_files_checked': len(capture_names),
        'selected_capture_bytes': sum((root / name).stat().st_size for name in capture_names),
        'ROM_required_for_this_check': False,
        'original_instruction_suites_rerun': False,
        'complete_ROM_rebuild_performed': False,
        'clean_installation_performed': False,
        'old_complete_archive_read_or_recompressed': False,
        'compact_evidence_integrity': evidence_integrity,
        'recorded_milestone': handoff['milestone'],
        'recorded_counts': handoff['counts'],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    args = parser.parse_args()
    try:
        result = verify(args.root)
    except Exception as error:
        result = {'passed': False, 'error': str(error)}
    print(json.dumps(result, indent=2, ensure_ascii=False))
    raise SystemExit(0 if result['passed'] else 1)


if __name__ == '__main__':
    main()
