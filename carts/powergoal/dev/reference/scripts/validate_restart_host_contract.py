#!/usr/bin/env python3
"""Check native restart/high-ball transport, reset and snapshot contracts.

run_checks(demo) uses the supplied real NativeDemo object.  It never compiles,
loads another library, patches a game method or writes game RAM.  The parent
native validator provides its independently built library and binds the source
hashes.  This is native integration evidence, adding zero MC68020-equivalence
cases; the original scheduler order has its separate MAME capture evidence.
"""
from __future__ import annotations

import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def same(actual, expected, label):
    if actual != expected:
        fields = [key for key in actual if actual[key] != expected[key]]
        raise AssertionError(f'{label}: differing snapshot fields {fields}')


def run_checks(demo):
    """Return reproducible JSON evidence without replacing or mocking demo."""
    modes = ('practice', 'keeper', 'open_goal', 'keeper_kick', 'team')
    baselines = {}
    advanced_ticks = 0
    advance_calls = 0

    def advance(held, updates):
        nonlocal advanced_ticks, advance_calls
        before = demo.snapshot()['tick']
        demo.library.powergoal_demo_advance(held, updates)
        advanced_ticks += demo.snapshot()['tick'] - before
        advance_calls += 1

    for mode in modes:
        baselines[mode] = (demo.reset(mode), demo.ram(), demo.video())

    def activate(mode):
        demo.reset(mode)
        if mode == 'team':
            advance(0, 2181)
        else:
            advance(16, 12)
            advance(0, 36)
        return demo.snapshot()

    reset_pairs = []
    for source in modes:
        for target in modes:
            active = activate(source)
            if source == 'team':
                require(active['restart']['active'] and
                        active['restart']['started'] == 1,
                        'Cross-mode source did not reach an active corner')
            label = f'{source}->{target}'
            same(demo.reset(target), baselines[target][0], label)
            require(demo.ram() == baselines[target][1], f'{label}: RAM')
            require(demo.video() == baselines[target][2], f'{label}: video')
            reset_pairs.append(label)

    high_ball_reset_sources = []
    for label, held, updates, actor_address in (
            ('high_ball_31f16', 0, 2420, 0x4132c8),
            ('high_ball_31c52', 8, 1718, 0x412fc8)):
        for target in modes:
            demo.reset('team')
            advance(held, updates)
            active = demo.snapshot()
            actor = next(row for row in active['roster']
                         if row['address'] == actor_address)
            require(actor['phase_id'] == 11 and actor['height'] > 0 and
                    actor['shadow']['graphic_id'] == 0x3d5,
                    f'{label}: did not reach an airborne action')
            prior_ram, prior_video = demo.ram(), demo.video()
            same(demo.snapshot(), active, f'{label}: read-only snapshot')
            require(demo.ram() == prior_ram and demo.video() == prior_video,
                    f'{label}: snapshot changed RAM/video')
            pair = f'{label}->{target}'
            same(demo.reset(target), baselines[target][0], pair)
            require(demo.ram() == baselines[target][1], f'{pair}: RAM')
            require(demo.video() == baselines[target][2], f'{pair}: video')
            reset_pairs.append(pair)
        high_ball_reset_sources.append({'entry': label, 'held_mask': held,
            'completed_updates': updates, 'actor': hex(actor_address),
            'all_five_target_modes_equal_fresh_reset': True})

    state = activate('team')
    while not state['restart']['indicators'] and state['tick'] < 2236:
        advance(0, 1)
        state = demo.snapshot()
    require(len(state['restart']['indicators']) == 12,
            'Did not reach twelve original indicator requests')
    prior_ram, prior_video = demo.ram(), demo.video()
    for _ in range(10):
        same(demo.snapshot(), state, 'Repeated snapshot')
    require(demo.ram() == prior_ram and demo.video() == prior_video,
            'Snapshots changed RAM/video')

    sentinel = 0x5a5a1234
    buffer = (C.c_int32 * 216)(*([sentinel] * 216))
    pointer = C.cast(C.byref(buffer, 2 * C.sizeof(C.c_int32)),
                     C.POINTER(C.c_int32))
    demo.library.powergoal_demo_restart_snapshot(pointer)
    require(list(buffer[:2]) == [sentinel] * 2 and
            list(buffer[214:]) == [sentinel] * 2,
            'Restart snapshot exceeded its 212-int output')
    require(buffer[2 + 15] == 12, 'Native indicator count disagrees')
    for index, indicator in enumerate(state['restart']['indicators']):
        offset = 2 + 20 + index * 4
        require(indicator == {
            'graphic_id': buffer[offset],
            'render_word': buffer[offset + 1],
            'x': buffer[offset + 2],
            'y': buffer[offset + 3],
            'height': 0,
        }, f'Indicator {index} differs between C and JSON')
    indicator_tick = state['tick']
    for mode in modes[:-1]:
        demo.reset(mode)
        clear = (C.c_int32 * 212)(*([sentinel] * 212))
        demo.library.powergoal_demo_restart_snapshot(clear)
        require(list(clear) == [0] * 212,
                f'Stale restart metadata in mode {mode}')

    checkpoints = {}
    demo.reset('team')
    for attempt in range(1, 2536):
        advance(0, 1)
        if attempt in (1938, 1970, 2234, 2270, 2411, 2412, 2428, 2445, 2497, 2534, 2535):
            state = demo.snapshot()
            actor = next(actor for actor in state['roster']
                         if actor['address'] == 0x412ec8)
            checkpoints[str(attempt)] = {
                'completed_updates': state['tick'],
                'outcome': state['outcome'],
                'external_entry': state['external_entry'],
                'external_actor': state['team']['external_actor'],
                'match_state': state['match_state'],
                'corner_entry': state['restart']['actor_entry'],
                'corners_completed': state['restart']['corners_completed'],
                'corner_actor_phase': actor['phase'],
            }
    require(checkpoints['2270']['corner_actor_phase'] == 'AI' and
            checkpoints['2270']['corner_entry'] == 0x14ba8 and
            checkpoints['2270']['corners_completed'] == 1,
            'Corner reset did not resume AI in the same update')
    require(checkpoints['2534']['outcome'] == 'playing',
            'The 2534th complete update unexpectedly hit a boundary')
    require(state['outcome'] == 'goal' and not state['external_entry'] and
            state['tick'] == 2535 and state['match_state'] == 2 and state['score'] == [0, 1],
            'Recovered goal controller did not continue after2534')
    advance(0, 8)
    require(demo.snapshot()['tick'] == 2543 and not demo.snapshot()['external_entry'],
            'Team goal flow stopped at its historical M12 boundary')

    return {
        'validation_kind': 'native_host_restart_high_ball_transport_and_reset',
        'original_68020_equivalence_cases_added': 0,
        'advanced_ticks': advanced_ticks,
        'advance_calls': advance_calls,
        'reset_pairs_passed': len(reset_pairs),
        'reset_pairs': reset_pairs,
        'high_ball_reset_sources': high_ball_reset_sources,
        'reset_comparison': ['complete JSON snapshot', '128 KiB work RAM',
                             '3 MiB video mirror'],
        'readonly_snapshot_calls_passed': 20,
        'restart_snapshot_int32_count': 212,
        'restart_snapshot_two_leading_and_two_trailing_canaries_unchanged': True,
        'indicator_tick': indicator_tick,
        'indicator_rows_compared': 12,
        'nonteam_restart_all_212_int32_zero': True,
        'corner_reset_and_AI_same_update': True,
        'historical_M12_goal_boundary_continued_eight_updates': True,
        'timeline_by_attempted_update': checkpoints,
        'limits': ['Exact scheduler task order is covered by the separate '
                   'original MAME capture, not established by this native test.',
                   'These checks do not replace original-instruction core '
                   'comparisons or the isolated native scenario suite.'],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    from play_pilot import NativeDemo
    evidence = run_checks(NativeDemo())
    report = {
        'passed': True,
        'validator_sha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        'checks': evidence,
        'source_receipt': 'Use scripts/validate_native_preview.py for the '
                          'independent library build and complete source/input inventory.',
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': True, 'report': str(args.out),
                      'reset_pairs': evidence['reset_pairs_passed']}))


if __name__ == '__main__':
    main()
