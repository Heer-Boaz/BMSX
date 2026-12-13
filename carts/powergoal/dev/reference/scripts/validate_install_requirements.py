#!/usr/bin/env python3
"""Validate a completed real tool installation and its offline repeatability.

Run install_requirements.py once into a new external prefix, then pass its
receipt here. This performs actual offline installation/smoke again and checks
specific archive/cache boundaries. It does not replace original game proofs.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

import install_requirements as installer

ROOT = Path(__file__).resolve().parents[1]


def check_sources(mapping):
    for name, expected in mapping.items():
        installer.require(installer.sha(ROOT / name) == expected, 'Source/input changed: ' + name)


def rejected(action):
    try:
        action()
    except RuntimeError:
        return True
    raise RuntimeError('Expected rejection did not occur')


def archive_boundaries():
    with tempfile.TemporaryDirectory(prefix='powergoal-installer-boundaries-') as temporary:
        temporary = Path(temporary)
        outcomes = []
        for label, name, link in [('path_traversal', '../outside', None),
                                  ('absolute_path', '/tmp/invalid-powergoal-target', None),
                                  ('escaping_symlink', 'root/link', '../../outside')]:
            archive = temporary / (label + '.tar.gz')
            with tarfile.open(archive, 'w:gz') as out:
                item = tarfile.TarInfo(name)
                if link:
                    item.type = tarfile.SYMTYPE; item.linkname = link
                    out.addfile(item)
                else:
                    item.size = 1; out.addfile(item, io.BytesIO(b'x'))
            destination = temporary / label; destination.mkdir()
            rejected(lambda: installer.unpack_tar(archive, destination))
            installer.require(not (temporary / 'outside').exists(), 'Traversal wrote outside extraction root')
            outcomes.append({'name': label, 'passed': True})
        archive = temporary / 'valid-links.tar.gz'
        with tarfile.open(archive, 'w:gz') as out:
            item = tarfile.TarInfo('root/lib/program'); item.size = 4; item.mode = 0o755
            out.addfile(item, io.BytesIO(b'data'))
            item = tarfile.TarInfo('root/bin/program'); item.type = tarfile.SYMTYPE; item.linkname = '../lib/program'
            out.addfile(item)
        destination = temporary / 'valid'; destination.mkdir()
        installer.unpack_tar(archive, destination)
        installer.require((destination / 'root/bin/program').read_bytes() == b'data', 'Contained symlink was not retained')
        outcomes.append({'name': 'contained_relative_tool_symlink', 'passed': True})
        cache = temporary / 'cache'; cache.mkdir()
        (cache / 'bad.bin').write_bytes(b'wrong')
        row = {'id': 'test', 'filename': 'bad.bin', 'url': 'https://invalid.example/test',
               'size_bytes': 5, 'sha256': hashlib.sha256(b'right').hexdigest()}
        rejected(lambda: installer.download(row, cache, offline=True))
        outcomes.append({'name': 'wrong_cached_SHA256_rejected_without_network', 'passed': True})
        return outcomes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--first-receipt', type=Path, required=True)
    parser.add_argument('--out', type=Path, default=ROOT / 'build/installation-validation.json')
    args = parser.parse_args()
    first = json.loads(args.first_receipt.read_text())
    validation_source = installer.sha(Path(__file__))
    installer.require(first['passed'] and not first['check_only'], 'A successful actual installation receipt is required')
    installer.require(first['profile'] == 'full', 'Full environment validation requires a full first installation')
    check_sources(first['source_sha256']); check_sources(first['smoke_input_sha256'])
    prefix = installer.external_path(first['prefix'], 'Prefix')
    cache = installer.external_path(first['cache'], 'Cache')
    before = {path.relative_to(cache).as_posix(): (path.stat().st_size, installer.sha(path))
              for path in cache.iterdir() if path.is_file()}
    with tempfile.TemporaryDirectory(prefix='powergoal-installer-repeat-') as temporary:
        receipt = Path(temporary) / 'offline.json'
        p = subprocess.run([sys.executable, str(ROOT / 'scripts/install_requirements.py'),
                            '--prefix', str(prefix), '--cache', str(cache), '--offline', '--no-system-packages',
                            '--receipt', str(receipt)], text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        installer.require(p.returncode == 0, 'Actual offline installation/smoke failed:\n' + p.stdout[-12000:])
        repeated_bytes = receipt.read_bytes()
        repeated = json.loads(repeated_bytes)
    installer.require(repeated['passed'], 'Offline repeat failed')
    installer.require(all(item['source'] == 'verified_cache' for item in repeated['downloads']), 'Offline repeat downloaded content')
    installer.require(all(item['action'] == 'retained_existing_installation' for item in repeated['installations']), 'Offline repeat replaced tool directories')
    installer.require(not repeated['system_prerequisites']['installed_by_this_run'], 'Offline repeat changed system packages')
    after = {path.relative_to(cache).as_posix(): (path.stat().st_size, installer.sha(path))
             for path in cache.iterdir() if path.is_file()}
    installer.require(before == after, 'Offline repeat changed the pinned cache')
    check_sources(repeated['source_sha256']); check_sources(repeated['smoke_input_sha256'])
    boundaries = archive_boundaries()
    receipt_directory = args.out.parent / 'installation'
    receipt_directory.mkdir(parents=True, exist_ok=True)
    (receipt_directory / 'first-installation.json').write_bytes(args.first_receipt.read_bytes())
    (receipt_directory / 'offline-repeat.json').write_bytes(repeated_bytes)
    report = {'passed': True,
              'method': 'Actual full isolated tool installation, actual offline rerun with real tool/native smoke, source/input hashes, and focused archive/cache boundary checks.',
              'first_installation': first,
              'offline_repeat': repeated,
              'boundary_checks': boundaries,
              'source_sha256': {**first['source_sha256'], 'scripts/validate_install_requirements.py': validation_source},
              'smoke_input_sha256': first['smoke_input_sha256'],
              'raw_receipts': {'first': str(receipt_directory / 'first-installation.json'),
                               'offline_repeat': str(receipt_directory / 'offline-repeat.json')},
              'network_archives_downloaded_by_first_installation': sum(x['source'] == 'https_download' for x in first['downloads']),
              'verified_cached_archives_used_by_first_installation': sum(x['source'] == 'verified_cache' for x in first['downloads']),
              'all_downloaded_and_cached_archives_match_pins': True,
              'offline_cache_unchanged': True,
              'original_game_suites_rerun': False,
              'limitations': ['This checks the documented Debian13x86_64 environment, not Windows-native/macOS/other distributions.',
                              'The first real run may reuse explicitly recorded large verified cache archives; it is not described as an all-network download when that happened.',
                              'The base OS libraries and compiler remain system-managed; tool archives and Python/npm components are exact hash-pinned.',
                              'The 40 native updates and one MC68020 instruction are environment smoke, not added original game equivalence cases.']}
    installer.require(installer.sha(Path(__file__)) == validation_source, 'Validation source changed during run')
    installer.write_json(args.out, report)
    print(json.dumps({'passed': True, 'report': str(args.out),
                      'fresh_network_downloads': report['network_archives_downloaded_by_first_installation'],
                      'verified_cache_archives': report['verified_cached_archives_used_by_first_installation'],
                      'offline_repeat_passed': repeated['passed'], 'boundary_checks': len(boundaries)}, indent=2))


if __name__ == '__main__':
    main()
