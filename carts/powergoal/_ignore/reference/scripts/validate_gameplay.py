#!/usr/bin/env python3
"""Differentially validate recovered gameplay routines against original MC68020 code.

No original ROM bytes are embedded. Requires unicorn==2.1.4 and a C compiler.
"""
from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
from pathlib import Path
import random
import re
import struct
import subprocess
import tempfile
from validation_provenance import source_snapshot, verify_source_snapshot

PROGRAM_SHA256 = "3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d"
BALL = 0x413B48
ACTOR = 0x412DC8
GLOBAL_WORD = 0x411B88
STACK = 0x417000
RETURN = 0xFF000
RAM = 0x400000
RAM_SIZE = 0x20000


class BallStep(ctypes.Structure):
    _fields_ = [("vertical_velocity", ctypes.c_uint32)] + [
        (name, ctypes.c_uint16) for name in
        ("x", "y", "height", "angle", "speed", "age", "curve", "dx", "dy")
    ] + [("flags0", ctypes.c_uint8), ("flags1", ctypes.c_uint8)]


def signed16(value):
    return value if value < 0x8000 else value - 0x10000


def state(**kwargs):
    values = dict(vertical_velocity=0, x=1000, y=4000, height=100,
                  angle=0, speed=40, age=1, curve=0, dx=0, dy=0, flags0=0, flags1=0)
    values.update(kwargs)
    return BallStep(**values)


def clone(value):
    return BallStep.from_buffer_copy(bytes(value))


def parse_registers(path, label):
    line = next(line for line in path.read_text().splitlines() if line.startswith(label + " "))
    return {name: int(value, 16) for name, value in re.findall(r"([A-Z][A-Z0-9]*)=([0-9A-Fa-f]+)", line)}


def verify_return(before, after, before_ram, entry):
    """Reject a capture stopped inside an interrupt or before the call returned."""
    if len(before_ram) != RAM_SIZE or before["PC"] != entry:
        raise AssertionError("MAME capture has the wrong RAM extent or entry PC")
    stack_offset = before["SP"] - RAM
    if not 0 <= stack_offset <= RAM_SIZE - 4:
        raise AssertionError("MAME call stack is outside captured Work RAM")
    expected_pc = struct.unpack_from(">I", before_ram, stack_offset)[0]
    if after["PC"] != expected_pc or after["SP"] != before["SP"] + 4:
        raise AssertionError("MAME capture did not complete the captured subroutine return")
    return {"entry_pc": f"0x{entry:06x}", "returned_pc": f"0x{expected_pc:06x}",
            "stack_pointer_advanced_by": 4, "return_verified": True}


