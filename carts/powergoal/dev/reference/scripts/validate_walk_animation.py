#!/usr/bin/env python3
"""Compare ordinary-walk C against original MC68020 instructions and sound requests.

Runs 63,720 bounded cases. Sound calls execute the original early-return guard
at 0x1886; their stack arguments are observed, not replaced by a model. This
checks animation/event selection and leaves the separate sound engine out.
"""

from __future__ import annotations

import argparse
from collections import Counter
import ctypes
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile


PROGRAM_SHA256 = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
START, STOP = 0x17116, 0x1716e
ACTOR, GLOBALS, STACK = 0x4123c8, 0x410000, 0x407000


def cases():
    # All normal phase values and speeds through 64, both event-flag states,
    # with a matching first/second event phase and an unrelated sentinel.
    for phase in range(80):
        for speed in range(65):
            for flags in (0, 0x40):
                for shared in (0, 0x28, 255):
                    yield 'phase_speed_events', (phase, speed, 128, 0x1381, 80, flags, shared)
    for phase in (0, 7, 8, 39, 40, 71, 72, 79):
        for speed in (0, 10, 32):
            for facing in range(256):
                for base in (0xabe, 0xdf2, 0x1381, 0x1980):
                    yield 'directions_and_lod', (phase, speed, facing, base, 80, 0, 0)
    for phase in (0, 1, 79, 80, 0xfffe, 0xffff):
        for speed in (0, 9, 10, 15, 16, 63, 64, 0x7fff, 0x8000, 0xffff):
            for limit in (0, 1, 79, 80, 0xffff):
                for facing in (0, 255, 0x100, 0x7fff, 0x8000, 0xffff):
                    yield 'raw_word_boundaries', (phase, speed, facing, 0xffff, limit, 0xff, 19)
    for phase in (76, 77, 36, 37, 28, 44):
        for shared in range(256):
            for flags in (0, 0x40, 0x80, 0xc0):
                yield 'shared_event_byte', (phase, 32, 128, 0x1381, 80, flags, shared)


