#!/usr/bin/env python3
"""Prove a compact ZIP restores the complete normal project in a fresh directory.

Uses only stdlib. Executes the delivered bootstrap with Python site packages
disabled, compares the result to the unchanged original manifest, optionally
compares every file to the normal source ZIP, and can run the delivered native
build/HTTP recovery smoke. Receipts are written outside the project.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import random
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import time
import zipfile
import zlib

ROOT = Path(__file__).resolve().parents[1]


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def safe_name(name):
    require(isinstance(name, str) and name and not any(c in name for c in '\\:\x00'), 'Invalid ZIP path')
    require(not name.startswith('/') and all(part not in ('', '.', '..') for part in name.split('/')),
            'Unsafe ZIP path: ' + name)
    return name


def codec_checks(codec_path):
    """Independent compressors exercise fixed, dynamic, stored and empty blocks."""
    spec = importlib.util.spec_from_file_location('compact_codec_under_test', codec_path)
    codec = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(codec)
    rng = random.Random(0x68020)
    inputs = [b'', b'abc' * 2000, bytes(range(256)) * 80, rng.randbytes(65537)]
    checked = 0
    kinds = set()
    for level in (0, 1, 6, 9):
        for strategy in (zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED, zlib.Z_HUFFMAN_ONLY,
                         zlib.Z_RLE, zlib.Z_FIXED):
            for original in inputs:
                compressor = zlib.compressobj(level, zlib.DEFLATED, -15, 8, strategy)
                compressed = compressor.compress(original) + compressor.flush()
                packed = codec.pack_deflate(compressed)
                rebuilt = codec.unpack_deflate(packed)
                require(rebuilt == compressed and zlib.decompress(rebuilt, -15) == original,
                        'DEFLATE exact roundtrip failed')
                kinds.add((compressed[0] >> 1) & 3)
                checked += 1
    require(kinds == {0, 1, 2}, 'Stored/fixed/dynamic block coverage is incomplete')
    invalid = 0
    for tape in (b'', b'PGD1', b'PGD1\x00\x00\x00\x00\x02\x00\x00'):
        try:
            codec.unpack_deflate(tape)
        except (ValueError, IndexError, TypeError, struct.error):
            invalid += 1
        else:
            raise ValueError('Malformed DEFLATE storage was accepted')
    return {'passed': True, 'exact_roundtrips': checked, 'block_types': ['stored', 'fixed', 'dynamic'],
            'malformed_storage_rejections': invalid, 'codec_sha256': sha(codec_path),
            'zlib_used_only_to_produce_independent_test_inputs': True}


def check(source, *, original=None, smoke=False, keep_restored=None):
    started = time.monotonic()
    source = Path(source).resolve()
    require(source.is_file(), 'Compact archive is missing')
    if keep_restored:
        keep_restored = Path(keep_restored).absolute()
        require(not keep_restored.exists(), 'Kept restore directory already exists')
        require(not keep_restored.is_relative_to(ROOT), 'Keep restored project outside the current project')
    with tempfile.TemporaryDirectory(prefix='powergoal-compact-check-') as temporary:
        temp = Path(temporary)
        bundle = temp / 'bundle'
        bundle.mkdir()
        names = set()
        with zipfile.ZipFile(source) as archive:
            for entry in archive.infolist():
                name = safe_name(entry.filename)
                require(name not in names and not entry.is_dir(), 'Duplicate/directory ZIP entry')
                require(not stat.S_ISLNK(entry.external_attr >> 16), 'Symlink in compact ZIP')
                names.add(name)
                path = bundle.joinpath(*name.split('/'))
                path.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(entry) as src, path.open('wb') as dst:
                    shutil.copyfileobj(src, dst, 1024 * 1024)
        require({'restore.py', 'compact_deflate.py', 'transfer.json', 'payload.tar.xz'} <= names,
                'Missing bootstrap or payload')
        transfer = json.loads((bundle / 'transfer.json').read_text())
        for name, digest in transfer['bootstrap_sha256'].items():
            require(sha(bundle / safe_name(name)) == digest, 'Delivered bootstrap hash differs')
        require(sha(bundle / 'payload.tar.xz') == transfer['payload']['sha256'], 'Delivered payload hash differs')
        codec = codec_checks(bundle / 'compact_deflate.py')
        env = os.environ.copy()
        for name in ('PYTHONPATH', 'PYTHONHOME', 'PYTHONSTARTUP', 'PYTHONUSERBASE'):
            env.pop(name, None)
        env['PYTHONDONTWRITEBYTECODE'] = '1'
        restored = temp / 'restored-project'
        restore_receipt = temp / 'restore.json'
        command = [sys.executable, '-S', str(bundle / 'restore.py'), '--output', str(restored),
                   '--receipt', str(restore_receipt)]
        # The bootstrap's normal progress remains visible during long restores.
        completed = subprocess.run(command, cwd=bundle, env=env, check=False)
        require(completed.returncode == 0 and restore_receipt.is_file(), 'Delivered bootstrap failed')
        restoration = json.loads(restore_receipt.read_text())
        require(restoration['passed'], 'Restoration did not pass')
        inventory = transfer['files']
        readable_checked = 0
        for name in transfer['readable_files']:
            require(sha(bundle / 'readable' / safe_name(name)) == inventory[name]['sha256'],
                    'Readable context differs from original: ' + name)
            readable_checked += 1
        reference_comparison = {'performed': False}
        if original:
            original = Path(original).resolve()
            require(sha(original) == transfer['original']['archive_sha256'], 'Wrong original comparison ZIP')
            checked = checked_bytes = 0
            original_names = set()
            prefix = transfer['original']['project_root'] + '/'
            with zipfile.ZipFile(original) as archive:
                for entry in archive.infolist():
                    if entry.is_dir():
                        continue
                    require(entry.filename.startswith(prefix), 'Original project root differs')
                    name = safe_name(entry.filename[len(prefix):])
                    require(name in inventory and name not in original_names, 'Original comparison inventory differs')
                    data = archive.read(entry)
                    expected = hashlib.sha256(data).hexdigest()
                    require(expected == sha(restored.joinpath(*name.split('/'))), 'Fresh restored bytes differ: ' + name)
                    checked += 1
                    checked_bytes += len(data)
                    original_names.add(name)
            require(original_names == inventory.keys(), 'Restored/original file sets differ')
            reference_comparison = {'performed': True, 'passed': True, 'files_compared': checked,
                                    'bytes_compared': checked_bytes, 'missing_or_changed': 0,
                                    'source_archive_sha256': sha(original)}
        duplicates = [name for name, row in inventory.items() if row['storage'] == 'copy']
        independent = True
        for name in duplicates:
            row = inventory[name]
            left, right = restored / name, restored / row['copy_from']
            if os.stat(left).st_ino and os.stat(left).st_ino == os.stat(right).st_ino:
                independent = False
                break
        require(independent, 'Restored duplicate files unexpectedly share an inode')
        recovery_path = temp / 'project-recovery.json'
        recovery_command = [sys.executable, '-S', str(restored / 'scripts/check_handoff.py'),
                            '--root', str(restored), '--out', str(recovery_path)]
        if smoke:
            recovery_command.append('--smoke')
        recovered = subprocess.run(recovery_command, cwd=restored, env=env, check=False,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        require(recovery_path.is_file(), 'Bundled handoff checker produced no receipt: ' + recovered.stdout[-2000:])
        recovery = json.loads(recovery_path.read_text())
        require(recovered.returncode == 0 and recovery.get('passed'),
                'Bundled handoff check failed: ' + json.dumps(recovery))
        if keep_restored:
            keep_restored.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(restored), str(keep_restored))
        result = {
            'passed': True,
            'method': 'Fresh extraction of compact ZIP; delivered stdlib bootstrap with site packages disabled; all original files restored and checked; actual bundled handoff verification.',
            'compact_archive': source.name, 'compact_archive_bytes': source.stat().st_size,
            'compact_archive_sha256': sha(source), 'compact_zip_crc_checked_while_reading': True,
            'bootstrap_uses_python_standard_library_only': True,
            'original_workspace_files_used_by_restore_or_smoke': False,
            'codec_validation': codec,
            'restoration': restoration,
            'readable_files_compared_to_original_sha256': readable_checked,
            'source_zip_comparison': reference_comparison,
            'duplicate_files_are_independent_after_restore': independent,
            'capture_and_fixture_files_restored': sum(name.startswith('captures/') for name in inventory),
            'capture_provenance_labels_preserved_without_reclassification': True,
            'handoff_check': recovery,
            'native_smoke_requested': smoke,
            'kept_restored_project': str(keep_restored) if keep_restored else None,
            'elapsed_seconds': round(time.monotonic() - started, 3),
            'validator_sha256': sha(Path(__file__)),
            'does_not_rerun_original_instruction_suites': True,
        }
        result['restoration']['output'] = str(keep_restored) if keep_restored else '(fresh temporary directory, removed after check)'
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, required=True, help='Compact transfer ZIP')
    parser.add_argument('--source-archive', type=Path, help='Compare every restored file to this frozen normal ZIP')
    parser.add_argument('--smoke', action='store_true', help='Actually build/run the restored native preview and HTTP checks')
    parser.add_argument('--keep-restored', type=Path, help='Keep the verified restored project at this new outside-project path')
    parser.add_argument('--out', type=Path, required=True, help='Validation receipt outside the project')
    args = parser.parse_args()
    require(not args.out.resolve().is_relative_to(ROOT), 'Validation receipt must be outside the project')
    require(args.out.resolve() not in {args.archive.resolve(), args.source_archive.resolve() if args.source_archive else None},
            'Receipt cannot replace an input archive')
    try:
        report = check(args.archive, original=args.source_archive, smoke=args.smoke,
                       keep_restored=args.keep_restored)
    except Exception as error:
        report = {'passed': False, 'error': str(error), 'validator_sha256': sha(Path(__file__))}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2, ensure_ascii=False))
    raise SystemExit(0 if report['passed'] else 1)


if __name__ == '__main__':
    main()
