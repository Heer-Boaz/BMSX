#!/usr/bin/env python3
"""M17 scorer10296/10118: original MC68020 instructions versus portable C.

Uses only the two selected M16 RAM/snapshot pairs and the supplied ROM.
Projection/renderer, scheduler and sound queues are explicit boundaries;
arithmetic, ROM programmes, callbacks, movement and shared tails run unchanged.
The report contains counts, hashes and compact transition records, not RAM dumps.
"""
import argparse
import ctypes as C
import hashlib
import json
import random
import struct
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

from validate_goal_actor import State, Render, Result, r16, r32, w16, w32, buf
from validate_match import evs
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT = Path(__file__).resolve().parents[1]
RAM, SIZE, STACK, RETURN, ACTOR = 0x400000, 0x20000, 0x417000, 0xff000, 0x412ec8
ROM_SHA = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
NAMES = ('goal_actor', 'match', 'keeper', 'ai_animation', 'field', 'ball_control',
         'player', 'input', 'geometry', 'movement', 'animation',
         'keeper_animation', 'walk_animation', 'ball_launch', 'contact')
CALLBACKS = {0x101f4, 0x101fc, 0x1023a, 0xfd40, 0x10246}
WATCH = CALLBACKS | {0xf5d8, 0xf5f0, 0xf630, 0xf670, 0x10608, 0x106b0,
                    0x10148, 0xff0e, 0x102a0, 0x102b8, 0x1031e}
RESUMES = {0x10b94: 0x10bd4, 0x10c20: 0x10c34, 0x102ba: 0x1031a,
           0x1017a: 0x101ec, 0xf5ec: 0xf5ea, 0xff4c: 0xff92,
           0xffc2: 0xfff0}


