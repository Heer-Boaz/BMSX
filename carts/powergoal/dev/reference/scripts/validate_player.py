#!/usr/bin/env python3
"""Compare recovered player control with the original Power Goal M68020 code.

Small routines run unmodified. Coroutine tests replace only declared renderer,
sound, effect-allocation and scheduler boundaries, recording their arguments.
They execute the actual controller, movement, charge, release and kick bytes.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import random
import re
import struct
import subprocess
import tempfile
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT = Path(__file__).resolve().parents[1]
RAM = 0x400000
SIZE = 0x20000
ACTOR = 0x4123c8
TEAM = 0x4139c8
BALL = 0x413b48
STACK = 0x417000
RETURN = 0xff000
SHA = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'


class Input(C.Structure):
    _fields_ = [(name, C.c_uint8) for name in ('previous', 'current', 'pressed', 'released')]


class Effect(C.Structure):
    _fields_ = [('requested', C.c_uint8)] + [(name, C.c_uint16) for name in ('kind', 'x', 'y', 'height', 'angle')]


class State(C.Structure):
    _fields_ = [('external_entry', C.c_uint32)] + [(name, C.c_uint16) for name in ('phase', 'sequence_index', 'remaining', 'reserved')]


class Events(C.Structure):
    _fields_ = [('external_entry', C.c_uint32), ('render_table', C.c_uint32)] + [
        (name, C.c_uint16) for name in ('pose_offset', 'render_x', 'render_y', 'render_facing')
    ] + [('sound_commands', C.c_uint16 * 2)] + [(name, C.c_uint8) for name in (
        'sound_count', 'kicked', 'rendering', 'reserved')] + [('effect', Effect)]


def put16(b, address, value):
    struct.pack_into('>H', b, address - RAM, value & 65535)


def put32(b, address, value):
    struct.pack_into('>I', b, address - RAM, value & 0xffffffff)


def word(b, address):
    return struct.unpack_from('>H', b, address - RAM)[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--captures', type=Path, default=ROOT / 'captures')
    args = parser.parse_args()
    args.captures = args.captures.resolve()
    import unicorn as U
    from unicorn import m68k_const as K
    rom = args.program.read_bytes()[:0x100000]
    if hashlib.sha256(rom).hexdigest() != SHA:
        raise ValueError('This validator requires the reconstructed Power Goal 2.5O program')
    q14 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x228a))
    atan = (C.c_uint8 * 513).from_buffer_copy(rom[0x2bcc2:0x2bec3])
    rng = random.Random(0x9514c44)
    captured = (args.captures / 'player-control-001/control-before-workram.bin').read_bytes()
    uc = U.Uc(U.UC_ARCH_M68K, U.UC_MODE_BIG_ENDIAN)
    uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0, 0x100000)
    uc.mem_write(0, rom)
    uc.mem_map(RAM, SIZE)
    # These are separately observed output boundaries, never controller logic.
    uc.mem_write(0x1886, bytes.fromhex('4e75'))
    uc.mem_write(0x52be, bytes.fromhex('70014e75'))
    stops = set()
    events = []
    writes = []
    bad = []
    permitted = []
    counts = {}
    write_counts = {}
    event_counts = {}
    chain_mode = False
    instructions = 0

    def reg(name):
        return uc.reg_read(getattr(K, 'UC_M68K_REG_' + name))

    def guest_word(address):
        return int.from_bytes(uc.mem_read(address, 2), 'big')

    def code_hook(u, address, size, data):
        nonlocal instructions
        instructions += 1
        if address in stops:
            u.emu_stop()
            return
        if address == 0x1886:
            events.append(('sound', guest_word(reg('A7') + 4)))
        elif address == 0x52be:
            a = reg('A2')
            events.append(('effect', reg('D0') & 65535, reg('D2') & 65535,
                           reg('D3') & 65535, reg('D4') & 65535, guest_word(a + 0x5c)))
        elif chain_mode:
            a = reg('A2')
            if address == 0x17368:
                events.append(('render', reg('A3'), reg('D5') & 65535,
                               reg('D2') & 65535, reg('D3') & 65535, guest_word(a + 0x5e)))
            elif address == 0x179d0:
                events.append(('render', reg('A3'), reg('D5') & 65535,
                               guest_word(a + 6), guest_word(a + 8), guest_word(a + 0x5e)))
            elif address == 0x172e2:
                events.append(('render', 0x15332, reg('D7') & 65535,
                               reg('D2') & 65535, reg('D3') & 65535, guest_word(a + 0x98)))
            elif address == 0x15700:
                events.append(('render', 0, 0, guest_word(a + 6), guest_word(a + 8), guest_word(a + 0x5e)))

    def write_hook(u, access, address, size, value, data):
        writes.append((address, size))
        if not any(lo <= address and address + size <= hi for lo, hi in permitted):
            bad.append((address, size))
            u.emu_stop()

    uc.hook_add(U.UC_HOOK_CODE, code_hook)
    uc.hook_add(U.UC_HOOK_MEM_WRITE, write_hook)
    stack = [(STACK - 128, STACK)]

    def begin(ram, registers=()):
        uc.mem_write(RAM, bytes(ram))
        uc.mem_write(STACK, RETURN.to_bytes(4, 'big'))
        uc.reg_write(K.UC_M68K_REG_SR, 0x2000)
        for i in range(8):
            uc.reg_write(getattr(K, 'UC_M68K_REG_D' + str(i)), 0)
            uc.reg_write(getattr(K, 'UC_M68K_REG_A' + str(i)), 0)
        uc.reg_write(K.UC_M68K_REG_A2, ACTOR)
        uc.reg_write(K.UC_M68K_REG_A5, 0x410000)
        uc.reg_write(K.UC_M68K_REG_A6, STACK)
        uc.reg_write(K.UC_M68K_REG_A7, STACK)
        for key, value in dict(registers).items():
            uc.reg_write(getattr(K, 'UC_M68K_REG_' + key), value)

    def compare(name, expected, expected_events=(), return16=None, mask_stack=(STACK - 128, STACK + 4)):
        if bad:
            raise AssertionError((name, 'unexpected executed write', bad, hex(reg('PC'))))
        actual = bytes(uc.mem_read(RAM, SIZE))
        wanted = bytearray(bytes(expected))
        lo, hi = mask_stack
        wanted[lo - RAM:hi - RAM] = actual[lo - RAM:hi - RAM]
        if wanted != actual:
            differences = [(hex(i + RAM), x, y) for i, (x, y) in enumerate(zip(wanted, actual)) if x != y]
            raise AssertionError((name, counts.get(name, 0), 'RAM', differences[:24]))
        if list(expected_events) != events:
            raise AssertionError((name, counts.get(name, 0), 'events', expected_events, events))
        if return16 is not None and (reg('D0') & 65535) != return16:
            raise AssertionError((name, 'D0.w', hex(reg('D0')), hex(return16)))
        counts[name] = counts.get(name, 0) + 1
        write_counts[name] = write_counts.get(name, 0) + len(writes)
        event_counts[name] = event_counts.get(name, 0) + len(events)

    def run(name, entry, ram, expected, registers=(), expected_events=(), return16=None, endpoints=(RETURN,)):
        begin(ram, registers)
        writes.clear(); events.clear(); bad.clear()
        stops.clear(); stops.update(endpoints)
        uc.emu_start(entry, RETURN, count=4000)
        if reg('PC') not in endpoints:
            raise AssertionError((name, 'did not reach boundary', hex(reg('PC')), bad))
        compare(name, expected, expected_events, return16)
        return reg('PC')

    def initial():
        ram = bytearray(captured)
        ram[ACTOR - RAM:ACTOR - RAM + 256] = bytes(256)
        ram[ACTOR - RAM] = 2
        ram[ACTOR - RAM + 1] = 0x81
        for offset, value in ((6, 0), (8, 0x1000), (0x40, 30), (0x42, 28), (0x44, 12),
                              (0x5c, 0x80), (0x5e, 0x80), (0x62, 3), (0x6e, 0),
                              (0x72, 0x600), (0x78, 0xffff), (0x80, 0xffff), (0xb0, 0x200)):
            put16(ram, ACTOR + offset, value)
        put32(ram, ACTOR + 0x28, 0xffffff00)
        put32(ram, ACTOR + 0x66, TEAM)
        put32(ram, ACTOR + 0x6a, 0x413c48)
        put32(ram, 0x413c50, ACTOR)
        put32(ram, 0x411b8a, ACTOR)
        ram[TEAM - RAM + 0x17] = 0
        ram[0xf7b5] = 0
        put16(ram, 0x411ff6, 5)
        put16(ram, 0x410090, 0)
        put16(ram, 0x410126, 0)
        put16(ram, 0x40fc4a, 0)
        return ram

    def centered_camera(ram, x, y):
        put16(ram, 0x408144, (x & 65535) >> 4)
        put16(ram, 0x40813c, ((y & 65535) >> 4) - 16)
        for address, value in ((0x40fc4c, 0), (0x40fc4e, 0), (0x40fc20, 0x200),
                               (0x40fc24, 0), (0x40fc28, 0), (0x40fc2c, 0x20)):
            put16(ram, address, value)
        for row in range(224):
            put32(ram, 0x40f820 + row * 4, 0x10000)

    def effect_events(effect):
        return [('effect', effect.kind, effect.x, effect.y, effect.height, effect.angle)] if effect.requested else []

    sources = [ROOT / 'logic' / name for name in ('recovered_player.c', 'recovered_geometry.c',
               'recovered_ball_control.c', 'recovered_movement.c')]
    source_hashes = source_snapshot(ROOT, sources, __file__)
    with tempfile.TemporaryDirectory() as temporary:
        library = Path(temporary) / 'player.so'
        subprocess.run(['cc', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-shared', '-fPIC',
                        *map(str, sources), '-o', str(library)], check=True)
        lib = C.CDLL(str(library))
        ptr = C.POINTER(C.c_uint8)
        tab = C.POINTER(C.c_int16)
        for name in ('powergoal_decode_player_direction',):
            getattr(lib, name).argtypes = [ptr, C.c_uint32]
            getattr(lib, name).restype = None
        lib.powergoal_latch_player_inputs.argtypes = [ptr, C.c_uint32]
        lib.powergoal_latch_player_inputs.restype = C.c_uint32
        lib.powergoal_player_facing.argtypes = [ptr, C.c_uint32, C.c_uint16]
        lib.powergoal_player_facing.restype = None
        for name in ('powergoal_move_field_player', 'powergoal_move_and_turn_player'):
            getattr(lib, name).argtypes = [ptr, C.c_uint32, tab]
            getattr(lib, name).restype = None
        lib.powergoal_update_player_speed.argtypes = [ptr, C.c_uint32, C.POINTER(Effect)]
        lib.powergoal_update_player_speed.restype = C.c_uint16
        lib.powergoal_player_shot_angle.argtypes = [ptr, C.c_uint32, C.c_uint16, ptr]
        lib.powergoal_player_shot_angle.restype = C.c_uint16
        lib.powergoal_player_tick.argtypes = [ptr, C.c_uint32, C.POINTER(Input), C.POINTER(State), tab, ptr]
        lib.powergoal_player_tick.restype = Events

        permitted[:] = [(ACTOR + 0x28, ACTOR + 0x2c)]
        for case in range(256):
            ram = initial()
            put32(ram, 0x413c48, rng.getrandbits(32))
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram)
            assert lib.powergoal_latch_player_inputs(native, 0x413c48) == ACTOR
            run('input_latch', 0x2c1bc, ram, native, {'A0': 0x413c48, 'A3': ACTOR}, endpoints=(0x2c1c0,))
        permitted[:] = [(ACTOR + 0x5c, ACTOR + 0x5e)]
        for input_word in range(256):
            ram = initial()
            put16(ram, ACTOR + 0x28, input_word | (rng.randrange(256) << 8))
            put16(ram, ACTOR + 0x5c, rng.getrandbits(16))
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram)
            lib.powergoal_decode_player_direction(native, ACTOR)
            run('direction', 0x14d14, ram, native)
        permitted[:] = [(ACTOR + 0x5e, ACTOR + 0x60)]
        facing_cases = [(desired, old) for desired in range(256) for old in range(0, 256, 8)]
        facing_cases += [(rng.getrandbits(16), rng.getrandbits(16)) for _ in range(512)]
        for desired, old in facing_cases:
            ram = initial(); put16(ram, ACTOR + 0x5e, old)
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram)
            lib.powergoal_player_facing(native, ACTOR, desired)
            run('facing', 0x170b0, ram, native, {'D0': desired})

        permitted[:] = stack + [(ACTOR + 4, ACTOR + 10), (ACTOR + 0x5e, ACTOR + 0x60)]
        motion_cases = [(angle, speed, rng.getrandbits(16), rng.getrandbits(16), False)
                        for angle in range(256) for speed in (0, 1, 8, 30, 0x7fff, 0x8000, 0xffff)]
        for x in (0, 0x1c03, 0x1c04, 0x1ca0, 0x1ca1, 0x1d00, 0x1d01, 0x1d20, 0x1d21, 0x1d3f, 0x1d40, 0x8000):
            for y in (0xff, 0x100, 0xcc0, 0xcc1, 0xd00, 0xd01, 0xd3f, 0xd40, 0x12c0, 0x12c1,
                      0x12ff, 0x1300, 0x133f, 0x1340, 0x1fc0, 0x1fc1):
                for sign in (-1, 1):
                    motion_cases.append((rng.randrange(256), 0, x * sign, y, True))
        motion_cases += [(rng.getrandbits(16), rng.getrandbits(16), rng.getrandbits(16), rng.getrandbits(16),
                          bool(case % 2)) for case in range(512)]
        for number, (angle, speed, x, y, center) in enumerate(motion_cases):
            ram = initial()
            for offset, value in ((0x5c, angle), (0x5e, rng.randrange(256)), (0x88, speed), (6, x), (8, y)):
                put16(ram, ACTOR + offset, value)
            if center:
                centered_camera(ram, x, y)
            if number % 11 == 0:
                ram[0x10126] = 1
            elif number % 11 == 1:
                put16(ram, 0x40fc4a, 1)
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram)
            function = lib.powergoal_move_field_player if number % 2 else lib.powergoal_move_and_turn_player
            entry = 0x16f38 if number % 2 else 0x16f30
            function(native, ACTOR, q14)
            run('field_movement', entry, ram, native, return16=None)

        permitted[:] = stack + [(ACTOR + 0x62, ACTOR + 0x64), (ACTOR + 0x88, ACTOR + 0x8a)]
        speed_cases = []
        for moving in (False, True):
            for possession in (False, True):
                for speed in (0, 1, 11, 12, 13, 27, 28, 29, 30, 31, 40, 0x7fff, 0x8000, 0xffff):
                    for edge in (False, True):
                        speed_cases.append((moving, possession, speed, 30, 28, 12, edge))
        speed_cases += [(bool(rng.randrange(2)), bool(rng.randrange(2)), rng.getrandbits(16),
                         rng.getrandbits(16), rng.getrandbits(16), rng.getrandbits(16), bool(rng.randrange(2)))
                        for _ in range(1024)]
        for number, (moving, possession, speed, free_cap, carrying_cap, floor, edge) in enumerate(speed_cases):
            ram = initial()
            ram[ACTOR - RAM + 1] |= 0x40 if possession else 0
            ram[ACTOR - RAM + 0x29] = 0xf7 if moving else 0xff
            ram[ACTOR - RAM + 0x2a] = 0xbf if edge else 0xff
            for offset, value in ((0x88, speed), (0x40, free_cap), (0x42, carrying_cap), (0x44, floor),
                                  (0x62, number % 4), (0x6e, 0xffff if number % 17 == 0 else number % 4)):
                put16(ram, ACTOR + offset, value)
            put16(ram, 0x411ff6 + number % 4 * 2, 5 if number % 3 else 4)
            ram[0xf7b5] = 8 if number % 5 == 0 else 0
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram); effect = Effect()
            moving_path = lib.powergoal_update_player_speed(native, ACTOR, C.byref(effect))
            endpoint = run('speed', 0x14c4c, ram, native, expected_events=effect_events(effect), endpoints=(0x14ca2, 0x14cd4))
            if bool(moving_path) != (endpoint == 0x14ca2):
                raise AssertionError('Stationary branch selection differs')

        permitted[:] = stack
        aim_cases = []
        for reflected in (0, 1):
            for angle in range(256):
                for x, y in ((0x1200, 0xd00), (0x1bff, 0x1300), (0x11ff, 0x1000), (0x1c00, 0x1000)):
                    aim_cases.append((reflected, angle, x if reflected else -x, y))
        aim_cases += [(rng.randrange(2), rng.getrandbits(16), rng.getrandbits(16), rng.getrandbits(16)) for _ in range(1024)]
        for reflected, angle, x, y in aim_cases:
            ram = initial(); ram[TEAM - RAM + 0x17] = reflected
            ram[0xe860] = rng.randrange(256); put16(ram, ACTOR + 6, x); put16(ram, ACTOR + 8, y)
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram)
            result = lib.powergoal_player_shot_angle(native, ACTOR, angle, atan)
            run('shot_angle', 0x303ba, ram, native, {'D0': angle}, return16=result)

        # Run real coroutine continuations. The ordinary renderer boundary has
        # a synthetic JSR yield/RTS, preserving the original controller's call
        # stack and update order while excluding graphics/hardware state.
        for address in (0x974, 0xb7e, 0x17368, 0x179d0, 0x172e2):
            uc.mem_write(address, bytes.fromhex('4e75'))
        uc.mem_write(0x15700, bytes.fromhex('4eb809744e75'))
        chain_mode = True
        actor_spans = [(ACTOR + lo, ACTOR + hi) for lo, hi in (
            (0, 2), (4, 12), (0x28, 0x2c), (0x3e, 0x40), (0x58, 0x64), (0x88, 0x9a),
            (0x9e, 0xa0), (0xa4, 0xa6), (0xaa, 0xae), (0xb0, 0xb2))]
        permitted[:] = stack + actor_spans + [(BALL, BALL + 1), (BALL + 6, BALL + 12),
            (BALL + 0x20, BALL + 0x26), (BALL + 0x28, BALL + 0x2a), (BALL + 0x2c, BALL + 0x30),
            (BALL + 0x3c, BALL + 0x40), (BALL + 0x82, BALL + 0x83), (0x410836, 0x410838),
            (0x412eb8, 0x412eba), (0x4139b8, 0x4139ba)]
        chain_receipts = []

        def native_events(out):
            result = effect_events(out.effect)
            result += [('sound', out.sound_commands[i]) for i in range(out.sound_count)]
            if out.rendering:
                result.append(('render', out.render_table, out.pose_offset, out.render_x, out.render_y, out.render_facing))
            return result

        def chain(label, ram, samples):
            begin(ram)
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram)
            state = State()
            pc = 0x14bf0
            previous = 0xff
            kick_ticks = []
            tables = set()
            for tick, sample in enumerate(samples):
                input_state = Input(previous, sample, sample | ((~previous) & 255), sample & ((~previous) & 255))
                previous = sample
                uc.mem_write(ACTOR + 0x28, bytes(input_state))
                out = lib.powergoal_player_tick(native, ACTOR, C.byref(input_state), C.byref(state), q14, atan)
                if out.external_entry:
                    raise AssertionError((label, tick, 'unexpected external native state', hex(out.external_entry)))
                writes.clear(); events.clear(); bad.clear(); stops.clear(); stops.add(0x974)
                uc.emu_start(pc, RETURN, count=5000)
                if reg('PC') != 0x974:
                    raise AssertionError((label, tick, 'no original yield', hex(reg('PC')), bad))
                compare('controller_yield', native, native_events(out))
                if out.kicked:
                    kick_ticks.append(tick)
                if out.rendering:
                    tables.add(hex(out.render_table))
                # The scheduler's return, without executing any other actor.
                sp = reg('A7')
                pc = int.from_bytes(uc.mem_read(sp, 4), 'big')
                uc.reg_write(K.UC_M68K_REG_A7, sp + 4)
            chain_receipts.append({'name': label, 'ticks': len(samples), 'kick_ticks': kick_ticks, 'render_tables': sorted(tables)})

        for nibble in (14, 13, 11, 7, 6, 5, 9, 10):
            ram = initial(); centered_camera(ram, 0, 0x1000)
            angle = struct.unpack_from('>H', rom, 0x14cf4 + nibble * 2)[0]
            put16(ram, ACTOR + 0x5e, angle)
            chain(f'walk_stop_{nibble:02x}', ram, [0xf0 | nibble] * 24 + [0xff] * 48)
            ram = initial(); centered_camera(ram, 0, 0x1000)
            put16(ram, ACTOR + 0x5e, (angle + 128) & 255)
            chain(f'reversal_{nibble:02x}', ram, [0xf0 | nibble] * 32 + [0xff] * 16)
        for duration in (1, 2, 4, 5, 6, 9, 12, 16):
            for curve_nibble in (7, 13, 14, 5, 6, 9, 10):
                ram = initial(); centered_camera(ram, 0, 0x1000)
                ram[ACTOR - RAM + 1] |= 0x40; ram[BALL - RAM] |= 0x80
                put16(ram, ACTOR + 0x5e, 0x80)
                # Lock the shot with Right, then change current input at release.
                samples = [0xe7] * duration + [0xf0 | curve_nibble] * 2 + [0xff] * 60
                chain(f'ground_hold_{duration}_release_{curve_nibble:02x}', ram, samples)

        # A kick can interrupt the reversal continuation, which has a different
        # live return stack from ordinary walking. Test that actual nested path.
        for nibble in (14, 13, 11, 7, 6, 5, 9, 10):
            for duration in (1, 6):
                ram = initial(); centered_camera(ram, 0, 0x1000)
                ram[ACTOR - RAM + 1] |= 0x40; ram[BALL - RAM] |= 0x80
                angle = struct.unpack_from('>H', rom, 0x14cf4 + nibble * 2)[0]
                put16(ram, ACTOR + 0x5e, (angle + 128) & 255)
                samples = [0xf0 | nibble] * 2 + [0xe0 | nibble] * duration + [0xf0 | nibble] * 2 + [0xff] * 60
                chain(f'kick_during_reversal_{nibble:02x}_hold_{duration}', ram, samples)

        # Idle branch selection/counters, including negative signed-word/byte
        # states, execute from the stationary controller boundary directly.
        for case in range(512):
            ram = initial()
            ram[ACTOR - RAM + 1] = rng.choice((0x01, 0x81))
            put16(ram, ACTOR + 0x72, rng.choice((0, 0x580, 0x581, 0x8000, 0xffff)))
            put16(ram, ACTOR + 0xb0, rng.choice((0, 0xdf, 0xe0, 0x15f, 0x160, 0x180, 0x181, 0x8000, 0xffff)))
            put16(ram, ACTOR + 0x22, rng.choice((0, 0x13, 0x1e)))
            for offset in (0xaa, 0xab, 0xac, 0xad):
                ram[ACTOR - RAM + offset] = rng.randrange(256)
            native = (C.c_uint8 * SIZE).from_buffer_copy(ram); state = State()
            out = lib.powergoal_player_tick(native, ACTOR, C.byref(Input(0xff, 0xff, 0xff, 0)), C.byref(state), q14, atan)
            run('idle_selection', 0x14c44, ram, native, expected_events=native_events(out), endpoints=(0x974,))
        chain_mode = False

        # Independent actual-MAME block: input direction, ordinary action
        # cleanup, acceleration, projection-gated motion and facing, all before
        # the contact/renderer branch at 0x14ca6. No ROM patches participate.
        directory = args.captures / 'player-control-001'
        log = (directory / 'debug.log').read_text()
        def parse_regs(label):
            line = next(line for line in log.splitlines() if line.startswith(label + ' PC='))
            return {key: int(value, 16) for key, value in re.findall(r'([A-Z][A-Z0-9]*)=([0-9A-F]+)', line)}
        before = parse_regs('CONTROL_BEFORE'); after = parse_regs('CONTROL_AFTER')
        raw = (directory / 'control-before-workram.bin').read_bytes()
        actual = (directory / 'control-after-workram.bin').read_bytes()
        actor = before['A2']; native = (C.c_uint8 * SIZE).from_buffer_copy(raw)
        lib.powergoal_decode_player_direction(native, actor)
        # Captured ordinary possessed/no-buttons path 0x14e22..0x14f08.
        assert raw[actor - RAM + 1] & 0x40
        assert raw[actor - RAM + 0x94] == raw[actor - RAM + 0x90] == 0
        assert raw[actor - RAM + 0x29] & 0x30 == 0x30
        for offset in (0x92, 0x94, 0x8e, 0x90):
            native[actor - RAM + offset] = native[actor - RAM + offset + 1] = 0
        effect = Effect()
        assert lib.powergoal_update_player_speed(native, actor, C.byref(effect)) == 1 and not effect.requested
        lib.powergoal_move_and_turn_player(native, actor, q14)
        expected = bytearray(bytes(native))
        assert before['PC'] == 0x14c44 and after['PC'] == 0x14ca6 and before['SP'] == after['SP']
        offset = before['SP'] - RAM
        expected[offset - 26:offset] = actual[offset - 26:offset]
        if expected != actual:
            differences = [hex(i + RAM) for i, (x, y) in enumerate(zip(expected, actual)) if x != y]
            raise AssertionError(('independent MAME', differences[:24]))
        mame_case = {'capture': str(directory.relative_to(ROOT)), 'entry': '0x14c44', 'exit': '0x14ca6',
                     'actor': hex(actor), 'all_workram_equal_except_26_stack_scratch_bytes': True,
                     'stack_pointer_unchanged': True,
                     'input_copy_instruction': '0x2c1bc move.l (A0),0x28(A3)',
                     'input_copy_observed': '0xf7f7ff00 to 0x4124f0',
                     'before_xyz_speed': [word(raw, actor + off) for off in (6, 8, 10, 0x88)],
                     'after_xyz_speed': [word(actual, actor + off) for off in (6, 8, 10, 0x88)]}

    report = {
        'passed': True, 'program_sha256': SHA, 'random_seed': '0x9514c44',
        'original_instruction_cases': counts, 'total_cases_passed': sum(counts.values()),
        'original_instruction_callbacks': instructions,
        'memory_write_events': write_counts, 'unexpected_write_events': 0,
        'observed_boundary_calls': event_counts,
        'comparison': 'All 128 KiB Work RAM except 128 bytes of bounded guest-stack scratch and a synthetic return address; selected return values and all exposed event arguments',
        'coroutine_scenarios': chain_receipts,
        'independent_mame': mame_case,
        'sources_sha256': verify_source_snapshot(ROOT, source_hashes),
        'sources_unchanged_during_run': True,
        'explicit_boundaries': {
            '0x1886': 'Sound argument recorded; dispatcher returns without executing audio code.',
            '0x52be': 'Effect kind/position/direction recorded; allocation returns failure.',
            '0x17368,0x179d0,0x172e2': 'Render arguments recorded; hardware/scale/sprite-state writes excluded.',
            '0x15700': 'Ordinary renderer replaced by one yield then return, after its controller timer prefix.',
            '0x974': 'Original yield is the tick boundary; resume its caller without scheduling other actors.',
            '0xb7e': 'Callback registration returns without running the independent scheduler.'},
        'limitations': 'Isolated selected actor continuation, not a complete match/scheduler/renderer. Unsupported lob, tackle, nearby-actor reactions and automatic player selection remain explicit external states. Directed arbitrary integer cases are not a claim that every state is reachable in normal play.'
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: value for key, value in report.items() if key != 'coroutine_scenarios'}, indent=2))


if __name__ == '__main__':
    main()
