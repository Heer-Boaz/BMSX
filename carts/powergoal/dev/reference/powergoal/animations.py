"""Recover original composite graphics and code/table-driven animation clips.

Recovered from Power Goal code at 0x002f80, 0x01660c and 0x0228e2.
Frame images are rebuilt from the ROM's column-major tile lists. Palette and
render flags remain explicit inputs because they can change at runtime.
"""

from __future__ import annotations

from fractions import Fraction
import hashlib
import html
import json
from pathlib import Path
import struct
import zlib

from powergoal.assets import _png_chunk, decode_palette
from powergoal.frame_assets import _put_tile, _tile_rgba, _write_rgba_png


GRAPHIC_TABLE = 0x80000
UPPER_TILE_BANK_START = 0xD87BE
FRAME_RATE = Fraction(26686000, 4 * 432 * 262)


def graphic_record(rom: bytes, graphic_id: int) -> dict:
    address = GRAPHIC_TABLE + graphic_id * 8
    if not 0 <= graphic_id < 0x8000 or address + 8 > min(len(rom), 0x100000):
        raise ValueError("Graphic ID falls outside the loaded main-program ROM")
    control, x, y, pointer = struct.unpack_from('>HbbI', rom, address)
    if control & ~0xC3FF or not GRAPHIC_TABLE <= pointer <= min(len(rom), 0x100000) - 6:
        raise ValueError(f"Invalid graphic record at {address:#x}")
    cols_minus_one, rows_minus_one, count_code = struct.unpack_from('>HHH', rom, pointer)
    columns, rows = cols_minus_one + 1, rows_minus_one + 1
    if columns > 32 or rows > 32 or count_code != columns * rows - rows_minus_one:
        raise ValueError(f"Invalid tile-list dimensions/count at {pointer:#x}")
    end = pointer + 6 + columns * rows * 2
    if end > min(len(rom), 0x100000):
        raise ValueError("Graphic tile list exceeds loaded ROM bytes")
    bank = 0x10000 if pointer + 6 >= UPPER_TILE_BANK_START else 0
    tile_words = struct.unpack_from('>' + 'H' * (columns * rows), rom, pointer + 6)
    return {'graphic_id': graphic_id, 'record_address': address, 'control': control,
            'offset_x': x, 'offset_y': y, 'tile_list_address': pointer,
            'columns': columns, 'rows': rows, 'count_code': count_code,
            'width': columns * 16, 'height': rows * 16,
            'tile_order': 'column-major', 'tile_bank': bank,
            'tile_ids': [tile | bank for tile in tile_words]}


def graphic_catalog(rom: bytes) -> dict:
    records = []
    for graphic_id in range(0x8000):
        try:
            records.append(graphic_record(rom, graphic_id))
        except ValueError as error:
            return {'table_address': GRAPHIC_TABLE, 'record_stride': 8,
                    'record_count': len(records), 'first_invalid_id': graphic_id,
                    'boundary_reason': str(error), 'records': records,
                    'scope': 'Contiguous table used by the renderer at 0x002f80'}
    raise ValueError('Graphic table has no bounded end')


def read_sequence(rom: bytes, address: int, *, maximum_entries: int = 1024) -> dict:
    """Read u16 countdown/u16 graphic pairs and a 0/end or FFFF/loop sentinel."""
    if address < 0 or address & 1:
        raise ValueError('Sequence address must be nonnegative and word-aligned')
    entries = []
    for index in range(maximum_entries):
        pointer = address + index * 4
        if pointer + 4 > min(len(rom), 0x100000):
            raise ValueError('Sequence extends beyond loaded ROM')
        countdown, graphic_id = struct.unpack_from('>HH', rom, pointer)
        if graphic_id in (0, 0xFFFF):
            if not entries:
                raise ValueError('Sequence has no drawable frames')
            return {'address': address, 'entry_stride': 4, 'entries': entries,
                    'sentinel_address': pointer, 'sentinel_graphic': graphic_id,
                    'termination': 'loop_to_first' if graphic_id == 0xFFFF else 'terminal_flag',
                    'cycle_ticks': sum(e['ticks'] for e in entries),
                    'clock_hz': {'numerator': FRAME_RATE.numerator, 'denominator': FRAME_RATE.denominator},
                    'clock_source': 'MAME F3 pixel clock 26.686 MHz / 4 / 432 / 262',
                    'draw_before_countdown_update': True}
        graphic_record(rom, graphic_id)
        entries.append({'index': index, 'rom_address': pointer,
                        'countdown': countdown, 'ticks': countdown + 1, 'graphic_id': graphic_id})
    raise ValueError('No sequence sentinel within bounded entry count')


