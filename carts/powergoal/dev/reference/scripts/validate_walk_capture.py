#!/usr/bin/env python3
"""Check normal walking against actual input-driven MAME frames and descriptors.

Checks C/Python phase selection, the shared sound-event byte, native pose
composition and every unoccluded selected sprite pixel on the following screen.
It also exports the observed native pose sequence with its actual timing.
"""

from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from powergoal.animations import FRAME_RATE, _export_clip, render_graphic
from powergoal.assets import decode_palette
from powergoal.frame_assets import _tile_rgba, export_frame_assets
from powergoal.walk_animations import advance_walk, family_metadata
from tools.verify_sprite_captures import read_png_rgba


def word(ram: bytes, offset: int) -> int:
    return struct.unpack_from('>H', ram, offset)[0]


def sprite_pixel_owners(parsed: dict, indices: bytes, palette_dump: bytes) -> list[int]:
    """Record which hardware block wins each sprite-layer pixel."""
    owners = [-1] * (320 * 224)
    palette = decode_palette(palette_dump)
    source = memoryview(indices)
    cache = {}
    for sprite in reversed(parsed['sprites']):
        key = (sprite['tile_id'], sprite['palette_bank'], sprite['flip_x'], sprite['flip_y'])
        if key not in cache:
            cache[key] = _tile_rgba(source, sprite, parsed['pen_mask'], palette)
        tile = cache[key]
        dy8 = sprite['y_fixed'] + (0 if parsed['flip_screen'] else 255)
        for y in range(16):
            dy = (dy8 >> 8) - 31
            dy8 += sprite['scale_y']
            if not 0 <= dy < 224:
                continue
            dx8 = sprite['x_fixed'] + 128
            for x in range(16):
                dx = dx8 >> 8
                dx8 += sprite['scale_x']
                if dx == dx8 >> 8:
                    continue
                dx -= 46
                if 0 <= dx < 320 and tile[(y * 16 + x) * 4 + 3]:
                    target = dy * 320 + dx
                    if owners[target] == -1:
                        owners[target] = sprite['block_id']
    return owners


