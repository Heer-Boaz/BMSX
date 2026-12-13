import csv
from fractions import Fraction
import gzip
import json
from pathlib import Path
import struct
import tempfile
import unittest
import wave

from powergoal.audio import (ADDRESS_MASK, BANK_WORDS, CLOCK_HZ, CommandRing,
                            SOUND_MAXIMUM, SOUND_TABLE, Voice, export_audio,
                            loop_mode, playback_rate, preview_voice,
                            recover_trace, sound_command_catalog, source_pcm,
                            source_window)


def small_region():
    region = bytearray(BANK_WORDS * 2)
    struct.pack_into('>5h', region, 0, 0, 1000, 2000, 3000, -1000)
    return bytes(region)


def onset(**changes):
    values = {'bank_register': 0, 'frequency': 1024, 'active_last': 31,
              'accumulator_raw_9': 0, 'start_raw_9': 0, 'end_raw_9': 2 * 512,
              'initial_direction': 'forward', 'loop_mode': 'none'}
    values.update(changes)
    return values


def capture(path, *, compressed=False):
    path.mkdir()
    with (path / 'initial-voices.csv').open('w', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(['voice', 'control', 'frequency', 'start', 'end', 'accumulator',
                         'lvol', 'rvol', 'k1', 'k2', 'bank', 'active_last'])
        for voice in range(32):
            writer.writerow([voice, 'F003', '0000', '00000000', '00000000', '00000000',
                             '8000', '8000', '0000', '0000', '0000', 31])
    writes = [(0x200002, 0x401), (0x200008, 0), (0x20000A, 1024),
              (0x200014, 0), (0x200016, 0), (0x200000, 0xF004), (0x200000, 0xF004)]
    target = path / ('writes.csv.gz' if compressed else 'writes.csv')
    opener = gzip.open if compressed else open
    with opener(target, 'wt', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(['event', 'kind', 'frame', 'seconds', 'pc', 'address', 'value', 'mask', 'page'])
        for index, (address, value) in enumerate(writes, 1):
            writer.writerow([index, 'es5505', 1000, 17.0, 'C1781A', f'{address:06X}',
                             f'{value:08X}', '0000FFFF', '00'])
    (path / 'complete.json').write_text(json.dumps({'events': len(writes)}))


class AudioTests(unittest.TestCase):
    def test_pitch_uses_integer_mame_clock_and_ignores_frequency_bit_zero(self):
        self.assertEqual(playback_rate(0x400), 29761)
        self.assertEqual(playback_rate(0x401), 29761)
        self.assertEqual(playback_rate(0x200), Fraction(29761, 2))
        self.assertEqual(playback_rate(0x400, 20), CLOCK_HZ // (16 * 21))
        with self.assertRaises(ValueError):
            playback_rate(1, 32)

    def test_register_masks_and_partial_writes(self):
        state = Voice()
        state.apply(2, 0xFFFF, 0xFFFF)
        state.apply(3, 0xFFFF, 0xFFFF)
        self.assertEqual(state.pair(2), 0x1FFFFFE0)
        state.apply(3, 0, 0xFF00)
        self.assertEqual(state.pair(2), 0x1FFF00E0)
        state.apply(8, 0xABCD, 0xFFFF)
        self.assertEqual(state.registers[8], 0xAB00)
        state.apply(10, 0xFFFF, 0xFFFF, 4)
        state.apply(11, 0xFFFF, 0xFFFF, 5)
        self.assertEqual(state.accumulator_write_mask, ADDRESS_MASK)
        self.assertEqual(state.last_accumulator_event, 5)

    def test_bank_mask_pcm_sign_and_byte_order(self):
        region = bytearray(4 * BANK_WORDS * 2)
        offset = 3 * BANK_WORDS * 2 + 20
        struct.pack_into('>4h', region, offset, -32768, -256, 0, 32512)
        self.assertEqual(source_pcm(bytes(region), 7, 10, 13),
                         struct.pack('<4h', -32768, -256, 0, 32512))
        with self.assertRaises(ValueError):
            source_pcm(bytes(region), 0, 0, BANK_WORDS)

    def test_attack_and_bidirectional_loop_are_included_in_source_window(self):
        self.assertEqual(source_window(onset(accumulator_raw_9=2*512, start_raw_9=5*512,
                                            end_raw_9=9*512, loop_mode='forward')), (2, 9))
        self.assertEqual(source_window(onset(accumulator_raw_9=8*512, start_raw_9=3*512,
                                            end_raw_9=9*512, loop_mode='bidirectional')), (3, 9))
        self.assertEqual(loop_mode(0x10), 'none')
        self.assertEqual(loop_mode(0x18), 'bidirectional')

    def test_fractional_pitch_interpolation_and_inclusive_end(self):
        pcm, rate, capped = preview_voice(small_region(), onset(frequency=512))
        self.assertEqual(rate, 29761)
        self.assertEqual(struct.unpack('<5h', pcm), (0, 500, 1000, 1500, 2000))
        self.assertFalse(capped)

    def test_forward_loop_preserves_crossing_overshoot(self):
        pcm, _, capped = preview_voice(small_region(), onset(start_raw_9=512,
            end_raw_9=3*512, loop_mode='forward'), seconds=8/29761)
        self.assertEqual(struct.unpack('<8h', pcm), (0, 1000, 2000, 3000, 2000, 3000, 2000, 3000))
        self.assertTrue(capped)

    def test_bidirectional_loop_reflects_overshoot(self):
        pcm, _, _ = preview_voice(small_region(), onset(start_raw_9=512,
            end_raw_9=3*512, loop_mode='bidirectional'), seconds=8/29761)
        self.assertEqual(struct.unpack('<8h', pcm), (0, 1000, 2000, 3000, 2000, 1000, 2000, 3000))

    def test_ring_big_endian_masks_and_wrap(self):
        ring = CommandRing()
        ring.cursor, ring.producer_word = 1022, 2044
        for offset, byte in zip((1022, 1023, 0, 1), (4, 0x86, 0x10, 0x70)):
            shift = 24 - (offset & 3) * 8
            ring.apply(0xC00000 + (offset & ~3), byte << shift, 255 << shift)
        packets = ring.apply(0xC00480, 4 << 16, 0xFFFF0000)
        self.assertEqual(packets[0]['packet_hex'], '04861070')
        self.assertEqual(packets[0]['ring_offset'], 1022)
        self.assertEqual(ring.cursor, 2)
        self.assertEqual(ring.apply(0xC00480, 4 << 16, 0xFFFF0000), [])

    def test_ring_rejects_malformed_length(self):
        with self.assertRaises(ValueError):
            CommandRing().apply(0xC00480, 4 << 16, 0xFFFF0000)

    def test_sound_table_dispatch_formats(self):
        program = bytearray(0x100000)
        struct.pack_into('>H', program, SOUND_MAXIMUM, 208)
        direct, sequence, explicit = 0xEC300, 0xEC310, 0xEC320
        program[direct:direct + 8] = bytes([2, 1, 0x7E, 2, 0x40, 0x46, 0x1B, 7])
        program[sequence:sequence + 3] = bytes([0, 0x10, 0x70])
        program[explicit:explicit + 5] = bytes([3, 3, 3, 0x20, 5])
        for index in range(209):
            struct.pack_into('>I', program, SOUND_TABLE + index*4,
                             sequence if index == 0 else explicit if index == 1 else direct)
        result = sound_command_catalog(bytes(program))
        self.assertEqual(result['records'][0]['start_packets'], ['038110', '04861070'])
        self.assertEqual(result['records'][1]['start_packets'], ['032005'])
        self.assertEqual(result['records'][2]['start_packets'], ['068d01024046', '068e01021b7e'])
        self.assertEqual(result['records'][2]['stop_countdown_ticks'], 420)

    def test_trace_distinguishes_new_accumulator_from_control_ack(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary) / 'capture'
            capture(directory, compressed=True)
            result = recover_trace(directory)
            self.assertEqual(result['classification_counts'],
                             {'programmed_voice_start': 1, 'running_control_without_new_accumulator': 1})
            self.assertEqual(result['onsets'][0]['frequency'], 1024)
            self.assertEqual(result['onsets'][0]['end_raw_9'], 1024)

    def test_export_contains_original_words_and_rejects_overwrite(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            capture(root / 'capture')
            (root / 'region.bin').write_bytes(small_region())
            result = export_audio(root / 'region.bin', [root / 'capture'], root / 'output')
            self.assertEqual(result['waveform_count'], 1)
            record = result['waveforms'][0]
            with wave.open(str(root / 'output' / record['pcm'])) as stream:
                self.assertEqual(stream.getframerate(), 29761)
                self.assertEqual(stream.readframes(3), struct.pack('<3h', 0, 1000, 2000))
            self.assertIsNone(record['recording_rate'])
            with self.assertRaises(FileExistsError):
                export_audio(root / 'region.bin', [root / 'capture'], root / 'output')


if __name__ == '__main__':
    unittest.main()
