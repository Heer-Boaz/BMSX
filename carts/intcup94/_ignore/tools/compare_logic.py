"""Call both unchanged MC68020 programs. Compare effects, not address proximity.

Camera coefficients/scroll are deliberately matched controls except in the
default-view observation. Directed ball probes have the same starting state,
with independent per-title storage, not a future position read from a trace.
"""

import argparse
import hashlib
import itertools
import json
import re
import struct
from pathlib import Path
import sys

TOOLS = Path(__file__).resolve().parents[3] / 'powergoal/_ignore/tools'
sys.path.insert(0, str(TOOLS))
from reference_cpu import ActorMachine, RAM, SIZE, REF, digest

ACTOR = RAM + 0x8000
ORIGINAL = {
    'pwrgoal': '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d',
    'intcup94': '8402eccf75b7596be9e1e9bd267fb955db8bb5cac569a352b864ad8e9d7ea97f',
}
AXES = (0, 1, 16, 63, 64, 511, 512, 0x1C00, 0x7FFF, 0x8000, 0x8001, 0xFFFF)


def project(m, entry, x, y, z):
    m.call(entry, D2=x, D3=y, D4=z)
    return (m.reg('D0'), m.reg('D2') & 65535, m.reg('D3') & 65535)


def ball_paths(p, q):
    # Flight registers D2:D4 in '94 have a signed integer LOW word and
    # a fractional HIGH word; SWAP/ADD.L/SWAP preserves the fraction.
    paths = []
    for flags in (0, 0x2000):
        vel = 0x200000
        # Both games start at (0,3712,128), heading 0x11 and speed 0x20.
        pos = [0, 3712, 128]
        rr = tuple(pos)
        angle = 0x11
        speed = 32
        q.write_long(0x410B80, vel)
        q.write_word(0x410B68, flags)
        q.write_word(0x410B6C, speed)
        q.write_word(0x410B6E, angle)
        q.write_word(0x410B7C, 0xFFFF)
        q.write_word(0x410B7E, 0xFFFF)
        p.write_word(0x413B48, flags)
        samples = []
        for tick in range(1, 17):
            q.call(0x82B0, A2=0x410B68)
            q.call(0x82F0, A2=0x410B68, D2=rr[0], D3=rr[1], D4=rr[2])
            rr = tuple(q.reg('D' + str(i)) for i in (2, 3, 4))
            p.call(0x2AD4E, D2=vel, D3=pos[0], D4=pos[1], D5=pos[2], D6=angle, D7=speed, A0=tick, A1=0)
            pos = [p.reg('D' + str(i)) & 65535 for i in (3, 4, 5)]
            vel, angle, speed = p.reg('D2'), p.reg('D6') & 65535, p.reg('D7') & 65535
            if tick in (1, 4, 8, 16):
                samples.append([tick, *[v & 65535 for v in rr], q.long(0x410B80), *pos, vel])
        assert samples[0][4] == (0x200000 - (0x1A000 if flags else 0x1E000))
        assert samples[0][8] == 0x200000 - 0x1C000 and samples[-1][1:4] != samples[-1][5:8]
        paths.append({'flags': flags, 'ticks_ic94_xyz_vz_pg_xyz_vz': samples})
    return paths


