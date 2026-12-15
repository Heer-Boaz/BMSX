#!/usr/bin/env python3
"""Check real goal/keeper integration through the unchanged public host API.

No guest RAM, coroutine or game method is changed by this validator. The parent
native-preview validator builds the library and binds all source/input hashes.
These are native integration checks, adding zero MC68020-equivalence cases.
"""
from __future__ import annotations

import ctypes as C
import hashlib


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def run_checks(demo):
    modes = ('practice', 'keeper', 'open_goal', 'keeper_kick', 'team')
    advanced_ticks = 0
    advance_calls = 0

    def advance(held, updates, expected_external=0):
        nonlocal advanced_ticks, advance_calls
        before = demo.snapshot()['tick']
        demo.library.powergoal_demo_advance(held, updates)
        state = demo.snapshot()
        advanced_ticks += state['tick'] - before
        advance_calls += 1
        expected_notice = (f"Deze actie bereikt oorspronkelijke routine 0x{expected_external:x}, "
                           "die nog niet is aangesloten. Gebruik Opnieuw beginnen.") if expected_external else ''
        require(state['external_entry'] == expected_external and state['notice'] == expected_notice,
                'Unexpected external entry or unresolved observed sprite: ' + state['notice'])
        return state

    def full():
        return demo.snapshot(), demo.ram(), demo.video()

    def compact(state):
        return {key: state[key] for key in ('tick', 'outcome', 'score', 'match_state',
                'external_entry', 'team', 'flow', 'goal', 'official', 'camera', 'sound_events')}

    baselines = {mode: (demo.reset(mode), demo.ram(), demo.video()) for mode in modes}
    demo.reset('team')
    before = full()
    require(demo.library.powergoal_demo_continue_goal() == 0 and full() == before,
            'Unavailable skip callback accepted or changed state')
    state = advance(0, 2534)
    require(state['outcome'] == 'playing' and state['score'] == [0, 0],
            'The M12 pre-goal completed update changed')
    require(hashlib.sha256(demo.ram()).hexdigest() ==
            'b80a74885bcf38bef8a51364280ca01b221fe0002bd4fe385735da24719f7a1f',
            'Complete pre-goal RAM differs from the frozen M12 caller')
    checkpoints = {'2534': compact(state)}
    for wanted in (2535, 2536, 2537, 2565, 2566, 2618, 2619, 2809, 2837, 2838, 3000):
        state = advance(0, wanted - state['tick'])
        checkpoints[str(wanted)] = compact(state)
        require(not state['external_entry'], 'Goal integration stopped')
        require(state['score'] == [0, 1] and state['goal']['started'] == 1,
                'Goal was not awarded exactly once')
        if wanted == 2537:
            require(state['keeper']['entry'] == 0x1e018 and state['keeper']['state'] == 10,
                    'State10 did not reach its real goal wait')
        require(state['camera']['active'] and state['camera']['updates'] == wanted - 2535,
                'Camera was not imported once and run before each later actor update')
        if wanted == 2535:
            require(state['camera']['position'] == [-69, 205] and state['camera']['updates'] == 0,
                    'Read-only camera import changed its captured position')
        if wanted == 2618:
            require(state['goal']['camera_wait'], 'The original visibility wait ended too early')
        if wanted == 2619:
            scorer = next(a for a in state['roster'] if a['address'] == state['goal']['scorer'])
            require(not state['goal']['camera_wait'] and scorer['goal_variant'] == 0xff04 and
                    scorer['goal_entry'] == 0x10b94, 'Actual visibility/RNG choice did not reach ff04')
        if wanted == 2565:
            raw = (C.c_int32 * 208)()
            demo.library.powergoal_demo_goal_snapshot(raw)
            data = demo.ram()
            inputs = []
            for index in range(22):
                actor = raw[32 + index * 8]
                offset = actor - 0x400000
                if int.from_bytes(data[offset + 0x3e:offset + 0x40], 'big') == 10:
                    require(raw[39 + index * 8] == 1 and raw[35 + index * 8] == 80,
                            'Action10 lacked the actual preceding MOVEQ #80,D6')
                    inputs.append({'actor': hex(actor), 'incoming_D6_word': raw[35 + index * 8]})
            require(len(inputs) == 9, 'Nine teammate callback inputs were not retained')
            checkpoints[str(wanted)]['action10_live_register_inputs'] = inputs
        if wanted >= 2809:
            require(state['flow']['can_continue'] and not state['goal']['camera_wait'] and
                    state['goal']['result_word'] == 0x304 and
                    state['goal']['pending_presentation_tasks'] == 3 and
                    state['goal']['arrivals'] == 0,
                    'Result tasks did not retain the real scorer-completion gate')
        if wanted in (2837, 2838, 3000):
            result = state['goal']['result_tasks']
            require(result['accepted_callbacks'] == 1 and result['active_mask'] == 3,
                    'Panel did not signal the registered detail task once')
            require(result['completed_queue_jobs'] == (56 if wanted == 2837 else 58),
                    'Actual accepted video jobs or result slot order changed')
    require(state['goal']['active_actors'] == 20 and state['goal']['accepted_actor_callbacks'] == 20,
            'The actual twenty original goal actor callbacks did not run')

    sentinel = 0x5a5a1234
    buffer = (C.c_int32 * 212)(*([sentinel] * 212))
    pointer = C.cast(C.byref(buffer, 2 * C.sizeof(C.c_int32)), C.POINTER(C.c_int32))
    prior = full()
    for _ in range(10):
        demo.library.powergoal_demo_goal_snapshot(pointer)
        require(full() == prior, 'Goal snapshot mutated RAM, video or state')
    require(list(buffer[:2]) == [sentinel] * 2 and list(buffer[210:]) == [sentinel] * 2,
            'Goal snapshot exceeded its exact 208-int buffer')
    require(buffer[2 + 24] == 0 and buffer[2 + 8] == 0x304 and buffer[2 + 29] == 58,
            'Native goal snapshot disagrees with public JSON')
    for index, actor in enumerate(state['roster']):
        offset = 2 + 32 + index * 8
        require((actor['address'], actor['goal_entry'], actor['goal_variant'], actor['goal_wait'],
                 actor['task_stopped']) ==
                (buffer[offset], buffer[offset + 1], buffer[offset + 2], buffer[offset + 4],
                 bool(buffer[offset + 5])), 'Goal actor row differs between C and JSON')

    camera_buffer = (C.c_int32 * 36)(*([sentinel] * 36))
    camera_pointer = C.cast(C.byref(camera_buffer, 2 * C.sizeof(C.c_int32)), C.POINTER(C.c_int32))
    for _ in range(10):
        demo.library.powergoal_demo_camera_snapshot(camera_pointer)
        require(full() == prior, 'Camera snapshot mutated RAM, video or state')
    require(list(camera_buffer[:2]) == [sentinel] * 2 and list(camera_buffer[34:]) == [sentinel] * 2,
            'Camera snapshot exceeded its exact 32-int buffer')
    require((camera_buffer[2], camera_buffer[4], camera_buffer[9], camera_buffer[10], camera_buffer[30]) ==
            (1, 465, 120, 48, 256), 'Camera native and public JSON values disagree')

    # No continue request, guest write or imported future frame in this route.
    for wanted in (3150, 3151, 3153, 3178, 3179, 3211, 3270, 3271,
                   3313, 3314, 3395, 3396, 3417, 3458, 3459, 3474, 3498, 3775):
        state = advance(0, wanted - state['tick'])
        checkpoints[str(wanted)] = compact(state)
        require(not state['external_entry'] and state['score'] == [0, 1] and
                not state['flow']['skipped'] and state['goal']['started'] == 1,
                'Automatic goal sequence skipped, changed score or stopped')
        result = state['goal']['result_tasks']
        if wanted == 3153:
            require(result['accepted_callbacks'] == 2 and result['active_mask'] == 1,
                    'Scorer completion did not signal the still-registered panel')
        if wanted < 3179:
            require(state['goal']['result_word'] == 0x304, 'Result cleared before the real panel exit')
        else:
            require(state['goal']['result_word'] == 0 and result['active_mask'] == 0 and
                    result['completed_queue_jobs'] == 111 and result['accepted_callbacks'] == 2,
                    'Full result tasks did not finish their real writes and callbacks')
        if wanted == 3211:
            require(state['camera']['settle_active'] and state['camera']['settle_remaining'] == 30,
                    'Task36 executed in an earlier slot than its actual allocation')
        if wanted == 3270:
            require(state['camera']['settle_active'] and state['camera']['settle_remaining'] == 1,
                    'Task36 matching-frame countdown ended early')
        if wanted >= 3271:
            require(not state['camera']['settle_active'] and state['camera']['settle_completions'] == 1,
                    'Actual camera settle task did not finish once')
        if wanted == 3313:
            require(state['goal']['arrivals'] == 20, 'Formation count reached21 before the last actor')
        if wanted >= 3314:
            require(state['goal']['arrivals'] == state['goal']['required_arrivals'] == 21,
                    'Formation did not collect all21 actual arrivals')
        if wanted == 3396:
            require(state['official']['entry'] == 0x7a76, 'Actual official signal missing')
        if wanted == 3417:
            require(0x71 in state['sound_events'], 'Official whistle did not occur at original pose marker')
        if wanted == 3459:
            require(state['team']['kickoff_active'] and state['team']['kickoffs_completed'] == 1,
                    'Registered10748 callback did not begin automatic kickoff')
        if wanted >= 3474:
            require(state['outcome'] == 'playing' and state['match_state'] == 0,
                    'Automatic kickoff release did not resume play')
        if wanted >= 3498:
            require(not state['team']['kickoff_active'] and state['team']['kickoffs_completed'] == 2,
                    'Automatic kickoff did not reach its actual reset')
    state = advance(0, 1)
    require(state['tick'] == 3776 and not state['external_entry'],
            'Recovered state5 entry still stops at the old keeper boundary')
    for wanted in (4277,4278,4319,4326,4335,4515,4546,4552,5483):
        state=advance(0,wanted-state['tick']);checkpoints[str(wanted)]=compact(state)
        official=state['official']
        if wanted==4278:
            require(official['entry']==0x73f6 and official['callback_entry']==0 and
                    0x80 in state['sound_events'],'Official spin did not consume its actual callback')
        if wanted==4326:
            require(official['entry']==0x72c4 and official['render']['height']==72 and
                    official['shadow']['graphic_id']==0x3d5 and official['shadow']['render']['height']==0,
                    'Official airborne body and independent ground shadow lost their heights')
        if wanted==4335:require(0x8e in state['sound_events'],'Official landing sound missing')
        if wanted==4546:
            require(official['entry']==0x7380 and official['callback_entry']==0x70e0,
                    'Official must register before its last six recovery draws')
        if wanted==4552:
            require(official['entry']==0x6fd0 and official['callback_entry']==0x70e0,
                    'Official6fa8 tail did not resume its normal loop in the same update')
        if wanted==5483:require(state['score']==[0,2] and state['goal']['started']==2,'Second actual goal missing')
    state = advance(0, 44, expected_external=0x10296)
    require(state['tick'] == 5526 and state['external_entry'] == 0x10296 and
            state['team']['external_actor'] == 0x412ec8,
            'Later original scorer action did not reach its actual next boundary')
    terminal = compact(state)
    frozen_ram, frozen_video = demo.ram(), demo.video()
    after = advance(0, 8, expected_external=0x10296)
    require(after['tick'] == 5526 and demo.ram() == frozen_ram and demo.video() == frozen_video and
            after['camera'] == state['camera'] and after['goal'] == state['goal'],
            'Unknown scorer action advanced persistent state after the terminal boundary')

    skip_runs = []
    for skip_tick in (2809, 3000):
        demo.reset('team')
        state = advance(0, skip_tick)
        require(state['flow']['can_continue'], 'Original skip registration missing')
        state = demo.continue_goal()
        require(state['flow']['skipped'] and not state['flow']['can_continue'],
                'Registered skip was not consumed once')
        prior = full()
        require(demo.library.powergoal_demo_continue_goal() == 0 and full() == prior,
                'Duplicate skip changed state')
        sequence = []
        for offset in (1, 17, 18, 37, 38, 117, 118, 180, 181, 196, 197, 220, 221):
            state = advance(0, skip_tick + offset - state['tick'])
            require(not state['external_entry'] and state['score'] == [0, 1],
                    'Registered skip lost the score or reached an unknown entry')
            require(state['goal']['result_word'] == 0x304,
                    'Killed result tasks were falsely reported as completed')
            if offset >= 17:
                require(state['goal']['result_tasks']['active_mask'] == 0,
                        'The original skip did not kill both result tasks')
            sequence.append(compact(state))
            if offset == 18:
                require(state['official']['enabled'] and state['official']['entry'] == 0x6fd0,
                        'Skip did not dispatch the real official reset/idle')
            if offset == 118:
                require(state['official']['entry'] == 0x7a76,
                        'Official kickoff signal was not selected by70e0')
            if offset == 181:
                require(state['team']['kickoff_active'] and state['team']['kickoffs_completed'] == 1,
                        'Registered10748 callback did not begin the second kickoff')
            if offset == 196:
                require(state['outcome'] == 'playing' and state['match_state'] == 0,
                        'Real kickoff release did not resume the match')
            if offset == 220:
                require(not state['team']['kickoff_active'] and state['team']['kickoffs_completed'] == 2,
                        'Full kickoff did not reach its actual14ba8 return')
        skip_runs.append({'skip_requested_after_completed_updates': skip_tick,
                          'checkpoints': sequence, 'result_word_never_fabricated': True})

    reset_pairs = []
    sources = (
        ('keeper_state6_contact', 8, 2364, False),
        ('goal_camera_and_result_active', 0, 3000, False),
        ('goal_official_signal', 0, 3000, True),
        ('goal_automatic_complete', 0, 3498, False),
    )
    for label, held, updates, skip in sources:
        for target in modes:
            demo.reset('team');active = advance(held, updates)
            if skip:
                demo.continue_goal();active = advance(0, 118)
            if label == 'keeper_state6_contact':
                require(active['keeper']['state'] == 6 and active['keeper']['entry'] == 0x1dcce,
                        'State6 reset source did not reach the contact sequence')
            require((demo.reset(target), demo.ram(), demo.video()) == baselines[target],
                    f'{label}->{target}: a task register, callback or display layer survived reset')
            reset_pairs.append(f'{label}->{target}')
    for mode in modes[:-1]:
        demo.reset(mode)
        clear = (C.c_int32 * 208)(*([sentinel] * 208))
        demo.library.powergoal_demo_goal_snapshot(clear)
        require(list(clear) == [0] * 208, 'Goal metadata leaked to an isolated exercise')
        camera_clear = (C.c_int32 * 32)(*([sentinel] * 32))
        demo.library.powergoal_demo_camera_snapshot(camera_clear)
        require(list(camera_clear) == [0] * 32, 'Camera metadata leaked to an isolated exercise')

    return {'validation_kind': 'native_automatic_goal_camera_result_keeper_and_reset',
            'original_68020_equivalence_cases_added': 0,
            'advanced_ticks': advanced_ticks, 'advance_calls': advance_calls,
            'pre_goal_complete_RAM_matches_frozen_M12': True,
            'goal_checkpoints': checkpoints, 'skip_runs': skip_runs,
            'automatic_goal_completed_without_skip': True, 'automatic_kickoff_release': 3474,
            'automatic_kickoff_reset': 3498, 'next_original_boundary': terminal,
            'actual_D6_inputs_checked': 9, 'reset_pairs_passed': len(reset_pairs),
            'reset_pairs': reset_pairs, 'readonly_snapshot_calls_passed': 10,
            'goal_snapshot_int32_count': 208, 'goal_snapshot_canaries_unchanged': True,
            'nonteam_goal_all_208_int32_zero': True,
            'camera_snapshot_int32_count': 32, 'camera_snapshot_canaries_unchanged': True,
            'camera_readonly_snapshot_calls_passed': 10, 'nonteam_camera_all_32_int32_zero': True,
            'scope': '22-player host with original saved camera resumed from the first goal onward, '
                     'actual task8/6/36 order, selected ff04 scorer, result tasks2c/2b and callbacks, '
                     '21 genuine arrivals, official signal, full automatic second kickoff, complete738a '
                     'contact reaction and same-update6fa8 return, actual second goal, registered '
                     'skip at two timings and resets. Original camera/core and MAME comparisons are '
                     'separate. Pre-goal camera remains fixed; full-field art, backdrop services and '
                     'complete F3 rendering remain presentation boundaries.'}
