#!/usr/bin/env python3
"""Package sources, original-asset exports and measured evidence with SHA-256."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
EXCLUDED_PARTS = {'__pycache__', '.git', '.pytest_cache', '.venv', 'node_modules'}
EXCLUDED_SUFFIXES = {'.pyc', '.o', '.so'}
REQUIRED = (
    'START-HIER.html', 'README.md', 'RECONSTRUCTION.md', 'Makefile',
    'logic/recovered_input.c', 'logic/recovered_input.h',
    'logic/recovered_movement.c', 'logic/recovered_movement.h',
    'logic/recovered_animation.c', 'logic/recovered_animation.h',
    'logic/recovered_ball_control.c', 'logic/recovered_ball_control.h',
    'logic/recovered_geometry.c', 'logic/recovered_geometry.h',
    'logic/recovered_player.c', 'logic/recovered_player.h',
    'logic/recovered_walk_animation.c', 'logic/recovered_walk_animation.h',
    'logic/recovered_sound_commands.c', 'logic/recovered_sound_commands.h',
    'roms/pwrgoal.zip',
    'logic/recovered_contact.c', 'logic/recovered_contact.h',
    'logic/recovered_field.c', 'logic/recovered_field.h',
    'logic/recovered_keeper.c', 'logic/recovered_keeper.h',
    'logic/recovered_keeper_animation.c', 'logic/recovered_keeper_animation.h',
    'docs/contact.md', 'docs/field.md', 'docs/keeper.md', 'docs/keeper-animation.md',
    'scripts/validate_field.py', 'scripts/validate_contact.py', 'scripts/validate_keeper.py',
    'captures/keeper-native-setup-001/before-workram.bin',
    'build/pwrgoal/contact/validation.json', 'build/pwrgoal/field/validation.json',
    'build/pwrgoal/keeper/validation.json',
    'build/pwrgoal/keeper-animations/index.html',
    'build/pwrgoal/keeper-animations/atlases/atlases.json',
    'build/pwrgoal/keeper-animations/original-instruction-validation.json',
    'build/pwrgoal/keeper-animations/queue-capture-validation.json',
    'build/pwrgoal/keeper-animations/runtime-validation/validation.json',
    'preview/native_demo.c', 'preview/index.html', 'scripts/play_pilot.py',
    'scripts/validate_native_preview.py', 'docs/native-preview.md',
    'docs/player-control.md', 'docs/ball-control.md',
    'docs/walk-animation.md', 'docs/sound-commands.md',
    'build/ghidra-project/PowerGoal.gpr',
    'build/pwrgoal/logic/ghidra/pwrgoal-ghidra.c',
    'build/pwrgoal/animations/index.html', 'build/pwrgoal/audio/index.html',
    'build/pwrgoal/gameplay/validation.json',
    'build/pwrgoal/animations/original-instruction-validation.json',
    'build/pwrgoal/audio/validation.json', 'build/validation-summary.json',
    'build/pwrgoal/walk-animations/index.html',
    'build/pwrgoal/walk-animations/atlases/atlases.json',
    'build/pwrgoal/walk-animations/original-instruction-validation.json',
    'build/pwrgoal/walk-animations/runtime-validation/validation.json',
    'build/pwrgoal/player-control/validation.json',
    'build/pwrgoal/ball-control/validation.json',
    'build/pwrgoal/ball-control/geometry-validation.json',
    'build/pwrgoal/sound-commands/validation.json',
    'build/pwrgoal/native-preview/validation.json',
    'build/pwrgoal/native-preview/client-validation.json',

    # M5: keeper release, launch targets and the original goal-to-kickoff tasks.
    'logic/recovered_ball_launch.c', 'logic/recovered_ball_launch.h',
    'logic/recovered_match.c', 'logic/recovered_match.h',
    'logic/recovered_announcement.c', 'logic/recovered_announcement.h',
    'logic/recovered_presentation.c', 'logic/recovered_presentation.h',
    'docs/ball-launch.md', 'docs/match.md', 'docs/announcement.md',
    'docs/presentation.md', 'docs/match-animation.md',
    'scripts/validate_ball_launch.py', 'scripts/validate_keeper_release.py',
    'scripts/validate_match.py', 'scripts/validate_announcement.py',
    'scripts/validate_presentation.py', 'scripts/validate_palette_task.py',
    'scripts/probe_ball_launch.py', 'scripts/probe_launch_overflow.py',
    'scripts/probe_keeper.py', 'scripts/probe_match.py',
    'scripts/probe_announcement.py', 'mame/announcement_probe.lua',
    'build/pwrgoal/ball-launch/validation.json',
    'build/pwrgoal/keeper/release-validation.json',
    'build/pwrgoal/match/validation.json',
    'build/pwrgoal/announcement/validation.json',
    'build/pwrgoal/presentation/original-instruction-validation.json',
    'build/pwrgoal/presentation/palette-instruction-validation.json',

    # Independent entry/return evidence must retain both RAM snapshots.
    *(f'captures/{capture}/{filename}'
      for capture in (
          'ball-launch-kick-001', 'ball-launch-throw-001',
          'ball-launch-overflow-001', 'keeper-held-001',
          'keeper-throw-001', 'keeper-kick-001', 'match-kickoff-001',
      )
      for filename in (
          'before-workram.bin', 'after-workram.bin', 'run.json',
          'debug.log', 'probe.debug', 'trigger.json',
      )),
    *(f'captures/{capture}/{filename}'
      for capture in ('announcement-goal-draw-002',
                      'announcement-kickoff-font-001')
      for filename in (
          'before-workram.bin', 'after-workram.bin',
          'before-video.bin', 'after-video.bin', 'run.json',
          'debug.log', 'probe.debug', 'inputs.csv', 'frame-state.csv',
      )),
    *(f'captures/match-kickoff-sequence-{sequence:03d}/{filename}'
      for sequence in (1, 2)
      for filename in ('run.json', 'debug.log', 'probe.debug', 'trigger.json')),
    *(f'captures/match-kickoff-sequence-001/{phase}-{update:04d}-workram.bin'
      for phase in ('before', 'after') for update in range(40)),
    *(f'captures/match-kickoff-sequence-002/{phase}-{update:04d}-{region}.bin'
      for phase in ('before', 'after') for update in range(40)
      for region in ('workram', 'shared')),

    # Complete keeper throw: the recorded window, all forty visible updates,
    # original sequence/atlas checks and the independently inspected exports.
    'powergoal/keeper_animations.py', 'powergoal/keeper_gallery.html',
    'scripts/capture_keeper_release.py', 'mame/keeper_release_capture.lua',
    'scripts/validate_keeper_animation.py', 'scripts/validate_keeper_atlases.py',
    'scripts/validate_keeper_sequences.py', 'scripts/validate_keeper_capture.py',
    'scripts/validate_keeper_gallery.cjs',
    'build/pwrgoal/keeper-animations/atlases/packing-validation.json',
    'build/pwrgoal/keeper-animations/atlases/sequence-validation.json',
    'build/pwrgoal/keeper-animations/gallery-validation.json',
    *(f'build/pwrgoal/keeper-animations/atlases/render-{word:04x}.png'
      for word in (0, 2, 5, 6, 0x31, 0x32)),
    *(f'captures/keeper-release-visible-001/{filename}'
      for filename in ('run.json', 'complete.json', 'keeper-state.csv')),
    *(f'captures/keeper-release-visible-001/frame-{frame:06d}{suffix}'
      for frame in range(3931, 4062)
      for suffix in ('.json', '-workram.bin', '-sprites.bin',
                     '-palette.bin', '-screen.png')),
    'build/pwrgoal/keeper-animations/release-runtime-validation/validation.json',
    'build/pwrgoal/keeper-animations/release-runtime-validation/captured-screen.png',
    *(f'build/pwrgoal/keeper-animations/release-runtime-validation/captured-action/{filename}'
      for filename in ('index.html', 'animation.json', 'animation.png',
                       'contact-sheet.png')),
    *(f'build/pwrgoal/keeper-animations/release-runtime-validation/captured-action/frame-{frame:03d}.png'
      for frame in range(40)),

    # Kickoff/receiving actor atlas and the actual host/client deliverables.
    'powergoal/match_animations.py',
    'build/pwrgoal/match-animations/index.html',
    'build/pwrgoal/match-animations/atlases/atlases.json',
    'build/pwrgoal/match-animations/atlases/packing-validation.json',
    *(f'build/pwrgoal/match-animations/atlases/render-{word:04x}.png'
      for word in (3, 6, 0x8003, 0x8006)),
    'preview/match_host.inc', 'scripts/validate_preview_client.cjs',
    'scripts/run_preview_client.py',
    'build/pwrgoal/native-preview/host-scenarios.jsonl.gz',
    'build/pwrgoal/native-preview/canvas-review.json',
    'build/pwrgoal/native-preview/canvas-contact-sheet.html',
    *(f'build/pwrgoal/native-preview/client-images/canvas-{scene}.png'
      for scene in ('ground-kick', 'keeper-saved', 'keeper-throw-release',
                    'keeper-bounce', 'keeper-kick-release', 'open-goal',
                    'goal-formation', 'kickoff', 'kickoff-complete',
                    'keeper-external')),

    # M6: actual original listings linked to C, full-roster selection/AI and
    # the complete measured kickoff/receive/dribble/pass progression.
    *(f'logic/recovered_{module}.{suffix}'
      for module in ('selection','ai','ai_support','ai_actions','ai_animation')
      for suffix in ('c','h')),
    'preview/team_host.inc', 'docs/team-host.md', 'docs/assembly-map.md',
    'docs/selection.md', 'docs/ai.md', 'docs/ai-actions.md',
    'docs/ai-support.md', 'docs/ai-animation.md', 'docs/runtime-dispatch.md',
    'scripts/capture_ai.py', 'mame/ai_capture.lua',
    'scripts/validate_selection.py', 'scripts/validate_ai.py',
    'scripts/validate_ai_actions.py', 'scripts/validate_ai_support.py',
    'scripts/validate_ai_animation.py', 'scripts/validate_ai_gallery.cjs',
    'scripts/validate_team_host.py', 'scripts/validate_keeper_lofted.py',
    'scripts/validate_assembly_viewer.cjs',
    'tools/export_assembly.py', 'tools/assembly_catalog.py',
    'tools/assembly_annotations.py', 'tools/assembly_viewer.html',
    'tools/audit_assembly.py',
    'build/pwrgoal/assembly/index.html',
    'build/pwrgoal/assembly/powergoal-recovered.asm',
    'build/pwrgoal/assembly/routine-map.json',
    'build/pwrgoal/assembly/routine-map.csv',
    'build/pwrgoal/assembly/validation.json',
    'build/pwrgoal/assembly/catalog-audit.json',
    'build/pwrgoal/assembly/disassembler-receipt.json',
    'build/pwrgoal/assembly/viewer-validation.json',
    'build/pwrgoal/assembly/source-hash-audit.json',
    *(f'build/pwrgoal/{folder}/validation.json'
      for folder in ('selection','ai','ai-support','ai-actions','team-host')),
    *(f'build/pwrgoal/{folder}/routine-map.json'
      for folder in ('selection','ai','ai-support','ai-actions','ai-animations','team-host')),
    'build/pwrgoal/keeper/lofted-caller-validation.json',
    'build/pwrgoal/ai-animations/original-instruction-validation.json',
    'build/pwrgoal/ai-animations/atlases/atlases.json',
    'build/pwrgoal/ai-animations/atlases/packing-validation.json',
    'build/pwrgoal/ai-animations/index.html',
    'build/pwrgoal/ai-animations/gallery-validation.json',
    *(f'build/pwrgoal/ai-animations/atlases/render-{word:04x}.png'
      for word in (0,3,6,0x8000,0x8003,0x8006)),
    *(f'captures/{capture}/run.json'
      for capture in ('ai-receiver-001','ai-attack-movement-001','ai-lob-action-001',
                      'selection-task-001','selection-task-switch-001',
                      'ai-formation-001','ai-defense-001','ai-set-piece-001','runtime-order-002')),
    *(f'build/pwrgoal/native-preview/client-images/canvas-team-{scene}.png'
      for scene in ('formation','receiver','ai-pass','boundary','controlled-pass')),

    # M7: caller-aware standing aerial actions and a complete conversation handoff.
    'logic/recovered_aerial.c', 'logic/recovered_aerial.h', 'docs/aerial.md',
    'scripts/validate_aerial.py', 'scripts/capture_aerial.py',
    'build/pwrgoal/aerial/routine-map.json', 'build/pwrgoal/aerial/validation.json',
    'captures/aerial-standing-001/run.json',
    'captures/aerial-standing-001/probe.debug',
    'captures/aerial-standing-001/debug.log',
    'captures/aerial-standing-001/capture-source.py',
    *(f'captures/aerial-standing-001/{phase}{interval:04d}-{region}.bin'
      for interval in range(43) for phase in ('before','after')
      for region in ('workram','shared')),
    *(f'build/pwrgoal/native-preview/client-images/canvas-team-{scene}.png'
      for scene in ('aerial-claim','aerial-pass','aerial-shot','keeper-save',
                    'keeper-release','controlled-aerial','keeper-boundary')),

    # M8: complete ground duel and goalkeeper deflection/recovery evidence.
    'logic/recovered_ground_action.c', 'logic/recovered_ground_action.h',
    'docs/ground-action.md', 'docs/keeper-deflect.md',
    'scripts/validate_ground_action.py', 'scripts/capture_ground_action.py',
    'scripts/validate_keeper_deflect.py', 'scripts/capture_keeper_deflect.py',
    *(f'build/pwrgoal/{subsystem}/{filename}'
      for subsystem in ('ground-action', 'keeper-deflect')
      for filename in ('routine-map.json', 'validation.json')),
    *(f'captures/{capture}/{filename}'
      for capture in ('ground-action-001', 'keeper-deflect-001')
      for filename in ('run.json', 'probe.debug', 'debug.log', 'trigger.json',
                       'capture-source.py', 'finished-workram.bin', 'finished-shared.bin',
                       'config/default.cfg', 'config/pwrgoal.cfg', 'nvram/pwrgoal/eeprom')),
    *(f'captures/{capture}/{phase}{interval:04d}-{region}.bin'
      for capture, count in (('ground-action-001', 54), ('keeper-deflect-001', 105))
      for interval in range(count) for phase in ('before', 'after')
      for region in ('workram', 'shared')),
    *(f'captures/keeper-deflect-001/leaf{phase}-{region}.bin'
      for phase in ('before', 'after') for region in ('workram', 'shared')),
    *(f'captures/ground-action-001/interval-{interval:04d}.trace' for interval in range(2)),
    'build/pwrgoal/ai-animations/m8-gallery-review.json',
    *(f'build/pwrgoal/ai-animations/gallery-{family}.png'
      for family in ('ground_action', 'ground_recovery')),
    *(f'build/pwrgoal/keeper-animations/gallery-{family}.png'
      for family in ('deflection', 'deflection_recovery')),

    # M9: complete victim reaction and keeper dive/catch continuations. Native
    # M8 boundary fixtures retain their own explicit non-MAME provenance.
    'logic/recovered_player_reaction.c', 'logic/recovered_player_reaction.h',
    'docs/player-reaction.md', 'docs/keeper-reaction.md',
    'scripts/validate_player_reaction.py', 'scripts/capture_player_reaction.py',
    'scripts/validate_keeper_reaction.py', 'scripts/capture_keeper_reaction.py',
    *(f'build/pwrgoal/{subsystem}/{filename}'
      for subsystem in ('player-reaction', 'keeper-reaction')
      for filename in ('routine-map.json', 'validation.json')),
    *(f'captures/{capture}/{filename}'
      for capture in ('player-reaction-002', 'keeper-reaction-dive-001',
                      'keeper-reaction-dive-002', 'keeper-reaction-dive-003')
      for filename in ('run.json', 'probe.debug', 'debug.log', 'trigger.json',
                       'capture-source.py', 'finished-workram.bin', 'finished-shared.bin',
                       'config/default.cfg', 'config/pwrgoal.cfg', 'nvram/pwrgoal/eeprom')),
    *(f'captures/{capture}/{phase}{interval:04d}-{region}.bin'
      for capture, count in (('player-reaction-002', 87), ('keeper-reaction-dive-001', 94),
                             ('keeper-reaction-dive-002', 48), ('keeper-reaction-dive-003', 97))
      for interval in range(count) for phase in ('before', 'after')
      for region in ('workram', 'shared')),
    *(f'captures/player-reaction-002/interval-{interval:04d}.trace' for interval in range(2)),
    *(f'captures/player-reaction-native-m8-boundary/{filename}'
      for filename in ('workram.bin', 'provenance.json', 'source-metadata.json')),
    *(f'captures/keeper-reaction-native-m8-001/{filename}'
      for filename in ('run.json', 'metadata.json', 'held-boundary-workram.bin', 'held-before-workram.bin')),
    'scripts/validate_ai_sequences.py',
    'build/pwrgoal/ai-animations/sequence-validation.json',
    'build/pwrgoal/ai-animations/m9-gallery-review.json',
    *(f'build/pwrgoal/ai-animations/gallery-{family}.png'
      for family in ('reaction_airborne', 'reaction_prone', 'reaction_getup')),
    *(f'build/pwrgoal/keeper-animations/gallery-{family}.png'
      for family in ('dive_catch', 'dive_catch_recovery', 'carrying_reposition')),

    # M10: original contact action32bd8, forward victim16ab2 and keeper
    # jumping deflection1cfc6. The two host fixtures remain native inputs.
    'logic/recovered_contact_action.c', 'logic/recovered_contact_action.h',
    'docs/contact-action.md', 'docs/keeper-jump.md',
    'scripts/validate_contact_action.py', 'scripts/capture_contact_action.py',
    'scripts/validate_keeper_jump.py', 'scripts/capture_keeper_jump.py',
    *(f'build/pwrgoal/{subsystem}/{filename}'
      for subsystem in ('contact-action', 'keeper-jump')
      for filename in ('routine-map.json', 'validation.json')),
    *(f'captures/{capture}/{filename}'
      for capture in ('contact-action-002', 'contact-victim-001',
                      'keeper-jump-001', 'keeper-jump-002')
      for filename in ('run.json', 'probe.debug', 'debug.log', 'trigger.json',
                       'capture-source.py', 'finished-workram.bin', 'finished-shared.bin',
                       'config/default.cfg', 'config/pwrgoal.cfg', 'nvram/pwrgoal/eeprom')),
    *(f'captures/{capture}/{phase}{interval:04d}-{region}.bin'
      for capture, count in (('contact-action-002', 21), ('contact-victim-001', 87),
                             ('keeper-jump-001', 53), ('keeper-jump-002', 26))
      for interval in range(count) for phase in ('before', 'after')
      for region in ('workram', 'shared')),
    *(f'captures/{capture}/contact_origin-{region}.bin'
      for capture in ('contact-action-002', 'contact-victim-001')
      for region in ('workram', 'shared')),
    *(f'captures/{capture}/interval-{interval:04d}.trace'
      for capture in ('contact-action-002', 'contact-victim-001')
      for interval in (0, 1, 20)),
    *(f'captures/contact-action-native-m9-boundary/{filename}'
      for filename in ('workram.bin', 'source-baseline.json', 'provenance.json')),
    *(f'captures/keeper-jump-native-m9-001/{filename}'
      for filename in ('keeper-workram.bin', 'baseline.json', 'run.json')),
    'build/pwrgoal/ai-animations/m10-gallery-review.json',
    *(f'build/pwrgoal/ai-animations/gallery-{family}.png'
      for family in ('contact_action_start', 'contact_action_airborne',
                     'contact_action_recovery', 'reaction_forward_airborne')),
    *(f'build/pwrgoal/keeper-animations/gallery-jumping_deflection_{variant}.png'
      for variant in ('ordinary', 'directed')),

    # M11: high-ball keeper approach and the original corner restart. Every
    # recorded interval is additionally required by HANDOFF's hash inventory.
    'docs/keeper-approach.md',
    'scripts/validate_keeper_approach.py', 'scripts/capture_keeper_approach.py',
    'build/pwrgoal/keeper-approach/routine-map.json',
    'build/pwrgoal/keeper-approach/validation.json',
    'captures/keeper-approach-native-m10-boundary/provenance.json',
    'logic/recovered_restart.c', 'logic/recovered_restart.h', 'docs/restart.md',
    'scripts/validate_restart.py', 'scripts/capture_restart.py', 'scripts/capture_restart_order.py',
    'scripts/validate_restart_host_contract.py',
    'build/pwrgoal/restart/routine-map.json', 'build/pwrgoal/restart/validation.json',
    'captures/restart-native-m10-boundary/provenance.json',
    'build/pwrgoal/ai-animations/restart-sequence-validation.json',
    'build/pwrgoal/ai-animations/m11-gallery-review.json',

    # M12: both high-ball action families, exact callers, original images/captures.
    'logic/recovered_high_ball.c', 'logic/recovered_high_ball.h',
    'docs/high-ball.md', 'docs/high-ball-captures.md',
    'scripts/validate_high_ball.py', 'scripts/capture_high_ball.py',
    'build/pwrgoal/high-ball/routine-map.json', 'build/pwrgoal/high-ball/validation.json',
    'build/pwrgoal/ai-animations/high-ball-sequence-validation.json',
    'build/pwrgoal/ai-animations/m12-gallery-review.json',
    'powergoal/high_ball_animations.py', 'scripts/validate_high_ball_sequences.py',
    'docs/high-ball-animation.md',
    'build/pwrgoal/ai-animations/high-ball-capture-images.json',
    'build/pwrgoal/ai-animations/high-ball-capture-images.html',
    'captures/high-ball-native-m11-boundaries/provenance.json',
    'captures/high-ball-31c52-002/run.json',
    'captures/high-ball-31f16-001/run.json',
    'captures/high-ball-31f16-002/run.json',
    'reference/native-m11-caller/README.md',
    'reference/native-m11-caller/reproduce.py',
    'reference/native-m11-caller/source-inventory.json',
    'reference/native-m11-caller/reproduction-validation.json',

    # M13: exact goal actor callbacks, official, keeper state6/state10 and transfer.
    'logic/recovered_goal_actor.c', 'logic/recovered_goal_actor.h',
    'logic/recovered_keeper_state6.c', 'logic/recovered_keeper_state6.h',
    'preview/team_goal_host.inc', 'scripts/validate_goal_host_contract.py',
    'docs/goal-actor.md', 'docs/keeper-state6.md', 'docs/goal-task-order.md', 'docs/goal-host.md',
    'docs/goal-animation.md',
    'scripts/validate_goal_actor.py', 'scripts/validate_keeper_state6.py',
    'scripts/capture_goal_actor.py', 'scripts/capture_keeper_state6.py', 'scripts/capture_keeper_state10.py',
    'scripts/capture_goal_order.py', 'scripts/validate_goal_task_order.py',
    'build/pwrgoal/goal-actor/routine-map.json', 'build/pwrgoal/goal-actor/validation.json',
    'build/pwrgoal/keeper-state6/routine-map.json', 'build/pwrgoal/keeper-state6/validation.json',
    'build/pwrgoal/goal-order/validation.json',
    'scripts/validate_goal_sequences.py', 'scripts/validate_keeper_state6_sequences.py',
    'scripts/validate_goal_gallery.cjs', 'powergoal/goal_animations.py', 'powergoal/goal_gallery.html',
    'build/pwrgoal/ai-animations/goal-image-index.json',
    'build/pwrgoal/ai-animations/goal-image-index.html',
    'build/pwrgoal/ai-animations/goal-capture-images.json',
    'build/pwrgoal/ai-animations/goal-capture-gallery.html',
    'build/pwrgoal/ai-animations/goal-gallery-validation.json',
    'build/pwrgoal/ai-animations/goal-sequence-validation.json',
    'build/pwrgoal/keeper-animations/state6-sequence-validation.json',
    'build/pwrgoal/ai-animations/m13-gallery-review.json',
    'captures/goal-order-001/run.json', 'captures/goal-order-002/run.json',
    'captures/goal-order-003/run.json', 'captures/keeper-state6-002/run.json',
    'captures/keeper-state10-001/run.json', 'captures/goal-actor-scorer-002/run.json',
    'captures/goal-retry-pea-oracle-001/run.json',
    'captures/goal-keeper-native-m12-boundaries/provenance.json',
    'reference/native-m12-boundaries/README.md',
    'reference/native-m12-boundaries/reproduce.py',
    'reference/native-m12-boundaries/probe.c',
    'reference/native-m12-boundaries/source-inventory.json',
    'reference/native-m12-boundaries/reproduction-validation.json',

    # M14: real camera/result tasks, complete ff04 slide, automatic second
    # kickoff and lossless compact transfer. Recording leaf paths are required
    # dynamically by HANDOFF, independently of this entry-point inventory.
    *(f'logic/recovered_{module}.{suffix}'
      for module in ('camera', 'goal_result') for suffix in ('c', 'h')),
    'preview/team_camera_host.inc',
    'docs/camera.md', 'docs/goal-result.md', 'docs/compact-transfer.md',
    'scripts/validate_camera.py', 'scripts/capture_camera.py',
    'scripts/validate_goal_result.py', 'scripts/capture_goal_result.py',
    'scripts/capture_native_m14_boundaries.py',
    'build/pwrgoal/camera/routine-map.json',
    'build/pwrgoal/camera/original-ranges.json',
    'build/pwrgoal/camera/validation.json',
    'build/pwrgoal/goal-result/routine-map.json',
    'build/pwrgoal/goal-result/validation.json',
    'captures/camera-goal-002/run.json',
    'captures/goal-result-2b-001/run.json',
    'captures/goal-result-2c-001/run.json',
    'captures/native-m14-boundaries/run.json',
    'powergoal/goal_slide_gallery.html',
    'build/pwrgoal/ai-animations/goal-slide-gallery.html',
    'build/pwrgoal/ai-animations/goal-slide-images.json',
    'build/pwrgoal/ai-animations/gallery-goal-slide-poses.png',
    'build/pwrgoal/ai-animations/gallery-goal-slide-directions.png',
    'build/pwrgoal/ai-animations/m14-gallery-review.json',
    'tools/package_compact.py', 'tools/restore_compact.py',
    'tools/compact_deflate.py', 'scripts/validate_compact_transfer.py',
    'scripts/install_requirements.sh', 'scripts/install_requirements.py',
    'scripts/validate_install_requirements.py',
    'docs/installation.md', 'requirements-analysis.lock.txt',
    'reference/tools/requirements-tools.json', 'reference/tools/requirements-mame.json',
    'reference/tools/tool-download-validation.json', 'reference/tools/mame-source-verification.json',
    'build/installation-validation.json',
    'build/installation/first-installation.json', 'build/installation/offline-repeat.json',
    'reference/plans/m13/README.md',
    'reference/plans/m13/CONTINUE-HERE.md',
    'reference/plans/m13/docs/handoff.md',
    'reference/plans/m13/docs/next-steps.md',
    'reference/plans/m13/docs/goal-host.md',
    'reference/reviews/native-m13/client-validation.json',
    'reference/reviews/native-m13/canvas-review.json',
    'reference/reviews/native-m13/canvas-contact-sheet.html',
    'reference/reviews/native-m13/canvas-contact-sheet.png',
    'reference/reviews/graphics-m13/README.md',
    'reference/reviews/graphics-m13/m13-gallery-review.json',

    # M15: next keeper route, moving field action, exact original caller links,
    # targeted integration proof and preserved M14 installation/restore inputs.
    *(f'logic/recovered_{module}.{suffix}'
      for module in ('keeper_route', 'field_action') for suffix in ('c', 'h')),
    'docs/keeper-route.md', 'docs/field-action.md',
    'scripts/validate_keeper_route.py', 'scripts/capture_keeper_route.py',
    'scripts/validate_field_action.py', 'scripts/capture_field_action.py',
    'scripts/validate_m15_host.py', 'scripts/capture_native_m15_boundaries.py',
    'scripts/review_field_action_assets.cjs', 'powergoal/field_action_animations.py',
    'tools/record_m15_canvas_review.py', 'tools/record_m15_gallery_review.py',
    'tools/installation_evidence.py',
    'build/pwrgoal/keeper-route/routine-map.json',
    'build/pwrgoal/keeper-route/validation.json',
    'build/pwrgoal/field-action/routine-map.json',
    'build/pwrgoal/field-action/validation.json',
    'build/pwrgoal/field-action/animations.json',
    'build/pwrgoal/field-action/gallery.html',
    'build/pwrgoal/field-action/animation-validation.json',
    'build/pwrgoal/field-action/asset-review-validation.json',
    'build/pwrgoal/field-action/visual-review.json',
    'build/pwrgoal/m15-host/validation.json',
    'build/pwrgoal/ai-animations/m15-gallery-review.json',
    # M16: front-ball and official reactions, precise caller/register proof,
    # complete current host fixtures and historical M15 tested bytes.
    *(f'logic/recovered_{module}.{suffix}'
      for module in ('front_ball','official_contact') for suffix in ('c','h')),
    'docs/front-ball.md', 'docs/official-contact.md', 'docs/next-scorer-context.md',
    'scripts/validate_front_ball.py', 'scripts/capture_front_ball.py',
    'scripts/validate_official_contact.py', 'scripts/capture_official_contact.py',
    'scripts/validate_m16_host.py', 'scripts/capture_native_m16_boundaries.py',
    'powergoal/m16_reaction_animations.py',
    'scripts/review_m16_reaction_assets.cjs',
    'tools/record_m16_canvas_review.py', 'tools/record_m16_gallery_review.py',
    *(f'build/pwrgoal/{family}/{name}'
      for family in ('front-ball','official-contact')
      for name in ('routine-map.json','validation.json','animations.json','gallery.html',
                   'animation-validation.json','asset-review-validation.json','visual-review.json')),
    'build/pwrgoal/m16-host/validation.json',
    'build/pwrgoal/m16-host/integration-review.md',
    'build/pwrgoal/ai-animations/m16-gallery-review.json',
    'captures/native-m16-boundaries/run.json',
    'reference/native-m15-boundaries/source-inventory.json',
    'reference/reviews/native-m15/canvas-review.json',
    'reference/reviews/native-m15/client-validation.json',
    'reference/reviews/graphics-m15/source-inventory.json',
    'reference/transfer-m15/package-validation.json',
    'reference/transfer-m15/workspace-restoration.json',
    'reference/tools/m16-tool-recovery.json',
    'captures/keeper-route-002/run.json',
    'captures/field-action-001/run.json',
    'captures/native-m15-boundaries/run.json',
    *(f'build/pwrgoal/ai-animations/atlases/field-action/render-{word:04x}.png'
      for word in (0, 3, 6, 0x8000, 0x8003, 0x8006)),
    'build/pwrgoal/ai-animations/atlases/field-action/gallery-shadow.png',
    'reference/installation-m14/README.md',
    'reference/installation-m14/source-inventory.json',
    'reference/native-m14-boundaries/source-inventory.json',
    'reference/reviews/native-m14/canvas-review.json',
    'reference/reviews/native-m14/client-validation.json',
    'reference/reviews/graphics-m14/m14-gallery-review.json',
    'reference/reviews/graphics-m14/source-inventory.json',
    'reference/transfer-m14/restore-validation.json',
    'reference/transfer-m14/compact-package.json',
    'reference/transfer-m14/full-package.json',

    'CONTINUE-HERE.md', 'HANDOFF.json', 'docs/handoff.md',
    'tools/build_handoff.py', 'scripts/check_handoff.py',
    'scripts/validation_provenance.py', 'reference/tools/ENVIRONMENT.json',
    'reference/tools/ghidra-12.2-application.properties', 'reference/tools/java25-release.txt',
)


def digest(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def included(path):
    relative = path.relative_to(ROOT)
    return (path.is_file() and not path.is_symlink()
            and not EXCLUDED_PARTS.intersection(relative.parts)
            and path.suffix not in EXCLUDED_SUFFIXES
            and not path.name.endswith(('.lock', '.lock~'))
            and relative.parts[:2] != ('build', 'native'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    destination = args.out.resolve()
    if destination.is_relative_to(ROOT):
        raise ValueError('Place the archive outside the source project')
    destination.parent.mkdir(parents=True, exist_ok=True)
    files = sorted(path for path in ROOT.rglob('*') if included(path) and path.name != 'FILES.sha256')
    names = {path.relative_to(ROOT).as_posix() for path in files}
    missing = set(REQUIRED) - names
    if missing:
        raise ValueError(f'Missing required deliverables: {sorted(missing)}')
    if not any(name.startswith('build/ghidra-project/PowerGoal.rep/') for name in names):
        raise ValueError('The Ghidra project database must accompany its .gpr file')
    subprocess.run([sys.executable,str(ROOT/'scripts/check_handoff.py'),'--content-only'],
                   cwd=ROOT,check=True)
    manifest = ROOT / 'FILES.sha256'
    manifest.write_text(''.join(f'{digest(path)}  {path.relative_to(ROOT).as_posix()}\n' for path in files))
    files.append(manifest)
    temporary = destination.with_suffix(destination.suffix + '.tmp')
    with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for path in files:
            archive.write(path, (Path(ROOT.name) / path.relative_to(ROOT)).as_posix())
    with zipfile.ZipFile(temporary) as archive:
        damaged = archive.testzip()
        if damaged:
            raise ValueError(f'Archive CRC validation failed: {damaged}')
        total_bytes = sum(entry.file_size for entry in archive.infolist())
        for relative in REQUIRED:
            entry = archive.getinfo(f'{ROOT.name}/{relative}')
            # Ghidra's .gpr is a valid zero-byte marker; its data lives in .rep.
            if not relative.endswith('.gpr') and entry.file_size == 0:
                raise ValueError(f'Empty required deliverable: {relative}')
    temporary.replace(destination)
    receipt = {'file': destination.name, 'bytes': destination.stat().st_size,
               'sha256': digest(destination), 'entries': len(files),
               'uncompressed_bytes': total_bytes, 'zip_crc_test_passed': True,
               'source_manifest': f'{ROOT.name}/FILES.sha256',
               'host_build_artifacts_excluded': True}
    destination.with_suffix('.package.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps(receipt, indent=2))


if __name__ == '__main__':
    main()
