#!/usr/bin/env python3
"""Losslessly retain a complete corrected M19 natural CDF0 recording.

No original report is rewritten. Full RAM is kept only at entry and finish;
the gzip is exactly the original run.json, including every hashed region delta.
"""
from __future__ import annotations

import argparse
import collections
import gzip
import hashlib
import json
from pathlib import Path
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
    assert capture != out and (not out.exists() or not any(out.iterdir()))
    raw = (capture / 'run.json').read_bytes()
    run = json.loads(raw)
    assert run['schema'] == 'powergoal.compact-natural-foul.v2'
    assert run['complete'] and not run.get('error') and not run.get('interrupted_resume')
    assert run['requested_entry'] == 0xcdf0 and run['endpoint'] == 0xb18
    assert run['entry_registers']['PC'] == 0xcdf0 and run['finish_registers']['PC'] == 0xb18
    decoded, first, final = {}, {}, {}
    sizes = {region['name']: region['bytes'] for region in run['regions']}
    assert len(run['samples']) == run['recorded_intervals'] * 2
    for number, sample in enumerate(run['samples']):
        assert sample['label'] == f'{"BEFORE" if not number % 2 else "AFTER"}{number // 2:04d}'
        assert set(sample['regions']) == set(sizes)
        assert sample['context']['slot'] == run['entry_context']['slot']
        for name, encoded in sample['regions'].items():
            if 'hex' in encoded:
                assert name not in decoded
                data = bytearray.fromhex(encoded['hex'])
            else:
                data, end = bytearray(decoded[name]), 0
                for offset, patch in encoded['patches']:
                    patch = bytes.fromhex(patch)
                    assert offset >= end and offset + len(patch) <= len(data)
                    data[offset:offset + len(patch)] = patch
                    end = offset + len(patch)
            assert len(data) == sizes[name] and digest(data) == encoded['sha256']
            decoded[name] = bytes(data)
        if number == 0:
            first = decoded.copy()
        final = decoded.copy()
    assert run['samples'][0]['registers'] == run['entry_registers']
    assert run['samples'][-1]['registers'] == run['finish_registers']
    assert all(sample['registers']['PC'] == 0x974 for sample in run['samples'][1:-1:2])
    for label, region_state in (('action_entry', first), ('finished', final)):
        ram = (capture / f'{label}-workram.bin').read_bytes()
        shared = (capture / f'{label}-shared.bin').read_bytes()
        assert len(ram) == 131072 and len(shared) == 2048
        for region in run['regions']:
            address = run['resolved_region_addresses'][region['name']]
            expected = shared if address == 0xc00000 else ram[address - 0x400000:address - 0x400000 + region['bytes']]
            assert expected == region_state[region['name']]
    events = [event for sample in run['samples'] for event in sample['events']]
    for event in events:
        stack = b''.join(event[f'stack{offset:02x}'].to_bytes(4, 'big') for offset in range(0, 16, 4))
        if event['kind'] in ('SOUND', 'STOP_SOUND', 'CALLBACK'):
            assert event['id'] == int.from_bytes(stack[4:6], 'big')
        if event['kind'] == 'ALLOCATE' and event['pc'] in (0xa80, 0xaee):
            assert event['task_id'] == int.from_bytes(stack[4:6], 'big')
            if event['pc'] == 0xaee:
                assert event['extra_actor'] == int.from_bytes(stack[6:10], 'big')
    out.mkdir(parents=True, exist_ok=True)
    keep = ['action_entry-workram.bin', 'action_entry-shared.bin', 'finished-workram.bin',
            'finished-shared.bin', 'inputs.csv', 'input-source.lua', 'recorder-source.py']
    for name in keep:
        source = capture / name
        assert digest(source.read_bytes()) == run['retained_files_sha256'][name]
        shutil.copyfile(source, out / name)
    assert digest((out / 'recorder-source.py').read_bytes()) == run['capture_source_sha256']
    compressed = gzip.compress(raw, compresslevel=9, mtime=0)
    assert gzip.decompress(compressed) == raw
    (out / 'trace.json.gz').write_bytes(compressed)
    report = {'schema': 'powergoal.compact-natural-cdf0-package.v1', 'complete': True,
              'capture_schema': run['schema'], 'capture_report_sha256': digest(raw),
              'capture_report_bytes': len(raw), 'trace_gzip_bytes': len(compressed),
              'captured_entry': 0xcdf0, 'captured_endpoint': 0xb18,
              'entry_context': run['entry_context'], 'finish_context': run['finish_context'],
              'entry_registers': run['entry_registers'], 'finish_registers': run['finish_registers'],
              'recorded_intervals': run['recorded_intervals'], 'yield_intervals': run['recorded_intervals'] - 1,
              'finish_intervals': 1, 'chronological_samples': len(run['samples']),
              'verified_region_samples': len(run['samples']) * len(sizes),
              'verified_event_stack_snapshots': len(events), 'regions': run['regions'],
              'resolved_region_addresses': run['resolved_region_addresses'], 'event_counts': run['event_counts'],
              'sound_counts': dict(collections.Counter(f"0x{event['id']:x}" for event in events if event['kind'] == 'SOUND')),
              'announcement_ids': [event['id'] for event in events if event['kind'] == 'ANNOUNCEMENT'],
              'limits': run['limits'], 'ordinary_input_offset_frames': run['ordinary_input_offset_frames'],
              'capture_source_sha256': run['capture_source_sha256'], 'packing_source_sha256': digest(Path(__file__).read_bytes()),
              'files': {path.name: {'bytes': path.stat().st_size, 'sha256': digest(path.read_bytes())}
                        for path in sorted(out.iterdir()) if path.is_file()},
              'trace_contract': 'trace.json.gz decompresses byte-for-byte to original run.json. Samples are chronological BEFORE/AFTER. First named-region sample has hex; subsequent offset/hex patches apply to the immediately preceding sample of that region and carry exact reconstructed SHA256. The last AFTER is atB18 and matches FINISHED, while all earlier AFTER snapshots are at974. MAME completes queued sample commands after the quit request.',
              'event_contract': run['event_contract'],
              'scheduler_scope': 'AFTER(n) to BEFORE(n+1) contains real scheduler/actor/announcement changes only for the ten explicit regions. No full work-RAM interval claim. BEFORE0 matches entry full RAM; final AFTER matches endpoint full RAM. Callback registration acceptance remains a separate host input unless independently measured.',
              'provenance': run['mutations'],
              'execution_scope': 'One unforced complete natural CDF0 action using an instrument-corrected replay of the same input. This packing/checksum check adds no CPU equivalence cases; a separate original-versus-C comparator must pass before any measured intervals are added to its total.'}
    (out / 'provenance.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: report[key] for key in ('complete', 'recorded_intervals', 'verified_region_samples', 'trace_gzip_bytes', 'sound_counts', 'announcement_ids')}, indent=2))


if __name__ == '__main__':
    main()
