#!/usr/bin/env python3
"""Preserve a small delivered source/evidence snapshot without duplicating assets.

Reads only the named small ZIP (never the working tree for snapshot contents).
Unchanged sources may refer to a verified older immutable source inventory.
The returned paths are ordinary project-relative files, not symlinks.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import zipfile

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ('index.json', 'summary.json', 'inputs.json', 'contexts.json', 'functions.json')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--zip', type=Path, required=True)
    ap.add_argument('--sha256', required=True)
    ap.add_argument('--milestone', required=True)
    ap.add_argument('--out', type=Path, required=True)
    ap.add_argument('--deduplicate-inventory', type=Path)
    args = ap.parse_args()
    archive = args.zip.resolve()
    # Hard read budget: this tool must never open the old multi-GB archives.
    if archive.stat().st_size > 15_000_000:
        raise ValueError('Only a small source ZIP, at most 15 MB, is accepted')
    archive_bytes = archive.read_bytes()
    if sha(archive_bytes) != args.sha256:
        raise ValueError('Source ZIP identity differs from the requested milestone')
    out = args.out.resolve()
    out.relative_to(ROOT / 'reference')
    if out.exists() and any(out.iterdir()):
        raise ValueError('Use a new empty immutable snapshot directory')
    prior = {}
    if args.deduplicate_inventory:
        old = json.loads(args.deduplicate_inventory.read_text())
        for item in old['sources']:
            path = ROOT / item['archived_path']
            data = path.read_bytes()
            if len(data) != item['bytes'] or sha(data) != item['sha256']:
                raise ValueError(f'Older archived source changed: {path}')
            prior[item['sha256']] = item['archived_path']
    with zipfile.ZipFile(archive) as z:
        names = set(z.namelist())
        prefix = 'powergoal-pilot/'
        def read(path):
            if PurePosixPath(path).is_absolute() or '..' in PurePosixPath(path).parts:
                raise ValueError(f'Unsafe archive member: {path}')
            return z.read(prefix + path)
        index = json.loads(read('evidence/index.json'))
        contexts = json.loads(read('evidence/contexts.json'))
        inputs = json.loads(read('evidence/inputs.json'))
        source_paths = set(contexts['source_sha256'])
        for report in index['reports']:
            source_paths.update(report.get('source_sha256', {}))
        # Include the producer/exporter as well as each source-bound program.
        source_paths.update(('tools/assembly_annotations.py', 'tools/assembly_catalog.py',
            'tools/assembly_viewer.html', 'tools/build_resume_evidence.py',
            'tools/export_assembly.py', 'scripts/rebuild_from_rom.py'))
        source_paths = sorted(p for p in source_paths if prefix + p in names and
            (p == 'Makefile' or p.split('/')[0] in ('logic', 'preview', 'scripts', 'tools', 'powergoal')))
        if sum(z.getinfo(prefix + p).file_size for p in source_paths) > 8_000_000:
            raise ValueError('Unexpected source selection size')
        out.mkdir(parents=True, exist_ok=True)
        def preserve(path, destination, allow_existing):
            data = read(path)
            digest = sha(data)
            existing = prior.get(digest) if allow_existing else None
            if existing:
                target = ROOT / existing
            else:
                target = out / destination
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
            return {'source': path, 'archived_path': target.relative_to(ROOT).as_posix(),
                'bytes': len(data), 'sha256': digest,
                'storage': 'verified_earlier_immutable_source' if existing else 'copied_exact_ZIP_member'}
        sources = [preserve(p, 'original-source/' + p, True) for p in source_paths]
        evidence = [preserve('evidence/' + p, 'evidence/' + p, False) for p in EVIDENCE]
        checkpoint_prefix = f'captures/native-{args.milestone.lower()}-boundaries/'
        checkpoints = [item for item in inputs['inputs'] if item['path'].startswith(checkpoint_prefix)]
        for item in checkpoints:
            data = read(item['path'])
            if len(data) != item['bytes'] or sha(data) != item['sha256']:
                raise ValueError('Checkpoint differs from the delivered input selection')
        result = {'kind': f'exact_{args.milestone}_source_and_compact_evidence_snapshot',
            'source_archive': {'name': archive.name, 'sha256': sha(archive_bytes), 'bytes': len(archive_bytes)},
            'sources': sources, 'evidence': evidence, 'existing_checkpoint_inputs': checkpoints,
            'scope': 'Exact selected bytes from the delivered small source ZIP. Identical older immutable '
                'sources are referenced by verified project-relative path; only changed/new source bytes '
                'are copied. Existing checkpoint inputs are identified, not duplicated. No ROM, decoded '
                'assets, historical frame series or large outer archive is included.',
            'original_execution_suites_rerun': False}
        (out / 'source-inventory.json').write_text(json.dumps(result, indent=2) + '\n')
        (out / 'README.md').write_text(f'# Exact {args.milestone} source and evidence snapshot\n\n'
            'The inventory identifies the exact previously delivered source ZIP and every preserved file.\n'
            'Files copied into `original-source/` came from that ZIP, never from a concurrently edited tree.\n'
            'Unchanged source entries point to hash-verified files in an older immutable snapshot; use\n'
            '`archived_path` for every inventory entry. The five compact evidence files are preserved whole.\n'
            'The selected boundary checkpoint pairs remain at their original paths and are not duplicated.\n\n'
            'This is historical evidence. It does not claim that earlier execution tests pass with changed code.\n')
        print(json.dumps({'sources': len(sources), 'reused_sources': sum(x['storage'].startswith('verified') for x in sources),
            'new_source_bytes': sum(x['bytes'] for x in sources if x['storage'].startswith('copied')),
            'evidence_bytes': sum(x['bytes'] for x in evidence), 'checkpoint_files_identified': len(checkpoints),
            'out': out.relative_to(ROOT).as_posix()}, indent=2))


if __name__ == '__main__':
    main()
