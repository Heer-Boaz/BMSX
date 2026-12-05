#!/usr/bin/env python3
"""Differentially validate reconstructed input C against original MC68020 code.

Requires a C compiler and unicorn==2.1.4. No ROM bytes are embedded in this test.
Run with the user-supplied, reconstructed maincpu.bin.
"""
from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
from pathlib import Path
import random
import subprocess
import tempfile
from validation_provenance import source_snapshot, verify_source_snapshot

EXPECTED_PROGRAM_SHA256 = "3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d"
STATE_ADDRESSES = (0x413C48, 0x413CC8, 0x413D48, 0x413DC8)
PORT_ADDRESSES = (0x4A0002, 0x4A0003, 0x4A0007, 0x4A0012, 0x4A0017)


def validate(program: Path, output: Path, random_cases: int = 1024) -> dict:
    import unicorn
    from unicorn import m68k_const as k

    rom = program.read_bytes()[:0x100000]
    if hashlib.sha256(rom).hexdigest() != EXPECTED_PROGRAM_SHA256:
        raise ValueError("This differential proof is scoped to the verified pwrgoal 2.5O program image")
    if random_cases < 1:
        raise ValueError("random_cases must be positive")
    emulator = unicorn.Uc(unicorn.UC_ARCH_M68K, unicorn.UC_MODE_BIG_ENDIAN)
    emulator.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    emulator.mem_map(0, 0x100000)
    emulator.mem_write(0, rom)
    emulator.mem_map(0x400000, 0x20000)
    emulator.mem_map(0x4A0000, 0x1000)
    # Inspect executed write events, not just final memory equality: a write
    # outside the allowed state bytes must fail even if later restored.
    case_write_events = []
    unexpected_writes = []

    def observe_write(uc, access, address, size, value, user_data):
        case_write_events.append((address, size))
        if not any(start <= address and address + size <= start + 4
                   for start in STATE_ADDRESSES):
            unexpected_writes.append((address, size, value))
            uc.emu_stop()

    emulator.hook_add(unicorn.UC_HOOK_MEM_WRITE, observe_write)
    total_write_events = 0
    sentinel = 0xFF000
    stack = 0x41FFF0
    initial_ram = b"\xcd" * 0x20000
    seed = 0x9500
    rng = random.Random(seed)
    cases = []
    # Every port bit gets a low/high transition from both all-idle and all-low
    # histories. Includes bits deliberately ignored by the packing routine.
    for history in (0x00, 0xFF):
        for fill in (0x00, 0xFF):
            for port in range(5):
                for bit in range(8):
                    ports = bytearray([fill] * 5)
                    ports[port] ^= 1 << bit
                    cases.append((bytes([history] * 16), bytes(ports), 0))
    for flag in (1, 0x80, 0xFF):
        cases.append((rng.randbytes(16), rng.randbytes(5), flag))
    for _ in range(random_cases):
        cases.append((rng.randbytes(16), rng.randbytes(5), rng.choice((0, 0, 0, 1, 0xFF))))

    root = Path(__file__).resolve().parents[1]
    sources = [root / 'logic/recovered_input.c']
    source_hashes = source_snapshot(root, sources, __file__)
    with tempfile.TemporaryDirectory(prefix="powergoal-input-test-") as temp:
        shared = Path(temp) / "input.so"
        subprocess.run(["cc", "-std=c11", "-O2", "-Wall", "-Wextra", "-Werror", "-fPIC", "-shared",
                        *map(str, sources), "-o", str(shared)], check=True)
        library = ctypes.CDLL(str(shared))
        function = library.powergoal_sample_inputs
        function.argtypes = [ctypes.POINTER(ctypes.c_uint8), ctypes.POINTER(ctypes.c_uint8), ctypes.c_uint8]
        function.restype = None
        for index, (initial, ports, flag) in enumerate(cases):
            states = (ctypes.c_uint8 * 16).from_buffer_copy(initial)
            cports = (ctypes.c_uint8 * 5).from_buffer_copy(ports)
            function(states, cports, flag)
            expected = bytes(states)
            ram = bytearray(initial_ram)
            for player, address in enumerate(STATE_ADDRESSES):
                offset = address - 0x400000
                ram[offset:offset + 4] = initial[player * 4:player * 4 + 4]
            ram[0x810F] = flag
            ram[stack - 0x400000:stack - 0x400000 + 4] = sentinel.to_bytes(4, "big")
            emulator.mem_write(0x400000, bytes(ram))
            for address, value in zip(PORT_ADDRESSES, ports):
                emulator.mem_write(address, bytes([value]))
            emulator.reg_write(k.UC_M68K_REG_SR, 0x2000)
            emulator.reg_write(k.UC_M68K_REG_A5, 0x410000)
            emulator.reg_write(k.UC_M68K_REG_A7, stack)
            # Host mem_write initialization does not produce executed-memory
            # hook events. Clear the per-call record explicitly nevertheless.
            case_write_events.clear()
            unexpected_writes.clear()
            emulator.emu_start(0x7AE, sentinel, count=200)
            if unexpected_writes:
                raise AssertionError(f"Original routine wrote outside input states in case {index}: {unexpected_writes}")
            if not case_write_events:
                raise AssertionError(f"Memory-write hook observed no writes in case {index}")
            total_write_events += len(case_write_events)
            if emulator.reg_read(k.UC_M68K_REG_PC) != sentinel:
                raise AssertionError(f"Original routine did not return in case {index}")
            actual = b"".join(bytes(emulator.mem_read(address, 4)) for address in STATE_ADDRESSES)
            if actual != expected:
                raise AssertionError(f"Case {index}: original={actual.hex()}, C={expected.hex()}, ports={ports.hex()}, flag={flag}")
            for player, address in enumerate(STATE_ADDRESSES):
                offset = address - 0x400000
                ram[offset:offset + 4] = expected[player * 4:player * 4 + 4]
            if bytes(emulator.mem_read(0x400000, 0x20000)) != bytes(ram):
                raise AssertionError(f"Unexpected work-RAM write in original routine, case {index}")
    report = {
        "routine_entry": "0x0007ae", "original_bytes_including_tail": "0x0007a4-0x0008cd",
        "program_sha256": EXPECTED_PROGRAM_SHA256,
        "emulator": f"Unicorn {unicorn.__version__}", "cpu_model": "MC68020",
        "reconstruction": "logic/recovered_input.c", "c_build": "cc -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared",
        "cases_passed": len(cases), "directed_cases": 163, "random_cases": random_cases, "random_seed": seed,
        "compared": "All 16 input-state bytes and the complete final work-RAM image",
        "write_event_check": "Every executed memory-write event, including its full byte span, was contained in one of the four 4-byte input-state ranges",
        "emulated_memory_write_events": total_write_events,
        "unexpected_memory_write_events": 0,
        "scope": "Stable input-port bytes, all four packed player samples, press/release masks and force-others-FF branch",
        "limitations": "Not cycle-accurate or whole-game verification; guest register/SR effects and changing ports during a call are not modeled",
        "sources_sha256": verify_source_snapshot(root, source_hashes),
        "sources_unchanged_during_run": True,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--program", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--random-cases", type=int, default=1024)
    args = parser.parse_args()
    print(json.dumps(validate(args.program, args.output, args.random_cases), indent=2))