def live_ball(q, log):
    """Individual 7ca8/7cac calls, including both register halfwords on all three axes."""
    observations = [
        (tag, [int(x, 16) for x in data.split()])
        for tag, data in re.findall(r'^IC_BALL_(IN|OUT) ([0-9A-F ]+)$', log, re.M)
    ]
    assert len(observations) == 44
    for i in range(0, len(observations), 2):
        tag, (tick, a, x, y, z, flags, speed, heading, vz, vx, vy) = observations[i]
        after, expected = observations[i + 1]
        assert tag == 'IN' and after == 'OUT' and tick == 0xA60 + i // 2 and a == 0x410B68
        q.write_word(0x408114, tick)
        q.write_word(a, flags)
        q.write_word(a + 4, speed)
        q.write_word(a + 6, heading)
        q.write_long(a + 0x18, vz)
        q.write_long(a + 0x20, vx)
        q.write_long(a + 0x24, vy)
        q.call(0x82F0, A2=a, D2=x, D3=y, D4=z)
        result = [
            tick,
            a,
            q.reg('D2'),
            q.reg('D3'),
            q.reg('D4'),
            q.word(a),
            q.word(a + 4),
            q.word(a + 6),
            q.long(a + 0x18),
            q.long(a + 0x20),
            q.long(a + 0x24),
        ]
        assert result == expected, (hex(tick), result, expected)
    return {'intervals': len(observations) // 2, 'first_tick': '0a60', 'last_tick': '0a75'}


def catalog_blocks(pg_rom, ic_rom):
    """Look up complete, source-verified M19 ranges; a hit is a lead, not execution evidence."""
    records = json.loads((REF / 'evidence/functions.json').read_text())['records']
    spans = {}
    for record in records:
        for span in record['ranges']:
            if span['byte_count'] < 16:
                continue
            lo, hi = span['start'], span['end_exclusive']
            assert hashlib.sha256(pg_rom[lo:hi]).hexdigest() == span['sha256']
            spans.setdefault((lo, hi), []).append(record['id'])
    hits = []
    for (lo, hi), owners in sorted(spans.items()):
        block = pg_rom[lo:hi]
        pos = ic_rom.find(block)
        while pos >= 0:
            if pos % 2 == 0:
                hits.append({'pwrgoal': hex(lo), 'intcup94': hex(pos), 'bytes': hi - lo, 'owners': owners})
            pos = ic_rom.find(block, pos + 1)
    return {
        'records': len(records),
        'distinct_spans_at_least_16_bytes': len(spans),
        'even_aligned_exact_matches': hits,
    }


def palette_words(p, q, pg_rom, ic_rom):
    # The complete 80-byte DBRA loop is identical. The following 32-byte
    # table is not. Use the original loop and original table in each game.
    assert pg_rom[0x34A8:0x34F8] == ic_rom[0x331E:0x336E]
    source, dest, batch = RAM + 0x1000, RAM + 0x2000, 128
    identical = 0
    examples = {}
    for start in range(0, 65536, batch):
        inputs = struct.pack('>128H', *range(start, start + batch))
        colors = []
        for m, pc in ((p, 0x34A8), (q, 0x331E)):
            m.cpu.mem_write(source, inputs)
            m.call(pc, A3=source, A4=dest, D3=batch - 1)
            assert m.reg('A3') == source + 2 * batch and m.reg('A4') == dest + 4 * batch
            colors.append(struct.unpack('>128I', m.cpu.mem_read(dest, 4 * batch)))
        for word, (pg, ic) in enumerate(zip(*colors), start):
            identical += pg == ic
            if word in (0x0000, 0x1234, 0xFFFF):
                examples[f'{word:04x}'] = {'pwrgoal': f'{pg:06x}', 'intcup94': f'{ic:06x}'}
    return {
        'words': 65536,
        'equal_rgb': identical,
        'equal_entries_of_32': sum(a == b for a, b in zip(pg_rom[0x34F8:0x3518], ic_rom[0x336E:0x338E])),
        'examples': examples,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('program-dir', 'kickoff-ram', 'kickoff-log', 'out'):
        parser.add_argument('--' + name, type=Path, required=True)
    opt = parser.parse_args()
    programs = {n: (opt.program_dir / (n + '.bin')).read_bytes() for n in ORIGINAL}
    assert {n: hashlib.sha256(b).hexdigest() for n, b in programs.items()} == ORIGINAL
    blob = opt.kickoff_ram.read_bytes()
    assert len(blob) == SIZE
    p = ActorMachine(programs['pwrgoal'], bytes(SIZE), ACTOR)
    q = ActorMachine(programs['intcup94'], blob, ACTOR)
    p_rom, q_rom = programs['pwrgoal'], programs['intcup94']
    assert p_rom[0x208A:0x228A] == q_rom[0x206A:0x226A]  # full Q15 table
    assert p_rom[0x4E66 : 0x4E66 + 65] == q_rom[0x73D4 : 0x73D4 + 65]
    assert p_rom[0x4716:0x4730] == q_rom[0x68CA:0x68E4]
    # Compare complete routine bodies too, substituting only their operand
    # addresses; compare observed return values and writes on the grids below.
    assert p_rom[0x1FBE:0x1FD2].replace(bytes.fromhex('e860'), bytes.fromhex('e85c')) == q_rom[0x1FBC:0x1FD0]
    assert (
        p_rom[0x170B0:0x170DC].replace(bytes.fromhex('005e'), bytes.fromhex('0006')) == q_rom[0xBDD2:0xBDFE]
    )
    same = {}
    h = 0x811C9DC5
    for target, old in itertools.product(range(256), range(0, 256, 8)):
        for m, pc, off in ((p, 0x170B0, 0x5E), (q, 0xBDD2, 6)):
            m.write_word(ACTOR + off, old)
            m.call(pc, D0=target, A2=ACTOR)
        a, b = p.word(ACTOR + 0x5E), q.word(ACTOR + 6)
        assert a == b
        h = digest(h, (b,))
    same['facing'] = [256 * 32, hex(h)]
    h = 0x811C9DC5
    for seed in range(65536):
        for m, pc, ad in ((p, 0x1FBE, 0x40E860), (q, 0x1FBC, 0x40E85C)):
            m.write_word(ad, seed)
            m.call(pc)
            assert m.word(ad) == (m.reg('D0') & 65535)
        a, b = p.reg('D0') & 65535, q.reg('D0') & 65535
        assert a == b
        h = digest(h, (b,))
    same['random'] = [65536, hex(h)]
    h = 0x811C9DC5
    newer = []
    for x, y in itertools.product(AXES, repeat=2):
        q.call(0x7416, D0=x, D1=y)
        v = q.reg('D0') & 65535, q.reg('D1') & 65535
        p.call(0x4EA8, D0=x, D1=y)
        assert (p.reg('D0') & 65535, p.reg('D1') & 65535) == v
        h = digest(h, v)
        p.call(0x2BC1C, D0=x, D1=y)
        candidate = (p.reg('D0') & 65535, p.reg('D1') & 65535)
        if candidate != v:
            newer.append([x, y, *v, *candidate])
    same['polar'] = [len(AXES) ** 2, hex(h)]
    for pg, ic, n in (
        (0x40F820, 0x41150C, 224 * 4),
        (0x40FC20, 0x41190C, 16),
        (0x408144, 0x408144, 2),
        (0x40813C, 0x40813C, 2),
    ):
        p.cpu.mem_write(pg, bytes(q.cpu.mem_read(ic, n)))
    # PG packs F.l across a WORD focal and the following word. That following
    # 94 slot is the first row index, not the fractional focal length.
    p.write_word(0x40FC30, 0)
    ground = high = high_anchor = high_zoom = 0
    h = 0x811C9DC5
    examples = []
    for x, y in itertools.product(
        (-7168, -1536, -257, 0, 257, 1536, 7168), (0, 256, 1536, 2560, 3712, 4500, 6100, 7168)
    ):
        a = project(p, 0x4580, x, y, 0)
        b = project(q, 0x6760, x, y, 0)
        assert a == b, (x, y, a, b)
        ground += 1
        h = digest(h, b)
        for z in (16, 128, 768):
            a = project(p, 0x45FA, x, y, z)
            b = project(q, 0x67D2, x, y, z)
            high += 1
            high_anchor += a[1:] == b[1:]
            high_zoom += a[0] == b[0]
            if x == 0 and y == 3712:
                examples.append([x, y, z, *a, *b])
    assert high_anchor == high and high_zoom < high
    same['ground_projection_same_coefficients_no_shake'] = [ground, hex(h)]
    for scale in (0x12000, 0x1B000, 0x20000, 0x2C000, 0x33FFF, 0x40000, 0x50000):
        q.call(0x68CA, D0=scale)
        p.call(0x4716, D0=scale)
        assert q.reg('D4') & 65535 == p.reg('D4') & 65535
    # Take the physical run's own RAM/coefficients for its independent oracle.
    physical = live_ball(ActorMachine(q_rom, blob, ACTOR), opt.kickoff_log.read_text())
    result = {
        'programs': ORIGINAL,
        'real_2_2O_ball_gate': physical,
        'newer_pwrgoal_polar_instead_of_short_table': {
            'differing': len(newer),
            'tested': len(AXES) ** 2,
            'examples': newer[:3],
        },
        'matched_inputs_and_fnv32': same,
        'air_projection': {
            'tested': high,
            'same_xy': high_anchor,
            'same_scale': high_zoom,
            'examples_x_y_z_pg_scale_xy_ic94_scale_xy': examples,
        },
        'ball': ball_paths(p, q),
    }
    result['m19_original_ranges'] = catalog_blocks(p_rom, q_rom)
    result['palette'] = palette_words(p, q, p_rom, q_rom)
    opt.out.write_text(json.dumps(result, indent=2) + '\n')
    print(same, result['air_projection'])
    print(result['ball'])


if __name__ == '__main__':
    main()
