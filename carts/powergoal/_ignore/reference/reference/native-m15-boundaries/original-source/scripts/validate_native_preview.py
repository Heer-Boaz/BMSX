#!/usr/bin/env python3
"""Validate the isolated native preview through its actual Python host API.

These are host integration scenarios, not additional MC68020-equivalence
cases. No HTTP server, browser, emulator, or direct writes to game RAM are
used. The private library avoids replacing a library used by a running demo.

Run from the project directory: python3 scripts/validate_native_preview.py
Requires a C11 compiler and the already exported program, RAM capture,
sprite atlas, and audio catalog used by scripts/play_pilot.py itself.
"""
from __future__ import annotations

import argparse
import ctypes
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import shlex
import struct
import subprocess
import sys
import traceback
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
CORE_NAMES = (
    'recovered_input', 'recovered_movement', 'recovered_animation',
    'recovered_ball_control', 'recovered_geometry', 'recovered_player',
    'recovered_walk_animation', 'recovered_sound_commands',
    'recovered_contact', 'recovered_field', 'recovered_keeper',
    'recovered_keeper_animation', 'recovered_ball_launch', 'recovered_match',
    'recovered_announcement', 'recovered_presentation',
    'recovered_selection', 'recovered_ai', 'recovered_ai_support',
    'recovered_ai_actions', 'recovered_ai_animation', 'recovered_aerial',
    'recovered_ground_action', 'recovered_player_reaction', 'recovered_contact_action',
    'recovered_restart', 'recovered_high_ball', 'recovered_goal_actor', 'recovered_keeper_state6',
    'recovered_goal_result', 'recovered_camera',
    'recovered_keeper_route', 'recovered_field_action',
)
ACTOR = 0x123C8
BALL = 0x13B48
ACTOR_ADDRESS = 0x4123C8


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def file_hashes(paths):
    return {str(p.relative_to(ROOT)): sha256(p.read_bytes()) for p in paths}


def word(data, offset):
    return int.from_bytes(data[offset:offset + 2], 'big')


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def controls(*names):
    return dict.fromkeys(names, True)


