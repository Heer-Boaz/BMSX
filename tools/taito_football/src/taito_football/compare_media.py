"""Audit both private ROMs. Compare physical chips, complete tiles and entire ES5505 waveforms.

The output is measurements, never a game resource. No preview atlas or screenshot participates.
"""

import argparse
import csv
import hashlib
import json
from pathlib import Path

from arcade_hw.es5505 import BANK_WORDS, source_pcm, source_window
from arcade_hw.mame import parse_driver
from arcade_hw.roms import audit_roms, reconstruct
from arcade_hw.taito_f3 import HIGH_BYTES_PER_TILE, LOW_BYTES_PER_TILE


def chip_sets(spec):
    return {r['name']: {item['sha1'] for item in r['loads']} for r in spec['regions']}


def tile_keys(regions, kind):
    lo, hi = regions[kind], regions[kind + '_hi']
    # The 4+2 bit layouts in arcade_hw.taito_f3 are permutations of all six
    # bits. Equality of both physical planes means equal 16x16 pen images.
    low, high = LOW_BYTES_PER_TILE, HIGH_BYTES_PER_TILE
    tiles = {
        lo[n * low : (n + 1) * low] + hi[n * high : (n + 1) * high]
        for n in range(len(hi) // high)
    }
    tiles.discard(bytes(low + high))
    return tiles


def live_audio(capture, region, first_frame):
    starts = []
    rejected = 0
    cached = {}
    with (capture / 'voices.csv').open(newline='') as stream:
        for v in csv.DictReader(stream):
            v = {k: int(x) for k, x in v.items()}
            if v['frame'] < first_frame:
                continue
            try:
                lo, hi = source_window(v['control'], v['acc_raw9'], v['start_raw9'], v['end_raw9'])
            except ValueError:
                rejected += 1
                continue  # explicitly counted; never a match
            key = (v['bank'] & 3, lo, hi)
            if key not in cached:
                cached[key] = hashlib.sha256(source_pcm(region, *key)).hexdigest()
            starts.append((cached[key], v, key))
    return starts, rejected


def compare_sets(opt, specs):
    graphics = {}
    samples = {}
    layouts = {}
    if opt.program_dir:
        opt.program_dir.mkdir(parents=True, exist_ok=True)
    for name in ('intcup94', 'pwrgoal'):
        path = getattr(opt, name)
        chips, audit = audit_roms([path], specs[name])
        assert audit['valid'], audit
        regions, extents = reconstruct(chips, specs[name])
        del chips
        samples[name] = regions['taito_en:ensoniq']
        program = regions['maincpu'][: extents['maincpu']]
        if opt.program_dir:
            (opt.program_dir / (name + '.bin')).write_bytes(program)
        graphics[name] = {
            key: regions[key] for key in ('sprites', 'sprites_hi', 'tilemap', 'tilemap_hi')
        }
        del regions
        with path.open('rb') as archive:
            archive_sha256 = hashlib.file_digest(archive, 'sha256').hexdigest()
        layouts[name] = {
            'title': specs[name]['title'],
            'chips_verified': audit['verified'],
            'archive_sha256': archive_sha256,
            'program_bytes': len(program),
            'program_sha256': hashlib.sha256(program).hexdigest(),
        }

    tiles = {}
    for kind in ('sprites', 'tilemap'):
        a = tile_keys(graphics['intcup94'], kind)
        b = tile_keys(graphics['pwrgoal'], kind)
        tiles[kind] = {
            'intcup94_distinct_nonzero': len(a),
            'pwrgoal_distinct_nonzero': len(b),
            'identical': len(a & b),
        }
        del a, b
    return layouts, tiles, samples


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('driver', 'audio-catalog', 'intcup94', 'pwrgoal', 'capture', 'pg-capture', 'out'):
        parser.add_argument('--' + name, required=True, type=Path)
    parser.add_argument('--program-dir', type=Path, help='Private output for the original CPU comparisons')
    opt = parser.parse_args()
    driver = opt.driver.read_bytes()
    specs = parse_driver(driver.decode('utf-8'), ('intcup94', 'pwrgoal', 'scfinals'))
    rows = {}
    identities = chip_sets(specs['intcup94'])
    for name in ('pwrgoal', 'scfinals'):
        other = chip_sets(specs[name])
        rows[name] = {k: len(v & other[k]) for k, v in identities.items()}
    layouts, tiles, samples = compare_sets(opt, specs)
    ic, pg = samples['intcup94'], samples['pwrgoal']
    # Verify the unwired byte once, then search contiguous source words
    # *within* an ES bank. Recheck every match at full signed-16 precision.
    assert not any(memoryview(ic)[1::2])
    catalog = json.loads(opt.audio_catalog.read_text())
    assert hashlib.sha256(pg).hexdigest() == catalog['region_sha256']
    bank_bytes = 2 * BANK_WORDS
    banks = [ic[i : i + bank_bytes : 2] for i in range(0, len(ic), bank_bytes)]
    catalog_by_hash = {}
    for w in catalog['waveforms']:
        pcm = source_pcm(pg, w['bank'], w['first_word'], w['last_word_inclusive'])
        digest = hashlib.sha256(pcm).hexdigest()
        assert digest == w['source_pcm_sha256']
        catalog_by_hash[digest] = w
    matches = []
    for digest, w in catalog_by_hash.items():
        first = w['region_byte_offset']
        n = w['sample_count']
        significant = pg[first : first + 2 * n : 2]
        for bank, pens in enumerate(banks):
            pos = pens.find(significant)
            if pos < 0:
                continue
            assert hashlib.sha256(source_pcm(ic, bank, pos, pos + n - 1)).hexdigest() == digest
            matches.append(
                {
                    'pwrgoal': w['id'],
                    'intcup94_bank': bank,
                    'word': pos,
                    'length': n,
                    'sha256': digest,
                    'pwrgoal_command_ids': w.get('controlled_sound_ids', []),
                }
            )
            break
    ic_notes, invalid = live_audio(opt.capture, ic, 2600)
    pg_notes, pg_invalid = live_audio(opt.pg_capture, pg, 2300)
    onsets = {}
    matched = 0
    for digest, v, (bank, lo, hi) in ic_notes:
        ex = catalog_by_hash.get(digest)
        if not ex:
            continue
        matched += 1
        onsets.setdefault(
            digest,
            {
                'pwrgoal': ex['id'],
                'first_ic94_frame': v['frame'],
                'ic94_voice': v['voice'],
                'frequency_word': v['frequency'],
                'sample_count': hi - lo + 1,
                'ic94_source': [bank, lo, hi],
            },
        )
    shared_live = {a for a, _, _ in ic_notes} & {a for a, _, _ in pg_notes}

    def goal_window(capture, notes):
        with (capture / 'complete.csv').open() as f:
            goal = int(next(csv.DictReader(f))['first_goal_flag'])
        return {digest for digest, v, _ in notes if goal <= v['frame'] <= goal + 240}

    shared_goal = goal_window(opt.capture, ic_notes) & goal_window(opt.pg_capture, pg_notes)
    receipt = {
        'driver_sha256': hashlib.sha256(driver).hexdigest(),
        'sets': layouts,
        'matching_whole_chips_with_ic94': rows,
        'tiles': tiles,
        'audio': {
            'pwrgoal_catalog_ranges': len(catalog['waveforms']),
            'full_pcm_matches': len(matches),
            'matches': matches,
            'observed_ic94_valid_onsets_from_frame_2600': len(ic_notes),
            'invalid_source_windows': invalid,
            'onsets_matching_catalog': matched,
            'distinct_observed_matching_pcm': list(onsets.values()),
            'pg_live_valid_onsets_from_frame_2300': len(pg_notes),
            'pg_invalid_source_windows': pg_invalid,
            'identical_distinct_waveforms_started_in_both_runs': len(shared_live),
            'identical_distinct_waveforms_started_in_both_goal_windows_0_240': sorted(shared_goal),
        },
    }
    opt.out.write_text(json.dumps(receipt, indent=2) + '\n')
    print(layouts, rows, tiles)
    print(
        len(matches),
        'entire waveforms;',
        matched,
        'of',
        len(ic_notes),
        'live starts;',
        len(onsets),
        'distinct matched;',
        len(shared_live),
        'started in both runs;',
        len(shared_goal),
        'in both goal windows',
    )


if __name__ == '__main__':
    main()
