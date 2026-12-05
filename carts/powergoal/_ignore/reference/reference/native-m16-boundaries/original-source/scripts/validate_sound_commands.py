#!/usr/bin/env python3
"""Differentially test native sound command production against original 68020 code.

Requires unicorn==2.1.4 and a C compiler. Original program bytes are supplied by
the user and are not embedded. Synthetic table-data edge cases are reported
separately; the executed instruction bytes always remain original.
"""
from __future__ import annotations

import argparse
import ctypes
import csv
from collections import Counter
import hashlib
import json
from pathlib import Path
import random
import re
import struct
import subprocess
import sys
import tempfile
from validation_provenance import source_snapshot, verify_source_snapshot


PROGRAM_SHA256 = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
RAM = 0x400000
RAM_SIZE = 0x20000
SHARED = 0xC00000
STACK = 0x417000
RETURN = 0xFF000
ROOT = Path(__file__).resolve().parents[1]


class SoundContext(ctypes.Structure):
    _fields_ = [('guard_408110', ctypes.c_uint8), ('mode_41011d', ctypes.c_uint8),
                ('flags_40f7aa', ctypes.c_uint8), ('guard_40e7cc', ctypes.c_uint8),
                ('table_address', ctypes.c_uint32), ('sequences', ctypes.c_uint8 * 128),
                ('scratch', ctypes.c_uint8 * 256), ('slots_and_timers', ctypes.c_uint8 * 64),
                ('shared', ctypes.c_uint8 * 2048)]


def load_state(context, ram, shared):
    for name, address in [('guard_408110', 0x408110), ('mode_41011d', 0x41011D),
                          ('flags_40f7aa', 0x40F7AA), ('guard_40e7cc', 0x40E7CC)]:
        setattr(context, name, ram[address - RAM])
    context.table_address = struct.unpack_from('>I', ram, 0x40E7C8 - RAM)[0]
    for name, address, size in [('sequences', 0x40E7D0, 128), ('scratch', 0x40E850, 256),
                               ('slots_and_timers', 0x417C00, 64)]:
        getattr(context, name)[:] = ram[address - RAM:address - RAM + size]
    context.shared[:] = shared


def save_state(context, ram):
    for name, address in [('guard_408110', 0x408110), ('mode_41011d', 0x41011D),
                          ('flags_40f7aa', 0x40F7AA), ('guard_40e7cc', 0x40E7CC)]:
        ram[address - RAM] = getattr(context, name)
    struct.pack_into('>I', ram, 0x40E7C8 - RAM, context.table_address)
    for name, address, size in [('sequences', 0x40E7D0, 128), ('scratch', 0x40E850, 256),
                               ('slots_and_timers', 0x417C00, 64)]:
        ram[address - RAM:address - RAM + size] = bytes(getattr(context, name))