def private_demo(library):
    """Use NativeDemo verbatim, redirecting its build/load locations only."""
    spec = importlib.util.spec_from_file_location('powergoal_preview_under_test',
                                                 ROOT / 'scripts/play_pilot.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    real_cdll = ctypes.CDLL
    expected_library = ROOT / 'build/native/libpowergoal_preview.so'
    expected_make = ['make', '-C', str(ROOT), 'preview']

    def already_built(command, *args, **kwargs):
        require(command == expected_make and not args and kwargs == {'check': True},
                'NativeDemo build invocation changed; review private build redirection')
        return subprocess.CompletedProcess(command, 0)

    def load_private(filename, *args, **kwargs):
        require(Path(filename).resolve() == expected_library,
                'NativeDemo library path changed; review private build redirection')
        return real_cdll(str(library), *args, **kwargs)

    with patch.object(module.subprocess, 'run', side_effect=already_built), \
            patch.object(module.C, 'CDLL', side_effect=load_private):
        demo = module.NativeDemo()
    return demo


class Scenario:
    def __init__(self, suite, name, mode='practice'):
        self.suite = suite
        self.demo = suite.demo
        self.name = name
        self.mode = mode
        self.records = []
        self.advanced_ticks = 0
        self.reset()

    def observe(self, state, operation, frames=0, keys=None):
        ram = self.demo.ram()
        require(not state['external_entry'],
                f"{self.name}: unsupported entry 0x{state['external_entry']:x}")
        require(not state['notice'], f"{self.name}: {state['notice']}")
        require(state['phase_id'] in (0, 1, 2, 3, 4, 6), 'Invalid supported player phase')
        player_graphics = set(self.demo.atlas['graphics']) | set(self.demo.keeper_atlas['render_variants']['6']['graphics'])
        require(str(state['graphic_id']) in player_graphics,
                f"Missing observed graphic {state['graphic_id']}")
        require(len(ram) == 0x20000, 'Native host returned incomplete work RAM')
        require(all(type(state['render'][key]) is int for key in ('x', 'y')),
                'The primary snapshot must expose both player render coordinates')
        require(state['mode'] == self.mode, 'Scenario mode did not survive reset/step')
        require(state['outcome'] in ('playing', 'goal', 'saved', 'out'), 'Unknown supported outcome')
        if state['keeper']['enabled']:
            keeper = state['keeper']
            pair = (keeper['render_word'], keeper['graphic_id'])
            require(str(pair[1]) in self.demo.keeper_atlas['render_variants'][str(pair[0])]['graphics'],
                    f'Missing observed keeper graphic/render variant {pair}')
            self.suite.keeper_graphics.add(pair)
            if keeper['overlay_id'] >= 0:
                require(str(keeper['overlay_id']) in self.demo.keeper_atlas['render_variants']['0']['graphics'],
                        'Missing original held-ball overlay')
                self.suite.keeper_graphics.add((0, keeper['overlay_id']))
            if keeper['shadow']['graphic_id'] >= 0:
                require(str(keeper['shadow']['graphic_id']) in self.demo.keeper_atlas['render_variants']['0']['graphics'],
                        'Missing original ground shadow')
                require(keeper['shadow']['render']['height'] == 0, 'Keeper shadow left the ground')
                self.suite.keeper_graphics.add((0, keeper['shadow']['graphic_id']))
            require(all(type(keeper['render'][key]) is int for key in ('x', 'y', 'height')),
                    'Keeper render coordinates are incomplete')
        for actor in state['teammates']:
            require(str(actor['graphic_id']) in self.demo.match_atlas['render_variants'][str(actor['render_word'])]['graphics'], 'Missing original receiving/kickoff actor graphic')
        self.suite.graphics.add(state['graphic_id'])
        self.suite.sound_ids.update(state['sound_events'])
        record = {
            'scenario': self.name, 'operation': operation, 'frames': frames,
            'controls': keys or {}, 'state': state,
            'workram_sha256': sha256(ram),
            'inspected_ram': {
                'actor_flags': list(ram[ACTOR:ACTOR + 2]),
                'kick_vertical': word(ram, ACTOR + 0x8A),
                'kick_horizontal': word(ram, ACTOR + 0x8C),
                'ball_flags': list(ram[BALL:BALL + 2]),
                'ball_owner': int.from_bytes(ram[0x11B8A:0x11B8E], 'big'),
                'keeper_flags': list(ram[0x138C8:0x138CA]),
            },
        }
        self.records.append(record)
        self.suite.trace.append(record)
        return state

    def reset(self):
        return self.observe(self.demo.reset(self.mode), 'reset')

    def step(self, keys=None, frames=1):
        previous_tick = self.demo.snapshot()['tick']
        state = self.demo.step(frames, keys or {})
        advanced = state['tick'] - previous_tick
        require(0 <= advanced <= frames, 'Invalid host frame advance')
        if advanced < frames:
            require(state['outcome'] == 'out' or
                    (state['outcome'] == 'goal' and state['outcome_ticks'] >= 36),
                    'Playing scenario failed to advance the requested frame count')
        self.advanced_ticks += advanced
        return self.observe(state, 'step', frames, keys)

    def run(self, frames, keys=None):
        return [self.step(keys) for _ in range(frames)]


class Suite:
    def __init__(self, demo):
        self.demo = demo
        self.trace = []
        self.cases = []
        self.graphics = set()
        self.keeper_graphics = set()
        self.sound_ids = set()

    def case(self, name, test, mode='practice'):
        item = {'name': name}
        scenario = None
        try:
            scenario = Scenario(self, name, mode)
            item['evidence'] = test(scenario)
            item['passed'] = True
        except Exception as error:
            item['passed'] = False
            item['error'] = str(error)
            item['traceback'] = traceback.format_exc()
        if scenario:
            item['advanced_ticks'] = scenario.advanced_ticks
            item['observed_states'] = len(scenario.records)
        self.cases.append(item)
        print(('PASS' if item['passed'] else 'FAIL') + ' ' + name, flush=True)
        return item


# World X decreases towards screen right in this host's projection.
DIRECTIONS = (
    ('up', ('up',), 0, 1, 64),
    ('down', ('down',), 0, -1, 192),
    ('left', ('left',), 1, 0, 0),
    ('right', ('right',), -1, 0, 128),
    ('up-left', ('up', 'left'), 1, 1, 32),
    ('up-right', ('up', 'right'), -1, 1, 96),
    ('down-left', ('down', 'left'), 1, -1, 224),
    ('down-right', ('down', 'right'), -1, -1, 160),
)


def direction_test(case, keys, sx, sy, angle):
    start = case.demo.snapshot()
    states = case.run(64, controls(*keys))
    end = states[-1]
    dx = end['player']['x'] - start['player']['x']
    dy = end['player']['y'] - start['player']['y']
    require(dx * sx > 0 if sx else dx == 0, f'Wrong world X movement: {dx}')
    require(dy * sy > 0 if sy else dy == 0, f'Wrong world Y movement: {dy}')
    require(end['player']['angle'] == angle, 'Facing did not settle to requested direction')
    require(end['player']['speed'] > 0 and end['phase_id'] == 0,
            'Movement did not settle into the ordinary controller phase')
    require(all(s['possessed'] and not s['shots'] for s in states),
            'Directional dribbling unexpectedly lost possession or kicked')
    require(len({s['graphic_id'] for s in states}) > 1, 'Moving player pose did not animate')
    return {'controls': controls(*keys), 'frames': 64, 'world_displacement': [dx, dy],
            'settled_angle': angle, 'graphic_count': len({s['graphic_id'] for s in states}),
            'sound_ids': sorted({x for s in states for x in s['sound_events']})}


def reversal_test(case):
    case.run(32, controls('right'))
    before = case.demo.snapshot()
    states = case.run(48, controls('left'))
    turn = [s for s in states if s['phase_id'] == 4]
    require(len(turn) == 12, f'Expected complete 12-yield turn, observed {len(turn)}')
    require(states[-1]['phase_id'] == 0 and states[-1]['player']['angle'] == 0,
            'The 180-degree reversal did not finish')
    require(states[-1]['player']['x'] > before['player']['x'], 'Player did not move left after turning')
    require(all(s['possessed'] and not s['shots'] for s in states),
            'Reversal unexpectedly changed possession or shot count')
    return {'turn_ticks': [s['tick'] for s in turn],
            'turn_graphics': sorted({s['graphic_id'] for s in turn}),
            'before': before['player'], 'after': states[-1]['player']}


def kick_test(case, held, vertical, horizontal):
    states = []
    release_record = None
    previous = case.demo.snapshot()
    for frame in range(80):
        state = case.step({'kick': frame < held})
        states.append(state)
        if state['shots'] != previous['shots']:
            require(release_record is None, 'One hold/release produced more than one kick')
            release_record = case.records[-1]
            require(state['shots'] == 1 and not state['possessed'], 'Kick did not release possession')
            require(state['ball']['speed'] == horizontal, 'Incorrect outgoing horizontal ball speed')
            require(release_record['inspected_ram']['kick_vertical'] == vertical,
                    'Incorrect configured vertical kick velocity')
            require(release_record['inspected_ram']['kick_horizontal'] == horizontal,
                    'Incorrect configured horizontal kick velocity')
            require(state['sound_events'] == [0x69],
                    'Straight ground-kick scenario must publish the observed setup sound ID 0x69')
        if state['phase_id'] in (1, 2, 3):
            require(state['render'] == {key: previous['player'][key] for key in ('x', 'y')},
                    'Charge/follow-through render coordinates lost their original pre-move position')
        previous = state
    require(release_record is not None, 'Hold/release did not produce a kick')
    follow = [s for s in states if s['phase_id'] == 3]
    require(len(follow) == 30, f'Expected 30 follow-through updates, observed {len(follow)}')
    require(len({s['graphic_id'] for s in follow}) == 6, 'Follow-through missed an original pose')
    charge = [s for s in states if s['phase_id'] in (1, 2)]
    require(len(charge) == (0 if vertical == 16 else 9), 'Incorrect charge sequence length')
    require(states[-1]['phase_id'] == 0 and states[-1]['shots'] == 1,
            'The controller did not return to movement after one kick')
    require(states[-1]['packets_produced'] >= 2, 'Kick sound event did not reach command packets')
    return {'held_frames': held, 'release_tick': release_record['state']['tick'],
            'vertical_configuration': vertical, 'horizontal_configuration': horizontal,
            'charge_frames': len(charge), 'followthrough_frames': len(follow),
            'followthrough_graphics': sorted({s['graphic_id'] for s in follow}),
            'release_state': release_record['state'],
            'release_ram': release_record['inspected_ram']}


def pickup_test(case):
    for frame in range(34):
        case.step({'kick': frame < 3})
    start = case.demo.snapshot()
    require(start['shots'] == 1 and not start['possessed'] and start['phase_id'] == 0,
            'Pickup scenario must begin behind a released ball after follow-through')
    maximum_distance = start['ball_distance']
    previous = start
    for _ in range(180):
        state = case.step(controls('right'))
        maximum_distance = max(maximum_distance, state['ball_distance'])
        if state['possessed']:
            require(not previous['possessed'] and previous['ball']['speed'] <= 16,
                    'Pickup did not follow a free ball within the low-speed gate')
            require(state['ball_distance'] < start['ball_distance'], 'Chasing did not close the gap')
            require(state['shots'] == 1, 'Chasing produced an unintended second kick')
            record = case.records[-1]
            require(record['inspected_ram']['ball_owner'] == ACTOR_ADDRESS,
                    'Pickup did not assign the ball to the controlled actor')
            require(record['inspected_ram']['actor_flags'][1] & 0x40 and
                    record['inspected_ram']['ball_flags'][0] & 0x80,
                    'Actor and ball possession flags disagree')
            for after in case.run(20, controls('right')):
                require(after['possessed'], 'Possession was immediately lost after collection')
            return {'start_tick': start['tick'], 'pickup_tick': state['tick'],
                    'chase_frames': state['tick'] - start['tick'],
                    'start_distance': start['ball_distance'], 'maximum_distance': maximum_distance,
                    'pickup_distance': state['ball_distance'], 'previous_state': previous,
                    'pickup_state': state, 'pickup_ram': record['inspected_ram'],
                    'continued_dribble_frames': 20}
        previous = state
    raise AssertionError('The controlled actor did not collect the slow ball within 180 chase frames')


def idle_test(case):
    before = case.demo.snapshot()
    states = case.run(480)
    require(all(s['player'] == before['player'] for s in states),
            'Released movement inputs changed stationary player coordinates or speed')
    require(all(s['possessed'] and s['phase_id'] == 0 for s in states),
            'Stationary controller lost possession or entered an action')
    graphics = sorted({s['graphic_id'] for s in states})
    families = {case.demo.atlas['graphics'][str(graphic)]['family'] for graphic in graphics}
    require(families == {'idle_still'},
            'Captured stationary state did not select its original standing-pose family')
    require(all(s['render'] == {key: s['player'][key] for key in ('x', 'y')} for s in states),
            'Stationary sprite anchor disagrees with player coordinates')
    require(not any(s['shots'] or s['sound_events'] for s in states),
            'Stationary input produced an unintended shot or sound event')
    return {'frames': len(states), 'graphics': graphics, 'families': sorted(families),
            'player': states[-1]['player'],
            'scope': 'This initial captured actor state selects a static standing pose; other idle branches are not forced.'}


REPLAY_PLAN = (
    (20, ('right',)), (24, ('left',)), (16, ('up',)),
    (20, ('down', 'right')), (10, ()), (7, ('kick',)),
    (45, ()), (100, ('right',)), (16, ('up', 'left')), (20, ()),
)


def fingerprint(case):
    return {'state': case.demo.snapshot(), 'workram_sha256': sha256(case.demo.ram())}


def replay_test(case):
    initial = fingerprint(case)
    reference = []
    for frames, keys in REPLAY_PLAN:
        for _ in range(frames):
            case.step(controls(*keys))
            reference.append(fingerprint(case))
    require(reference[-1] != initial, 'Replay scenario did not alter initial state')
    case.reset()
    require(fingerprint(case) == initial, 'Reset did not reproduce both initial state and all work RAM')
    offset = 0
    for frames, keys in REPLAY_PLAN:
        for _ in range(frames):
            case.step(controls(*keys))
            require(fingerprint(case) == reference[offset],
                    f'Replay differs in snapshot or full work RAM at frame {offset + 1}')
            offset += 1
    return {'compared_frames': offset, 'reset_snapshot_and_workram_equal': True,
            'per_frame_snapshot_and_workram_equal': True,
            'replay_sha256': sha256(json.dumps(reference, sort_keys=True).encode()),
            'plan': [{'frames': n, 'controls': controls(*keys)} for n, keys in REPLAY_PLAN]}


def batch_test(case):
    plan = ([(8, ('right',))] * 4 + [(8, ('left',))] * 3 +
            [(3, ()), (3, ('kick',))] + [(8, ())] * 5 + [(8, ('right',))] * 12)
    reference = []
    for frames, keys in plan:
        events = []
        for _ in range(frames):
            events.extend(case.step(controls(*keys))['sound_events'])
        item = fingerprint(case)
        item['state']['sound_events'] = events
        reference.append(item)
    case.reset()
    for index, (frames, keys) in enumerate(plan):
        case.step(controls(*keys), frames)
        require(fingerprint(case) == reference[index],
                f'Batched frames differ from individual frames at block {index}')
    return {'compared_blocks': len(plan), 'frames_per_run': sum(n for n, _ in plan),
            'workram_and_snapshot_equal': True, 'sound_events_compared_as_ordered_aggregate': True}


def input_test(case):
    before = fingerprint(case)
    invalid = [(n, {}) for n in (-1, 0, 9, True, False, 1.0, None, '1')]
    invalid += [(1, keys) for keys in (None, [], (), {'kick': 1}, {'right': 'true'})]
    for frames, keys in invalid:
        try:
            case.demo.step(frames, keys)
        except ValueError:
            pass
        else:
            raise AssertionError(f'NativeDemo accepted invalid frames/controls {frames!r}, {keys!r}')
        require(fingerprint(case) == before, 'Rejected input changed game state')
    return {'rejected_inputs': len(invalid), 'state_and_workram_unchanged': True}


def mode_contract_test(case):
    observed = []
    for mode, start_x, keeper in (('practice', 0, False), ('keeper', -5400, True),
                                  ('open_goal', -5900, False), ('keeper_kick', -5400, True)):
        case.mode = mode
        initial = case.reset()
        require(initial['player']['x'] == start_x and initial['keeper']['enabled'] == keeper,
                'Mode reset did not select its documented isolated starting state')
        require(initial['score'] == [0, 0] and initial['outcome'] == 'playing' and
                not initial['ball_task_stopped'] and initial['tick'] == 0,
                'Mode reset retained an old outcome, clock, score or task suspension')
        sentinel = 0x13572468
        raw = (ctypes.c_int32 * 51)(*([sentinel] * 51))
        case.demo.library.powergoal_demo_snapshot(raw)
        require(all(raw[i] != sentinel for i in range(49)) and list(raw[49:]) == [sentinel] * 2,
                'Native snapshot failed to write exactly49 int32 fields')
        require((raw[22], raw[23], raw[29], raw[48]) ==
                (('practice', 'keeper', 'open_goal', 'keeper_kick').index(mode), 0, int(keeper), 0),
                'Python mode/outcome/keeper/pause mapping disagrees with native snapshot')
        expected = fingerprint(case)
        case.run(6, controls('right'))
        case.reset()
        require(fingerprint(case) == expected, 'Mode reset changed the full initial RAM or snapshot')
        observed.append({'mode': mode, 'player_x': start_x, 'keeper_enabled': keeper,
                         'snapshot_fields': 49, 'reset_reproduces_full_ram': True})
    before = fingerprint(case)
    for invalid in ('unknown', 0, True, []):
        try:
            case.demo.reset(invalid)
        except ValueError:
            pass
        else:
            raise AssertionError(f'Invalid mode accepted: {invalid!r}')
        require(fingerprint(case) == before, 'Rejected mode changed state')
    return {'modes': observed, 'invalid_modes_rejected': 4}


def restart_transport_test(case):
    from validate_restart_host_contract import run_checks
    evidence = run_checks(case.demo)
    case.advanced_ticks += evidence['advanced_ticks']
    # Keep the independent full-roster transport proof in this scenario's
    # evidence; the older isolated sprite inventory retains its own scope.
    case.mode = 'practice'
    case.reset()
    return evidence


def goal_transport_test(case):
    from validate_goal_host_contract import run_checks
    evidence = run_checks(case.demo)
    case.advanced_ticks += evidence['advanced_ticks']
    case.mode = 'practice'
    case.reset()
    return evidence


def freeze_terminal(case):
    before = fingerprint(case)
    comparable = dict(before['state']);comparable.pop('sound_events')
    for _ in range(4):
        after = case.step(controls('right', 'kick'), 8)
        require(not after['sound_events'], 'A finished exercise emitted another sound request')
        remaining = dict(after);remaining.pop('sound_events')
        require(remaining == comparable and sha256(case.demo.ram()) == before['workram_sha256'],
                'A finished exercise changed its state or work RAM')
    return {'requested_frames_after_finish': 32, 'state_and_all_workram_frozen': True}


def keeper_save_test(case):
    states = []
    stopped_relations = None
    stop_tick = None
    for frame in range(90):
        state = case.step({'kick': frame < 3});states.append(state)
        if state['ball_task_stopped']:
            ram = case.demo.ram()
            relations = ram[ACTOR + 0x70:ACTOR + 0x74] + ram[0x138C8 + 0x70:0x138C8 + 0x74]
            if stopped_relations is None:
                stopped_relations = relations;stop_tick = state['tick']
            require(relations == stopped_relations and state['ball_age'] == 0,
                    'Suspended ball task still updated its relations or age')
            keeper = state['keeper']
            require(keeper['possessed'] and not state['possessed'] and
                    state['ball']['x'] == keeper['render']['x'] + 64 and
                    state['ball']['y'] == keeper['render']['y'] and
                    state['ball']['height'] == keeper['render']['height'] + 256,
                    'Ordinary catch did not retain the original attached ball position')
        if state['outcome'] != 'playing':break
    require(state['outcome'] == 'saved' and state['keeper']['state'] == 13,
            'Short shot did not reach the recovered held-ball state13')
    require(state['shots'] == 1 and state['score'] == [0, 0] and state['match_state'] == 5,
            'Save changed the score or published the wrong match state')
    require(stop_tick == 22 and state['tick'] == 42,
            'The documented low-shot exercise changed its stop/catch timing')
    require(any(s['keeper']['planner_mode'] == 0x40 for s in states),
            'Keeper save did not traverse ordinary original planner mode40')
    require(any(0x6e in s['sound_events'] for s in states), 'Catch sound request was lost')
    saved=state
    continuation=[];release=None;normal=None
    expected_action='uittrap' if case.mode=='keeper_kick' else 'uitworp'
    expected_release,expected_normal=(185,291) if case.mode=='keeper_kick' else (190,274)
    for _ in range(330):
        state=case.step();continuation.append(state)
        require(state['score']==[0,0] and state['shots']==1,'Keeper continuation changed score or shot count')
        if release is None and not state['keeper']['possessed']:
            release=state
            require(state['match_state']==0 and state['outcome']=='playing' and not state['ball_task_stopped'],
                    'Release did not clear the original match state and resume the ball task')
            require(state['keeper']['action']==expected_action and state['ball']['speed']==48,
                    'Original distance choice did not select the expected release and speed')
            sound=0x7c if case.mode=='keeper_kick' else 0x5b
            require(sound in state['sound_events'],'Original release sound request is missing')
        if release and state['keeper']['state']==1:
            normal=state;break
    require(release is not None and normal is not None,'Keeper did not complete release and recovery without reset')
    require(release['tick']==expected_release and normal['tick']==expected_normal,
            'Fixed captured scenario changed its release/recovery timing')
    actions={s['keeper']['action'] for s in continuation}
    require({'bal vasthouden',expected_action,'herstellen','terug naar doel','positioneren'}<=actions,
            'Keeper continuation skipped a required phase')
    if case.mode=='keeper_kick':
        require(any(s['keeper']['possessed'] and not s['ball_task_stopped'] and
                    s['keeper']['action']=='bal stuiten' for s in continuation),
                'Holding bounce did not temporarily resume the original ball task')
    position=normal['player']['x'];resumed=case.run(16,controls('left'))[-1]
    require(resumed['player']['x']>position and resumed['outcome']=='playing',
            'Human movement did not remain available after the keeper resumed normal play')
    return {'task_stop_tick': stop_tick, 'saved_tick': saved['tick'],
            'frozen_relation_bytes': stopped_relations.hex(), 'saved_state': saved,
            'release_tick':release['tick'],'normal_keeper_tick':normal['tick'],
            'release_state':release,'normal_state':normal,'observed_actions':sorted(actions),
            'continued_without_reset':True,'resumed_player_state':resumed,
            'scope': 'Isolated host short-shot input path; separate keeper/contact receipts establish MC68020 equivalence.'}


def open_goal_test(case, delay=0):
    start_video=sha256(case.demo.video());award=None;states=[]
    try:case.demo.continue_goal()
    except ValueError:pass
    else:raise AssertionError('Goal continuation was accepted before original registration')
    for frame in range(600):
        state=case.step({'kick':frame<3});states.append(state)
        if state['outcome']=='goal' and award is None:award=state
        if award:require(state['score']==[1,0] and state['match_state']==2,'Goal wait lost or duplicated score')
        if state['flow']['can_continue']:break
    require(award is not None and award['tick']==26 and not award['own_goal'],'Expected ordinary goal was not awarded')
    require(state['flow']['can_continue'] and state['tick']==216,'Original goal announcement/skip gate changed')
    require(state['phase_id']==0,'The scoring shot did not finish its existing follow-through')
    require(state['flow']['queued_actor_callbacks']==3,'Celebrations must remain explicitly queued')
    require(state['flow']['video_jobs']>0 and sha256(case.demo.video())!=start_video,
            'Presentation commands were not executed into the video mirror')
    require(any(s['ball_flags']&0x80 for s in states if s['outcome']=='goal'),'Goal never entered original net state')
    arrivals=word(case.demo.ram(),0x106de)
    if delay:
        for state in case.run(delay):
            require(state['score']==[1,0] and state['flow']['can_continue'],'Delayed skip changed score or lost callback')
            require(word(case.demo.ram(),0x106de)==arrivals,'Host fabricated a celebration arrival')
    requested_at=state['tick'];continued=case.observe(case.demo.continue_goal(),'continue_goal')
    require(continued['tick']==requested_at and continued['flow']['skipped'] and not continued['flow']['can_continue'],
            'Continue must invoke the original callback without advancing or resetting')
    unchanged=fingerprint(case)
    try:case.demo.continue_goal()
    except ValueError:pass
    else:raise AssertionError('An already consumed goal callback was accepted twice')
    require(fingerprint(case)==unchanged,'Rejected repeat continuation changed state')
    restart=[];kickoff_first=None;release=None;completed=None;formation=None
    for _ in range(400):
        state=case.step();restart.append(state)
        require(state['score']==[1,0] and state['shots']==1,'Restart reset or duplicated score/shot')
        if state['ball']['owner_address']==0x412ec8 and state['ball']['x']==0 and formation is None:
            formation=state
            require(state['ball']['y']==4096 and state['ball']['speed']==0,'Original formation did not claim centre ball')
            require([a['render'] for a in state['teammates']]==[{'x':-64,'y':4112},{'x':-48,'y':3904}],
                    'Receiving actors did not use original formation positions')
        if state['flow']['kickoff_active'] and kickoff_first is None:kickoff_first=state
        if kickoff_first and state['match_state']==0 and release is None:
            release=state
            require(state['outcome']=='playing' and state['ball']['speed']==32 and 0x52 in state['sound_events'],
                    'Original kickoff release did not resume play with its speed/sound')
        if state['flow']['kickoffs_completed']:
            completed=state;break
    require(formation is not None and kickoff_first is not None and release is not None and completed is not None,
            'Goal did not complete formation, kickoff, release and original player reset')
    require(kickoff_first['tick']==requested_at+180 and release['tick']==kickoff_first['tick']+15 and
            completed['tick']==kickoff_first['tick']+39,'Original yield/pose boundaries changed in the fixed host')
    require(completed['flow']['kickoff_actor']==0x412ec8 and completed['ball']['owner_address']==0x412fc8,
            'Original nearest teammate was not used for the kickoff')
    require(completed['contacts']>0 and word(case.demo.ram(),0x12fc8+0x3c)==0,
            'Receiving actor did not finish its contact/receive callback')
    require(not completed['flow']['active'] and not completed['flow']['announcement_active'] and
            not completed['flow']['fade_active'] and word(case.demo.ram(),0xf546)==0,
            'Original presentation counters or coroutines remained unfinished')
    require(completed['teammates'][0]['graphic_id'] not in (0x7ee,0x7f6,0x7fe),
            'Kickoff reset introduced an extra final pose yield')
    x=completed['player']['x'];after=case.run(16,controls('left'))[-1]
    require(after['outcome']=='playing' and after['player']['x']>x,'Human controller failed to resume')
    return {'goal_tick':award['tick'],'skip_ready_tick':216,'user_skip_delay_updates':delay,
            'skip_requested_tick':requested_at,'kickoff_first_tick':kickoff_first['tick'],
            'release_tick':release['tick'],'kickoff_reset_tick':completed['tick'],
            'original_arrivals_not_manufactured':True,'score_preserved':[1,0],
            'formation_state':formation,'release_state':release,'completed_state':completed,
            'video_mirror_sha256':sha256(case.demo.video()),'continued_without_reset':True,
            'scope':'Explicit host coroutine ordering and original registered skip; full celebration/replay rendering and teammate AI remain external.'}


def goal_batch_test(case):
    plan=[(3,controls('kick'))]+[(8,{})]*26+[(5,{})]+[(0,{})]+[(8,{})]*28
    reference=[]
    for frames,keys in plan:
        events=[]
        if not frames:case.observe(case.demo.continue_goal(),'continue_goal')
        else:
            for _ in range(frames):events.extend(case.step(keys)['sound_events'])
        item=fingerprint(case)
        if frames:item['state']['sound_events']=events
        item['video_sha256']=sha256(case.demo.video());reference.append(item)
    case.reset()
    for index,(frames,keys) in enumerate(plan):
        if frames:case.step(keys,frames)
        else:case.observe(case.demo.continue_goal(),'continue_goal')
        item=fingerprint(case);item['video_sha256']=sha256(case.demo.video())
        require(item==reference[index],f'Goal continuation batch mismatch at block{index}')
    require(case.demo.snapshot()['flow']['kickoffs_completed']==1,'Batched goal never completed kickoff')
    return {'compared_blocks':len(plan),'all_workram_video_mirror_snapshot_and_ordered_sound_equal':True,
            'final_state':case.demo.snapshot()}


def sideline_out_test(case):
    case.run(100, controls('up'))
    for frame in range(100):
        state = case.step({'kick': frame < 3})
        if state['outcome'] != 'playing':break
    require(state['outcome'] == 'out' and state['match_state'] == 4,
            'Upfield short shot did not request the original out-of-play state')
    require(state['score'] == [0, 0] and state['ball_flags'] & 0x40,
            'Sideline exit scored a goal or failed to set its sideline flag')
    return {'out_state': state, 'terminal': freeze_terminal(case)}


def batched_outcomes_test(case):
    plan = [(3, controls('kick'))] + [(8, {})] * 39
    results = []
    for mode, outcome in (('keeper', 'playing'), ('keeper_kick', 'playing'), ('open_goal', 'goal')):
        case.mode = mode;case.reset();reference = []
        for frames, keys in plan:
            events = []
            for _ in range(frames):events.extend(case.step(keys)['sound_events'])
            item = fingerprint(case);item['state']['sound_events'] = events;reference.append(item)
        case.reset()
        for index, (frames, keys) in enumerate(plan):
            case.step(keys, frames)
            require(fingerprint(case) == reference[index],
                    f'{mode} terminal batching differs at block{index}')
        require(case.demo.snapshot()['outcome'] == outcome, 'Batch scenario missed its terminal outcome')
        results.append({'mode': mode, 'outcome': outcome, 'compared_blocks': len(plan),
                        'terminal_tick': case.demo.snapshot()['tick'],
                        'all_workram_snapshot_and_ordered_sound_events_equal': True})
    return {'modes': results}


def png_size(path):
    header = path.read_bytes()[:33]
    require(header[:8] == b'\x89PNG\r\n\x1a\n' and header[12:16] == b'IHDR',
            f'Invalid PNG header: {path.name}')
    return struct.unpack('>II', header[16:24])


def atlas_test(case):
    atlas = case.demo.atlas
    rom = case.demo.rom
    directory = ROOT / 'build/pwrgoal/walk-animations/atlases'
    # Original render tables and sequence lengths; derive each graphic ID
    # directly from ROM rather than merely trusting the exported ID list.
    layouts = (
        ('walk', 0x156CA, 10, 4), ('kick_charge', 0x159CC, 4, 4),
        ('kick_followthrough', 0x159C4, 6, 4), ('turn', 0x15332, 4, 3),
        ('idle_still', 0x15500, 1, 4), ('idle_still_special', 0x15508, 1, 4),
        ('idle_cycle', 0x15564, 2, 4), ('idle_near_ball', 0x155C4, 3, 4),
    )
    expected = set()
    pose_entries = 0
    for name, table, poses, lods in layouts:
        bases = [word(rom, table + n * 2) for n in range(lods)]
        require(atlas['families'][name]['bases'] == bases, f'{name} bases disagree with original ROM')
        require(atlas['families'][name]['poses'] == poses, f'{name} pose count disagrees')
        for base in bases:
            expected.update(base + pose * 8 + direction for pose in range(poses) for direction in range(8))
        pose_entries += poses * lods * 8
    actual = {int(key) for key in atlas['graphics']}
    require(expected == actual, f'Atlas graphic IDs differ: missing={sorted(expected - actual)}, extra={sorted(actual - expected)}')
    require(atlas['distinct_graphic_ids'] == len(expected) and atlas['pose_entries'] == pose_entries,
            'Atlas declared counts disagree with original render-table coverage')
    images = {}
    for key, graphic in atlas['graphics'].items():
        require(graphic['graphic_id'] == int(key), 'Atlas key and graphic ID disagree')
        path = (directory / graphic['atlas']).resolve()
        require(path.parent == directory.resolve(), 'Atlas image is outside its expected directory')
        if path.name not in images:
            images[path.name] = png_size(path)
        width, height = images[path.name]
        x, y, w, h = graphic['rect']
        require(all(type(v) is int for v in (x, y, w, h)) and x >= 0 and y >= 0 and
                w > 0 and h > 0 and x + w <= width and y + h <= height,
                f'Graphic {key} has an invalid image rectangle')
    ball = atlas['ball']
    width, height = png_size(directory / ball['atlas'])
    x, y, w, h = ball['rect']
    require(x >= 0 and y >= 0 and w > 0 and h > 0 and x + w <= width and y + h <= height,
            'Ball image rectangle is invalid')
    receive_expected = set()
    keeper_atlas = case.demo.keeper_atlas
    for family, pose_table, duration_table in (('receive_low', 0x16AA4, 0x16A9C),
                                               ('receive_high', 0x16A96, 0x16A8E)):
        bases = [word(rom, 0x1696C + n * 2) for n in range(4)]
        poses = [word(rom, pose_table + n * 2) for n in range(3)]
        durations = [word(rom, duration_table + n * 2) + 1 for n in range(3)]
        exported = keeper_atlas['families'][family]
        require(exported['bases'] == bases and exported['pose_offsets'] == [pose * 8 for pose in poses],
                'Reception atlas disagrees with original bases or pose indexes')
        require(durations == [3, 4, 3] and
                all([e['ticks'] for e in variant['entries']] == durations for variant in exported['variants']),
                'Reception atlas did not retain the original3/4/3 sequence timing')
        receive_expected.update(base + pose * 8 + direction
                                for base in bases for pose in poses for direction in range(8))
    require(set(map(int, keeper_atlas['render_variants']['6']['graphics'])) == receive_expected,
            'Reception render-word6 variant has missing or extra graphics')
    require(case.suite.graphics <= expected | receive_expected,
            'An observed player graphic is absent from the complete player/reception atlases')
    keeper_directory = ROOT / 'build/pwrgoal/keeper-animations/atlases'
    keeper_images = {}
    for render_word, graphic_id in sorted(case.suite.keeper_graphics | {(6, i) for i in receive_expected}):
        graphic = keeper_atlas['render_variants'][str(render_word)]['graphics'][str(graphic_id)]
        require(graphic['graphic_id'] == graphic_id and graphic['render_word'] == render_word,
                'Keeper/reception atlas graphic key and render variant disagree')
        path = (keeper_directory / graphic['atlas']).resolve()
        require(path.parent == keeper_directory.resolve(), 'Keeper atlas image escaped its directory')
        if path.name not in keeper_images:keeper_images[path.name] = png_size(path)
        width, height = keeper_images[path.name];x, y, w, h = graphic['rect']
        require(all(type(v) is int for v in (x, y, w, h)) and x >= 0 and y >= 0 and
                w > 0 and h > 0 and x + w <= width and y + h <= height,
                f'Keeper/reception graphic{graphic_id} has an invalid image rectangle')
    audio = []
    for sound_id in sorted(case.suite.sound_ids):
        require(str(sound_id) in case.demo.audio, f'No preview audition mapped for sound {sound_id}')
        path = ROOT / case.demo.audio[str(sound_id)].lstrip('/')
        with path.open('rb') as stream:
            header = stream.read(12)
        require(header[:4] == b'RIFF' and header[8:12] == b'WAVE',
                f'Observed sound {sound_id} maps to an invalid WAV')
        audio.append({'sound_id': sound_id, 'preview': str(path.relative_to(ROOT))})
    return {'original_pose_entries': pose_entries, 'unique_player_graphic_ids': len(expected),
            'player_atlas_images': {name: list(size) for name, size in images.items()},
            'observed_player_graphic_ids': sorted(case.suite.graphics),
            'original_reception_graphic_ids': len(receive_expected),
            'observed_keeper_graphic_variants': [list(pair) for pair in sorted(case.suite.keeper_graphics)],
            'keeper_and_reception_atlas_images': {name: list(size) for name, size in keeper_images.items()},
            'ball_graphic_id': ball['graphic_id'], 'observed_sound_auditions': audio,
            'audio_scope': 'Mapped waveform auditions only; this does not verify the original audio sequencer or mixer.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=ROOT / 'build/pwrgoal/native-preview')
    parser.add_argument('--cc', default=os.environ.get('CC', 'cc'))
    args = parser.parse_args()
    out = args.out.resolve()
    library_directory = out / 'host-library'
    library_directory.mkdir(parents=True, exist_ok=True)
    library = library_directory / 'libpowergoal_preview.so'
    sources = [ROOT / 'preview/native_demo.c'] + [ROOT / f'logic/{name}.c' for name in CORE_NAMES]
    source_paths = sorted(set(sources + list((ROOT / 'logic').glob('*.h')) +
                              [Path(__file__).resolve(), ROOT / 'scripts/play_pilot.py', ROOT / 'scripts/validate_restart_host_contract.py', ROOT / 'scripts/validate_goal_host_contract.py', ROOT / 'preview/team_goal_host.inc', ROOT / 'preview/team_camera_host.inc', ROOT / 'preview/match_host.inc', ROOT / 'preview/team_host.inc', ROOT / 'Makefile']))
    sources_before = file_hashes(source_paths)
    input_paths = [ROOT / 'build/pwrgoal/regions/maincpu.bin',
                   ROOT / 'captures/scenario-player-right-early-001/frame-002580-workram.bin',
                   ROOT / 'captures/keeper-native-setup-001/before-workram.bin',
                   ROOT / 'captures/keeper-kick-001/before-workram.bin',
                   ROOT / 'captures/walk-controlled-001/frame-002580-palette.bin',
                   ROOT / 'build/pwrgoal/match-animations/atlases/atlases.json',
                   ROOT / 'build/pwrgoal/walk-animations/atlases/atlases.json',
                   ROOT / 'build/pwrgoal/keeper-animations/atlases/atlases.json',
                   ROOT / 'build/pwrgoal/ai-animations/atlases/atlases.json',
                   ROOT / 'build/pwrgoal/audio/audio-assets.json']
    input_paths += sorted((ROOT / 'build/pwrgoal/walk-animations/atlases').glob('*.png'))
    input_paths += sorted((ROOT / 'build/pwrgoal/keeper-animations/atlases').glob('*.png'))
    input_paths += sorted((ROOT / 'build/pwrgoal/match-animations/atlases').glob('*.png'))
    input_paths += sorted((ROOT / 'build/pwrgoal/ai-animations/atlases').rglob('*.png'))
    inputs_before = file_hashes(input_paths)
    command = shlex.split(args.cc) + ['-I' + str(ROOT / 'logic'), '-O2', '-std=c11',
                                    '-Wall', '-Wextra', '-Werror', '-fPIC', '-shared']
    command += [str(path) for path in sources] + ['-o', str(library)]
    subprocess.run(command, check=True, capture_output=True, text=True)
    compiler = subprocess.run(shlex.split(args.cc) + ['--version'], check=True,
                              capture_output=True, text=True).stdout.splitlines()[0]
    suite = Suite(private_demo(library))
    for name, keys, sx, sy, angle in DIRECTIONS:
        suite.case('movement-' + name,
                   lambda case, keys=keys, sx=sx, sy=sy, angle=angle:
                   direction_test(case, keys, sx, sy, angle))
    suite.case('180-degree-reversal', reversal_test)
    for name, held, vertical, horizontal in (('short', 3, 16, 60), ('medium', 7, 32, 62),
                                            ('strong', 12, 46, 64)):
        suite.case('ground-kick-' + name,
                   lambda case, held=held, vertical=vertical, horizontal=horizontal:
                   kick_test(case, held, vertical, horizontal))
    suite.case('chase-and-low-speed-pickup', pickup_test)
    suite.case('stationary-idle-pose', idle_test)
    suite.case('deterministic-reset-and-replay', replay_test)
    suite.case('batched-step-equivalence', batch_test)
    suite.case('invalid-input-rejection', input_test)
    suite.case('mode-reset-and-49-int-snapshot-contract', mode_contract_test)
    suite.case('ordinary-keeper-save-and-ball-task-pause', keeper_save_test, mode='keeper')
    suite.case('keeper-bounce-kick-release-and-return', keeper_save_test, mode='keeper_kick')
    suite.case('goal-original-skip-formation-and-kickoff', open_goal_test, mode='open_goal')
    suite.case('delayed-goal-skip-preserves-original-readiness',lambda case:open_goal_test(case,120),mode='open_goal')
    suite.case('batched-goal-continuation-and-video-mirror',goal_batch_test,mode='open_goal')
    suite.case('sideline-out-without-score', sideline_out_test)
    suite.case('batched-terminal-outcome-equivalence', batched_outcomes_test)
    suite.case('complete-preview-atlas-and-observed-audio-paths', atlas_test)
    suite.case('corner-high-ball-reset-and-212-int-snapshot-contract', restart_transport_test)
    suite.case('team-automatic-goal-camera-result-official-skip-and-snapshot-contracts', goal_transport_test)
    sources_after = file_hashes(source_paths)
    inputs_after = file_hashes(input_paths)
    unchanged = sources_before == sources_after and inputs_before == inputs_after
    trace_path = out / 'host-scenarios.jsonl.gz'
    with gzip.GzipFile(filename=str(trace_path), mode='wb', mtime=0) as stream:
        for record in suite.trace:
            stream.write((json.dumps(record, sort_keys=True, separators=(',', ':')) + '\n').encode())
    report = {
        'schema_version': 1, 'validation_kind': 'native_host_integration',
        'passed': all(item['passed'] for item in suite.cases) and unchanged,
        'host_scenarios': len(suite.cases),
        'passed_host_scenarios': sum(item['passed'] for item in suite.cases),
        'original_68020_equivalence_cases_added': 0,
        'advanced_ticks': sum(item.get('advanced_ticks', 0) for item in suite.cases),
        'observed_states': len(suite.trace),
        'observed_player_graphic_ids': sorted(suite.graphics),
        'observed_keeper_graphic_variants': [list(pair) for pair in sorted(suite.keeper_graphics)],
        'observed_sound_ids': sorted(suite.sound_ids),
        'method': 'Instantiate scripts/play_pilot.py NativeDemo; drive reset/step/snapshot/ram only. '
                  'Redirect constructor make and CDLL locations to the independently compiled private library. '
                  'No game methods or native routines are mocked; no game RAM is written by the validator.',
        'scope': ['Eight movement directions and dribbling', 'Complete 180-degree reversal',
                  'Short, medium and strong ground-kick input paths with charge/follow-through',
                  'Pre-move rendering coordinates for charge/follow-through',
                  'Chase, low-speed collection, and resumed dribbling', 'Stationary original poses',
                  'Exact reset and per-frame full-work-RAM replay',
                  'Single-frame versus batched host input, including ordered sound events',
                  'Input rejection without state mutation',
                  'All five mode resets and the49-int primary snapshot contract',
                  'All35 resets from active play, corner and both airborne high-ball actions compare complete JSON,128KiB RAM and3MiB video;212-int restart transport has leading/trailing canaries,12 exact indicator rows and20 read-only snapshots',
                  'Ordinary low-shot keeper save, holding/bounce, throw and kick release, full recovery, ball-task stop/resume',
                  'Goal, original registered skip, actual announcement/fade/palette work, formation, kickoff, receive and resumed control',
                  'Automatic team goal with actual saved camera8/6, settle36, ff04 scorer, result2c/2b callbacks and111 completed video jobs;21 real arrivals, official signal and full second kickoff;208-int goal and32-int camera canaries plus20 cross-mode reset pairs',
                  'Sideline exit without score', 'Out-of-play freeze and continuation batching with all Work RAM and video mirror',
                  'Player/reception atlas IDs and timing derived from original tables, observed keeper variants, PNG bounds and WAV paths'],
        'not_verified': ['Original MC68020 routine equivalence (covered by separate validators)',
                         'Browser rendering or HTTP endpoint behavior',
                         'Full original scheduler or complete match; pre-goal camera remains fixed and backdrop/F3 rendering is a separate boundary; full-roster AI has separate team-host evidence',
                         'Remaining high/special keeper branches including contextmode2 entry1ec66, official contact reaction738a and field action31810, other scorer variants/replay and other out-of-play restarts; complete high-ball31c52/31f16 and sibling actions, corner e810, approach1e364, contact32bd8, victim16ab2/16b66 and keeper1cc36/1cfc6 actions have separate original-instruction and team-host evidence',
                         'Fast-player-reception reachability through this isolated input-only host; its core and callback integration have separate differential evidence and source review',
                         'Complete original audio sequencer, envelope/filter/DSP behavior or final audio mix'],
        'platform': platform.platform(), 'python': sys.version.split()[0], 'compiler': compiler,
        'compiler_command': command, 'private_library': str(library.relative_to(out)),
        'private_library_sha256': sha256(library.read_bytes()),
        'sources_sha256': sources_before, 'inputs_sha256': inputs_before,
        'sources_and_inputs_unchanged_during_run': unchanged,
        'trace': {'file': trace_path.name, 'records': len(suite.trace), 'sha256': sha256(trace_path.read_bytes())},
        'cases': suite.cases,
    }
    if not unchanged:
        report['changed_sources_or_inputs'] = {
            name: {'before': old, 'after': {**sources_after, **inputs_after}.get(name)}
            for name, old in {**sources_before, **inputs_before}.items()
            if old != {**sources_after, **inputs_after}.get(name)}
    (out / 'validation.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: report[key] for key in ('passed', 'host_scenarios', 'passed_host_scenarios',
                                                    'advanced_ticks', 'observed_states',
                                                    'original_68020_equivalence_cases_added')}), flush=True)
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