def validate(args) -> dict:
    rom, indices = args.rom.read_bytes(), args.sprite_indices.read_bytes()
    offset = args.actor - 0x400000
    if not 0 <= offset <= 0x1ff00 or args.last < args.first:
        raise ValueError('Invalid actor or capture range')
    families = family_metadata(rom)
    captures = {}
    for frame in range(args.first - 1, args.last + 2):
        stem = args.capture_dir / f'frame-{frame:06d}'
        captures[frame] = {'stem': stem, 'ram': Path(str(stem) + '-workram.bin').read_bytes()}
    args.out.mkdir(parents=True, exist_ok=True)
    report = {'actor_address': args.actor, 'first_frame': args.first, 'last_frame': args.last,
              'routine_address': 0x17116, 'capture_directory': str(args.capture_dir),
              'program_sha256': hashlib.sha256(rom[:0x100000]).hexdigest(),
              'observations': [],
              'scope': 'Actual variable-speed walking; caller scheduling and other sprite/playfield effects remain external'}
    entries, palette_hashes, render_words = [], set(), set()
    with tempfile.TemporaryDirectory(prefix='powergoal-walk-capture-') as tmp:
        library = Path(tmp) / 'walk.so'
        subprocess.run(['cc', '-shared', '-fPIC', '-std=c99', '-O2', '-Wall', '-Wextra', '-Werror',
                        str(ROOT / 'logic/recovered_walk_animation.c'), '-o', str(library)], check=True)
        native = ctypes.CDLL(str(library))
        fn = native.powergoal_walk_animation_tick
        fn.argtypes = [ctypes.POINTER(ctypes.c_uint16), *([ctypes.c_uint16] * 4), ctypes.c_uint8,
                       ctypes.POINTER(ctypes.c_uint8), ctypes.POINTER(ctypes.c_uint16)]
        fn.restype = ctypes.c_uint16
        for frame in range(args.first, args.last + 1):
            previous, ram = captures[frame - 1]['ram'], captures[frame]['ram']
            phase_before, phase_after = word(previous, offset + 0x58), word(ram, offset + 0x58)
            speed, facing = word(ram, offset + 0x88), word(ram, offset + 0x5e)
            lod = word(ram, 0xfc48)
            projected_depth = struct.unpack_from('>I', ram, offset + 0x54)[0]
            if lod and projected_depth < 0x20000:
                lod = 3
            if not 0 <= lod < 4:
                raise ValueError(f'Unsupported LOD at frame {frame}: {lod}')
            alternate = word(ram, offset + 0x22) in (0x13, 0x1e)
            table = 0x156d2 if alternate else families['walk']['base_table']
            base = word(rom, table + lod * 2)
            predicted = advance_walk(phase_before, speed, facing, base, 80,
                                      ram[offset + 1], previous[0x10842])
            native_phase = ctypes.c_uint16(phase_before)
            native_shared = ctypes.c_uint8(previous[0x10842])
            native_command = ctypes.c_uint16(0xffff)
            native_graphic = fn(ctypes.byref(native_phase), speed, facing, base, 80, ram[offset + 1],
                                ctypes.byref(native_shared), ctypes.byref(native_command))
            native_result = (native_phase.value, native_graphic, native_shared.value, native_command.value)
            if predicted != native_result or predicted[0] != phase_after or predicted[2] != ram[0x10842]:
                raise AssertionError(f'Walking state/event-byte mismatch at {frame}: '
                                     f'{predicted} versus phase/shared {(phase_after, ram[0x10842])}')
            graphic_id = predicted[1]
            stem = captures[frame]['stem']
            palette = Path(str(stem) + '-palette.bin').read_bytes()
            palette_hashes.add(hashlib.sha256(palette).hexdigest())
            render_word = word(ram, offset + 0x20)
            render_words.add(render_word)
            frame_dir = args.out / f'frame-{frame:06d}'
            snapshot = export_frame_assets(indices, palette, Path(str(stem) + '-sprites.bin').read_bytes(),
                                           frame_dir, capture_label=f'Ordinary walking frame {frame}')
            graphic, rgba = render_graphic(rom, indices, palette, graphic_id, render_word=render_word,
                                           screen_flip=snapshot['list']['flip_screen'],
                                           pen_mask=snapshot['list']['pen_mask'])
            placed = [p for p in graphic['placements'] if p['tile_id']]
            left, top = min(p['x'] for p in placed), min(p['y'] for p in placed)
            right, bottom = max(p['x'] for p in placed) + 16, max(p['y'] for p in placed) + 16
            cropped = b''.join(rgba[(y * graphic['width'] + left) * 4:(y * graphic['width'] + right) * 4]
                               for y in range(top, bottom))
            tile_ids = sorted(p['tile_id'] for p in placed)
            matches = []
            for block in snapshot['blocks']:
                if block['assembled'] and sorted(block['tile_ids']) == tile_ids:
                    width, height, actual = read_png_rgba(frame_dir / block['file'])
                    if (width, height) == (right - left, bottom - top) and actual == cropped:
                        matches.append(block['block_id'])
            if not matches:
                raise AssertionError(f'No exact native walking block at frame {frame}, graphic {graphic_id:#x}')
            _, _, layer = read_png_rgba(frame_dir / 'sprite-layer.png')
            _, _, screen = read_png_rgba(Path(str(captures[frame + 1]['stem']) + '-screen.png'))
            owners = sprite_pixel_owners(snapshot['list'], indices, palette)
            selected = [pixel * 4 for pixel, owner in enumerate(owners) if owner in matches]
            exact = sum(layer[p:p + 3] == screen[p:p + 3] for p in selected)
            if not selected or exact != len(selected):
                raise AssertionError(f'Visible walking pixels differ at {frame}: {exact}/{len(selected)}')
            observation = {'frame': frame, 'previous_phase': phase_before, 'phase': phase_after,
                           'speed_word': speed, 'facing_word': facing, 'lod': lod,
                           'graphic_base': base, 'graphic_id': graphic_id,
                           'render_word': render_word, 'shared_sound_phase': ram[0x10842],
                           'predicted_sound_request': predicted[3],
                           'state_matches_c_and_python': True, 'native_block_matches': matches,
                           'native_rgba_sha256': hashlib.sha256(rgba).hexdigest(),
                           'screen_frame': frame + 1, 'visible_sprite_pixels': len(selected),
                           'exact_rgb_matches': exact, 'all_pixels_match': True}
            report['observations'].append(observation)
            entries.append({'index': len(entries), 'ticks': 1, 'graphic_id': graphic_id,
                            'capture_frame': frame, 'phase': phase_after, 'speed_word': speed,
                            'facing_word': facing, 'lod': lod})
            print(f'Frame {frame}: phase {phase_after}, speed {speed}, graphic {graphic_id:#x}, '
                  f'native block exact, screen {exact}/{len(selected)}', flush=True)
    observed = report['observations']
    report['state_updates_checked'] = len(observed)
    report['distinct_pose_indices'] = sorted({(o['phase'] & 0x78) >> 3 for o in observed})
    report['complete_ten_pose_traversal'] = report['distinct_pose_indices'] == list(range(10))
    report['phase_cycle_boundary'] = observed[0]['previous_phase'] == observed[-1]['phase']
    report['exact_rgb_comparisons'] = sum(o['exact_rgb_matches'] for o in observed)
    report['all_checks_passed'] = True
    report['sound_scope'] = 'State byte observed; requests independently proved by the instruction comparison, not directly logged here'
    if len(render_words) == 1:
        # A palette can change elsewhere while all selected colors remain the
        # same. Hash each graphic against a single export palette before using it.
        first_palette = Path(str(captures[args.first]['stem']) + '-palette.bin').read_bytes()
        consistent = all(hashlib.sha256(render_graphic(rom, indices, first_palette, o['graphic_id'],
                                                       render_word=o['render_word'])[1]).hexdigest()
                         == o['native_rgba_sha256'] for o in observed)
        if consistent:
            sequence = {'routine_address': 0x17116, 'entries': entries,
                        'termination': 'terminal_flag', 'cycle_ticks': len(entries),
                        'clock_hz': {'numerator': FRAME_RATE.numerator, 'denominator': FRAME_RATE.denominator},
                        'scope': 'One captured variable-speed pose traversal; plays once and is not a universal fixed-speed loop'}
            clip = _export_clip(rom, indices, first_palette, sequence, args.out / 'captured-walk-sequence',
                                render_word=next(iter(render_words)),
                                label='Original ordinary walk · captured variable-speed traversal')
            clip['status'] = 'Each update, native pose and unoccluded visible sprite pixel verified against the captured original game'
            clip['runtime_validation'] = '../validation.json'
            (args.out / 'captured-walk-sequence/animation.json').write_text(json.dumps(clip, indent=2) + '\n')
            report['exported_sequence'] = 'captured-walk-sequence/animation.json'
    (args.out / 'validation.json').write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture-dir', type=Path, required=True)
    parser.add_argument('--rom', type=Path, required=True)
    parser.add_argument('--sprite-indices', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--actor', type=lambda value: int(value, 0), default=0x4123c8)
    parser.add_argument('--first', type=int, default=2568)
    parser.add_argument('--last', type=int, default=2596)
    result = validate(parser.parse_args())
    print(json.dumps({key: value for key, value in result.items() if key != 'observations'}, indent=2))
