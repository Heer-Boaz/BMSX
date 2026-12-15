import struct
import unittest

from powergoal.walk_animations import advance_walk, constant_walk_sequence, family_metadata


def fixture_rom():
    rom = bytearray(0x20000)
    struct.pack_into('>4H', rom, 0x156ca, 0xabe, 0xdf2, 0x1381, 0x1980)
    struct.pack_into('>4H', rom, 0x159cc, 0xb16, 0xe42, 0x13e9, 0x19d8)
    struct.pack_into('>4H', rom, 0x159c4, 0xb36, 0xe62, 0x1409, 0x19f8)
    struct.pack_into('>3H', rom, 0x15332, 0xbd4, 0x14dc, 0x14dc)
    struct.pack_into('>4H', rom, 0x15500, 0xb96, 0xe92, 0x146e, 0x1a58)
    struct.pack_into('>4H', rom, 0x15508, 0x1e51, 0x1f29, 0x21e8, 0x224a)
    struct.pack_into('>4H', rom, 0x15564, 0x8de, 0xcda, 0x1126, 0x17d8)
    struct.pack_into('>4H', rom, 0x155c4, 0x94a, 0xcf2, 0x11b9, 0x185d)
    struct.pack_into('>5H', rom, 0x15af8, 1, 1, 1, 2, 0xffff)
    struct.pack_into('>7H', rom, 0x15b02, 2, 6, 4, 4, 4, 4, 0xffff)
    return bytes(rom)


class WalkAnimationTests(unittest.TestCase):
    def test_slow_and_negative_speeds_have_one_unit_minimum(self):
        for speed in (0, 8, 9, 10, 15, 0x8000, 0xffff):
            self.assertEqual(advance_walk(37, speed, 128, 0x1381, 80, 0, 0),
                             (38, 0x13a5, 0, 0))

    def test_cycle_discards_overshoot_and_word_addition_wraps(self):
        self.assertEqual(advance_walk(78, 28, 128, 0x1381, 80, 0x40, 0x28),
                         (0, 0x1385, 0, 0x65))
        self.assertEqual(advance_walk(0xffff, 10, 128, 0x1381, 80, 0, 0),
                         (0, 0x1385, 0, 0))

    def test_step_sound_is_edge_gated_and_uses_bit_six(self):
        self.assertEqual(advance_walk(39, 8, 128, 0x1381, 80, 0x40, 0),
                         (40, 0x13ad, 40, 0x66))
        self.assertEqual(advance_walk(40, 8, 128, 0x1381, 80, 0x40, 40),
                         (41, 0x13ad, 40, 0))
        self.assertEqual(advance_walk(39, 8, 128, 0x1381, 80, 0xbf, 0),
                         (40, 0x13ad, 0, 0))

    def test_direction_rounding_changes_only_the_low_byte(self):
        self.assertEqual(advance_walk(0, 10, 255, 0x1381, 80, 0, 0)[1], 0x1381)
        self.assertEqual(advance_walk(0, 10, 16, 0x1381, 80, 0, 0)[1], 0x1382)
        self.assertEqual(advance_walk(0, 10, 0xffff, 0x1381, 80, 0, 0)[1], 0x1b79)

    def test_original_table_layouts_and_dbra_durations(self):
        families = family_metadata(fixture_rom())
        self.assertEqual(families['walk']['bases'], [0xabe, 0xdf2, 0x1381, 0x1980])
        self.assertEqual(families['kick_charge']['ticks'], [2, 2, 2, 3])
        self.assertEqual(families['kick_followthrough']['ticks'], [3, 7, 5, 5, 5, 5])
        self.assertEqual(families['turn']['bases'], [0xbd4, 0x14dc, 0x14dc])
        self.assertEqual(families['turn']['ticks'], [3, 3, 3, 3])
        self.assertEqual(families['turn']['facing_source_offset'], 0x98)
        self.assertEqual(families['idle_cycle']['ticks'], [19, 19])
        self.assertEqual(families['idle_near_ball']['ticks'], [17, 17, 17])
        self.assertTrue(families['idle_still']['hold_until_state_change'])

    def test_fixed_speed_examples_derive_variable_pose_durations(self):
        sequence = constant_walk_sequence(fixture_rom(), lod=2, direction=4, speed=28)
        self.assertEqual(sequence['cycle_ticks'], 27)
        self.assertEqual([e['ticks'] for e in sequence['entries']], [3, 3, 2, 3, 3, 2, 3, 3, 2, 3])
        self.assertEqual([e['graphic_id'] for e in sequence['entries']],
                         [0x1385 + 8 * pose for pose in range(10)])
        faster = constant_walk_sequence(fixture_rom(), lod=2, direction=4, speed=32)
        self.assertEqual([e['ticks'] for e in faster['entries']], [2] * 10)

    def test_invalid_input_and_sequence_sentinel_are_rejected(self):
        with self.assertRaises(ValueError):
            advance_walk(-1, 10, 0, 0x1381, 80, 0, 0)
        rom = bytearray(fixture_rom())
        struct.pack_into('>H', rom, 0x15b00, 0)
        with self.assertRaises(ValueError):
            family_metadata(rom)


if __name__ == '__main__':
    unittest.main()