def map_event_capture(program: bytes, capture: Path) -> dict:
    """Join entry breakpoints with actual packet publication, without labels guessed from audio."""
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from powergoal.audio import CommandRing, sound_command_catalog
    calls = []
    for line in (capture / 'debug.log').read_text().splitlines():
        if not line.startswith(('START ', 'STOP ')):
            continue
        fields = dict(re.findall(r'(\w+)=(\w+)', line))
        calls.append({'kind': line.split()[0], **{name: int(value, 10 if name == 'frame' else 16)
                                                 for name, value in fields.items()}})
    ring = CommandRing()
    publications = []
    with (capture / 'writes.csv').open(newline='') as stream:
        for row in csv.DictReader(stream):
            packets = ring.apply(int(row['address'], 16), int(row['value'], 16), int(row['mask'], 16))
            if packets:
                publications.append({'event': int(row['event']), 'frame': int(row['frame']),
                                     'seconds': float(row['seconds']), 'reported_pc': int(row['pc'], 16),
                                     'sound_id': int(row['dispatcher_id']),
                                     'caller_return': int(row['caller_return'], 16), 'packets': packets})
    catalog = sound_command_catalog(program)['records']
    definitions = {
        0x65: ('possession_animation_phase_00', [0x1715A]),
        0x66: ('possession_animation_phase_28', [0x1715A]),
        0x68: ('setup_paths_using_id_68', [0x2B018, 0x2B0EA]),
        0x69: ('explicit_kick_setup_sound_calls', [0x15A98, 0x15AA4, 0x2AFAE]),
        0x6F: ('contact_reaction_paths_static_only', [0x2AB5E, 0x2ABFC, 0x2AC96]),
    }
    events = []
    checked = 0
    for sound_id, (name, sites) in definitions.items():
        # These are actual absolute-word JSR1886 instructions, not inferred
        # function boundaries from a disassembler's linear scan.
        for site in sites:
            if program[site:site + 4] != bytes.fromhex('4eb81886'):
                raise AssertionError(f'Unexpected sound callsite bytes at {site:#x}')
        entered = [c for c in calls if c['id'] == sound_id and c['kind'] == 'START']
        published = [p for p in publications if p['sound_id'] == sound_id and p['reported_pc'] == 0x18E0]
        if Counter((c['frame'], c['caller']) for c in entered) != Counter((p['frame'], p['caller_return']) for p in published):
            raise AssertionError(f'Entry/publication disagreement for sound ID {sound_id:#x}')
        for publication in published:
            actual = [packet['packet_hex'] for packet in publication['packets']]
            expected = catalog[sound_id]['start_packets']
            if actual[-len(expected):] != expected:
                raise AssertionError(f'Live packets differ from original table ID {sound_id:#x}')
            if publication['caller_return'] - 4 not in sites:
                raise AssertionError(f'Unexpected live callsite for sound ID {sound_id:#x}')
            checked += 1
        events.append({'sound_id': sound_id, 'event_path_name': name,
                       'semantic_audio_name': None, 'static_jsr_callsites': sites,
                       'record': catalog[sound_id], 'runtime_observed': bool(entered),
                       'observed_calls': entered, 'observed_publications': published})
    return {'capture': str(capture), 'passed': True, 'matched_runtime_event_publications': checked,
            'scope': 'Breakpoints at1886 and1a4e plus all actual main-to-audio command-ring writes; absence from this run does not prove a path unreachable',
            'one_kick_one_sound_assumption': False,
            'silent_common_entry': 0x2AFB4,
            'events': events}