def advance_sequence(sequence: dict, frame: int, countdown: int) -> tuple[int, int]:
    """State after one 0x228e2 update; the previous frame is drawn first."""
    if countdown != 0:
        return frame, (countdown - 1) & 0xFFFF
    following = frame + 1
    if following == len(sequence['entries']):
        if sequence['termination'] == 'loop_to_first':
            return 0, sequence['entries'][0]['countdown']
        return -1, 0
    if not 0 <= following < len(sequence['entries']):
        raise ValueError('Frame index is outside the sequence')
    return following, sequence['entries'][following]['countdown']


def render_graphic(rom: bytes, sprite_indices: bytes | memoryview, palette_dump: bytes,
                   graphic_id: int, *, render_word: int = 0, screen_flip: bool = True,
                   pen_mask: int = 63) -> tuple[dict, bytes]:
    record = graphic_record(rom, graphic_id)
    colors = decode_palette(palette_dump)
    indices = memoryview(sprite_indices)
    if not indices or len(indices) % 256:
        raise ValueError('Decoded sprite data must consist of complete 16x16 tiles')
    control = record['control']
    dynamic_bank = ((control & 255) + ((render_word & 255) << 2)) & 255
    flip_x = bool((control ^ render_word) & 0x8000)
    flip_y = bool((control ^ render_word) & 0x4000)
    tile_flip_x = bool(control & 0x100) ^ flip_x ^ screen_flip
    tile_flip_y = bool(control & 0x200) ^ flip_y ^ screen_flip
    width, height = record['width'], record['height']
    canvas = bytearray(width * height * 4)
    placements = []
    for column in range(record['columns']):
        for row in range(record['rows']):
            source_column = record['columns'] - 1 - column if flip_x else column
            source_row = record['rows'] - 1 - row if flip_y else row
            tile_id = record['tile_ids'][source_column * record['rows'] + source_row]
            dest_x = (record['columns'] - 1 - column if screen_flip else column) * 16
            dest_y = (record['rows'] - 1 - row if screen_flip else row) * 16
            sprite = {'tile_id': tile_id, 'palette_bank': dynamic_bank,
                      'flip_x': tile_flip_x, 'flip_y': tile_flip_y}
            tile = _tile_rgba(indices, sprite, pen_mask, colors)
            _put_tile(canvas, width, height, tile, dest_x, dest_y)
            placements.append({'tile_id': tile_id, 'x': dest_x, 'y': dest_y,
                               'flip_x': tile_flip_x, 'flip_y': tile_flip_y,
                               'tile_word_address': record['tile_list_address'] + 6
                               + (source_column * record['rows'] + source_row) * 2})
    offset_x = -(record['offset_x'] + width) if flip_x else record['offset_x']
    offset_y = -(record['offset_y'] + height) if flip_y else record['offset_y']
    left = -(offset_x + width) if screen_flip else offset_x
    top = -(offset_y + height) if screen_flip else offset_y
    return {**record, 'render_word': render_word, 'palette_bank': dynamic_bank,
            'screen_flip': screen_flip, 'pen_mask': pen_mask,
            'anchor_left': left, 'anchor_top': top, 'placements': placements}, bytes(canvas)


