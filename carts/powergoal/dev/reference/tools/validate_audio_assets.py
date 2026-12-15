#!/usr/bin/env python3
"""Independently compare delivered WAV payloads with original ROM sample words."""
import argparse
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import struct
import wave


def validate(region_path: Path, output: Path) -> dict:
    region = region_path.read_bytes()
    assets = json.loads((output / 'audio-assets.json').read_text())
    assert hashlib.sha256(region).hexdigest() == assets['region_sha256']
    verified = []
    for record in assets['waveforms']:
        path = output / record['pcm']
        assert hashlib.sha256(path.read_bytes()).hexdigest() == record['pcm_sha256']
        count = record['sample_count']
        words = struct.unpack_from('>' + str(count) + 'h', region, record['region_byte_offset'])
        expected = struct.pack('<' + str(count) + 'h', *words)
        with wave.open(str(path), 'rb') as stream:
            assert (stream.getnchannels(), stream.getsampwidth(), stream.getnframes()) == (1, 2, count)
            exact = record['wav_exact_observed_rate']
            assert stream.getframerate() == max(1, round(Fraction(exact['numerator'], exact['denominator'])))
            actual = stream.readframes(count)
        assert actual == expected, record['id']
        assert hashlib.sha256(actual).hexdigest() == record['source_pcm_sha256']
        preview = output / record['preview']
        assert hashlib.sha256(preview.read_bytes()).hexdigest() == record['preview_sha256']
        with wave.open(str(preview), 'rb') as stream:
            assert (stream.getnchannels(), stream.getsampwidth()) == (1, 2)
            assert stream.getframerate() == record['preview_native_rate']
            assert 0 < stream.getnframes() <= 2 * stream.getframerate()
        verified.append({'id': record['id'], 'source_words_equal': count,
                         'peak_absolute_pcm': max(abs(value) for value in words)})
    starts = json.loads((output / 'voice-starts.json').read_text())
    scans = json.loads((output / 'direct-note-scans.json').read_text())
    checks = []
    for scan in scans:
        experiments = scan['experiments']
        isolated = all(e['native_command_channel_isolated'] for e in experiments)
        if not isolated:
            continue
        ids = sorted(e['sound_id'] for e in experiments)
        assert ids == list(range(1, 176))
        by_event = {s['event']: s for s in starts if s['capture'] == scan['capture']}
        counts = []
        for experiment in experiments:
            events = experiment['observed_start_events']
            assert events
            counts.append(len(events))
            for event in events:
                voice = by_event[event]
                assert voice['classification'] == 'programmed_voice_start'
                assert experiment['frame'] <= voice['frame'] <= experiment['frame'] + 4
                assert voice['injected_sound_id_in_response_window'] == experiment['sound_id']
        first_frame = min(e['frame'] for e in experiments)
        allowed = {event for e in experiments for event in e['observed_start_events']}
        late = [s['event'] for s in by_event.values() if s['frame'] >= first_frame
                and s['classification'] == 'programmed_voice_start' and s['event'] not in allowed]
        assert not late, late
        checks.append({'capture': scan['capture'], 'ids_injected': len(ids),
                       'ids_with_response': len(counts), 'response_voices': sum(counts),
                       'one_voice_ids': counts.count(1), 'two_voice_ids': counts.count(2),
                       'starts_outside_response_windows': late})
    return {'passed': True, 'pcm_waveforms_verified': len(verified),
            'sample_words_compared': sum(x['source_words_equal'] for x in verified),
            'all_pcm_payloads_exactly_equal_original_rom_words': True,
            'previews_checked_for_structure_and_hash_only': True,
            'previews_bit_matched_to_mixed_mame_audio': False,
            'isolated_command_scans': checks, 'waveforms': verified}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--region', type=Path, required=True)
    parser.add_argument('--assets', type=Path, required=True)
    args = parser.parse_args()
    report = validate(args.region, args.assets)
    destination = args.assets / 'validation.json'
    destination.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: value for key, value in report.items() if key != 'waveforms'}, indent=2))


if __name__ == '__main__':
    main()
