#!/usr/bin/env python3
"""Validate the recovered running loop against a bounded original-game capture.

Checks actual actor phase/timer transitions with both Python and compiled C,
every original pose against captured sprite descriptors, and sprite pixels
against the one-frame-later MAME screenshot. No ROM or frame data is modified.
"""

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
from powergoal.animations import advance_fielder_run, graphic_record, render_graphic
from powergoal.frame_assets import export_frame_assets
from tools.verify_sprite_captures import read_png_rgba


class State(ctypes.Structure):
    _fields_ = [('phase', ctypes.c_uint8), ('countdown', ctypes.c_uint8)]


def load_c(directory):
    library = Path(directory) / 'animation.so'
    subprocess.run(['cc', '-shared', '-fPIC', '-std=c99', '-O2',
                    str(ROOT / 'logic/recovered_animation.c'), '-o', str(library)], check=True)
    native = ctypes.CDLL(str(library))
    native.powergoal_run_animation_tick.argtypes = [ctypes.POINTER(State), ctypes.c_uint8]
    native.powergoal_run_animation_tick.restype = ctypes.c_uint16
    return native


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture-dir', type=Path, required=True)
    parser.add_argument('--rom', type=Path, required=True)
    parser.add_argument('--sprite-indices', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--actor', type=lambda v: int(v, 0), default=0x4123c8)
    parser.add_argument('--first', type=int, default=1504)
    parser.add_argument('--ticks', type=int, default=20)
    args = parser.parse_args()
    if not 0x400000 <= args.actor <= 0x41ff00 or args.ticks < 1:
        parser.error('Invalid actor or capture range')
    rom, indices = args.rom.read_bytes(), args.sprite_indices.read_bytes()
    captures = {}
    for path in args.capture_dir.glob('capture-*-frame-*.json'):
        meta = json.loads(path.read_text())
        captures[meta['relative_frame']] = (path, meta)
    required = range(args.first - 1, args.first + args.ticks + 1)
    if any(f not in captures for f in required):
        parser.error('Capture range, preceding state, or following screenshot is missing')
    offset = args.actor - 0x400000
    observations = {}
    for frame in required:
        path, meta = captures[frame]
        stem = str(path.with_suffix(''))
        ram = Path(stem + '-workram.bin').read_bytes()
        observations[frame] = {'phase': ram[offset + 0xac], 'countdown': ram[offset + 0xad],
                               'angle': ram[offset + 0x5f],
                               'render_word': struct.unpack_from('>H', ram, offset + 0x20)[0],
                               'stem': stem, 'metadata': meta}
    args.out.mkdir(parents=True, exist_ok=True)
    report = {'actor_address': args.actor, 'first_frame': args.first, 'ticks': args.ticks,
              'routine_address': 0x1660c, 'frame_selector_address': 0x1662c,
              'timing': [], 'poses': [], 'screen_comparisons': [],
              'scope': 'This running path, direction and capture; no whole-game coverage claim'}
    with tempfile.TemporaryDirectory() as temp:
        native = load_c(temp)
        for frame in range(args.first, args.first + args.ticks):
            previous, actual = observations[frame - 1], observations[frame]
            predicted = advance_fielder_run(previous['phase'], previous['countdown'], actual['angle'])
            state = State(previous['phase'], previous['countdown'])
            c_graphic = native.powergoal_run_animation_tick(ctypes.byref(state), actual['angle'])
            passed = (predicted[:2] == (actual['phase'], actual['countdown'])
                      and (state.phase, state.countdown, c_graphic) == predicted)
            report['timing'].append({'frame': frame, 'observed_phase': actual['phase'],
                                     'observed_countdown': actual['countdown'],
                                     'graphic_id': predicted[2], 'python_and_c_match': passed})
            if not passed:
                raise AssertionError(f'Animation state mismatch at frame {frame}')
            stem = actual['stem']
            palette = Path(stem + '-palette.bin').read_bytes()
            sprite_ram = Path(stem + '-sprites.bin').read_bytes()
            frame_dir = args.out / f'frame-{frame:06d}'
            snapshot = export_frame_assets(indices, palette, sprite_ram, frame_dir,
                                           capture_label=f'Animation validation frame {frame}')
            graphic, rgba = render_graphic(rom, indices, palette, predicted[2],
                                           render_word=actual['render_word'],
                                           screen_flip=snapshot['list']['flip_screen'],
                                           pen_mask=snapshot['list']['pen_mask'])
            nonzero = [p for p in graphic['placements'] if p['tile_id']]
            left, top = min(p['x'] for p in nonzero), min(p['y'] for p in nonzero)
            right, bottom = max(p['x'] for p in nonzero) + 16, max(p['y'] for p in nonzero) + 16
            native_crop = b''.join(rgba[(y * graphic['width'] + left) * 4:
                                       (y * graphic['width'] + right) * 4] for y in range(top, bottom))
            ids = sorted(p['tile_id'] for p in nonzero)
            matches = []
            for block in snapshot['blocks']:
                if not block['assembled'] or sorted(block['tile_ids']) != ids:
                    continue
                w, h, observed = read_png_rgba(frame_dir / block['file'])
                if (w, h) == (right - left, bottom - top) and observed == native_crop:
                    matches.append(block['block_id'])
            if not matches:
                raise AssertionError(f'Original graphic does not match a sprite block at frame {frame}')
            report['poses'].append({'frame': frame, 'phase': actual['phase'],
                                    'graphic_id': predicted[2], 'native_rgba_sha256': hashlib.sha256(rgba).hexdigest(),
                                    'matching_sprite_blocks': matches, 'passed': True})
            width, height, layer = read_png_rgba(frame_dir / 'sprite-layer.png')
            next_meta = observations[frame + 1]['metadata']
            sw, sh, screen = read_png_rgba(args.capture_dir / next_meta['screenshot'])
            if (width, height) != (sw, sh):
                raise ValueError('Screenshot dimensions differ')
            opaque = [p for p in range(0, len(layer), 4) if layer[p + 3]]
            equal = sum(layer[p:p + 3] == screen[p:p + 3] for p in opaque)
            screen_match = {'sprite_ram_frame': frame, 'screenshot_frame': frame + 1,
                            'exact_rgb_matches': equal, 'opaque_sprite_pixels': len(opaque),
                            'passed': equal == len(opaque) and bool(opaque)}
            report['screen_comparisons'].append(screen_match)
            print(f"Frame {frame}: pose {actual['phase']} / gfx {predicted[2]:#x}, "
                  f"native block exact; screen {equal}/{len(opaque)} pixels", flush=True)
    report['complete_cycle_observed'] = (len({p['phase'] for p in report['poses']}) == 10
                                         and observations[args.first]['phase'] == observations[args.first + args.ticks]['phase']
                                         and observations[args.first]['countdown'] == observations[args.first + args.ticks]['countdown'])
    report['all_checks_passed'] = (report['complete_cycle_observed']
                                   and all(p['python_and_c_match'] for p in report['timing'])
                                   and all(p['passed'] for p in report['screen_comparisons']))
    (args.out / 'validation.json').write_text(json.dumps(report, indent=2) + '\n')
    if not report['all_checks_passed']:
        raise SystemExit('Animation verification is incomplete or failed; inspect validation.json')
    print('Complete 10-pose, 20-tick cycle verified against original RAM and screenshots')


if __name__ == '__main__':
    main()