def _write_apng(path: Path, width: int, height: int,
                rgba_frames: list[bytes], ticks: list[int], loop: bool) -> None:
    if not rgba_frames or len(rgba_frames) != len(ticks):
        raise ValueError('Animation frames and durations differ')
    result = bytearray(b'\x89PNG\r\n\x1a\n')
    result.extend(_png_chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)))
    result.extend(_png_chunk(b'acTL', struct.pack('>II', len(rgba_frames), 0 if loop else 1)))
    serial = 0
    for index, (rgba, duration) in enumerate(zip(rgba_frames, ticks)):
        if len(rgba) != width * height * 4:
            raise ValueError('Animation frame dimensions differ')
        delay = (Fraction(duration, 1) / FRAME_RATE).limit_denominator(65535)
        control = struct.pack('>IIIIIHHBB', serial, width, height, 0, 0,
                              delay.numerator, delay.denominator, 0, 0)
        result.extend(_png_chunk(b'fcTL', control)); serial += 1
        rows = b''.join(b'\0' + rgba[y * width * 4:(y + 1) * width * 4] for y in range(height))
        compressed = zlib.compress(rows, 6)
        if index == 0:
            result.extend(_png_chunk(b'IDAT', compressed))
        else:
            result.extend(_png_chunk(b'fdAT', struct.pack('>I', serial) + compressed)); serial += 1
    result.extend(_png_chunk(b'IEND', b''))
    path.write_bytes(result)


def _export_clip(rom: bytes, sprite_indices: bytes, palette_dump: bytes,
                 sequence: dict, output_dir: Path, *, frame_offset: int = 0,
                 render_word: int = 0, screen_flip: bool = True, pen_mask: int = 63,
                 label: str | None = None) -> dict:
    rendered = [render_graphic(rom, sprite_indices, palette_dump,
                              (entry['graphic_id'] + frame_offset) & 65535,
                              render_word=render_word, screen_flip=screen_flip,
                              pen_mask=pen_mask) for entry in sequence['entries']]
    left = min(meta['anchor_left'] for meta, _ in rendered)
    top = min(meta['anchor_top'] for meta, _ in rendered)
    right = max(meta['anchor_left'] + meta['width'] for meta, _ in rendered)
    bottom = max(meta['anchor_top'] + meta['height'] for meta, _ in rendered)
    width, height = right - left, bottom - top
    if width > 2048 or height > 2048:
        raise ValueError('Animation exceeds bounded canvas')
    output_dir = Path(output_dir); output_dir.mkdir(parents=True, exist_ok=True)
    frames, metadata = [], []
    for index, (graphic, raw) in enumerate(rendered):
        rgba = bytearray(width * height * 4)
        x, y = graphic['anchor_left'] - left, graphic['anchor_top'] - top
        for row in range(graphic['height']):
            target = ((y + row) * width + x) * 4
            rgba[target:target + graphic['width'] * 4] = raw[row * graphic['width'] * 4:(row + 1) * graphic['width'] * 4]
        file = f'frame-{index:03d}.png'
        _write_rgba_png(output_dir / file, width, height, rgba)
        frames.append(bytes(rgba))
        metadata.append({**sequence['entries'][index], 'file': file, 'graphic': graphic,
                         'rgba_sha256': hashlib.sha256(rgba).hexdigest(),
                         'source_graphic_rgba_sha256': hashlib.sha256(raw).hexdigest()})
    _write_apng(output_dir / 'animation.png', width, height, frames,
                [entry['ticks'] for entry in sequence['entries']], sequence['termination'] == 'loop_to_first')
    sheet = bytearray(width * len(frames) * height * 4)
    for n, rgba in enumerate(frames):
        for y in range(height):
            dest = (y * width * len(frames) + n * width) * 4
            sheet[dest:dest + width * 4] = rgba[y * width * 4:(y + 1) * width * 4]
    _write_rgba_png(output_dir / 'contact-sheet.png', width * len(frames), height, sheet)
    title = label or f"ROM animation {sequence.get('address', sequence.get('routine_address')):#x}"
    result = {**sequence, 'label': title, 'frame_offset': frame_offset, 'render_word': render_word,
              'canvas': {'width': width, 'height': height, 'anchor_x': -left, 'anchor_y': -top},
              'frames': metadata, 'palette_sha256': hashlib.sha256(palette_dump).hexdigest(),
              'source': 'Original ROM frame-selection logic and composite tile lists',
              'status': 'Original frames and timing exported; runtime validation is recorded separately'}
    (output_dir / 'animation.json').write_text(json.dumps(result, indent=2) + '\n')
    title = html.escape(title)
    (output_dir / 'index.html').write_text(f'''<!doctype html><meta charset="utf-8"><title>{title}</title>
<style>body{{background:#121822;color:#e8edf5;font:17px/1.6 system-ui;margin:32px}}img{{image-rendering:pixelated;background:#243140;max-width:100%;height:auto}}a{{color:#8ac8ff}}</style>
<h1>{title}</h1><p>Original ROM frames and durations. {len(frames)} frames, {sequence['cycle_ticks']} game ticks per cycle.
Timing uses {float(FRAME_RATE):.6f} Hz. Metadata retains the exact tick counts.</p>
<img src="animation.png" width="{width * 3}" height="{height * 3}" alt="Original animation">
<p><a href="animation.json">Frame IDs, tile addresses, timing and anchors</a></p>
<h2>Every original frame</h2><img src="contact-sheet.png" alt="All recovered sequence frames">''', encoding='utf-8')
    return result


