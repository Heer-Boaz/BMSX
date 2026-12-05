import ctypes
from fractions import Fraction
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import unittest

from powergoal.animations import (FRAME_RATE, _write_apng, advance_fielder_run,
                                 advance_sequence, graphic_record, read_sequence,
                                 render_graphic)


def fixture_rom():
    rom = bytearray(0x100000)
    struct.pack_into('>HbbI', rom, 0x80008, 0x300, -16, -16, 0xa0000)
    struct.pack_into('>HHH2H', rom, 0xa0000, 1, 0, 2, 1, 2)
    struct.pack_into('>HbbI', rom, 0x80010, 0x300, -8, -16, 0xa0010)
    struct.pack_into('>HHHH', rom, 0xa0010, 0, 0, 1, 2)
    struct.pack_into('>6H', rom, 0x5000, 2, 1, 4, 2, 0xffff, 0xffff)
    return bytes(rom)


class AnimationTests(unittest.TestCase):
    def test_graphic_layout_dimensions_and_column_order(self):
        record = graphic_record(fixture_rom(), 1)
        self.assertEqual((record['columns'], record['rows']), (2, 1))
        self.assertEqual(record['tile_ids'], [1, 2])
        self.assertEqual(record['record_address'], 0x80008)
        self.assertEqual(record['tile_list_address'], 0xa0000)

    def test_graphic_render_palette_anchor_and_screen_flip(self):
        palette = bytearray(32768)
        palette[0x1001*4:0x1001*4+4] = bytes([0, 255, 0, 0])
        palette[0x1002*4:0x1002*4+4] = bytes([0, 0, 255, 0])
        indices = bytes(256) + bytes([1])*256 + bytes([2])*256
        meta, rgba = render_graphic(fixture_rom(), indices, palette, 1)
        self.assertEqual((meta['anchor_left'], meta['anchor_top']), (-16, 0))
        self.assertEqual(rgba[:4], bytes([0, 255, 0, 255]))
        self.assertEqual(rgba[16*4:17*4], bytes([255, 0, 0, 255]))

    def test_sequence_duration_and_loop_sentinel(self):
        seq = read_sequence(fixture_rom(), 0x5000)
        self.assertEqual([e['ticks'] for e in seq['entries']], [3, 5])
        self.assertEqual(seq['cycle_ticks'], 8)
        state = (0, 2)
        drawn = []
        for _ in range(8):
            drawn.append(state[0])
            state = advance_sequence(seq, *state)
        self.assertEqual(drawn, [0, 0, 0, 1, 1, 1, 1, 1])
        self.assertEqual(state, (0, 2))

    def test_terminal_sentinel_sets_caller_visible_flag(self):
        rom = bytearray(fixture_rom())
        struct.pack_into('>HH', rom, 0x5008, 0, 0)
        seq = read_sequence(rom, 0x5000)
        self.assertEqual(advance_sequence(seq, 1, 0), (-1, 0))
        self.assertEqual(seq['termination'], 'terminal_flag')

    def test_running_cycle_and_direction_rounding(self):
        phase, countdown = 9, 0
        seen = []
        for _ in range(20):
            phase, countdown, graphic = advance_fielder_run(phase, countdown, 224)
            seen.append(graphic)
        self.assertEqual(seen, [0x1c1a + p for p in range(10) for _ in range(2)])
        self.assertEqual((phase, countdown), (9, 0))
        self.assertEqual(advance_fielder_run(0, 1, 255)[2], 0x1bd4)
        self.assertEqual(advance_fielder_run(0, 1, 15)[2], 0x1bd4)
        self.assertEqual(advance_fielder_run(0, 1, 16)[2], 0x1bde)

    @unittest.skipUnless(shutil.which('cc'), 'A C compiler is needed for the C equivalence check')
    def test_c_python_agreement_for_all_phase_bytes_and_selected_timers(self):
        class State(ctypes.Structure):
            _fields_ = [('phase', ctypes.c_uint8), ('countdown', ctypes.c_uint8)]
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp) / 'animation.so'
            subprocess.run(['cc', '-shared', '-fPIC', '-std=c99', '-O2',
                            str(root / 'logic/recovered_animation.c'), '-o', str(lib)], check=True)
            native = ctypes.CDLL(str(lib))
            fn = native.powergoal_run_animation_tick
            fn.argtypes = [ctypes.POINTER(State), ctypes.c_uint8]
            fn.restype = ctypes.c_uint16
            for phase in range(256):
                for countdown in (0, 1, 255):
                    for angle in range(256):
                        state = State(phase, countdown)
                        graphic = fn(ctypes.byref(state), angle)
                        self.assertEqual((state.phase, state.countdown, graphic),
                                         advance_fielder_run(phase, countdown, angle))

    def test_apng_carries_real_tick_durations(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'animation.png'
            _write_apng(path, 1, 1, [bytes([255, 0, 0, 255]), bytes([0, 255, 0, 255])], [2, 3], True)
            data = path.read_bytes(); p = 8; controls = []
            while p < len(data):
                size = struct.unpack_from('>I', data, p)[0]
                tag = data[p+4:p+8]; payload = data[p+8:p+8+size]
                if tag == b'acTL':
                    self.assertEqual(struct.unpack('>II', payload), (2, 0))
                if tag == b'fcTL':
                    controls.append(struct.unpack('>IIIIIHHBB', payload))
                p += size + 12
            self.assertEqual(len(controls), 2)
            for control, ticks in zip(controls, (2, 3)):
                self.assertLess(abs(float(Fraction(control[5], control[6]) - Fraction(ticks, 1)/FRAME_RATE)), 1e-8)


if __name__ == '__main__':
    unittest.main()
