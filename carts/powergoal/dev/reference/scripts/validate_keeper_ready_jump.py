#!/usr/bin/env python3
"""M19 original-MC68020 proof of ready-jump1c7e6 and its real shared callers.

Only the selected M18 native-boundary RAM and original maincpu ROM are inputs.
Saved native goal registers are deliberately not used as keeper CPU registers.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile

from validate_keeper import (ROOT, RAM, SIZE, BALL, STACK, RETURN, SHA, Result,
                             w16, w32, r16, r32, s16, event_tuple)
from validation_provenance import source_snapshot, verify_source_snapshot

ACTOR = 0x412dc8
CONTEXT = 0x40a73c
BOUNDARY = ROOT / 'captures/native-m18-boundaries'
INPUTS = ('held8-before-next-attempt-workram.bin',
          'held8-at-boundary-workram.bin',
          'held8-before-next-attempt-snapshot.json',
          'held8-at-boundary-snapshot.json')
SOURCES = ('keeper', 'keeper_animation', 'contact', 'movement', 'ball_control',
           'ball_launch', 'player', 'geometry', 'walk_animation')
WATCH = (0x1be9a, 0x1bece, 0x1c370, 0x1c598, 0x1c714, 0x1c7ae,
         0x1c7e6, 0x1c814, 0x1c82a, 0x1c840, 0x1c862, 0x1c880,
         0x1c888, 0x1c89e, 0x1c8be, 0x1c8d6, 0x1c8ea, 0x1c956,
         0x1c964, 0x1ca34, 0x1cace, 0x1cbd0, 0x1cbea, 0x1cc36,
         0x1cfc6, 0x1e18e, 0x1e60a, 0x213aa, 0x2162e, 0x228e2,
         0x22996, 0x23448, 0x2b22a)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def routine_map(rom, report):
    def span(start, end, **extra):
        return {'start': hex(start), 'end_exclusive': hex(end),
                'sha256': sha(rom[start:end]), **extra}

    # Each literal opcode block is contained in this same record's code_ranges.
    ranges = [span(0x1c714, 0x1cace)]
    definitions = [
        (0x1c714, 0x1c72c, 'ready_init:', 'w16(c+0x26,0);',
         'Set actor bit7/reset animation; signed BYTE mode>40 branches to the distinct dive guard'),
        (0x1c72c, 0x1c742, 'w16(c+0x26,0);', None,
         'Clear movement speed; ball-side/keeper-side equality clears context24'),
        (0x1c742, 0x1c75a, 'if(r16(c+0x24)&&!c[0x33]&&ram[0xe860]>a[0x47])goto jump_init;', None,
         'Unsigned random-byte threshold selects separate1cfc6 jumping deflection'),
        (0x1c75a, 0x1c7ae, 'w32(a+0xf6,0x226f2);sequence(ram,a,0x21f34,0x21f44,0x21f44);', None,
         'Exact overlay and LOD body sequence setup'),
        (0x1c7ae, 0x1c7e6, 'ready:', 'ready_jump:',
         'Nonzero context24 enters ready jump; zero selects ground standing sequence'),
        (0x1c7e6, 0x1c7f8, 'ready_jump:', 'goto r82a;',
         'Signed WORD counter reads227dc+10; counter24 reads the next header000e'),
        (0x1c7f8, 0x1c814, 'ready_jump:', 'r814:',
         'World XY shadow with real4580/4716 projection; direct shared-body branch without a yield'),
        (0x1c814, 0x1c82a, 'r814:', 'r82a:',
         'Ground-only context35 state7/1c82a return before drawing'),
        (0x1c82a, 0x1c836, 'r82a:', 'animation(&out,a,rom);',
         'Owned-ball overlay before body; original22a2e call'),
        (0x1c836, 0x1c83a, 'body_render(out,a,powergoal_keeper_animation_tick(a,rom),0x228e2);', None,
         'Original228e2 cached-body request; native world metadata is separate'),
        (0x1c83a, 0x1c840, 'return contact_result(powergoal_keeper_contact(ram,actor_address,context_address,rom),out);', None,
         'Real213aa contact result and exposed same-side launch handoff'),
        (0x1c840, 0x1c862, 'if(hit){if(c[0x37])goto deflect;claim(ram,actor_address);}', None,
         'Eligible contact with context37: sound6f, real2162e, deferred1cbd0 recoil'),
        (0x1c862, 0x1c86e, 'if(hit){if(c[0x37])goto deflect;claim(ram,actor_address);}', None,
         'Eligible opponent claim via2b22a and publish41015d=ff'),
        (0x1c86e, 0x1c880, 'if(hit){if(c[0x37])goto deflect;claim(ram,actor_address);}', 'powergoal_move_actor(a,r16(a+0x5e),r16(c+0x26),q15);powergoal_bound_field_player(ram,actor_address);',
         'Real23448 Q15 movement and16f6e field bounds after drawing/contact'),
        (0x1c880, 0x1c89e, 'if(r16(c+0x12)>=24){', 'if(!(a[1]&0x40))goto ready_end;',
         'Unsigned WORD counter test and context35 state7/1c89e return'),
        (0x1c89e, 0x1c8be, 'r89e:', 'catch_init:',
         'Unowned finish resets height and selects state12; owned finish branches into catch'),
        (0x1c8be, 0x1c8e4, 'if(!(a[1]&0x40))goto ready_end;', 'if(!c[0x34]){emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);',
         'Owner and match-state0/5 guards, with exact ownership clearing otherwise'),
        (0x1c8e4, 0x1c910, 'if(!c[0x34]){emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);', None,
         'One-time6e sound, BYTE context34, ball stop, task1f stop and guarded match5 wake'),
        (0x1c910, 0x1c944, 'w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,(uint16_t)(r16(a+10)+0x300));', 'if(!r16(c+0x24)){',
         'Held-ball height+300, BYTE angle quantization and real1fcda asymmetric clamp'),
        (0x1c944, 0x1c956, 'if(!r16(c+0x24)){emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);goto catch_init;}', None,
         'Zero context24 emits6e and enters catch in this same interval'),
        (0x1c956, 0x1c964, 'ready_end:', 'r89e:',
         'WORD counter increment and exact stored continuation1c7ae'),
        (0x1c964, 0x1c980, 'catch_init:', 'a[0]&=0x7f;',
         'Context37 catch branch performs2162e and enters1cbd0 immediately'),
        (0x1c980, 0x1c9a0, 'catch_init:', 'if(c[0x33]||!extended_inside(r16(a+6)))goto outside_catch_init;',
         'Clear jumping flag; context33 or signed-X limit selects outside carry'),
        (0x1c9a0, 0x1ca34, 'reset_animation(a);w32(a+0xf6,0x226f0);', 'catching:',
         'Catch sequence/overlay, zero or20 timer, sound74 and BYTE-facing setup'),
        (0x1ca34, 0x1ca64, 'catching:', 'if(extended_inside(r16(a+6)))powergoal_move_actor',
         'Ball height+100, offset, overlay and second cached body in the same interval'),
        (0x1ca64, 0x1cace, 'if(extended_inside(r16(a+6)))powergoal_move_actor', 'outside_catch_init:',
         'Catch movement, effect/countdown or height reset and packed0d01e60a continuation'),
    ]
    blocks = []
    for start, end, anchor, end_anchor, meaning in definitions:
        symbol = {0x1c836: 'animation', 0x1c83a: 'contact'}.get(start, 'powergoal_keeper_continue')
        block = span(start, end, opcode_bytes_hex=rom[start:end].hex(),
                     c_function=symbol, c_anchor=anchor, meaning=meaning)
        if end_anchor:
            block['c_end_anchor'] = end_anchor
        assert any(int(x['start'], 0) <= start < end <= int(x['end_exclusive'], 0) for x in ranges)
        blocks.append(block)
    tables = [span(0x227dc, 0x227e6, width=2, meaning='Height-program header; negative counters read preceding words'),
              span(0x227e6, 0x22816, width=2, meaning='24 original height WORDs; maximum432'),
              span(0x22816, 0x22818, width=2, meaning='Next header WORD000e genuinely read at counter24'),
              span(0x21f34, 0x21f54, width=2, meaning='Ready transition LOD body sequences'),
              span(0x226f2, 0x226fa, width=2, meaning='Ready owned-ball overlay sequence'),
              span(0x1e72c, 0x1e74c, width=2, meaning='Eight direction-dependent held-ball XY offsets')]
    common = {'c_source': 'logic/recovered_keeper.c', 'header': 'logic/recovered_keeper.h',
              'validation_report': 'build/pwrgoal/keeper-ready-jump/validation.json'}
    return {'program_sha256': SHA, 'milestone': 'M19', 'new_public_c_functions': 0,
            'address_units': 'Original MC68020 byte addresses; all endpoints exclusive.',
            'validation': f"{report['cases']} current-source original-MC68020 interval comparisons; no historical receipt is recounted.",
            'routines': [
                {**common, 'c_function': 'powergoal_keeper_continue', 'role': 'coroutine',
                 'title': 'Keeper ready jump1c7e6, genuine shared contact/catch and exact state returns',
                 'entries': [hex(v) for v in (0x1c714, 0x1c7ae, 0x1c7e6, 0x1c814, 0x1c82a, 0x1c89e, 0x1c8ba, 0x1c956, 0x1c964)],
                 'code_ranges': ranges, 'asm_c_blocks': blocks, 'tables': tables,
                 'validation_groups': [g for g in report['groups'] if g != 'true_state2_dispatch_and_stored_resumes'],
                 'aliases': ['ground_shadow', 'body_render', 'animation', 'plain_animation', 'contact',
                             'claim', 'match5', 'publish_match5', 'ball_offset', 'ball_offset_table',
                             'continuation', 'change', 'reset_animation', 'sequence', 'standing'],
                 'notes': 'The46-byte1c7e6 prefix is new; shared original bodies were already translated and are rechecked only along these paths. Extra event11 is native draw-time world-state metadata, not an original queue request. The original228e2 cached projection is preserved. Original queue calls are patched to RTS only at declared allocation/sound/task boundaries; all projection, height, contact, movement and claim code executes unchanged.',
                 'external_boundaries': [{'entry': hex(pc), 'meaning': meaning} for pc, meaning in (
                     (0x31a0, 'Ordered projected body/overlay allocation boundary'),
                     (0x3220, 'Ground-shadow allocation after original4580/4716'),
                     (0x1886, 'Ordered sound request'), (0x9e4, 'Task stop'),
                     (0xaee, 'Match task wake'), (0x52be, 'Effect allocation'),
                     (0x2b0f0, 'Existing same-side lofted launch handoff; D0/D1/D2 and stack compared'),
                     (0x2b01e, 'Existing same-side ground launch handoff; D0/D1/D2 and stack compared'))]},
                {**common, 'c_function': 'powergoal_keeper_tick', 'role': 'dispatcher',
                 'title': 'Actual keeper state2 entry and stored/packed continuation caller',
                 'entries': ['0x1be9a'], 'code_ranges': [span(0x1be9a, 0x1bed0)],
                 'validation_groups': ['selected_M18_before_actual_dispatch', 'true_state2_dispatch_and_stored_resumes', 'complete_ready_to_real_state_return'],
                 'asm_c_blocks': [span(0x1be9a, 0x1bed0, opcode_bytes_hex=rom[0x1be9a:0x1bed0].hex(),
                                       c_function='powergoal_keeper_tick', c_anchor='uint8_t *a=ptr(ram,actor_address);',
                                       meaning='Signed packed-state byte or changed-state ROM lookup, real1bece JSR and1bed0 return')],
                 'tables': [span(0x1bef0, 0x1bf44, width=4, meaning='Original21-entry keeper state table')],
                 'notes': 'A2/A5/A6 are native caller addresses, not measured physical keeper registers. Unknown GPRs are varied fixtures. Historical goal register context is never substituted.'}]}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out', type=Path, default=ROOT / 'build/pwrgoal/keeper-ready-jump/validation.json')
    args = ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K

    rom = (ROOT / 'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert sha(rom) == SHA
    inputs = [{'path': str((BOUNDARY / name).relative_to(ROOT)), 'bytes': (BOUNDARY / name).stat().st_size,
               'sha256': sha((BOUNDARY / name).read_bytes())} for name in INPUTS]
    before = (BOUNDARY / INPUTS[0]).read_bytes()
    base = (BOUNDARY / INPUTS[1]).read_bytes()
    assert len(base) == len(before) == SIZE
    program = (C.c_uint8 * len(rom)).from_buffer_copy(rom)
    q15 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x208a))
    u = U.Uc(U.UC_ARCH_M68K, U.UC_MODE_BIG_ENDIAN)
    u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0, 0x100000); u.mem_write(0, rom); u.mem_map(RAM, SIZE)
    boundaries = {0x1886: 1, 0x9e4: 2, 0xaee: 3, 0x52be: 4, 0x31a0: 5,
                  0x3220: 9, 0xa36: 6, 0x1a4e: 7, 0xa8a: 8}
    for pc in boundaries:
        u.mem_write(pc, b'\x4e\x75')
    counts = Counter(); writes_by_group = Counter(); events_by_group = Counter()
    branches = Counter(); outcomes = Counter(); metadata_counts = Counter(); stack_shapes = Counter()
    observed = []; body_states = []; writes = []; visits = []; metadata_seen = False
    external_stop = 0; maximum_events = 0; maximum_stack_depth = 0
    witnesses = []; flows = []; height_rows = []

    def reg(name):
        return u.reg_read(getattr(K, 'UC_M68K_REG_' + name))

    def gw(a):
        return int.from_bytes(u.mem_read(a, 2), 'big')

    def gl(a):
        return int.from_bytes(u.mem_read(a, 4), 'big')

    def code(uc, pc, size, user):
        nonlocal metadata_seen
        if pc == external_stop:
            uc.emu_stop(); return
        if pc in WATCH:
            branches[hex(pc)] += 1; visits.append(pc)
        if pc == 0x1c7e6:
            metadata_seen = True
        kind = boundaries.get(pc)
        if kind is None:
            return
        sp = reg('A7')
        if kind in (1, 2, 3, 6, 7):
            event = (kind, gw(sp + 4), 0, 0, 0, 0, 0)
        elif kind == 4:
            event = (kind, reg('D0') & 65535, reg('D2') & 65535, reg('D3') & 65535, reg('D4') & 65535, 0, 0)
        elif kind == 8:
            event = (kind, gw(sp + 4), 0, 0, 0, 0, gl(sp + 6))
        elif kind == 9:
            event = (kind, reg('D0') & 65535, gw(ACTOR + 6), gw(ACTOR + 8), 0, 0, 0)
        else:
            event = (kind, reg('D0') & 65535, reg('D0') >> 16, reg('D2') & 65535,
                     reg('D3') & 65535, reg('D4') & 65535, reg('A0') & 65535)
            source = {0x22948: 0x228e2, 0x229e0: 0x22996}.get(gl(sp))
            if source and metadata_seen:
                body_states.append((len(observed), gw(ACTOR + 6), gw(ACTOR + 8), gw(ACTOR + 10), source))
        observed.append(event)

    def written(uc, access, address, size, value, user):
        writes.append((address, size))
        assert RAM <= address and address + size <= RAM + SIZE, ('write outside work RAM', hex(address), size)

    u.hook_add(U.UC_HOOK_CODE, code)
    u.hook_add(U.UC_HOOK_MEM_WRITE, written)
    sources = [ROOT / 'logic' / f'recovered_{name}.c' for name in SOURCES]
    hashes = source_snapshot(ROOT, sources, Path(__file__), additional=[ROOT / 'scripts/validate_keeper.py'])

    def initial(side=0, owner=False):
        b = bytearray(base); a = ACTOR; c = CONTEXT
        b[a-RAM] = 0x80 | side; b[a+1-RAM] = 0x41 if owner else 1
        w16(b, a+6, -6656 if side else 6656); w16(b, a+8, 4096); w16(b, a+10, 0)
        w16(b, a+0x40, 26); w16(b, a+0xfa, 31); b[a+0x47-RAM] = 88; b[a+0xfc-RAM] = 72
        w16(b, a+0x5e, 64); w16(b, a+0xf0, 0 if side else 128)
        w16(b, a+0x58, 0xffff); w16(b, a+0x5a, 0)
        # Deliberately different from a fresh projection of the new jump height.
        w16(b, a+0x4c, 13); w16(b, a+0x4e, 27); w16(b, a+0x50, 0x1234); w16(b, a+0x52, 4096)
        w16(b, a+0x20, 2 if side == 0 else 5)
        w32(b, a+0xe6, 0x21f44); w32(b, a+0xf6, 0x226f2); w16(b, a+0xec, 2)
        w16(b, a+0xe2, 2); w16(b, a+0xe4, 2); w32(b, a+0xde, 0x1c7ae)
        w32(b, a+0x66, 0x413a48 if side else 0x4139c8)
        b[c-RAM:c-RAM+58] = bytes(58); b[c+3-RAM] = 0x40
        w16(b, c+0x18, 4096); w16(b, c+0x24, 1); w16(b, c+10, 128)
        w16(b, c+0x2c, 0x1200)
        b[BALL-RAM] = 0x10 | ((1-side) << 6) | (128 if owner else 0)
        w16(b, BALL+6, 2000 if side else -2000); w16(b, BALL+8, 4096); w16(b, BALL+10, 100)
        w16(b, BALL+0x20, 0 if side else 128); w16(b, BALL+0x22, 64); w16(b, BALL+0x3e, 0)
        w32(b, 0x411b8a, a if owner else 0x4123c8); w32(b, 0x411b8e, 0x4123c8)
        w16(b, 0x410090, 0); b[0x410126-RAM] = 0; b[0x40f7b5-RAM] &= 0xbf
        w16(b, 0x40e860, 0); w16(b, 0x408114, 0); w16(b, 0x40fc48, 2)
        w16(b, 0x411b9c, 6); b[0x4139de-RAM] = 0; b[0x413a5e-RAM] = 0
        return b

    with tempfile.TemporaryDirectory(prefix='powergoal-keeper-ready-jump-') as tmp:
        so = Path(tmp) / 'keeper.so'
        # The probe exercises only native metadata capacity; no oracle code is altered.
        bridge = Path(tmp) / 'probe.c'
        bridge.write_text('#include "' + str(ROOT / 'logic/recovered_keeper.c') + '"\n'
            'powergoal_keeper_result ready_metadata_probe(unsigned count,unsigned enabled,unsigned requested){'
            'uint8_t a[256]={0};powergoal_keeper_result r={0};powergoal_keeper_render image={0};'
            'r.event_count=count;r.reserved=enabled;image.requested=(uint8_t)requested;'
            'w16(a+6,17);w16(a+8,19);w16(a+10,23);body_render(&r,a,image,0x228e2);return r;}\n')
        subprocess.run(['cc', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-shared', '-fPIC',
                        str(bridge), *map(str, sources[1:]), '-o', str(so)], check=True)
        lib = C.CDLL(str(so)); ptr = C.POINTER(C.c_uint8); tab = C.POINTER(C.c_int16)
        lib.powergoal_keeper_continue.argtypes = [ptr, C.c_uint32, C.c_uint32, C.c_uint32, ptr, tab]
        lib.powergoal_keeper_continue.restype = Result
        lib.powergoal_keeper_tick.argtypes = [ptr, C.c_uint32, C.c_uint32, ptr, tab]
        lib.powergoal_keeper_tick.restype = Result
        lib.ready_metadata_probe.argtypes = [C.c_uint, C.c_uint, C.c_uint]
        lib.ready_metadata_probe.restype = Result

        def case(group, entry, b, dispatch=False, fixture=0, witness=None):
            nonlocal external_stop, metadata_seen, maximum_events, maximum_stack_depth
            native = (C.c_uint8 * SIZE).from_buffer_copy(b)
            if dispatch:
                result = lib.powergoal_keeper_tick(native, ACTOR, CONTEXT, program, q15)
            else:
                result = lib.powergoal_keeper_continue(native, ACTOR, CONTEXT, entry, program, q15)
            assert result.external_entry in (0, 0x2b0f0, 0x2b01e), (group, 'unexpected untranslated entry', hex(result.external_entry))
            external_stop = result.external_entry
            observed.clear(); body_states.clear(); writes.clear(); visits.clear(); metadata_seen = False
            u.mem_write(RAM, bytes(b)); u.mem_write(STACK, RETURN.to_bytes(4, 'big'))
            pattern = (0, 0x1234abcd, 0xffffffff, 0x80000050)[fixture % 4]
            for name in [f'D{i}' for i in range(8)] + ['A0', 'A1', 'A3', 'A4']:
                u.reg_write(getattr(K, 'UC_M68K_REG_'+name), pattern)
            for name, value in (('A2', ACTOR), ('A5', 0x410000), ('A6', CONTEXT), ('SR', 0x2000), ('A7', STACK)):
                u.reg_write(getattr(K, 'UC_M68K_REG_'+name), value)
            start = 0x1be9a if dispatch else entry; stop = 0x1bed0 if dispatch else RETURN
            try:
                u.emu_start(start, stop, count=2000000)
            except U.UcError as error:
                raise AssertionError((group, counts[group], hex(start), hex(reg('PC')), str(error))) from error
            assert reg('PC') == (external_stop or stop), (group, 'PC', hex(reg('PC')), hex(external_stop or stop))
            actual = bytearray(u.mem_read(RAM, SIZE)); wanted = bytearray(native)
            wanted[STACK-RAM-256:STACK-RAM+4] = actual[STACK-RAM-256:STACK-RAM+4]
            if wanted != actual:
                delta = [(hex(i+RAM), b[i], wanted[i], actual[i]) for i in range(SIZE) if wanted[i] != actual[i]]
                raise AssertionError((group, counts[group], hex(start), 'RAM', delta[:25]))
            expected = []; metadata = []
            assert result.event_count <= 16
            for i, event in enumerate(result.events[:result.event_count]):
                if event.kind == 11:
                    assert event.id == i+1 < result.event_count and result.events[i+1].kind == 5
                    assert event.p4 == 0
                    metadata.append((len(expected), event.p1, event.p2, event.p3, event.address))
                else:
                    expected.append(event_tuple(event))
            assert observed == expected, (group, counts[group], 'original events', observed, expected)
            assert body_states == metadata, (group, counts[group], 'body world-state metadata', body_states, metadata)
            assert result.reserved == int(metadata_seen), (group, 'metadata enabled/truncated', result.reserved, metadata_seen)
            assert result.next_entry == r32(actual, ACTOR+0xde), (group, 'continuation')
            for name, value in (('A2', ACTOR), ('A5', 0x410000), ('A6', CONTEXT)):
                assert reg(name) == value, (group, 'caller register', name, hex(reg(name)))
            if external_stop:
                assert [reg(f'D{i}') & 65535 for i in range(3)] == [result.external_d0, result.external_d1, result.external_d2]
                # JSR213aa plus the true launch JSR; dispatcher adds one return.
                assert reg('A7') == STACK - (12 if dispatch else 8), (group, 'launch handoff stack', hex(reg('A7')))
            else:
                assert reg('A7') == STACK + (0 if dispatch else 4), (group, 'real RTS stack', hex(reg('A7')))
            depth = max([STACK-a for a, _ in writes if STACK-256 <= a < STACK] or [0])
            maximum_stack_depth = max(maximum_stack_depth, depth)
            maximum_events = max(maximum_events, result.event_count)
            counts[group] += 1; writes_by_group[group] += len(writes); events_by_group[group] += len(observed)
            metadata_counts[group] += len(metadata); outcomes[hex(result.external_entry or result.next_entry)] += 1
            stack_shapes[f"{'dispatcher' if dispatch else 'direct'}:{reg('A7')-STACK}"] += 1
            record = {'entry': hex(start), 'stop_pc': hex(reg('PC')), 'next_entry': hex(result.next_entry),
                      'state': r16(actual, ACTOR+0xe2), 'counter': r16(actual, CONTEXT+0x12),
                      'post_height': r16(actual, ACTOR+10), 'events': expected,
                      'body_world_states': metadata, 'visited': [hex(x) for x in visits],
                      'SP_delta': reg('A7')-STACK, 'stack_write_depth': depth}
            if witness:
                record.update(label=witness, unknown_GPR_fixture=hex(pattern),
                              original_end_registers={name: hex(reg(name)) for name in
                                                      [f'D{i}' for i in range(8)]+[f'A{i}' for i in range(8)]+['SR', 'PC']},
                              live_return_words=[hex(gl(reg('A7')+4*i)) for i in range(3)] if external_stop else [])
                witnesses.append(record)
            return bytearray(native), result, record

        for fixture in range(4):
            case('selected_M18_direct_boundary', 0x1c7e6, bytearray(base), fixture=fixture,
                 witness=f'M18 post boundary; unknown GPR variant{fixture}')
            case('selected_M18_before_actual_dispatch', 0, bytearray(before), dispatch=True, fixture=fixture,
                 witness=f'M18 before-attempt fixture; stored1c598 with old RNG selects1cfc6; unknown GPR variant{fixture}')
        print('M19 selected native boundary and true caller: passed8', flush=True)

        for side in (0, 1):
            for owner in (False, True):
                for counter in (*range(25), 25, 0x7fff, 0x8000, 0xfffe, 0xffff):
                    b = initial(side, owner); w16(b, CONTEXT+0x12, counter)
                    _, _, row = case('height_WORD_index_counter0_24_signed_edges_and_owner', 0x1c7e6, b)
                    first = row['body_world_states'][0]
                    address = 0x227e6 + s16(counter)*2
                    assert first[3] == int.from_bytes(rom[address:address+2], 'big')
                    if side == 0 and not owner:
                        height_rows.append({'counter': counter, 'signed_index': s16(counter), 'ROM_address': hex(address),
                                            'draw_height': first[3], 'post_height': row['post_height'], 'next_entry': row['next_entry']})

        for side in (0, 1):
            for lod in (0, 1, 2, 0xffff):
                for jump, same, flag33, seed in ((0, 0, 0, 0), (1, 0, 0, 88), (1, 0, 0, 89),
                                                (1, 0, 1, 255), (1, 1, 0, 255)):
                    for mode in (0x40, 0x41, 0x80, 0xff):
                        b = initial(side); w16(b, CONTEXT+0x24, jump); b[CONTEXT+0x33-RAM] = flag33
                        b[CONTEXT+3-RAM] = mode; b[0x40e860-RAM] = seed; w16(b, 0x40fc48, lod)
                        if same:
                            b[BALL-RAM] = (b[BALL-RAM] & ~64) | (side << 6)
                        case('setup_signed_mode_LOD_side_and_separate_1cfc6_guards', 0x1c714, b)

        for side in (0, 1):
            for counter in (0, 11, 24):
                height = int.from_bytes(rom[0x227e6+counter*2:0x227e8+counter*2], 'big')
                for speed in (0, 40, 41, 55, 56, 0xffff):
                    rect = 0x214fc + (8 if speed > 40 else 0)
                    left, width, top, depth = struct.unpack_from('>4H', rom, rect)
                    for dx, dy in ((-left-1, 0), (-left, 0), (width-left-1, 0), (width-left, 0),
                                   (0, -top-1), (0, -top), (0, depth-top-1), (0, depth-top)):
                        for relative_height in (0x21f, 0x220):
                            b = initial(side); w16(b, CONTEXT+0x12, counter); w16(b, BALL+0x22, speed)
                            w16(b, BALL+6, r16(b, ACTOR+6)+dx); w16(b, BALL+8, r16(b, ACTOR+8)+dy)
                            w16(b, BALL+10, height+relative_height)
                            case('real_contact_rectangles_height_limit_and_unsigned_speed', 0x1c7e6, b)
                for same in (0, 1):
                    for ballheight in (0, 0x60, 0x61, 0x7fff, 0x8000, 0xffff):
                        for speed in (55, 56, 0xffff):
                            b = initial(side); w16(b, CONTEXT+0x12, counter)
                            w16(b, BALL+6, r16(b, ACTOR+6)); w16(b, BALL+8, r16(b, ACTOR+8))
                            w16(b, BALL+10, ballheight); w16(b, BALL+0x22, speed); w16(b, BALL+0x20, 0xabf0)
                            if same:
                                b[BALL-RAM] = (b[BALL-RAM] & ~64) | (side << 6)
                            case('contact_opponent_claim_same_side_launch_WORD_edges', 0x1c7e6, b,
                                 witness=f'same-side launch side{side} height{ballheight}' if same and counter == 0 and speed == 55 and ballheight in (0, 0x61) else None)
                for guard in ('ball_dead', 'actor_block', 'global_block', 'other_owner', 'match_change'):
                    b = initial(side); w16(b, CONTEXT+0x12, counter)
                    w16(b, BALL+6, r16(b, ACTOR+6)); w16(b, BALL+8, r16(b, ACTOR+8)); w16(b, BALL+10, height)
                    if guard == 'ball_dead': b[BALL-RAM] |= 1
                    elif guard == 'actor_block': b[ACTOR-RAM] |= 32
                    elif guard == 'global_block': b[0x410126-RAM] = 1
                    elif guard == 'other_owner': b[BALL-RAM] |= 128
                    else: w16(b, 0x410090, 2)
                    case('shared_contact_early_guards', 0x1c7e6, b)

        for side in (0, 1):
            for counter in (0, 23, 24):
                for match in (0, 1, 2, 5, 0xffff):
                    for notified in (0, 1, 255):
                        for jump in (0, 1):
                            b = initial(side, True); w16(b, CONTEXT+0x12, counter); w16(b, CONTEXT+0x24, jump)
                            w16(b, 0x410090, match); b[CONTEXT+0x34-RAM] = notified
                            case('held_guard_match5_once_and_ground_catch_tail', 0x1c7ae, b)
                for recoil in (0, 1):
                    for owner in (False, True):
                        b = initial(side, owner); w16(b, CONTEXT+0x12, counter); b[CONTEXT+0x37-RAM] = recoil
                        w16(b, BALL+6, r16(b, ACTOR+6)); w16(b, BALL+8, r16(b, ACTOR+8)); w16(b, BALL+10, 0)
                        case('opponent_deflect_deferred_or_same_interval_recoil', 0x1c7e6, b,
                             witness=f'counter{counter} owner{owner} recoil{recoil} side{side}' if recoil else None)

        for side in (0, 1):
            for owner in (False, True):
                for x in (-32768, -7425, -7169, -7168, -6912, -1, 0, 6912, 7168, 7169, 7425, 32767):
                    for y in (0, 4096, 8192):
                        b = initial(side, owner); w16(b, ACTOR+6, x); w16(b, ACTOR+8, y)
                        w16(b, CONTEXT+0x12, 24); w16(b, CONTEXT+0x26, 31)
                        case('draw_before_Q15_movement_bounds_and_inside_outside_catch', 0x1c7e6, b)
                for facing in (0, 15, 16, 31, 32, 127, 128, 239, 240, 255, 0xfff0):
                    b = initial(side, owner); w16(b, CONTEXT+10, facing); w16(b, CONTEXT+0x26, 31)
                    w16(b, ACTOR+0x5e, facing)
                    case('held_BYTE_quantization_and_movement_direction', 0x1c7e6, b)

        for side in (0, 1):
            for lod in (0, 1, 2):
                for owner in (False, True):
                    for index, dwell in ((0xffff, 0), (0, 0), (0, 1), (1, 0), (2, 1)):
                        for px, py in ((-224, 0), (223, 0), (-225, 0), (224, 0), (0, -112), (0, 255), (0, -113), (0, 256)):
                            b = initial(side, owner); w16(b, 0x40fc48, lod)
                            w32(b, ACTOR+0xe6, 0x21f34 if lod == 0 else 0x21f44)
                            w16(b, ACTOR+0x58, index); w16(b, ACTOR+0x5a, dwell)
                            w16(b, ACTOR+0x4c, px); w16(b, ACTOR+0x4e, py); w16(b, CONTEXT+0x12, 11)
                            _, _, row = case('cached_projection_clip_animation_phase_and_render_metadata', 0x1c7e6, b)
                            assert bool(row['body_world_states']) == (-224 <= px < 224 and -112 <= py < 256)

        for side in (0, 1):
            for entry in (0x1c814, 0x1c82a, 0x1c89e, 0x1c8ba, 0x1c956, 0x1c964):
                for owner in (False, True):
                    for turn in (0, 1):
                        b = initial(side, owner); b[CONTEXT+0x35-RAM] = turn
                        w16(b, CONTEXT+0x12, 24); w16(b, ACTOR+10, 14); w32(b, ACTOR+0xde, entry)
                        case('true_state2_dispatch_and_stored_resumes', 0, b, dispatch=True)
            for packed in (False, True):
                b = initial(side); w16(b, CONTEXT+0x20, 0); w16(b, CONTEXT+0x22, 0)
                if packed:
                    w32(b, ACTOR+0xde, 0x0201c370); w16(b, ACTOR+0xe2, 9); w16(b, ACTOR+0xe4, 8)
                else:
                    w16(b, ACTOR+0xe2, 2); w16(b, ACTOR+0xe4, 1)
                case('true_state2_dispatch_and_stored_resumes', 0, b, dispatch=True,
                     witness=f'real state2 caller side{side} packed{packed}')
            for ballheight in (0, 0x61):
                b = initial(side); b[BALL-RAM] = 0x10 | (side << 6)
                w16(b, BALL+6, r16(b, ACTOR+6)); w16(b, BALL+8, r16(b, ACTOR+8))
                w16(b, BALL+10, ballheight); w16(b, BALL+0x22, 55)
                case('true_state2_dispatch_and_stored_resumes', 0, b, dispatch=True,
                     witness=f'true caller nested launch handoff side{side} height{ballheight}')

        print('M19 directed scalar/branch/body cases:', sum(counts.values()), flush=True)
        for side in (0, 1):
            for owner in (False, True):
                for lod in (0, 1, 2):
                    b = initial(side, owner); w16(b, 0x40fc48, lod); trace = []
                    b, _, row = case('complete_ready_to_real_state_return', 0x1c714, b)
                    trace.append(row)
                    for interval in range(1, 40):
                        b, result, row = case('complete_ready_to_real_state_return', 0, b, dispatch=True)
                        trace.append(row)
                        if r32(b, ACTOR+0xde) == 0x0d01e60a or r16(b, ACTOR+0xe2) == 12:
                            b, result, row = case('complete_ready_to_real_state_return', 0, b, dispatch=True,
                                                 witness=f'actual state{13 if owner else 12} caller side{side} lod{lod}')
                            trace.append(row)
                            assert (0x1e60a if owner else 0x1e18e) in [int(pc, 0) for pc in row['visited']]
                            break
                    else:
                        raise AssertionError(('ready chain did not finish', side, owner, lod))
                    flows.append({'side': side, 'initial_owner': owner, 'LOD': lod, 'intervals': len(trace),
                                  'trace': [{k: row[k] for k in ('entry', 'next_entry', 'state', 'counter', 'post_height', 'body_world_states', 'SP_delta')} for row in trace]})

        metadata_capacity = []
        for count, enabled, requested in ((14, 1, 1), (15, 1, 1), (15, 1, 0), (0, 0, 1)):
            result = lib.ready_metadata_probe(count, enabled, requested)
            expected_count = count + (2 if enabled and requested and count <= 14 else int(bool(requested)))
            assert result.event_count == expected_count <= 16
            assert result.reserved == (3 if enabled and requested and count == 15 else enabled)
            metadata_capacity.append({'initial_count': count, 'enabled': enabled, 'requested': requested,
                                      'final_count': result.event_count, 'flags': result.reserved})

    verify_source_snapshot(ROOT, hashes)
    assert {69, 432, 14} <= {r['draw_height'] for r in height_rows}
    assert any(r['counter'] == 24 and r['draw_height'] == 14 and r['post_height'] == 0 for r in height_rows)
    report = {'status': 'passed', 'milestone': 'M19', 'suite': 'keeper_ready_jump_1c7e6',
              'program_sha256': SHA, 'cases': sum(counts.values()), 'groups': dict(counts),
              'source_hashes': hashes, 'source_identity': {'phase': 'before compile and verified after full suite',
                  'historical_keeper_receipts': 'Not overwritten or re-bound; existing source receipts remain historical.'},
              'input_files': inputs, 'original_engine': f'Unicorn{U.__version__}, UC_CPU_M68K_M68020, big endian',
              'M18_checkpoint_scope': 'The at-boundary seed is the exact native stop before1c7e6. The before-attempt seed precedes other native interval work: RNG40e860 changes e661->2bf8 and projection changes before the keeper. Running its unchanged stored1c598 directly is an explicit old-RNG fixture that legitimately selects separate1cfc6; it is not mislabelled as the actual next native keeper call. No unrecorded keeper GPR values are inferred.',
              'known_native_caller': {'actor_A2': hex(ACTOR), 'global_A5': '0x410000', 'context_A6': hex(CONTEXT)},
              'register_scope': 'Native M18 caller addresses are known. Physical keeper GPRs/SR/stack are not measured; four explicit GPR fixture patterns prove selected intervals. A2/A5/A6, actual PC/SP/RTS and exposed launch D0/D1/D2 are checked. Other original end registers are recorded as witnesses, not falsely equated to an unexposed C register file.',
              'RAM_scope': 'All128KiB compared byte-for-byte, excluding only the explicitly synthetic260-byte call-stack window. All CPU writes must stay in work RAM. No renderer/audio queue or unrelated scheduler RAM is replayed.',
              'ordered_original_events_by_group': dict(events_by_group), 'original_RAM_write_counts': dict(writes_by_group),
              'draw_metadata_by_group': dict(metadata_counts), 'maximum_event_count_in_original_cases': maximum_events,
              'maximum_original_stack_write_depth': maximum_stack_depth, 'stack_return_shapes': dict(stack_shapes),
              'branch_counts': dict(branches), 'outcomes': dict(outcomes), 'height_WORD_reads': height_rows,
              'selected_witnesses': witnesses, 'complete_chains': flows,
              'native_metadata_capacity_checks': {'count': len(metadata_capacity), 'included_in_original_case_count': False, 'cases': metadata_capacity},
              'metadata_contract': 'Event11 precedes exactly its indexed requested body event; p1/p2/p3 are worldXYZ at original draw call, address228e2/22996, p4zero. It is not an original queue event. Original cached projected body arguments are compared separately and never recomputed from the new height.',
              'queue_boundaries': {hex(pc): kind for pc, kind in boundaries.items()},
              'new_independent_MAME_capture': False,
              'limits': ['This is original-opcode differential execution using selected native boundary inputs, not a new independent natural MAME recording.',
                         'Same-side launch calls retain their existing2b0f0/2b01e external handoff; no guessed follow-through.',
                         'No full historical keeper matrix is rerun. The46-byte ready prefix plus exercised shared paths receive current-source evidence.']}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2)+'\n')
    (args.out.parent / 'routine-map.json').write_text(json.dumps(routine_map(rom, report), indent=2)+'\n')
    print(json.dumps({'status': 'passed', 'cases': report['cases'], 'groups': dict(counts),
                      'complete_chains': len(flows), 'max_events': maximum_events, 'out': str(args.out)}, indent=2))


if __name__ == '__main__':
    main()