def export_sequence(rom: bytes, sprite_indices: bytes, palette_dump: bytes,
                    sequence_address: int, output_dir: Path, *, frame_offset: int = 0,
                    render_word: int = 0, screen_flip: bool = True, pen_mask: int = 63,
                    label: str | None = None) -> dict:
    return _export_clip(rom, sprite_indices, palette_dump, read_sequence(rom, sequence_address),
                        output_dir, frame_offset=frame_offset, render_word=render_word,
                        screen_flip=screen_flip, pen_mask=pen_mask, label=label)


def fielder_run_sequence(rom: bytes, direction: int) -> dict:
    """The ten-pose, two-tick running loop implemented at 0x1660c..0x16658."""
    if not 0 <= direction < 8:
        raise ValueError('Direction must be the quantized index 0..7')
    checks = {0x16612: '157c000200ad', 0x1661c: '0c2a000a00ac',
              0x1662c: '303c1bd4', 0x1663c: 'c3fc000a'}
    for address, expected in checks.items():
        data = bytes.fromhex(expected)
        if rom[address:address + len(data)] != data:
            raise ValueError(f'Animation instruction signature mismatch at {address:#x}')
    ticks = struct.unpack_from('>H', rom, 0x16614)[0]
    count = struct.unpack_from('>H', rom, 0x1661e)[0]
    base = struct.unpack_from('>H', rom, 0x1662e)[0]
    direction_stride = struct.unpack_from('>H', rom, 0x1663e)[0]
    entries = [{'index': i, 'graphic_id': base + direction * direction_stride + i,
                'countdown': ticks - 1, 'ticks': ticks,
                'frame_selector_address': 0x1662c} for i in range(count)]
    for entry in entries:
        graphic_record(rom, entry['graphic_id'])
    return {'routine_address': 0x1660c, 'frame_selector_address': 0x1662c,
            'duration_reset_address': 0x16612, 'frame_counter_offset': 0xac,
            'countdown_offset': 0xad, 'direction': direction,
            'direction_rule': '((actor.word[0x5e] low byte + 0x10) modulo 256) >> 5',
            'entries': entries, 'termination': 'loop_to_first',
            'cycle_ticks': count * ticks, 'counter_updates_before_draw': True,
            'clock_hz': {'numerator': FRAME_RATE.numerator, 'denominator': FRAME_RATE.denominator},
            'scope': 'Running animation path at 0x1660c, not every player movement path'}


def advance_fielder_run(phase: int, countdown: int, direction_angle: int) -> tuple[int, int, int]:
    """Readable equivalent of ROM 0x1660c..0x16648 for the byte-sized state."""
    if not 0 <= phase <= 255 or not 0 <= countdown <= 255 or not 0 <= direction_angle <= 255:
        raise ValueError('Run animation inputs must fit their byte-sized fields')
    if countdown == 0:
        countdown = 2
        phase = (phase + 1) & 255
        if phase < 128 and phase >= 10:  # Signed B.LT comparison in the original.
            phase = 0
    countdown = (countdown - 1) & 255
    direction = ((direction_angle + 0x10) & 255) >> 5
    return phase, countdown, 0x1bd4 + direction * 10 + phase


def export_fielder_run(rom: bytes, sprite_indices: bytes, palette_dump: bytes,
                       output_dir: Path, *, direction: int, render_word: int = 0,
                       screen_flip: bool = True, pen_mask: int = 63) -> dict:
    return _export_clip(rom, sprite_indices, palette_dump, fielder_run_sequence(rom, direction),
                        output_dir, render_word=render_word, screen_flip=screen_flip,
                        pen_mask=pen_mask,
                        label=f'Fielder running loop · direction {direction} · ROM routine 0x1660c')