def validate(program: Path, output: Path, captures: Path, random_cases: int = 2048) -> dict:
    import unicorn
    from unicorn import m68k_const as k

    rom = program.read_bytes()[:0x100000]
    if hashlib.sha256(rom).hexdigest() != PROGRAM_SHA256:
        raise ValueError("Validation requires the verified pwrgoal 2.5O program")
    if random_cases < 1:
        raise ValueError("random_cases must be positive")
    q15 = (ctypes.c_int16 * 256)(*struct.unpack_from(">256h", rom, 0x208A))
    q14 = (ctypes.c_int16 * 256)(*struct.unpack_from(">256h", rom, 0x228A))
    emulator = unicorn.Uc(unicorn.UC_ARCH_M68K, unicorn.UC_MODE_BIG_ENDIAN)
    emulator.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    emulator.mem_map(0, 0x100000)
    emulator.mem_write(0, rom)
    emulator.mem_map(RAM, RAM_SIZE)
    allowed_writes = []
    events = []
    violations = []

    def write_hook(uc, access, address, size, value, user_data):
        events.append((address, size))
        if not any(start <= address and address + size <= end for start, end in allowed_writes):
            violations.append((address, size, value))
            uc.emu_stop()

    emulator.hook_add(unicorn.UC_HOOK_MEM_WRITE, write_hook)
    pristine_ram = bytes([0xCD]) * RAM_SIZE
    rng = random.Random(0x95023448)
    counts = {"actor_move": 0, "ball_step": 0, "ball_update": 0}
    write_counts = {name: 0 for name in counts}

    def setup(ram):
        emulator.mem_write(RAM, bytes(ram))
        emulator.reg_write(k.UC_M68K_REG_SR, 0x2000)
        emulator.reg_write(k.UC_M68K_REG_A5, 0x410000)
        emulator.reg_write(k.UC_M68K_REG_A7, STACK)
        emulator.mem_write(STACK, RETURN.to_bytes(4, "big"))
        events.clear()
        violations.clear()

    def run(entry, name, maximum):
        emulator.emu_start(entry, RETURN, count=maximum)
        if violations:
            raise AssertionError(f"{name} write outside allowed state/stack spans: {violations}")
        if emulator.reg_read(k.UC_M68K_REG_PC) != RETURN:
            raise AssertionError(f"{name} did not return within {maximum} instructions")
        counts[name] += 1
        write_counts[name] += len(events)

    def compare_ram(expected, stack_scratch, name):
        actual = bytes(emulator.mem_read(RAM, RAM_SIZE))
        # Stack scratch left by nested guest calls is outside the reconstructed
        # state contract; every such write was still bounded by the hook.
        expected[STACK - RAM - stack_scratch:STACK - RAM] = actual[STACK - RAM - stack_scratch:STACK - RAM]
        expected[STACK - RAM:STACK - RAM + 4] = RETURN.to_bytes(4, "big")
        if bytes(expected) != actual:
            offset = next(i for i, (a, b) in enumerate(zip(expected, actual)) if a != b)
            raise AssertionError(f"{name} RAM mismatch at {RAM + offset:#x}: C={expected[offset]:02x}, original={actual[offset]:02x}")

    root = Path(__file__).resolve().parents[1]
    sources = [root / 'logic/recovered_movement.c']
    source_hashes = source_snapshot(root, sources, __file__)
    with tempfile.TemporaryDirectory(prefix="powergoal-gameplay-") as temporary:
        shared = Path(temporary) / "movement.so"
        subprocess.run(["cc", "-std=c11", "-O2", "-Wall", "-Wextra", "-Werror", "-fPIC", "-shared",
                        *map(str, sources), "-o", str(shared)], check=True)
        library = ctypes.CDLL(str(shared))
        u8p, i16p = ctypes.POINTER(ctypes.c_uint8), ctypes.POINTER(ctypes.c_int16)
        move = library.powergoal_move_actor
        move.argtypes = [u8p, ctypes.c_uint16, ctypes.c_uint16, i16p]
        move.restype = None
        step = library.powergoal_step_ball
        step.argtypes = [ctypes.POINTER(BallStep), i16p]
        step.restype = None
        update = library.powergoal_update_ball
        update.argtypes = [u8p, ctypes.POINTER(ctypes.c_uint16), i16p]
        update.restype = None

        speeds = (0, 1, 2, 3, 20, 31, 32, 255, 256, 1024, 0x7FFF, 0x8000, 0xFFFF)
        actor_cases = [(angle, speed, rng.randbytes(256)) for angle in range(256) for speed in speeds]
        actor_cases += [(rng.randrange(65536), rng.randrange(65536), rng.randbytes(256))
                        for _ in range(random_cases)]
        allowed_writes[:] = [(ACTOR + 4, ACTOR + 10), (STACK - 4, STACK)]
        for angle, speed, initial in actor_cases:
            actor = (ctypes.c_uint8 * 256).from_buffer_copy(initial)
            move(actor, angle, speed, q15)
            ram = bytearray(pristine_ram)
            ram[ACTOR - RAM:ACTOR - RAM + 256] = initial
            setup(ram)
            emulator.reg_write(k.UC_M68K_REG_A2, ACTOR)
            emulator.reg_write(k.UC_M68K_REG_D0, rng.getrandbits(16) << 16 | angle)
            emulator.reg_write(k.UC_M68K_REG_D1, rng.getrandbits(16) << 16 | speed)
            run(0x23448, "actor_move", 100)
            ram[ACTOR - RAM:ACTOR - RAM + 256] = bytes(actor)
            compare_ram(ram, 4, "actor_move")

        step_cases = [state(angle=angle, speed=64, curve=angle & 0xFF, age=angle & 3) for angle in range(256)]
        vertical_edges = (0, 0x10000, 0x1C000, 0x7FFFFFFF, 0x80000000,
                          0x8001C000, 0xFFF5BFFF, 0xFFF5C000, 0xFFF5C001,
                          0xFFF40000, 0xFFFF0000, 0xFFFFFFFF)
        for speed in speeds:
            for flags0 in (0, 1, 0x80):
                for flags1 in (0, 2):
                    for velocity in vertical_edges:
                        step_cases.append(state(speed=speed, flags0=flags0, flags1=flags1,
                                                vertical_velocity=velocity, height=0,
                                                angle=0xFFDB, curve=0xFF87, age=4))
        for height in (0, 1, 2, 11, 12, 100, 0x7FFF, 0x8000, 0xFFFF):
            for velocity in vertical_edges:
                step_cases.append(state(height=height, vertical_velocity=velocity, age=0, curve=255))
        for _ in range(random_cases):
            step_cases.append(state(vertical_velocity=rng.getrandbits(32),
                                    **{name: rng.getrandbits(16) for name in ("x", "y", "height", "angle", "speed", "age", "curve")},
                                    flags0=rng.getrandbits(8), flags1=rng.getrandbits(8)))
        allowed_writes[:] = [(STACK - 8, STACK)]
        for case_index, initial in enumerate(step_cases):
            expected = clone(initial)
            step(ctypes.byref(expected), q14)
            ram = bytearray(pristine_ram)
            ram[BALL - RAM:BALL - RAM + 2] = bytes([initial.flags0, initial.flags1])
            setup(ram)
            emulator.reg_write(k.UC_M68K_REG_A2, BALL)
            emulator.reg_write(k.UC_M68K_REG_D2, initial.vertical_velocity)
            for register, name in ((k.UC_M68K_REG_D3, "x"), (k.UC_M68K_REG_D4, "y"),
                                   (k.UC_M68K_REG_D5, "height"), (k.UC_M68K_REG_D6, "angle"),
                                   (k.UC_M68K_REG_D7, "speed"), (k.UC_M68K_REG_A0, "age"),
                                   (k.UC_M68K_REG_A1, "curve")):
                emulator.reg_write(register, (rng.getrandbits(16) << 16) | getattr(initial, name))
            run(0x2AD4E, "ball_step", 200)
            if emulator.reg_read(k.UC_M68K_REG_D2) != expected.vertical_velocity:
                raise AssertionError(f"ball_step {case_index}: vertical velocity mismatch")
            for register, name in ((k.UC_M68K_REG_D0, "dx"), (k.UC_M68K_REG_D1, "dy"),
                                   (k.UC_M68K_REG_D3, "x"), (k.UC_M68K_REG_D4, "y"),
                                   (k.UC_M68K_REG_D5, "height"), (k.UC_M68K_REG_D6, "angle"),
                                   (k.UC_M68K_REG_D7, "speed"), (k.UC_M68K_REG_A0, "age"),
                                   (k.UC_M68K_REG_A1, "curve")):
                actual = emulator.reg_read(register) & 0xFFFF
                if actual != getattr(expected, name):
                    raise AssertionError(f"ball_step {case_index} {name}: C={getattr(expected,name):04x}, original={actual:04x}; input={ {n:getattr(initial,n) for n,_ in BallStep._fields_} }")
            compare_ram(ram, 8, "ball_step")

        wrapper_cases = step_cases[:256] + step_cases[256:1192] + step_cases[-min(random_cases, 512):]
        allowed_writes[:] = [
            (BALL + 6, BALL + 12), (BALL + 0x20, BALL + 0x26),
            (BALL + 0x28, BALL + 0x2A), (BALL + 0x2C, BALL + 0x30),
            (BALL + 0x3E, BALL + 0x83),
            (GLOBAL_WORD, GLOBAL_WORD + 2), (STACK - 12, STACK),
        ]
        for case_index, sample in enumerate(wrapper_cases):
            initial = bytearray(rng.randbytes(256))
            initial[0:2] = bytes([sample.flags0, sample.flags1])
            for offset, name in ((6,"x"), (8,"y"), (10,"height"), (0x20,"angle"),
                                 (0x22,"speed"), (0x3C,"age")):
                struct.pack_into(">H", initial, offset, getattr(sample, name))
            struct.pack_into(">I", initial, 0x2C, sample.vertical_velocity)
            initial[0x82] = sample.curve & 0xFF
            initial_timer = rng.getrandbits(16)
            ball = (ctypes.c_uint8 * 256).from_buffer_copy(initial)
            timer = ctypes.c_uint16(initial_timer)
            update(ball, ctypes.byref(timer), q14)
            ram = bytearray(pristine_ram)
            ram[BALL - RAM:BALL - RAM + 256] = initial
            struct.pack_into(">H", ram, GLOBAL_WORD - RAM, initial_timer)
            setup(ram)
            emulator.reg_write(k.UC_M68K_REG_A2, BALL)
            emulator.reg_write(k.UC_M68K_REG_D0, rng.getrandbits(32))
            run(0x2ACE4, "ball_update", 2000)
            ram[BALL - RAM:BALL - RAM + 256] = bytes(ball)
            struct.pack_into(">H", ram, GLOBAL_WORD - RAM, timer.value)
            compare_ram(ram, 12, "ball_update")

        # Independent MAME evidence, not the same emulator used above.
        mame_results = {}
        movement_capture = captures / "gameplay-objects-001"
        if (movement_capture / "debug.log").exists():
            before_regs = parse_registers(movement_capture / "debug.log", "MOVEMENT")
            after_regs = parse_registers(movement_capture / "debug.log", "AFTER")
            before_ram = (movement_capture / "movement-before-workram.bin").read_bytes()
            after_ram = (movement_capture / "movement-after-workram.bin").read_bytes()
            return_evidence = verify_return(before_regs, after_regs, before_ram, 0x23448)
            actor_address = before_regs["A2"]
            offset = actor_address - RAM
            actor = (ctypes.c_uint8 * 256).from_buffer_copy(before_ram[offset:offset + 256])
            move(actor, before_regs["D0"] & 0xFFFF, before_regs["D1"] & 0xFFFF, q15)
            if bytes(actor) != after_ram[offset:offset + 256]:
                raise AssertionError("C actor movement differs from independent MAME before/after record")
            mame_results["actor_move"] = {"passed": True, "actor": f"0x{actor_address:06x}",
                                           "capture": str(movement_capture), **return_evidence,
                                           "angle": before_regs["D0"] & 0xFF, "speed": before_regs["D1"] & 0xFFFF,
                                           "before_xy": list(struct.unpack_from(">2h", before_ram, offset + 6)),
                                           "after_xy": list(struct.unpack_from(">2h", after_ram, offset + 6))}
        ball_capture = captures / "ball-step-001"
        if (ball_capture / "debug.log").exists():
            before = parse_registers(ball_capture / "debug.log", "BALL_BEFORE")
            after = parse_registers(ball_capture / "debug.log", "BALL_AFTER")
            before_ram = (ball_capture / "before-workram.bin").read_bytes()
            return_evidence = verify_return(before, after, before_ram, 0x2AD4E)
            sample = state(vertical_velocity=before["D2"], x=before["D3"] & 0xFFFF,
                           y=before["D4"] & 0xFFFF, height=before["D5"] & 0xFFFF,
                           angle=before["D6"] & 0xFFFF, speed=before["D7"] & 0xFFFF,
                           age=before["A0"] & 0xFFFF, curve=before["A1"] & 0xFFFF,
                           flags0=before_ram[BALL-RAM], flags1=before_ram[BALL-RAM+1])
            step(ctypes.byref(sample), q14)
            for reg, name in (("D0","dx"), ("D1","dy"), ("D3","x"), ("D4","y"),
                              ("D5","height"), ("D6","angle"), ("D7","speed"), ("A0","age"), ("A1","curve")):
                if (after[reg] & 0xFFFF) != getattr(sample, name):
                    raise AssertionError(f"C ball step differs from independent MAME register {reg}")
            if after["D2"] != sample.vertical_velocity:
                raise AssertionError("C ball step differs from independent MAME vertical velocity")
            mame_results["ball_step"] = {"passed": True, "ball_record": f"0x{before['A2']:06x}",
                                          "capture": str(ball_capture), **return_evidence,
                                          "before_xyz": [signed16(before[n] & 0xFFFF) for n in ("D3","D4","D5")],
                                          "after_xyz": [signed16(after[n] & 0xFFFF) for n in ("D3","D4","D5")],
                                          "before_vertical_velocity": f"0x{before['D2']:08x}",
                                          "after_vertical_velocity": f"0x{after['D2']:08x}"}

    report = {
        "program_sha256": PROGRAM_SHA256, "emulator": f"Unicorn {unicorn.__version__}",
        "cpu_model": "MC68020", "native_build": "cc -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared",
        "reconstruction": "logic/recovered_movement.c", "random_seed": "0x95023448",
        "sources_sha256": verify_source_snapshot(root, source_hashes),
        "sources_unchanged_during_run": True,
        "cases_passed": counts, "total_cases_passed": sum(counts.values()),
        "write_events_checked": write_counts, "unexpected_write_events": 0,
        "mame_independent_cases": mame_results,
        "contracts": {
            "actor_move_0x23448": "All 256 actor bytes; full work-RAM comparison except four guest stack-scratch bytes; writes restricted to actor+4..9 and that stack span",
            "ball_step_0x2ad4e": "Full 32-bit vertical velocity plus nine modeled low 16-bit register outputs; full RAM except eight guest stack-scratch bytes; no gameplay-memory writes allowed",
            "ball_update_0x2ace4": "All 256 ball bytes including 11 predicted XYZ triples plus global word 0x411b88; full RAM except 12 guest stack-scratch bytes; every write bounded to explicit state/stack ranges",
        },
        "coverage": "All 256 angles; signed-speed/coordinate wrap; gravity, threshold/bounce, zero/low/high drag, curve cadence and bypass flags; directed and random states",
        "limits": "Not full-game, cycle-accurate or complete guest-register/SR equivalence; pathological states exercise integer behavior without establishing gameplay reachability",
        "tables": {
            "q15_cosine": {"rom_address": "0x00208a", "entries":256, "sha256":hashlib.sha256(rom[0x208A:0x228A]).hexdigest()},
            "q14_cosine": {"rom_address": "0x00228a", "entries":256, "sha256":hashlib.sha256(rom[0x228A:0x248A]).hexdigest()},
        },
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + "\n")
    (output.parent / "trig-tables.json").write_text(json.dumps({
        "q15_cosine_rom_0x208a": list(q15), "q14_cosine_rom_0x228a": list(q14),
        "source": "Extracted exactly from supplied pwrgoal 2.5O maincpu; no floating-point regeneration"
    }, indent=2) + "\n")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--program", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--captures", type=Path, default=Path("captures"))
    parser.add_argument("--random-cases", type=int, default=2048)
    args = parser.parse_args()
    print(json.dumps(validate(args.program, args.output, args.captures, args.random_cases), indent=2))
