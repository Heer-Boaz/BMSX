"""Original ordinary-walk and kick graphic families, timing and native atlases.

The walking phase comes from ROM 0x17116..0x1716e. It advances according to
speed, independently of the fixed two-tick close-up path at 0x1660c. Kick charge
and follow-through tables are consumed by the coroutine at 0x17322.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import struct

from powergoal.animations import FRAME_RATE, _export_clip, render_graphic
from powergoal.frame_assets import _write_rgba_png


FAMILY_TABLES = {
    'walk': {'base_table': 0x156ca, 'poses': 10, 'routine': 0x17116},
    'kick_charge': {'base_table': 0x159cc, 'poses': 4, 'duration_table': 0x15af8,
                    'routine': 0x17322},
    'kick_followthrough': {'base_table': 0x159c4, 'poses': 6, 'duration_table': 0x15b02,
                           'routine': 0x17322},
    'turn': {'base_table': 0x15332, 'lod_count': 3, 'poses': 4, 'fixed_ticks': 3,
             'routine': 0x15338, 'facing_source_offset': 0x98},
    'idle_still': {'base_table': 0x15500, 'poses': 1, 'hold_until_state_change': True,
                   'routine': 0x15510},
    'idle_still_special': {'base_table': 0x15508, 'poses': 1, 'hold_until_state_change': True,
                           'routine': 0x15510, 'actor_ids': [0x13, 0x1e]},
    'idle_cycle': {'base_table': 0x15564, 'poses': 2, 'fixed_ticks': 19, 'routine': 0x1556c,
                   'timing_rule': 'Reload 18 without decrement on that update; 19 updates per pose'},
    'idle_near_ball': {'base_table': 0x155c4, 'poses': 3, 'fixed_ticks': 17, 'routine': 0x155cc,
                       'timing_rule': 'Reload 17 then decrement on the same update; 17 updates per pose'},
}


def advance_walk(phase: int, speed_word: int, facing_word: int, graphic_base: int,
                 phase_limit: int, flags1: int, shared_sound_phase: int) -> tuple[int, int, int, int]:
    """Return new phase, graphic ID, shared sound phase and requested sound ID."""
    if any(not 0 <= v <= 65535 for v in (phase, speed_word, facing_word, graphic_base, phase_limit)):
        raise ValueError('Walking words must preserve their 16-bit guest patterns')
    if not 0 <= flags1 <= 255 or not 0 <= shared_sound_phase <= 255:
        raise ValueError('Walking flags and shared sound phase must fit bytes')
    speed = 10 if speed_word < 10 or speed_word >= 0x8000 else speed_word
    phase = (phase + (speed >> 3)) & 65535
    if phase >= phase_limit:
        phase = 0
    pose_offset = phase & 0x78
    command = 0
    if flags1 & 0x40 and pose_offset in (0, 0x28) and pose_offset != shared_sound_phase:
        shared_sound_phase = pose_offset
        command = 0x65 if pose_offset == 0 else 0x66
    rounded = (facing_word & 0xff00) | ((facing_word + 0x10) & 255)
    return phase, (graphic_base + pose_offset + (rounded >> 5)) & 65535, shared_sound_phase, command


def family_metadata(rom: bytes) -> dict:
    """Read the four LOD bases and, where present, original DBRA durations."""
    families = {}
    for name, spec in FAMILY_TABLES.items():
        bases = list(struct.unpack_from('>' + 'H' * spec.get('lod_count', 4), rom, spec['base_table']))
        meta = {**spec, 'bases': bases, 'directions': 8,
                'graphic_rule': 'base[lod] + pose * 8 + quantized_direction'}
        if 'duration_table' in spec:
            words = list(struct.unpack_from('>' + 'H' * (spec['poses'] + 1), rom,
                                           spec['duration_table']))
            if words[-1] != 0xffff or any(v >= 0x8000 for v in words[:-1]):
                raise ValueError(f'Unexpected duration sequence for {name}')
            meta['duration_words'] = words[:-1]
            meta['ticks'] = [v + 1 for v in words[:-1]]
            meta['total_ticks'] = sum(meta['ticks'])
            meta['timing_rule'] = 'DBRA after one coroutine yield: stored word + 1 updates'
        elif 'fixed_ticks' in spec:
            meta['ticks'] = [spec['fixed_ticks']] * spec['poses']
            meta['total_ticks'] = sum(meta['ticks'])
            meta['timing_rule'] = spec.get('timing_rule',
                'Original D6=2 and DBRA after a one-frame coroutine yield')
        elif spec.get('hold_until_state_change'):
            meta['timing_rule'] = 'One pose held until the caller selects another state'
        else:
            meta['phase_limit'] = 0x50
            meta['timing_rule'] = 'phase += max(signed_speed, 10) >> 3; reset to zero at 0x50'
        families[name] = meta
    return families


def constant_walk_sequence(rom: bytes, *, lod: int, direction: int, speed: int) -> dict:
    """A complete derived loop for a fixed speed; actual game speed can vary."""
    if not 0 <= lod < 4 or not 0 <= direction < 8 or not 0 <= speed < 64:
        raise ValueError('Expected LOD 0..3, direction 0..7 and speed 0..63')
    family = family_metadata(rom)['walk']
    base = family['bases'][lod]
    phase, entries, states = 0, [], []
    while True:
        pose = (phase & 0x78) >> 3
        graphic = base + pose * 8 + direction
        if entries and entries[-1]['graphic_id'] == graphic:
            entries[-1]['ticks'] += 1
        else:
            entries.append({'index': len(entries), 'pose': pose, 'graphic_id': graphic, 'ticks': 1})
        states.append(phase)
        phase, _, _, _ = advance_walk(phase, speed, direction * 32, base, 80, 0, 0)
        if phase == 0:
            break
        if len(states) > 80:
            raise ValueError('Walking sequence did not reach its bounded loop boundary')
    return {'routine_address': 0x17116, 'entries': entries, 'termination': 'loop_to_first',
            'cycle_ticks': len(states), 'phase_values': states, 'constant_speed': speed,
            'lod': lod, 'direction': direction,
            'clock_hz': {'numerator': FRAME_RATE.numerator, 'denominator': FRAME_RATE.denominator},
            'scope': 'Derived fixed-speed example; actual speed and draw scheduling can vary each update'}


def export_walk_atlases(rom: bytes, sprite_indices: bytes, palette_dump: bytes,
                        output_dir: Path, *, render_word: int = 6) -> dict:
    """Export four native RGBA atlases containing walk, charge and kick poses.

    metadata['graphics'][str(graphic_id)] provides atlas, rect[x,y,w,h] and
    anchor[x,y]. Draw the rect with its anchor at the actor's projected origin.
    The palette snapshot and actor render word are explicit, not universal.
    """
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    families = family_metadata(rom)
    result = {'families': families, 'graphics': {}, 'atlases': [], 'render_word': render_word,
              'palette_sha256': hashlib.sha256(palette_dump).hexdigest(),
              'program_sha256': hashlib.sha256(rom[:0x100000]).hexdigest(),
              'screen_flip': True, 'pen_mask': 63,
              'scope': 'Native original graphic records; runtime palette, projection, scheduling and game state remain external',
              'clock_hz': {'numerator': FRAME_RATE.numerator, 'denominator': FRAME_RATE.denominator}}
    for lod in range(4):
        rendered = []
        x, y, shelf_height, used_width = 2, 2, 0, 0
        for family_name, family in families.items():
            if lod >= len(family['bases']):
                continue
            for pose in range(family['poses']):
                for direction in range(8):
                    graphic_id = family['bases'][lod] + pose * 8 + direction
                    meta, rgba = render_graphic(rom, sprite_indices, palette_dump, graphic_id,
                                                render_word=render_word)
                    width, height = meta['width'], meta['height']
                    if x + width + 2 > 2048:
                        x, y, shelf_height = 2, y + shelf_height + 2, 0
                    record = {'graphic_id': graphic_id, 'family': family_name, 'lod': lod,
                              'pose': pose, 'direction': direction,
                              'rect': [x, y, width, height],
                              'anchor': [-meta['anchor_left'], -meta['anchor_top']],
                              'record_address': meta['record_address'],
                              'tile_list_address': meta['tile_list_address'],
                              'tile_ids': meta['tile_ids'], 'palette_bank': meta['palette_bank'],
                              'native_rgba_sha256': hashlib.sha256(rgba).hexdigest()}
                    rendered.append((record, rgba))
                    x += width + 2
                    used_width = max(used_width, x)
                    shelf_height = max(shelf_height, height)
        atlas_width, atlas_height = used_width, y + shelf_height + 2
        if atlas_height > 8192:
            raise ValueError('Graphic family exceeds bounded atlas size')
        atlas = bytearray(atlas_width * atlas_height * 4)
        file = f'walk-kick-lod{lod}.png'
        for record, rgba in rendered:
            x, y, width, height = record['rect']
            for row in range(height):
                destination = ((y + row) * atlas_width + x) * 4
                atlas[destination:destination + width * 4] = rgba[row * width * 4:(row + 1) * width * 4]
            record['atlas'] = file
            result['graphics'][str(record['graphic_id'])] = record
        _write_rgba_png(output_dir / file, atlas_width, atlas_height, atlas)
        result['atlases'].append({'file': file, 'lod': lod, 'width': atlas_width,
                                  'height': atlas_height, 'graphic_count': len(rendered)})
    result['pose_entries'] = sum(f['poses'] * 8 * len(f['bases']) for f in families.values())
    result['distinct_graphic_ids'] = len(result['graphics'])
    ball_meta, ball_rgba = render_graphic(rom, sprite_indices, palette_dump, 0x295, render_word=0)
    _write_rgba_png(output_dir / 'ball.png', ball_meta['width'], ball_meta['height'], ball_rgba)
    result['ball'] = {'graphic_id': 0x295, 'atlas': 'ball.png',
                      'rect': [0, 0, ball_meta['width'], ball_meta['height']],
                      'anchor': [-ball_meta['anchor_left'], -ball_meta['anchor_top']],
                      'render_word': 0, 'palette_bank': ball_meta['palette_bank'],
                      'tile_ids': ball_meta['tile_ids'],
                      'native_rgba_sha256': hashlib.sha256(ball_rgba).hexdigest(),
                      'record_match_reference': 'build/pwrgoal/animations/graphic-validation.json, block83',
                      'scope': 'One original ball graphic; ball rotation and dynamic LOD selection are not reconstructed here'}
    (output_dir / 'atlases.json').write_text(json.dumps(result, indent=2) + '\n')
    return result


def write_walk_gallery(manifest: dict, atlas_dir: Path, gallery_dir: Path,
                        walk_sequence: dict) -> Path:
    """Write a self-contained offline selector using the existing atlas data."""
    gallery_dir = Path(gallery_dir)
    gallery_dir.mkdir(parents=True, exist_ok=True)
    prefix = Path(os.path.relpath(Path(atlas_dir).resolve(), gallery_dir.resolve())).as_posix()
    compact = {'families': manifest['families'],
               'graphics': {key: {field: value for field, value in graphic.items()
                                  if field in ('atlas', 'rect', 'anchor', 'graphic_id')}
                            for key, graphic in manifest['graphics'].items()},
               'atlas_prefix': prefix, 'pose_entries': manifest['pose_entries'],
               'distinct_graphic_ids': manifest['distinct_graphic_ids'],
               'walk_speed': walk_sequence['constant_speed'],
               'walk_ticks': [entry['ticks'] for entry in walk_sequence['entries']],
               'clock_hz': manifest['clock_hz']}
    template = Path(__file__).with_name('walk_gallery.html').read_text()
    serialized = json.dumps(compact, separators=(',', ':')).replace('<', '\\u003c')
    output = gallery_dir / 'index.html'
    output.write_text(template.replace('__WALK_DATA__', serialized), encoding='utf-8')
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rom', type=Path, required=True)
    parser.add_argument('--sprite-indices', type=Path, required=True)
    parser.add_argument('--palette', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--render-word', type=lambda value: int(value, 0), default=6)
    parser.add_argument('--preview-speed', type=int, default=28)
    parser.add_argument('--gallery-dir', type=Path)
    args = parser.parse_args()
    rom, indices, palette = args.rom.read_bytes(), args.sprite_indices.read_bytes(), args.palette.read_bytes()
    result = export_walk_atlases(rom, indices, palette, args.out, render_word=args.render_word)
    sequence = constant_walk_sequence(rom, lod=2, direction=4, speed=args.preview_speed)
    _export_clip(rom, indices, palette, sequence, args.out / 'constant-speed-example',
                 render_word=args.render_word,
                 label=f'Ordinary walking · fixed speed {args.preview_speed} · ROM-derived timing example')
    if args.gallery_dir is not None:
        write_walk_gallery(result, args.out, args.gallery_dir, sequence)
    print(json.dumps({'atlases': result['atlases'], 'pose_entries': result['pose_entries'],
                      'distinct_graphic_ids': result['distinct_graphic_ids']}, indent=2))


if __name__ == '__main__':
    main()
