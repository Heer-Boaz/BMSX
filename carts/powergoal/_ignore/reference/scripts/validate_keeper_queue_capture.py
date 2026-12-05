#!/usr/bin/env python3
"""Compare held-ball/body events with two real MAME sprite-queue nodes.

The capture surrounds unchanged original continuation 0x1ca34. This checks
actual queue contents, not visible screen pixels or the rest of the caller.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from validate_keeper_animation import Event, PROGRAM_SHA256


def validate(capture: Path, program: Path, output: Path) -> dict:
    run = json.loads((capture / 'run.json').read_text())
    before = (capture / 'before-workram.bin').read_bytes()
    after = (capture / 'after-workram.bin').read_bytes()
    rom = program.read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest() == PROGRAM_SHA256
    assert run['complete'] and run['return']['return_verified']
    assert run['before_registers']['PC'] == 0x1ca34
    actor_address = run['before_registers']['A2']
    a5 = run['before_registers']['A5']
    offset = actor_address - 0x400000
    actor = before[offset:offset + 256]
    free_offset = a5 - 0x1702 - 0x400000
    first = struct.unpack_from('>I', before, free_offset)[0]
    following = struct.unpack_from('>I', after, free_offset)[0]
    assert before[a5 + 0x83c - 0x400000] == 0, 'Queue guard rejected sprites'
    assert following - first == 32, 'Expected exactly two original queue allocations'
    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-queue-') as tmp:
        shared = Path(tmp) / 'keeper.so'
        subprocess.run(['cc', '-shared', '-fPIC', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror',
                        str(ROOT / 'logic/recovered_keeper_animation.c'), '-o', str(shared)], check=True)
        library = C.CDLL(str(shared))
        native = (C.c_uint8 * 256).from_buffer_copy(actor)
        image = (C.c_uint8 * len(rom)).from_buffer_copy(rom)
        events = []
        for name in ('powergoal_keeper_ball_overlay', 'powergoal_keeper_animation_tick'):
            function = getattr(library, name)
            function.argtypes = [C.POINTER(C.c_uint8), C.POINTER(C.c_uint8)]
            function.restype = Event
            event = function(native, image)
            assert event.requested
            events.append({field: getattr(event, field) for field, _ in Event._fields_})
        assert bytes(native)[0x58:0x5c] == after[offset + 0x58:offset + 0x5c]
    observed = []
    for index, event in enumerate(events):
        address = first + index * 16
        link, packed, x, y, draw, sort = struct.unpack_from('>II4H', after, address - 0x400000)
        actual = (packed & 65535, packed >> 16, x, y, draw, sort)
        expected = tuple(event[field] for field in ('graphic_id', 'render_word', 'projected_x',
                                                   'projected_y', 'draw_word_50', 'sort_word_52'))
        assert actual == expected, (hex(address), actual, expected)
        observed.append({'queue_node_address': address, 'next_node': link, **event})
    # Verify both allocations occur in that order in the original sorted list.
    pointer = struct.unpack_from('>I', after, a5 - 0x16fe - 0x400000)[0]
    visited = []
    while pointer:
        assert pointer not in visited and 0x400000 <= pointer <= 0x41fff0
        visited.append(pointer)
        pointer = struct.unpack_from('>I', after, pointer - 0x400000)[0]
    assert visited.index(first) < visited.index(first + 16)
    report = {'passed': True, 'capture_directory': str(capture), 'program_sha256': PROGRAM_SHA256,
              'capture_sha256': {name: hashlib.sha256((capture / name).read_bytes()).hexdigest()
                                 for name in ('run.json', 'before-workram.bin', 'after-workram.bin')},
              'reconstruction_sha256': hashlib.sha256((ROOT / 'logic/recovered_keeper_animation.c').read_bytes()).hexdigest(),
              'original_caller': '0x1ca34', 'actor_address': actor_address,
              'original_queue_nodes_checked': len(events), 'allocation_order_matches': True,
              'sorted_list_order_matches': True, 'sequence_state_matches': True,
              'sequence_state_before': actor[0x58:0x5c].hex(),
              'sequence_state_after': after[offset + 0x58:offset + 0x5c].hex(),
              'events': observed,
              'scope': 'Exact held-ball and keeper-body call arguments, allocation/list order and sequence state in one real MAME catch continuation. Sprite queue was not stubbed. Visible pixels, full caller state and the complete catch action are separate checks.'}
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture-dir', type=Path, default=ROOT / 'captures/keeper-catch-001')
    parser.add_argument('--program', type=Path, default=ROOT / 'build/pwrgoal/regions/maincpu.bin')
    parser.add_argument('--output', type=Path, default=ROOT / 'build/pwrgoal/keeper-animations/queue-capture-validation.json')
    args = parser.parse_args()
    print(json.dumps(validate(args.capture_dir, args.program, args.output), indent=2))
