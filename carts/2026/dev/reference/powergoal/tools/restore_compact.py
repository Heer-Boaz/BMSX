#!/usr/bin/env python3
"""Restore every original project file from the compact transfer, using stdlib.

This file is copied to restore.py beside transfer.json and payload.tar.xz. No
original workspace, installed analysis packages, network or decompressor binary
is needed. The original project's FILES.sha256 is checked before completion.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import tarfile
import tempfile
import time


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def relative_name(name):
    require(isinstance(name, str) and name and not any(c in name for c in '\\:\x00'),
            'Invalid relative file name')
    require(not name.startswith('/') and all(p not in ('', '.', '..') for p in name.split('/')),
            'Unsafe relative path: ' + name)
    require(PurePosixPath(name).as_posix() == name, 'Noncanonical path: ' + name)
    return name


def parse_manifest(data):
    files = {}
    for line in data.decode('utf-8').splitlines():
        match = re.fullmatch(r'([a-f0-9]{64})  (.+)', line)
        require(match is not None, 'Malformed original FILES.sha256')
        digest, name = match.groups()
        relative_name(name)
        require(name not in files and name != 'FILES.sha256', 'Duplicate/self manifest entry')
        files[name] = digest
    require(files, 'The original manifest is empty')
    return files


def inventory_check(files):
    require(isinstance(files, dict) and files, 'Missing original file inventory')
    for name, row in files.items():
        relative_name(name)
        require(isinstance(row.get('size'), int) and row['size'] >= 0, 'Invalid original size: ' + name)
        require(re.fullmatch(r'[a-f0-9]{64}', row.get('sha256', '')) is not None,
                'Invalid original SHA256: ' + name)
        require(row.get('storage') in ('file', 'copy', 'deflate-columns'), 'Unknown storage: ' + name)
        require(isinstance(row.get('mode'), int) and 0 <= row['mode'] <= 0o777, 'Invalid file mode')
        if row['storage'] == 'copy':
            relative_name(row['copy_from'])
        else:
            require(isinstance(row.get('stored_size'), int) and row['stored_size'] >= 0,
                    'Invalid stored size: ' + name)


def restore(bundle, output, progress=True):
    """Create a new normal project directory and return a measured receipt."""
    started = time.monotonic()
    bundle = Path(bundle).resolve()
    output = Path(output).absolute()
    require(not output.exists() and not output.is_symlink(), 'Output already exists: ' + str(output))
    transfer_path = bundle / 'transfer.json'
    transfer = json.loads(transfer_path.read_text(encoding='utf-8'))
    require(transfer.get('format') == 'powergoal-solid-transfer', 'Not a Power Goal compact transfer')
    files = transfer['files']
    inventory_check(files)
    for name, digest in transfer['bootstrap_sha256'].items():
        relative_name(name)
        require(sha(bundle / name) == digest, 'Bootstrap file changed: ' + name)
    payload = bundle / relative_name(transfer['payload']['file'])
    require(payload.stat().st_size == transfer['payload']['bytes'], 'Payload length differs')
    require(sha(payload) == transfer['payload']['sha256'], 'Payload SHA256 differs')
    require('FILES.sha256' in files, 'Original FILES.sha256 is missing')
    if any(row['storage'] == 'deflate-columns' for row in files.values()):
        from compact_deflate import unpack_file
    else:
        unpack_file = None
    output.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=output.name + '-restoring-', dir=output.parent))
    restored = set()
    total_bytes = copies = transformed = 0
    try:
        with tarfile.open(payload, 'r|xz') as archive:
            for member in archive:
                name = relative_name(member.name)
                require(name in files and name not in restored, 'Unexpected/repeated payload file: ' + name)
                row = files[name]
                path = stage.joinpath(*PurePosixPath(name).parts)
                path.parent.mkdir(parents=True, exist_ok=True)
                if row['storage'] == 'copy':
                    source = relative_name(member.linkname)
                    require(member.islnk() and member.size == 0 and source == row['copy_from'],
                            'Copy record differs: ' + name)
                    require(source in restored and files[source]['sha256'] == row['sha256'],
                            'Copy does not refer to a verified earlier file: ' + name)
                    # Normal independent files after restoration: editing one must
                    # never silently edit its former duplicate.
                    shutil.copyfile(stage.joinpath(*PurePosixPath(source).parts), path)
                    copies += 1
                else:
                    require(member.isfile() and member.size == row['stored_size'],
                            'Stored file length/type differs: ' + name)
                    stream = archive.extractfile(member)
                    require(stream is not None, 'Unreadable payload member: ' + name)
                    data = stream.read()
                    require(len(data) == member.size, 'Truncated payload member: ' + name)
                    if row['storage'] == 'deflate-columns':
                        require(member.pax_headers.get('powergoal.storage') == 'deflate-columns',
                                'Missing DEFLATE storage marker: ' + name)
                        data = unpack_file(data)
                        transformed += 1
                    require(len(data) == row['size'] and hashlib.sha256(data).hexdigest() == row['sha256'],
                            'Reconstructed file bytes differ: ' + name)
                    path.write_bytes(data)
                require(path.stat().st_size == row['size'] and sha(path) == row['sha256'],
                        'Written file bytes differ: ' + name)
                os.chmod(path, row['mode'])
                os.utime(path, (row['mtime'], row['mtime']))
                total_bytes += row['size']
                restored.add(name)
                if progress and len(restored) % 2000 == 0:
                    print(json.dumps({'restored_files': len(restored), 'total_files': len(files),
                                      'verified_bytes': total_bytes}), flush=True)
        require(restored == files.keys(), 'Payload is missing original files')
        original_manifest = parse_manifest((stage / 'FILES.sha256').read_bytes())
        expected_manifest = {name: row['sha256'] for name, row in files.items() if name != 'FILES.sha256'}
        require(original_manifest == expected_manifest, 'Original manifest and restored inventory differ')
        actual = {p.relative_to(stage).as_posix() for p in stage.rglob('*') if p.is_file()}
        require(actual == restored, 'Restored tree has unexpected or missing files')
        require(total_bytes == transfer['original']['uncompressed_bytes'], 'Total restored byte count differs')
        # Refuse an output created by another process while we were restoring.
        require(not output.exists(), 'Output appeared during restoration')
        stage.rename(output)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    return {
        'passed': True,
        'method': 'Fresh stdlib restoration; every original path, byte length and SHA256 checked, then the unchanged original FILES.sha256 checked.',
        'output': str(output),
        'transfer_sha256': sha(transfer_path),
        'payload_sha256': transfer['payload']['sha256'],
        'original_archive_sha256': transfer['original']['archive_sha256'],
        'files_restored': len(restored),
        'bytes_restored': total_bytes,
        'duplicate_files_restored_as_independent_files': copies,
        'exact_deflate_files_rebuilt': transformed,
        'original_manifest_sha256': files['FILES.sha256']['sha256'],
        'missing_or_changed_files': 0,
        'elapsed_seconds': round(time.monotonic() - started, 3),
        'does_not_rerun_original_instruction_suites': True,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundle', type=Path, default=Path(__file__).resolve().parent,
                        help='Directory containing transfer.json and payload.tar.xz')
    parser.add_argument('--output', type=Path, help='New project directory; it must not exist')
    parser.add_argument('--receipt', type=Path, help='Write the restore receipt outside the restored project')
    args = parser.parse_args()
    output = (args.output or args.bundle / 'powergoal-pilot').absolute()
    if args.receipt:
        require(not args.receipt.absolute().is_relative_to(output), 'Receipt must be outside the original project')
    try:
        report = restore(args.bundle, output)
    except Exception as error:
        report = {'passed': False, 'error': str(error), 'output': str(output)}
    if args.receipt:
        args.receipt.parent.mkdir(parents=True, exist_ok=True)
        args.receipt.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2, ensure_ascii=False))
    raise SystemExit(0 if report['passed'] else 1)


if __name__ == '__main__':
    main()
