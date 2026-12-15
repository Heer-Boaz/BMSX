#!/usr/bin/env python3
"""Compare recovered C with the original MC68020 animation instruction span.

Runs all 5,120 valid phase/countdown/angle combinations in Unicorn. The original
code stops before its renderer call, so there are no video or scheduler effects.
"""

import argparse
import ctypes
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from validation_provenance import source_snapshot, verify_source_snapshot

PROGRAM_SHA256 = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
START = 0x1660c
STOP = 0x1664a
ACTOR = 0x4123c8


class State(ctypes.Structure):
    _fields_ = [('phase', ctypes.c_uint8), ('countdown', ctypes.c_uint8)]


def validate(program, output):
    import unicorn
    from unicorn import m68k_const as k

    rom = Path(program).read_bytes()[:0x100000]
    if hashlib.sha256(rom).hexdigest() != PROGRAM_SHA256:
        raise ValueError('This validation is scoped to the verified pwrgoal2.5O program')
    emulator = unicorn.Uc(unicorn.UC_ARCH_M68K, unicorn.UC_MODE_BIG_ENDIAN)
    emulator.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    emulator.mem_map(0, 0x100000); emulator.mem_write(0, rom)
    emulator.mem_map(0x400000, 0x20000)
    events, violations = [], []

    def observe_write(uc, access, address, size, value, user_data):
        events.append((address, size))
        if not ACTOR + 0xac <= address or address + size > ACTOR + 0xae:
            violations.append((address, size, value))
            uc.emu_stop()

    emulator.hook_add(unicorn.UC_HOOK_MEM_WRITE, observe_write)
    root = Path(__file__).resolve().parents[1]
    sources = [root / 'logic/recovered_animation.c']
    source_hashes = source_snapshot(root, sources, __file__)
    cases, write_events = 0, 0
    with tempfile.TemporaryDirectory(prefix='powergoal-animation-test-') as tmp:
        shared = Path(tmp) / 'animation.so'
        subprocess.run(['cc', '-std=c99', '-O2', '-Wall', '-Wextra', '-Werror', '-fPIC', '-shared',
                        *map(str, sources), '-o', str(shared)], check=True)
        native = ctypes.CDLL(str(shared))
        fn = native.powergoal_run_animation_tick
        fn.argtypes = [ctypes.POINTER(State), ctypes.c_uint8]
        fn.restype = ctypes.c_uint16
        for phase in range(10):
            for countdown in range(2):
                for angle in range(256):
                    state = State(phase, countdown)
                    expected_graphic = fn(ctypes.byref(state), angle)
                    before = bytearray([0xcd] * 256)
                    before[0xac], before[0xad] = phase, countdown
                    before[0x5e], before[0x5f] = 0, angle
                    emulator.mem_write(ACTOR, bytes(before))
                    emulator.reg_write(k.UC_M68K_REG_SR, 0x2000)
                    emulator.reg_write(k.UC_M68K_REG_A2, ACTOR)
                    emulator.reg_write(k.UC_M68K_REG_D0, 0xa5a55a5a)
                    emulator.reg_write(k.UC_M68K_REG_D1, 0x5a5aa5a5)
                    events.clear(); violations.clear()
                    emulator.emu_start(START, STOP, count=100)
                    if violations or emulator.reg_read(k.UC_M68K_REG_PC) != STOP:
                        raise AssertionError(f'Original instruction boundary/write failure: {phase,countdown,angle}, {violations}')
                    actual_graphic = emulator.reg_read(k.UC_M68K_REG_D0) & 0xffff
                    actual = bytes(emulator.mem_read(ACTOR, 256))
                    expected = bytearray(before)
                    expected[0xac], expected[0xad] = state.phase, state.countdown
                    if actual != bytes(expected) or actual_graphic != expected_graphic:
                        raise AssertionError(f'Original/C mismatch for {phase,countdown,angle}')
                    if not events:
                        raise AssertionError('No executed memory writes observed')
                    cases += 1; write_events += len(events)
    report = {'routine_entry': hex(START), 'stop_before_renderer_call': hex(STOP),
              'program_sha256': PROGRAM_SHA256,
              'original_span_sha256': hashlib.sha256(rom[START:STOP]).hexdigest(),
              'emulator': f'Unicorn {unicorn.__version__}', 'cpu_model': 'MC68020',
              'reconstruction': 'logic/recovered_animation.c', 'cases_passed': cases,
              'domain': {'phases': '0..9', 'countdowns': '0..1', 'direction_angles': '0..255'},
              'compared': ['Both animation-state bytes', 'Returned graphic ID (D0 low word)',
                           'Entire 256-byte actor record remains unchanged except the two state bytes'],
              'executed_memory_write_events': write_events, 'unexpected_memory_write_events': 0,
              'allowed_write_addresses': [hex(ACTOR + 0xac), hex(ACTOR + 0xad)],
              'unmodeled_dependencies_in_span': [],
              'limitations': ['No renderer or scheduler execution', 'Other registers and SR are scratch outputs',
                              'Eight-bit angle contract; actor direction word high byte is zero',
                              'Not a cycle-accurate or whole-game proof'],
              'sources_sha256': verify_source_snapshot(root, source_hashes),
              'sources_unchanged_during_run': True}
    output = Path(output); output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(validate(args.program, args.output), indent=2))
