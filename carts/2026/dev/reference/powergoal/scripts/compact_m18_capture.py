#!/usr/bin/env python3
"""Preserve a complete M18 original capture as small, lossless evidence.

This never re-labels an incomplete capture as complete and never overwrites
its raw report. The gzip payload is byte-for-byte the original run.json.
"""
from __future__ import annotations

import argparse
import collections
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]


def digest(value):
    return hashlib.sha256(value).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    capture, out = args.capture.resolve(), args.out.resolve()
    assert capture != out
    assert not out.exists() or not any(out.iterdir()), 'Use a new evidence directory'
    raw = (capture / 'run.json').read_bytes()
    run = json.loads(raw)
    assert run['complete'] and run['requested_entry'] == 0xfe08
    assert not run.get('interrupted_resume') and not run.get('error')
    assert run['entry_registers']['PC'] == 0xfe08 and run['finish_registers']['PC'] == 0xf5f0
    sizes = {item['name']: item['bytes'] for item in run['regions']}
    decoded, samples = {}, []
    for sample in run['samples']:
        assert set(sample['regions']) == set(sizes)
        state = {}
        for name, encoded in sample['regions'].items():
            if 'hex' in encoded:
                assert name not in decoded
                data = bytearray.fromhex(encoded['hex'])
            else:
                data = bytearray(decoded[name])
                end = 0
                for offset, patch in encoded['patches']:
                    patch = bytes.fromhex(patch)
                    assert offset >= end and offset + len(patch) <= len(data)
                    data[offset:offset + len(patch)] = patch
                    end = offset + len(patch)
            assert len(data) == sizes[name] and digest(data) == encoded['sha256']
            decoded[name] = bytes(data)
            state[name] = bytes(data)
        samples.append((sample, state))
    assert len(samples) == run['recorded_intervals'] * 2
    assert samples[-1][0]['registers'] == run['finish_registers']
    assert samples[0][0]['label'] == 'BEFORE0000'
    for number, (sample, _) in enumerate(samples):
        expected = f'{"BEFORE" if not number % 2 else "AFTER"}{number // 2:04d}'
        assert sample['label'] == expected
    # Entry state is separately bound to full RAM; interval regions remain scoped.
    entry_ram = (capture / 'action_entry-workram.bin').read_bytes()
    entry_shared = (capture / 'action_entry-shared.bin').read_bytes()
    actor = run['entry_registers']['A2']
    for region in run['regions']:
        address = actor if region['address'] == 'temp2' else int(region['address'], 16)
        expected = entry_shared if address == 0xc00000 else entry_ram[address - 0x400000:address - 0x400000 + region['bytes']]
        assert samples[0][1][region['name']] == expected
    final_ram = (capture / 'finished-workram.bin').read_bytes()
    final_shared = (capture / 'finished-shared.bin').read_bytes()
    for region in run['regions']:
        address = actor if region['address'] == 'temp2' else int(region['address'], 16)
        expected = final_shared if address == 0xc00000 else final_ram[address - 0x400000:address - 0x400000 + region['bytes']]
        assert samples[-1][1][region['name']] == expected
    assert all(sample['registers']['PC'] == 0x974 for sample, _ in samples[1:-1:2])
    events = [event for sample, _ in samples for event in sample['events']]
    draws = [event for event in events if event['kind'] == 'DRAW']
    initial = next(event for event in events if event['kind'] == 'PROGRAM' and event['pc'] == 0xfe5a)
    program = initial['d6'] - 2
    assert program in (0xfd80, 0xfd9c, 0xfdba, 0xfdd6)
    log = (capture / 'debug.log').read_text()
    def context(label):
        match = re.search(r'^' + label + r'_CONTEXT (.*)$', log, re.M)
        assert match
        return {key.lower(): int(value, 16) for key, value in re.findall(r'([A-Z][A-Z0-9_]*)=([0-9A-F]+)', match.group(1))}
    entry_context, final_context = context('ACTION_ENTRY'), context('FINISHED')
    out.mkdir(parents=True, exist_ok=True)
    keep = ['action_entry-workram.bin', 'action_entry-shared.bin', 'finished-workram.bin',
            'finished-shared.bin', 'inputs.csv', 'input-source.lua']
    for name in keep:
        source = capture / name
        assert digest(source.read_bytes()) == run['retained_files_sha256'][name]
        shutil.copyfile(source, out / name)
    assert len((out / 'finished-workram.bin').read_bytes()) == 131072
    source = ROOT / 'scripts/capture_m18_scorer.py'
    assert digest(source.read_bytes()) == run['capture_source_sha256'], 'Recorder changed: preserve the matching capture source first'
    shutil.copyfile(source, out / 'recorder-source.py')
    compressed = gzip.compress(raw, compresslevel=9, mtime=0)
    assert gzip.decompress(compressed) == raw
    (out / 'trace.json.gz').write_bytes(compressed)
    report = {
        'schema': 'powergoal.compact-natural-capture-package.v1', 'complete': True,
        'capture_schema': run['schema'], 'capture_report_sha256': digest(raw),
        'capture_report_bytes': len(raw), 'trace_gzip_bytes': len(compressed),
        'captured_entry': 0xfe08, 'captured_endpoint': 0xf5f0, 'actor': actor,
        'selected_program': program, 'entry_context': entry_context, 'finish_context': final_context,
        'recorded_intervals': run['recorded_intervals'], 'yield_intervals': run['recorded_intervals'] - 1, 'finish_intervals': 1, 'chronological_samples': len(samples),
        'verified_region_samples': len(samples) * len(sizes),
        'body_draws': {f'0x{pc:x}': sum(e['pc'] == pc for e in draws) for pc in (0xfe6a, 0xfce4)},
        'callback_counts': {f'0x{pc:x}': count for pc, count in collections.Counter(e['pc'] for e in events if e['kind'] == 'TABLE_CALLBACK').items()},
        'sound_counts': {f'0x{sound:x}': count for sound, count in collections.Counter(e['id'] for e in events if e['kind'] == 'SOUND').items()},
        'limits': run['limits'], 'ordinary_input_offset_frames': run['ordinary_input_offset_frames'],
        'capture_source_sha256': run['capture_source_sha256'], 'packing_source_sha256': digest(Path(__file__).read_bytes()),
        'files': {path.name: {'bytes': path.stat().st_size, 'sha256': digest(path.read_bytes())} for path in sorted(out.iterdir()) if path.is_file()},
        'omitted_original_files': {name: {'sha256': sha, 'bytes': (capture / name).stat().st_size} for name, sha in run['retained_files_sha256'].items() if name not in keep},
        'trace_contract': 'trace.json.gz decompresses byte-for-byte to the original run.json. Samples are chronological BEFORE/AFTER. First region sample has hex; later patches apply to the immediately preceding sample of that region and carry exact reconstructed SHA256. The last AFTER is at F5F0 and matches FINISHED, while all earlier AFTER snapshots are at974. MAME completes the queued snapshot commands after the quit request.',
        'scheduler_scope': 'AFTER(n) to BEFORE(n+1) includes real external scheduler changes only for the six recorded regions. No full work-RAM interval claim. BEFORE0 matches the full entry RAM; the full endpoint RAM is retained independently.',
        'provenance': run['mutations'],
        'execution_scope': 'One unforced complete natural FE08 action; selected original program only. This packing/checksum check adds no CPU equivalence cases.',
    }
    (out / 'provenance.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: report[key] for key in ('complete', 'selected_program', 'recorded_intervals', 'verified_region_samples', 'trace_gzip_bytes', 'body_draws', 'sound_counts')}, indent=2))


if __name__ == '__main__':
    main()