def sha(b):
    return hashlib.sha256(b).hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--quick', action='store_true')
    ap.add_argument('--out', type=Path, default=ROOT / 'build/pwrgoal/scorer-variants/validation.json')
    args = ap.parse_args()
    args.out = args.out.resolve()
    import unicorn as U
    from unicorn import m68k_const as K
    rom = (ROOT / 'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert sha(rom) == ROM_SHA
    program = (C.c_uint8 * len(rom)).from_buffer_copy(rom)
    q14 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x228a))
    q15 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x208a))
    fixture_dir = ROOT / 'captures/native-m16-boundaries'
    fixtures, inputs = {}, []
    for label in ('neutral', 'held8'):
        ramfile = fixture_dir / f'{label}-at-boundary-workram.bin'
        snapshot = fixture_dir / f'{label}-at-boundary-snapshot.json'
        raw, data = ramfile.read_bytes(), json.loads(snapshot.read_text())
        context = next(x for x in data['native_fixture_goal_context'] if int(x['actor'], 0) == ACTOR)
        fixtures[label] = (raw, context)
        for path in (ramfile, snapshot):
            inputs.append({'path': str(path.relative_to(ROOT)), 'bytes': path.stat().st_size, 'sha256': sha(path.read_bytes())})
    sources = [ROOT / f'logic/recovered_{name}.c' for name in NAMES]
    hashes = source_snapshot(ROOT, sources, __file__, additional=[
        ROOT / 'scripts/validate_goal_actor.py', ROOT / 'scripts/validate_match.py',
        ROOT / 'scripts/validate_sound_commands.py'])
    rng = random.Random(0x1710118)
    counts, instruction_counts, callback_counts = Counter(), Counter(), Counter()
    event_counts, write_counts, case_digests = Counter(), Counter(), {}
    chains, conversions = [], []
    u = U.Uc(U.UC_ARCH_M68K, U.UC_MODE_BIG_ENDIAN)
    u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0, 0x100000)
    u.mem_write(0, rom)
    u.mem_map(RAM, SIZE)
    boundaries = {0x1886: 1, 0x1a4e: 2, 0xa80: 3, 0xa8a: 5,
                  0xaf8: 4, 0xb8a: 6, 0xb7e: 7}
    for pc in boundaries:
        u.mem_write(pc, bytes.fromhex('4e75'))
    for pc in (0x31a0, 0x3220, 0x179d0):
        u.mem_write(pc, bytes.fromhex('4e75'))
    for pc in (0x4580, 0x45fa):
        u.mem_write(pc, bytes.fromhex('7000740076004e75'))
    u.mem_write(0x4730, bytes.fromhex('78004e75'))
    stops = {0x974, 0x14ba8, 0x1bdf8, 0x2d662, 0x52be, RETURN,
             0xf84e, 0xf9f2, 0xfc98, 0xfe08, 0x10036}
    events, metadata, writes, visits = [], [], [], []
    helper, drawn, height, contact = 0, False, 0, False
    accepted = (1 << 64) - 1
    callback_actors = {}

    def reg(name):
        return u.reg_read(getattr(K, 'UC_M68K_REG_' + name))

    def gw(a):
        return int.from_bytes(u.mem_read(a, 2), 'big')

    def gl(a):
        return int.from_bytes(u.mem_read(a, 4), 'big')

    def render(pc, graphic, renderword, z=0):
        xy = (gw(ACTOR + 6) << 16) | gw(ACTOR + 8)
        events.append((12, graphic & 65535, pc, renderword & 65535, xy, z))
        metadata.append({'helper': pc, 'height': z, 'contact_offset': int(contact),
                         'layer': 2 if pc == 0x3220 else 1 if contact else 0})

    def hook(uc, pc, size, user):
        nonlocal helper, drawn, height, contact
        instruction_counts[pc] += 1
        if pc in stops and not (pc == 0x2d662 and (u.mem_read(ACTOR + 1, 1)[0] & 1)):
            uc.emu_stop()
            return
        if pc in WATCH:
            visits.append(pc)
            if pc in CALLBACKS:
                callback_counts[pc] += 1
        if pc in boundaries:
            sp, kind = reg('A7'), boundaries[pc]
            ident, a, b = 0 if pc == 0xb7e else gw(sp + 4), 0, 0
            if pc == 0xb7e:
                a = gl(sp + 4)
            elif pc in (0xa8a, 0xaf8):
                a = gl(sp + 6)
            elif pc == 0xb8a:
                a, b = callback_actors.get(ident, 0), int(bool(accepted & (1 << ident)))
                uc.reg_write(K.UC_M68K_REG_SR, (reg('SR') & ~1) | (1 - b))
            events.append((kind, ident, pc, a, b, 0))
        elif pc in (0x10d52, 0x10d7c):
            helper, drawn, contact = pc, False, False
        elif pc == 0xdad4:
            helper, drawn, contact = 0, False, True
        elif pc == 0x45fa:
            height = reg('D4') & 65535
        elif pc == 0x4580:
            height = 0
        elif pc == 0x10dd6:
            graphic = (reg('D0') + (((u.mem_read(ACTOR + 0x5f, 1)[0] + 16) & 255) >> 5)) & 65535
            render(helper or pc, graphic, gw(ACTOR + 0x20))
            drawn = True
        elif pc in (0x31a0, 0x3220):
            if not drawn:
                render(pc, reg('D0') & 65535, reg('D0') >> 16, height)
            helper, drawn, contact = 0, False, False
        elif pc == 0x2b22a:
            events.append((13, 0, pc, reg('A2'), 0, 0))
        elif pc == 0x179d0:
            # The formation owner can draw its first kickoff idle on the same
            # interval as arrival. The table request is an explicit boundary.
            facing = gw(ACTOR + 0x5e)
            direction = ((facing & 0xff00) | ((facing + 16) & 255)) >> 5
            base = int.from_bytes(rom[reg('A3') + gw(0x40fc48) * 2:][:2], 'big')
            render(pc, base + (reg('D5') & 65535) + direction, gw(ACTOR + 0x20))

    def write_hook(uc, access, addr, size, value, user):
        assert RAM <= addr and addr + size <= RAM + SIZE, ('write outside WorkRAM', hex(reg('PC')), hex(addr), size)
        writes.append((addr, size))

    u.hook_add(U.UC_HOOK_CODE, hook)
    u.hook_add(U.UC_HOOK_MEM_WRITE, write_hook)

    def setup(raw, state):
        nonlocal helper, drawn, height, contact
        u.mem_write(RAM, bytes(raw))
        helper, drawn, height, contact = 0, False, 0, False
        for index in range(8):
            u.reg_write(getattr(K, 'UC_M68K_REG_D' + str(index)), 0x1234abcd)
        for index in range(7):
            u.reg_write(getattr(K, 'UC_M68K_REG_A' + str(index)), 0)
        sp = STACK
        u.mem_write(sp, RETURN.to_bytes(4, 'big'))
        for ret in state.return_pc[:state.depth]:
            sp -= 4
            u.mem_write(sp, int(ret).to_bytes(4, 'big'))
        for name, value in {'SR': 0x2000, 'A2': ACTOR, 'A3': state.sequence,
                            'A4': state.table, 'A5': 0x410000, 'A6': STACK,
                            'A7': sp, 'PC': state.entry, 'D5': state.d5,
                            'D6': state.d6, 'D7': state.d7}.items():
            u.reg_write(getattr(K, 'UC_M68K_REG_' + name), value)
        callback_actors.clear()
        for side in range(2):
            for index in range(11):
                addr = 0x4123c8 + side * 0xb00 + index * 256
                callback_actors[r16(raw, addr + 0x22)] = addr
        callback_actors[0x24] = 0x413ac8

    def run():
        events.clear(); metadata.clear(); writes.clear(); visits.clear()
        try:
            u.emu_start(reg('PC'), RETURN + 2, count=1000000)
        except Exception as exc:
            raise AssertionError(('original exception', hex(reg('PC')), str(exc))) from exc
        assert reg('PC') in stops, ('instruction limit', hex(reg('PC')))
        return reg('PC')

    def compare(group, native, state, out, endpoint):
        actual, wanted = bytearray(u.mem_read(RAM, SIZE)), bytearray(native)
        # The host owns projection caches; its world-coordinate requests are
        # compared below. The private oracle call stack is compared separately.
        for low, high in ((STACK - 512, STACK + 32), (ACTOR + 0x4c, ACTOR + 0x50),
                          (ACTOR + 0x54, ACTOR + 0x58)):
            wanted[low - RAM:high - RAM] = actual[low - RAM:high - RAM]
        assert wanted == actual, (group, counts[group], 'RAM',
            [(hex(i + RAM), wanted[i], actual[i]) for i in range(SIZE) if wanted[i] != actual[i]][:24])
        assert evs(out.match) == events, (group, counts[group], 'events', evs(out.match), events)
        assert bool(out.match.wait_ticks) == (endpoint == 0x974), (group, 'yield', hex(endpoint))
        if endpoint == 0x974:
            assert out.match.wait_ticks == gw(reg('A7') + 4)
        else:
            assert out.match.external_entry == endpoint, (group, hex(out.match.external_entry), hex(endpoint))
        assert state.d6 == reg('D6'), (group, 'D6', hex(state.d6), hex(reg('D6')))
        # These registers remain live across the approach/scorer/shared walk
        # tail; formation later reuses A3/A4/D5 as ordinary scratch registers.
        if state.entry in RESUMES or endpoint == RETURN:
            for name, field in (('A3', 'sequence'), ('A4', 'table'), ('D5', 'd5'), ('D7', 'd7')):
                assert getattr(state, field) == reg(name), (group, counts[group], name, hex(getattr(state, field)), hex(reg(name)))
        if state.entry in RESUMES and endpoint == 0x974:
            assert gl(reg('A7')) == RESUMES[state.entry], (group, 'resume', hex(state.entry), hex(gl(reg('A7'))))
            oracle_returns = [gl(reg('A7') + 6 + 4 * index) for index in range(state.depth)]
            assert oracle_returns == list(reversed(state.return_pc[:state.depth])), (group, 'return stack', oracle_returns, list(state.return_pc[:state.depth]))
        assert out.render_count == len(metadata)
        for got, expected in zip(out.renders[:out.render_count], metadata):
            for key, value in expected.items():
                assert getattr(got, key) == value, (group, 'render metadata', key, getattr(got, key), value)
            if got.helper == 0x31a0 and state.entry == 0x1017a:
                assert got.table == 0x100ae and got.pose == (state.d5 & 65535)
            if got.helper == 0x31a0 and state.entry == 0x102ba:
                assert got.table == 0x1025c and got.contact_offset == 1
        counts[group] += 1
        write_counts[group] += len(writes)
        event_counts[group] += len(events)
        digest = case_digests.setdefault(group, hashlib.sha256())
        digest.update(wanted)
        digest.update(json.dumps([state.entry, state.sequence, state.table, state.d5, state.d6, state.d7,
                                  state.depth, list(state.return_pc), events], separators=(',', ':')).encode())

    def initial():
        raw = bytearray(fixtures['neutral'][0])
        w16(raw, ACTOR + 6, 0x1000); w16(raw, ACTOR + 8, 0x1000)
        w16(raw, ACTOR + 10, 0); w16(raw, ACTOR + 0x58, 0)
        w16(raw, ACTOR + 0x5c, 0); w16(raw, ACTOR + 0x5e, 0)
        w16(raw, ACTOR + 0x88, 16); w16(raw, ACTOR + 0x40, 24)
        w16(raw, 0x41077c, 32); w16(raw, 0x41077e, 16)
        w16(raw, 0x40fc48, 2)
        w32(raw, 0x411b8a, 0x4123c8)
        return raw

    with tempfile.TemporaryDirectory() as temp:
        so = Path(temp) / 'scorer.so'
        subprocess.run(['cc', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-shared', '-fPIC',
                        '-I' + str(ROOT / 'logic'), *map(str, sources), '-o', str(so)], check=True)
        lib = C.CDLL(str(so))
        lib.powergoal_goal_actor_tick.argtypes = [C.POINTER(C.c_uint8), C.POINTER(State),
            C.POINTER(C.c_uint8), C.POINTER(C.c_int16), C.POINTER(C.c_int16), C.c_uint16, C.c_uint64]
        lib.powergoal_goal_actor_tick.restype = Result

        def step(native, state):
            return lib.powergoal_goal_actor_tick(native, C.byref(state), program, q14, q15, 0, accepted)

        def one(group, raw, state):
            native = buf(raw); setup(raw, state)
            out = step(native, state); endpoint = run()
            compare(group, native, state, out, endpoint)
            return native, state, out

        def chain(label, raw, state, limit=2400):
            native = buf(raw); setup(raw, state)
            body_runs, transitions, callback_order, heights = [], [], [], []
            trace = hashlib.sha256(); initial_entry = state.entry
            first_d6 = state.d6
            for interval in range(1, limit + 1):
                out = step(native, state); endpoint = run()
                compare('complete_scorer_to_real_formation_arrival', native, state, out, endpoint)
                trace.update(json.dumps([state.entry, state.sequence, state.d5, state.d6, state.d7,
                                         evs(out.match), visits], separators=(',', ':')).encode())
                for visit in visits:
                    transitions.append({'interval': interval, 'pc': hex(visit)})
                    if visit in CALLBACKS:
                        callback_order.append(hex(visit))
                for draw in out.renders[:out.render_count]:
                    if draw.table in (0x1025c, 0x100ae):
                        key = (draw.table, draw.pose, draw.render_word)
                        if body_runs and body_runs[-1]['key'] == list(key):
                            body_runs[-1]['intervals'] += 1
                        else:
                            body_runs.append({'key': list(key), 'first_interval': interval, 'intervals': 1})
                        heights.append(draw.height)
                if endpoint != 0x974 or out.arrived:
                    break
                sp = reg('A7')
                u.reg_write(K.UC_M68K_REG_PC, gl(sp))
                u.reg_write(K.UC_M68K_REG_A7, sp + 4)
            else:
                raise AssertionError(('incomplete scorer chain', label, hex(state.entry), limit))
            assert out.arrived, ('did not reach genuine formation arrival', label, hex(state.entry))
            summary = {'scenario': label, 'entry': hex(initial_entry), 'intervals': interval,
                       'endpoint': hex(endpoint), 'native_continuation': hex(state.entry),
                       'arrived': True, 'incoming_d6_test_value': hex(first_d6),
                       'first_fixture_value_is_not_claimed_known': label.startswith('m16-'),
                       'callback_order': callback_order, 'transitions': transitions,
                       'body_pose_runs': body_runs, 'body_intervals': sum(x['intervals'] for x in body_runs),
                       'body_height_minmax': [min(heights), max(heights)] if heights else [],
                       'timeline_sha256': trace.hexdigest(), 'final_native_ram_sha256': sha(bytes(native))}
            chains.append(summary)
            return summary

        for label, (raw, context) in fixtures.items():
            selected = int(context['entry'], 0)
            offsetword = int(context['sequence'], 0)
            physical_a3 = (offsetword + struct.unpack_from('>h', rom, offsetword)[0]) & 0xffffffff
            assert physical_a3 == selected
            assert context['live_d6_known'] is False
            conversions.append({'scenario': label, 'stored_native_sequence': hex(offsetword),
                                'original_ADDA_W_at': '0xf5c8', 'signed_displacement': struct.unpack_from('>h', rom, offsetword)[0],
                                'physical_A3_at_selected_JMP': hex(physical_a3),
                                'fixture_unchanged': True, 'stored_D6_known': False})
            incoming_values = (0x50, 0x89abcdef) if args.quick else (0, 0x50, 0x89abcdef, 0xffffffff)
            for incoming in incoming_values:
                state = State(entry=selected, actor=ACTOR, sequence=physical_a3,
                              table=int(context['table'], 0), d5=int(context['d5'], 0),
                              d6=incoming, d7=int(context['d7'], 0), variant=selected)
                chain(f'm16-{label}-unknown-D6-{incoming:08x}', raw, state)

        # Both signed direction branches and the exact ff0e fallback get full
        # programme-to-arrival traces. Direct10148 does not repeat10b7a.
        for facing in (0, 64, 128):
            raw = initial(); w16(raw, ACTOR + 0x5c, facing); w16(raw, ACTOR + 0x5e, facing)
            state = State(entry=0x10148, actor=ACTOR, sequence=0x10118,
                          d5=0x80031234, d6=0x98765432, d7=0x10001000, variant=0x10118)
            chain(f'10148-direction-{facing:02x}', raw, state)

        for case in range(32 if args.quick else 256):
            raw = initial(); w16(raw, ACTOR + 0x5c, (0xb700 | case)); w16(raw, ACTOR + 0x5e, rng.randrange(65536))
            one('direction_byte_fallback_D5_and_D6_initialization', raw,
                State(entry=0x10148, actor=ACTOR, sequence=0x10118, d5=rng.getrandbits(32),
                      d6=rng.getrandbits(32), d7=rng.getrandbits(32), variant=0x10118))

        for case in range(32 if args.quick else 256):
            raw = initial(); w16(raw, ACTOR + 6, rng.randrange(65536)); w16(raw, ACTOR + 8, rng.randrange(65536))
            w16(raw, ACTOR + 0x88, (0, 1, 16, 0x7fff, 0x8000, 0xffff)[case % 6])
            target = rng.getrandbits(32) if case % 4 else (r16(raw, ACTOR + 8) << 16) | r16(raw, ACTOR + 6)
            one('10118_original_direction_opposite_Q14_target_offset', raw,
                State(entry=0x10118, actor=ACTOR, sequence=0x10118,
                      d5=rng.getrandbits(32), d6=rng.getrandbits(32), d7=target, variant=0x10118))

        for case in range(32 if args.quick else 256):
            raw = initial(); w16(raw, 0x40e860, rng.randrange(65536))
            raw[ACTOR - RAM] = (raw[ACTOR - RAM] & 254) | (case & 1)
            native, state, out = one('selector_original_ADDA_W_A3_and_new_body_dispatch', raw,
                State(entry=0xf570, actor=ACTOR, d6=rng.getrandbits(32)))
            if out.match.external_entry:
                assert state.sequence == reg('A3') == state.variant

        for case in range(48 if args.quick else 768):
            raw = initial(); phase = case % 256
            w16(raw, 0x41077a, (phase << 8) | rng.randrange(256))
            w16(raw, 0x40fc48, case % 3); w16(raw, ACTOR + 0x88, 24)
            w16(raw, ACTOR + 0x58, rng.randrange(65536))
            one('10296_high_phase_byte_signed_sine_word_wrap_underlay_overlay', raw,
                State(entry=0x102ce, actor=ACTOR, sequence=0x10264, d5=rng.getrandbits(32),
                      d6=rng.getrandbits(32), d7=0x12340007, variant=0x10296))

        signed_counts = (0, 1, 2, 0x7fff, 0x8000, 0xffff)
        for count in signed_counts:
            for repetitions in signed_counts:
                for seq in (0x10264, 0x10288):
                    raw = initial(); w16(raw, 0x410778, repetitions)
                    one('10296_signed_count_repeat_and_same_interval_tail', raw,
                        State(entry=0x102ba, actor=ACTOR, sequence=seq, d5=0x80030080,
                              d6=0x12345678, d7=0xa55a0000 | count, variant=0x10296))

        for case in range(48 if args.quick else 1024):
            raw = initial(); w16(raw, ACTOR + 10, 0x2a5)
            w16(raw, 0x41077a, 0xab00 | (case % 256)); w16(raw, 0x40fc48, case % 3)
            incoming = (0, 4, 0xdeadff01, 0xffffffff)[(case // 256) % 4]
            one('10118_low_phase_byte_unsigned_LSR_height_and_separate_shadow', raw,
                State(entry=0x10192, actor=ACTOR, sequence=0x100b8, d5=(0x80030000 | (case % 10)),
                      d6=incoming, d7=7, variant=0x10118))

        callback_positions = [a for a in range(0x100b4, 0x10118, 4)
                              if int.from_bytes(rom[a:a + 4], 'big') & 0x80000000]
        for count in signed_counts:
            for seq in [0x100b4, *callback_positions, 0x10114]:
                raw = initial()
                one('10118_LONG_count_tagged_callbacks_zero_tail', raw,
                    State(entry=0x1017a, actor=ACTOR, sequence=seq, d5=0x80030001,
                          d6=4, d7=0x12340000 | count, variant=0x10118))

        for entry in sorted(CALLBACKS):
            for case in range(4 if args.quick else 32):
                raw = initial(); w16(raw, ACTOR + 10, 0x1ff); w16(raw, 0x41077a, 0x9876)
                state = State(entry=entry, actor=ACTOR, sequence=0x100fc,
                              d5=rng.getrandbits(32), d6=rng.getrandbits(32),
                              d7=rng.getrandbits(32), variant=0x10118, depth=1)
                state.return_pc[0] = RETURN
                one('real_callback_RTS_register_and_sound_side_effects', raw, state)

    verify_source_snapshot(ROOT, hashes)
    for item in inputs:
        assert sha((ROOT / item['path']).read_bytes()) == item['sha256']
    report = {'status': 'pass', 'passed': True, 'milestone': 'M17', 'program_sha256': ROM_SHA,
              'oracle': 'Unicorn MC68020 executing supplied original Power Goal2.5O ROM',
              'quick': args.quick, 'cases': sum(counts.values()), 'groups': dict(counts),
              'source_hashes': hashes, 'inputs': inputs, 'M16_context_conversion': conversions,
              'compared': ['all128KiB WorkRAM except explicitly external projection caches and synthetic oracle stack',
                           'every ordered render/sound/scheduler/callback event',
                           'D5/D6/D7/A3/A4 at live scorer, approach and shared-walk yields',
                           'actual974 wait word, original resume PC and nested coroutine return stack',
                           'body height, separate shadow, overlay contact offset and LOD table metadata'],
              'boundary_patches': {'sound_scheduler': [hex(x) for x in boundaries],
                                   'renderers': ['0x31a0', '0x3220', '0x179d0'],
                                   'projection': ['0x4580', '0x45fa', '0x4730']},
              'excluded_ram_ranges': [[hex(STACK - 512), hex(STACK + 32)],
                                      [hex(ACTOR + 0x4c), hex(ACTOR + 0x50)],
                                      [hex(ACTOR + 0x54), hex(ACTOR + 0x58)]],
              'external_scope': 'Projection/sprite queues and sound queue execution remain separate contracts; this suite compares their original ordered requests. Natural MAME evidence is separate. Unknown incoming fixture D6 remains unknown; test assignments demonstrate overwrite independence.',
              'chains': chains, 'callback_execution_counts': {hex(k): v for k, v in sorted(callback_counts.items())},
              'case_result_sha256': {k: v.hexdigest() for k, v in case_digests.items()},
              'original_writes_by_group': dict(write_counts), 'original_events_by_group': dict(event_counts),
              'new_instruction_coverage': {hex(k): v for k, v in sorted(instruction_counts.items())
                                           if 0x10118 <= k < 0x10202 or 0x1023a <= k < 0x1025c or 0x10296 <= k < 0x1032c or 0xfd40 <= k < 0xfd4e}}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'status': 'pass', 'cases': report['cases'], 'groups': report['groups'],
                      'chains': len(chains), 'report': str(args.out.relative_to(ROOT))}))


if __name__ == '__main__':
    main()