def validate(program: Path, output: Path, random_cases: int = 384,
             mame_capture: Path | None = None, event_capture: Path | None = None) -> dict:
    import unicorn
    from unicorn import m68k_const as k

    rom = program.read_bytes()
    if hashlib.sha256(rom).hexdigest() != PROGRAM_SHA256:
        raise ValueError('Expected the verified 1 MiB pwrgoal 2.5O program')
    if random_cases < 1:
        raise ValueError('random-cases must be positive')
    emulator = unicorn.Uc(unicorn.UC_ARCH_M68K, unicorn.UC_MODE_BIG_ENDIAN)
    emulator.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    emulator.mem_map(0, 0x100000)
    emulator.mem_write(0, rom)
    emulator.mem_map(RAM, RAM_SIZE)
    emulator.mem_map(SHARED, 0x1000)
    rng = random.Random(0x9501886)
    pristine = bytes([0xCD]) * RAM_SIZE
    counts = {}
    write_counts = {}
    writes = []
    violations = []
    spans = [(0x40E7C8, 0x40E7CD), (0x40E7D0, 0x40E950),
             (0x417C00, 0x417C40), (SHARED, SHARED + 2048), (STACK - 96, STACK)]

    def watch_write(uc, access, address, size, value, user_data):
        writes.append((address, size))
        if not any(start <= address and address + size <= end for start, end in spans):
            violations.append((address, size, value))
            uc.emu_stop()

    emulator.hook_add(unicorn.UC_HOOK_MEM_WRITE, watch_write)
    register_ids = [getattr(k, 'UC_M68K_REG_D' + str(i)) for i in range(8)]
    register_ids += [getattr(k, 'UC_M68K_REG_A' + str(i)) for i in range(7)]
    entries = {'start': 0x1886, 'start_inner': 0x189C, 'stop': 0x1A4E,
               'tick': 0x1818, 'stop_all': 0x1B18, 'reset_link': 0x17B0}

    sources = [ROOT / 'logic/recovered_sound_commands.c']
    source_hashes = source_snapshot(ROOT, sources, __file__,
        additional=[ROOT / 'powergoal/audio.py'] if event_capture is not None else [])
    with tempfile.TemporaryDirectory(prefix='powergoal-sound-') as temporary:
        shared_library = Path(temporary) / 'sound.so'
        subprocess.run(['cc', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-fPIC', '-shared',
                        *map(str, sources), '-o', str(shared_library)], check=True)
        library = ctypes.CDLL(str(shared_library))
        functions = {}
        for name in entries:
            function = getattr(library, 'powergoal_sound_' + name)
            function.argtypes = [ctypes.POINTER(SoundContext)]
            if name in ('start', 'start_inner', 'stop'):
                function.argtypes += [ctypes.POINTER(ctypes.c_uint8), ctypes.c_size_t, ctypes.c_uint16]
            function.restype = None if name == 'reset_link' else ctypes.c_int
            functions[name] = function
        library.powergoal_sound_init.argtypes = [ctypes.POINTER(SoundContext)]
        library.powergoal_sound_init.restype = None
        library.powergoal_sound_pop_packet.argtypes = [ctypes.POINTER(SoundContext),
                                                       ctypes.POINTER(ctypes.c_uint8), ctypes.c_size_t]
        library.powergoal_sound_pop_packet.restype = ctypes.c_int
        library.powergoal_sound_pending_bytes.argtypes = [ctypes.POINTER(SoundContext)]
        library.powergoal_sound_pending_bytes.restype = ctypes.c_size_t
        original_data = (ctypes.c_uint8 * len(rom)).from_buffer_copy(rom)

        def fresh(randomize=False, cursor=0):
            context = SoundContext()
            library.powergoal_sound_init(ctypes.byref(context))
            context.mode_41011d = 0x80
            if randomize:
                context.sequences[:] = rng.randbytes(128)
                context.scratch[:] = rng.randbytes(256)
                context.slots_and_timers[:] = rng.randbytes(64)
                context.shared[:] = rng.randbytes(2048)
            context.shared[0x480:0x484] = struct.pack('>HH', cursor * 2, cursor * 2)
            return context

        def compare(context, name, sound_id=0, label=None, program_data=None):
            label = label or name
            ram = bytearray(pristine)
            save_state(context, ram)
            struct.pack_into('>IH', ram, STACK - RAM, RETURN, sound_id)
            emulator.mem_write(RAM, bytes(ram))
            emulator.mem_write(SHARED, bytes(context.shared))
            emulator.reg_write(k.UC_M68K_REG_SR, 0x2000)
            registers = {reg: rng.getrandbits(32) for reg in register_ids}
            registers[k.UC_M68K_REG_A5] = 0x410000
            for reg, value in registers.items():
                emulator.reg_write(reg, value)
            emulator.reg_write(k.UC_M68K_REG_A7, STACK)
            writes.clear()
            violations.clear()
            data = original_data if program_data is None else program_data
            args = [ctypes.byref(context)]
            if name in ('start', 'start_inner', 'stop'):
                args += [data, len(rom), sound_id]
            result = functions[name](*args)
            if result == -1:
                raise AssertionError(f'Native {name} unexpectedly rejected case {label}, ID {sound_id}')
            emulator.emu_start(entries[name], RETURN, count=30000)
            if violations:
                raise AssertionError(f'{label}: writes outside recovered state/stack {violations}')
            if emulator.reg_read(k.UC_M68K_REG_PC) != RETURN:
                raise AssertionError(f'{label}: original did not return')
            if emulator.reg_read(k.UC_M68K_REG_A7) != STACK + 4:
                raise AssertionError(f'{label}: original stack did not balance')
            for reg, value in registers.items():
                if emulator.reg_read(reg) != value:
                    raise AssertionError(f'{label}: original changed preserved register {reg}')
            expected = bytearray(ram)
            save_state(context, expected)
            actual = bytes(emulator.mem_read(RAM, RAM_SIZE))
            expected[STACK - RAM - 96:STACK - RAM] = actual[STACK - RAM - 96:STACK - RAM]
            if bytes(expected) != actual:
                offset = next(i for i, (a, b) in enumerate(zip(expected, actual)) if a != b)
                raise AssertionError(f'{label}, ID {sound_id}: Work RAM {RAM+offset:06x}: C={expected[offset]:02x}, original={actual[offset]:02x}')
            actual_shared = bytes(emulator.mem_read(SHARED, 2048))
            if bytes(context.shared) != actual_shared:
                offset = next(i for i, (a, b) in enumerate(zip(context.shared, actual_shared)) if a != b)
                raise AssertionError(f'{label}, ID {sound_id}: shared RAM {SHARED+offset:06x}: C={context.shared[offset]:02x}, original={actual_shared[offset]:02x}')
            counts[label] = counts.get(label, 0) + 1
            write_counts[label] = write_counts.get(label, 0) + len(writes)
            return result

        # Every ID and every used record format against untouched original ROM.
        for sound_id in range(209):
            for occupied in (False, True):
                context = fresh(occupied, rng.randrange(1024))
                compare(context, 'start', sound_id, 'all_ids_start')
                compare(context, 'stop', sound_id, 'all_ids_stop_after_start')
                compare(context, 'stop', sound_id, 'all_ids_repeated_stop')

        # Exercise all independent branches of both entry guards, including
        # signed mode-byte behavior and entry at 0x189c after the first guards.
        for guard0 in (0, 1, 255):
            for mode in (0, 1, 127, 128, 255):
                for flags in (0, 0x20, 0x40, 0x80, 0xFF):
                    for guard1 in (0, 1, 255):
                        for name in ('start', 'start_inner'):
                            context = fresh(True, 1020)
                            context.guard_408110, context.mode_41011d = guard0, mode
                            context.flags_40f7aa, context.guard_40e7cc = flags, guard1
                            compare(context, name, 0x69, 'guards_' + name)
        for sound_id in (209, 210, 0x7FFF, 0x8000, 0xFFFF):
            compare(fresh(True, 1023), 'start', sound_id, 'invalid_start_ids')

        # Positive counters expire, zero stays zero, and signed negative
        # counters do not tick. All slot/timer bytes are compared independently.
        for index in range(1, 17):
            for counter in (0, 1, 2, 0x7FFF, 0x8000, 0xFFFF):
                context = fresh(True, 1022)
                context.slots_and_timers[:] = bytes(64)
                context.slots_and_timers[index - 1] = 0x55
                context.slots_and_timers[14 + index*2:16 + index*2] = counter.to_bytes(2, 'big')
                compare(context, 'tick', label='countdown_edges')
        for _ in range(random_cases):
            compare(fresh(True, rng.randrange(1024)), 'tick', label='random_tick')
            compare(fresh(True, rng.randrange(1024)), 'stop_all', label='random_stop_all')
            compare(fresh(True, rng.randrange(1024)), 'reset_link', label='reset_link')

        # Synthetic descriptor values cover duration=0, signed hold counters,
        # every group/slot and bank-ring wrap while retaining original code.
        pointer = struct.unpack_from('>I', rom, 0xEBF16 + 0x69 * 4)[0]
        for group in (1, 2):
            for slot in range(1, 9):
                for duration in (0, 1, 127, 128, 255):
                    modified = bytearray(rom)
                    modified[pointer + 1], modified[pointer + 3], modified[pointer + 7] = group, slot, duration
                    emulator.mem_write(pointer, bytes(modified[pointer:pointer + 8]))
                    native_data = (ctypes.c_uint8 * len(modified)).from_buffer_copy(modified)
                    context = fresh(True, 1023)
                    compare(context, 'start', 0x69, 'synthetic_record_edges', native_data)
                    compare(context, 'tick', label='synthetic_followup_tick')
                    compare(context, 'stop', 0x69, 'synthetic_followup_stop', native_data)
        emulator.mem_write(pointer, rom[pointer:pointer + 8])

        # A stale stop ID must stop the currently tracked note in its shared
        # slot, rather than blindly emit the note number stored in that ID.
        sequence_context = fresh(False, 1018)
        compare(sequence_context, 'start', 0x69, 'replacement_sequence')
        compare(sequence_context, 'start', 0x68, 'replacement_sequence')
        compare(sequence_context, 'stop', 0x69, 'replacement_sequence')
        sequence_packet = (ctypes.c_uint8 * 256)()
        replacement_packets = []
        while True:
            length = library.powergoal_sound_pop_packet(ctypes.byref(sequence_context), sequence_packet, 256)
            if length == 0:
                break
            if length < 0:
                raise AssertionError('Replacement sequence produced malformed packets')
            replacement_packets.append(bytes(sequence_packet[:length]).hex())
        assert replacement_packets == ['068d0106404b', '068e0106226f', '058f010622',
                                       '068d0106404b', '068e0106206e', '058f010620']

        # Independent host transport contract, including a packet crossing1023.
        context = fresh(False, 1023)
        compare(context, 'start', 0x69, 'transport_start')
        expected = []
        position = 1023
        destination = struct.unpack('>H', bytes(context.shared[0x480:0x482]))[0] // 2
        while position != destination:
            length = context.shared[position]
            expected.append(bytes(context.shared[(position + i) & 1023] for i in range(length)))
            position = (position + length) & 1023
        packet = (ctypes.c_uint8 * 256)()
        actual = []
        while True:
            length = library.powergoal_sound_pop_packet(ctypes.byref(context), packet, 256)
            if length == 0:
                break
            if length < 0:
                raise AssertionError('Host transport rejected valid ring')
            actual.append(bytes(packet[:length]))
        assert actual == expected and library.powergoal_sound_pending_bytes(ctypes.byref(context)) == 0

        malformed = fresh()
        malformed.shared[0x480:0x482] = b'\x00\x06'
        malformed.shared[0] = 4
        before = bytes(malformed)
        assert library.powergoal_sound_pop_packet(ctypes.byref(malformed), packet, 256) == -1
        assert bytes(malformed) == before

        # A separate emulator and a real gameplay call: reject an interrupted
        # or incomplete return, then compare every non-stack Work RAM byte and
        # every byte of shared RAM, including the consumer pointer.
        mame_result = None
        if mame_capture is not None:
            lines = (mame_capture / 'debug.log').read_text().splitlines()
            def registers_for(label):
                line = next(line for line in lines if line.startswith(label + ' '))
                return {name: int(value, 16) for name, value in re.findall(r'([A-Z][A-Z0-9]*)=([0-9A-Fa-f]+)', line)}
            before_regs, after_regs = registers_for('BEFORE'), registers_for('AFTER')
            before_ram = (mame_capture / 'before-workram.bin').read_bytes()
            after_ram = (mame_capture / 'after-workram.bin').read_bytes()
            before_shared = (mame_capture / 'before-shared.bin').read_bytes()
            after_shared = (mame_capture / 'after-shared.bin').read_bytes()
            if len(before_ram) != RAM_SIZE or len(after_ram) != RAM_SIZE or len(before_shared) != 2048 or len(after_shared) != 2048:
                raise AssertionError('MAME capture has incorrect memory extents')
            stack_offset = before_regs['SP'] - RAM
            if not 96 <= stack_offset < RAM_SIZE - 6:
                raise AssertionError('MAME call stack is outside captured RAM')
            return_pc, sound_id = struct.unpack_from('>IH', before_ram, stack_offset)
            if (before_regs['PC'] != 0x1886 or before_regs['A5'] != 0x410000
                    or after_regs['PC'] != return_pc or after_regs['SP'] != before_regs['SP'] + 4
                    or before_regs['ID'] != sound_id):
                raise AssertionError('MAME evidence is not a completed sound-start call')
            context = SoundContext()
            load_state(context, before_ram, before_shared)
            status = functions['start'](ctypes.byref(context), original_data, len(rom), sound_id)
            expected_ram = bytearray(before_ram)
            save_state(context, expected_ram)
            expected_ram[stack_offset - 96:stack_offset] = after_ram[stack_offset - 96:stack_offset]
            if bytes(expected_ram) != after_ram or bytes(context.shared) != after_shared:
                raise AssertionError('Native sound production differs from independent MAME call')
            initial_cursor = struct.unpack_from('>H', before_shared, 0x480)[0] // 2
            final_cursor = struct.unpack_from('>H', after_shared, 0x480)[0] // 2
            packet_hex = []
            cursor = initial_cursor
            while cursor != final_cursor:
                length = after_shared[cursor]
                if length < 2 or length > ((final_cursor - cursor) & 1023):
                    raise AssertionError('MAME published malformed packets')
                packet_hex.append(bytes(after_shared[(cursor+i) & 1023] for i in range(length)).hex())
                cursor = (cursor + length) & 1023
            mame_result = {'passed': True, 'capture': str(mame_capture), 'sound_id': sound_id,
                           'entry_pc': 0x1886, 'return_pc': return_pc, 'stack_return_verified': True,
                           'full_nonstack_workram_equal': True, 'all_shared_bytes_equal': True,
                           'status': status, 'packets_hex': packet_hex,
                           'before_workram_sha256': hashlib.sha256(before_ram).hexdigest(),
                           'after_workram_sha256': hashlib.sha256(after_ram).hexdigest()}

    report = {'passed': True, 'program_sha256': PROGRAM_SHA256, 'unicorn': unicorn.__version__,
              'cpu_model': 'MC68020', 'c_standard': 'C11', 'case_counts': counts,
              'total_original_routine_calls': sum(counts.values()), 'observed_guest_write_counts': write_counts,
              'comparison': 'Full Work RAM and all 2048 shared bytes, excluding only bounded callee stack scratch; preserved registers and return stack checked',
              'synthetic_data_note': 'synthetic_* cases change only one table record; executed instruction bytes remain original',
              'host_packet_transport': {'passed': True, 'wrap_test_packets_hex': [x.hex() for x in actual],
                                        'malformed_packet_rejected_without_state_change': True},
              'replacement_and_stale_stop_packets_hex': replacement_packets,
              'independent_mame_call': mame_result,
              'limitations': ['Original instruction validation uses Unicorn; independent live MAME calls are separate evidence',
                              'Only record formats present in the verified game table are accepted',
                              'This is main-CPU command production, not the audio-CPU sequencer or synthesizer']}
    output.mkdir(parents=True, exist_ok=True)
    if event_capture is not None:
        event_map = map_event_capture(rom, event_capture)
        (output / 'event-map.json').write_text(json.dumps(event_map, indent=2) + '\n')
        report['passive_event_map'] = {'passed': True, 'capture': str(event_capture),
                                      'matched_runtime_event_publications': event_map['matched_runtime_event_publications']}
    report['sources_sha256'] = verify_source_snapshot(ROOT, source_hashes)
    report['sources_unchanged_during_run'] = True
    (output / 'validation.json').write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--program', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--random-cases', type=int, default=384)
    parser.add_argument('--mame-capture', type=Path, help='Completed before/after1886 call capture')
    parser.add_argument('--event-capture', type=Path, help='Passive breakpoint and packet-write capture')
    args = parser.parse_args()
    print(json.dumps(validate(args.program, args.out, args.random_cases, args.mame_capture, args.event_capture), indent=2))