def validate(program: Path, output: Path) -> dict:
    import unicorn
    from unicorn import m68k_const as k

    rom = program.read_bytes()[:0x100000]
    if hashlib.sha256(rom).hexdigest() != PROGRAM_SHA256:
        raise ValueError('This comparison requires the verified pwrgoal program')
    emulator = unicorn.Uc(unicorn.UC_ARCH_M68K, unicorn.UC_MODE_BIG_ENDIAN)
    emulator.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    emulator.mem_map(0, 0x100000)
    emulator.mem_write(0, rom)
    emulator.mem_map(0x400000, 0x20000)
    # The real first sound guard takes its real RTS path. No code bytes or
    # register results are stubbed. Only the deliberate test-state data varies.
    emulator.mem_write(0x408110, b'\x01')
    requests, writes, violations = [], [], []

    def observe_sound(uc, address, size, data):
        sp = uc.reg_read(k.UC_M68K_REG_A7)
        requests.append(struct.unpack('>H', bytes(uc.mem_read(sp + 4, 2)))[0])

    def observe_write(uc, access, address, size, value, data):
        writes.append((address, size))
        allowed = ((ACTOR + 0x58 <= address and address + size <= ACTOR + 0x5a)
                   or (address == GLOBALS + 0x842 and size == 1)
                   or (STACK - 6 <= address and address + size <= STACK))
        if not allowed:
            violations.append((address, size, value))
            uc.emu_stop()

    emulator.hook_add(unicorn.UC_HOOK_CODE, observe_sound, begin=0x1886, end=0x1886)
    emulator.hook_add(unicorn.UC_HOOK_MEM_WRITE, observe_write)
    root = Path(__file__).resolve().parents[1]
    counts, commands = Counter(), Counter()
    write_count = 0
    with tempfile.TemporaryDirectory(prefix='powergoal-walk-test-') as tmp:
        library = Path(tmp) / 'walk.so'
        subprocess.run(['cc', '-shared', '-fPIC', '-std=c99', '-O2', '-Wall', '-Wextra', '-Werror',
                        str(root / 'logic/recovered_walk_animation.c'), '-o', str(library)], check=True)
        native = ctypes.CDLL(str(library))
        fn = native.powergoal_walk_animation_tick
        fn.argtypes = [ctypes.POINTER(ctypes.c_uint16), *([ctypes.c_uint16] * 4), ctypes.c_uint8,
                       ctypes.POINTER(ctypes.c_uint8), ctypes.POINTER(ctypes.c_uint16)]
        fn.restype = ctypes.c_uint16
        for group, values in cases():
            phase, speed, facing, base, limit, flags, shared = values
            native_phase = ctypes.c_uint16(phase)
            native_shared = ctypes.c_uint8(shared)
            native_command = ctypes.c_uint16(0xffff)
            expected_graphic = fn(ctypes.byref(native_phase), speed, facing, base, limit, flags,
                                  ctypes.byref(native_shared), ctypes.byref(native_command))
            before = bytearray([0xcd] * 256)
            before[1] = flags
            struct.pack_into('>H', before, 0x58, phase)
            struct.pack_into('>H', before, 0x5e, facing)
            struct.pack_into('>H', before, 0x88, speed)
            emulator.mem_write(ACTOR, bytes(before))
            emulator.mem_write(GLOBALS + 0x842, bytes([shared]))
            emulator.reg_write(k.UC_M68K_REG_SR, 0x2000)
            emulator.reg_write(k.UC_M68K_REG_A2, ACTOR)
            emulator.reg_write(k.UC_M68K_REG_A5, GLOBALS)
            emulator.reg_write(k.UC_M68K_REG_A7, STACK)
            emulator.reg_write(k.UC_M68K_REG_D0, 0x1234a5a5)
            emulator.reg_write(k.UC_M68K_REG_D1, 0xa5a55a5a)
            emulator.reg_write(k.UC_M68K_REG_D5, base)
            emulator.reg_write(k.UC_M68K_REG_D6, limit)
            requests.clear(); writes.clear(); violations.clear()
            emulator.emu_start(START, STOP, count=100)
            if violations or emulator.reg_read(k.UC_M68K_REG_PC) != STOP:
                raise AssertionError(f'Original boundary/write failure: {values}, {violations}')
            expected_actor = bytearray(before)
            struct.pack_into('>H', expected_actor, 0x58, native_phase.value)
            actual_actor = bytes(emulator.mem_read(ACTOR, 256))
            actual_shared = emulator.mem_read(GLOBALS + 0x842, 1)[0]
            actual_graphic = emulator.reg_read(k.UC_M68K_REG_D0) & 0xffff
            expected_requests = [native_command.value] if native_command.value else []
            if (actual_actor != bytes(expected_actor) or actual_shared != native_shared.value
                    or actual_graphic != expected_graphic or requests != expected_requests
                    or emulator.reg_read(k.UC_M68K_REG_A7) != STACK):
                raise AssertionError(f'Original/C mismatch in {group}: {values}; '
                                     f'requests={requests}, expected={expected_requests}')
            counts[group] += 1
            commands.update(requests)
            write_count += len(writes)
    report = {'routine_entry': hex(START), 'stop_before_renderer': hex(STOP),
              'program_sha256': PROGRAM_SHA256,
              'original_span_sha256': hashlib.sha256(rom[START:STOP]).hexdigest(),
              'reconstruction': 'logic/recovered_walk_animation.c',
              'reconstruction_sha256': hashlib.sha256((root / 'logic/recovered_walk_animation.c').read_bytes()).hexdigest(),
              'emulator': f'Unicorn {unicorn.__version__}', 'cpu_model': 'MC68020',
              'cases_passed': sum(counts.values()), 'groups': dict(counts),
              'sound_requests': {hex(command): count for command, count in sorted(commands.items())},
              'executed_write_events': write_count, 'unexpected_writes': 0,
              'compared': ['Updated phase word', 'Shared sound phase byte', 'Graphic ID',
                           'Original sound-call argument sequence', 'Unchanged remaining actor bytes',
                           'Restored stack pointer'],
              'sound_boundary': 'Original 0x1886 executes its early-return guard; requests are observed at entry',
              'all_checks_passed': True,
              'limitations': ['Projection, visibility gating and actor scheduling are external',
                              'Sound packet generation and delivery belong to the separate sound module',
                              'Other scratch registers, condition flags and cycle timing are outside this comparison']}
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(validate(args.program, args.output), indent=2))
