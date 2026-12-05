"""Original custom high-ball image tables and complete bounded action examples.

The examples follow the no-early-contact path. The independently recovered
action controller owns actual ball contact, release choice and shortened
contact windows. Camera scale/visibility are separate renderer inputs.
"""
from __future__ import annotations

import struct


def word(rom, address):
    return struct.unpack_from('>H', rom, address)[0]


def signed_word(value):
    return value if value < 32768 else value - 65536


def count_literal(rom, address):
    assert rom[address:address + 2] == bytes.fromhex('357c')
    assert rom[address + 4:address + 6] == bytes.fromhex('0058')
    return word(rom, address + 2)


def paired_duration_table(rom, address):
    entries = []
    cursor = address
    while True:
        count = word(rom, cursor)
        if count == 0xffff:
            break
        assert count < 0x8000
        entries.append({'rom_address': cursor, 'countdown_word': count,
                        'pose_word': word(rom, cursor + 2), 'draw_updates': count + 1})
        cursor += 4
        assert len(entries) < 16
    return entries, cursor + 2


def high_ball_metadata(rom, entry):
    if entry not in (0x31c52, 0x31f16):
        raise ValueError('Unsupported original high-ball family')
    first = entry == 0x31c52
    helper = 0x31e82 if first else 0x321d0
    base_table = 0x31ef2 if first else 0x32252
    initial_d7 = 0x31c8a if first else 0x31f4c
    assert rom[initial_d7:initial_d7 + 2] == bytes.fromhex('7e2a')
    assert rom[0x31e70:0x31e82] == bytes.fromhex('df6a009a302a009ae2403540000a57474e75')
    start_address = 0x31c8c if first else 0x31f4e
    start = count_literal(rom, start_address)
    count_addresses = [start_address]
    frames = []
    phase_counts = {}
    accumulator = 0
    impulse = rom[initial_d7 + 1]
    integrations = 0

    def append(phase, pose, height, render_helper=helper, base=None):
        frames.append({'draw_update': len(frames) + 1, 'phase': phase,
                       'render_helper': render_helper, 'pose_word': pose,
                       'world_height': height, 'render_base': base,
                       'shadow_when_visible': render_helper == helper,
                       'facing_stage': 'initial' if render_helper == helper or first else 'recovery'})
        phase_counts[phase] = phase_counts.get(phase, 0) + 1

    def integrate():
        nonlocal accumulator, impulse, integrations
        accumulator = (accumulator + impulse) & 65535
        height = signed_word(accumulator) >> 1
        impulse = (impulse - 3) & 65535
        integrations += 1
        return height

    for _ in range(start):
        append('prepare', 0, 0)
    if first:
        stages = [('contact_window', 1, 0x31cae), ('held_transition', 2, 0x31cde),
                  ('after_release', 2, 0x31d34)]
        descent_pose = 3
    else:
        stages = [('contact_window_first', 1, 0x31f70), ('contact_window_second', 2, 0x31fa0),
                  ('held_transition', 2, 0x31fd0), ('after_release', 3, 0x32056)]
        descent_pose = 4
    release_phase_start = None
    for phase, pose, address in stages:
        duration = count_literal(rom, address)
        count_addresses.append(address)
        if phase == 'after_release':
            release_phase_start = len(frames) + 1
        for _ in range(duration):
            height = integrate()
            assert height >= 0
            append(phase, pose, height)
    while True:
        height = integrate()
        if height < 0:
            break
        append('descent', descent_pose, height)
    terminal_negative_height = height
    if first:
        landing, landing_end = paired_duration_table(rom, 0x31e08)
        for row in landing:
            for _ in range(row['draw_updates']):
                append('landing', row['pose_word'], 0)
        landing_info = {'table': 0x31e08, 'end_exclusive': landing_end, 'entries': landing}
    else:
        duration = count_literal(rom, 0x32152)
        count_addresses.append(0x32152)
        for _ in range(duration):
            append('landing', 5, 0)
        landing_info = {'count_literal': 0x32152, 'draw_updates': duration, 'pose_word': 5}

    recovery = 0x32e9a if first else 0x32ee8
    recovery_table = 0x32ed6 if first else 0x32f30
    recovery_rows, recovery_end = paired_duration_table(rom, recovery_table)
    assert rom[0x32eb6:0x32eba] == bytes.fromhex('06400f7c')
    assert rom[0x32f04:0x32f14] == bytes.fromhex('0c450002640606401044600406400f7c')
    for row in recovery_rows:
        pose = row['pose_word']
        raw_base = 0x1044 if not first and pose < 2 else 0x0f7c
        base = (raw_base + ((pose << 3) & 65535)) & 65535
        for _ in range(row['draw_updates']):
            append('shared_recovery', pose, 0, 0x1796e, base)

    if first:
        initial_facings = list(struct.unpack_from('>8H', rom, 0x31e12))
        recovery_facings = initial_facings[:]
        direction_offsets = [((direction * 32) >> 4) & 12 for direction in range(8)]
        facing_source = {'initial_table': 0x31e12, 'initial_table_end_exclusive': 0x31e22}
    else:
        initial_facings = [((direction * 32 + 16) & 255) & 0xc0 for direction in range(8)]
        recovery_facings = [word(rom, 0x3218e + (facing >> 5) * 2) for facing in initial_facings]
        direction_offsets = list(struct.unpack_from('>8H', rom, 0x32242))
        facing_source = {'initial_mask_code_range': [0x31f34, 0x31f44],
                         'recovery_table': 0x3218e, 'recovery_table_end_exclusive': 0x3219e}
    assert integrations == 30 and terminal_negative_height == -23
    assert len(frames) == (86 if first else 85)
    return {'paired_entry': 0x31c5a if first else 0x31f1e,
            'body_renderer': helper, 'body_base_table': base_table,
            'body_base_table_end_exclusive': base_table + 12,
            'body_pose_words': list(range(4 if first else 6)),
            'helper_direction_offsets': direction_offsets,
            'body_direction_offset_table': None if first else 0x32242,
            'detail_labels': {str(slot): f'LOD {slot % 3} · {"vergrote" if slot >= 3 else "normale"} tabel' for slot in range(6)},
            'selector_rule': 'Original LOD0..2; add3 when the complete unsigned45fa scale is below0x20000, includingLOD0. Source scale is cached before it is doubled for4730.',
            'body_direction_rule': '((facingWORD>>4)&12)+literal poseWORD' if first else 'WORD(32242+(facingWORD>>5)*2)+literal poseWORD; ordinary direction offsets0,6,6,12,18,24,30,30.',
            'original_submission_order': ['body', 'shadow'], 'gallery_layer_order': ['shadow', 'body'],
            'shadow': {'graphic_id': 0x3d5, 'render_word': 0, 'entry': 0x177fa,
                       'world_anchor': 'Same actorX/Y, ground height0. Suppressed together with a clipped custom body; present during grounded preparation/landing as well as airborne frames.'},
            'projection_entry': 0x45fa, 'scale_conversion_entry': 0x4730,
            'world_anchor': 'Original current actorX/Y with actor+0a height, before contact. This action does not move actorXY.',
            'initial_facing_by_direction': initial_facings, 'recovery_facing_by_direction': recovery_facings,
            'facing_sources': facing_source,
            'initial_count_literal_addresses': count_addresses,
            'height_integrator_code_range': [0x31e70, 0x31e82],
            'height_integrations_through_landing': integrations,
            'nonnegative_height_draws': integrations - 1,
            'terminal_negative_height': terminal_negative_height,
            'world_height_peak': max(frame['world_height'] for frame in frames),
            'landing': landing_info,
            'recovery_entry': recovery, 'recovery_table': recovery_table,
            'recovery_table_end_exclusive': recovery_end, 'recovery_entries': recovery_rows,
            'recovery_renderer': 0x1796e,
            'recovery_direction_rule': 'ADD.B16 preserves facing high byte; LSR.W5, then add literal direct base. No LOD selector or shadow.',
            'example_frames': frames, 'example_phase_draws': phase_counts,
            'draw_updates': len(frames), 'terminal_interval': len(frames) + 1,
            'terminal_return': 0x32ed4 if first else 0x32f2e,
            'potential_release_draw_update': release_phase_start,
            'timing_scope': 'Complete original no-early-contact path: preparation, maximum unclaimed contact window, transition, post-release phase, remaining flight, landing and shared recovery. With no claim there is no actual ball release. Contact can shorten the earlier window and extend the final descent; current captures/core proof own those real choices.',
            'gallery_scope': 'Eight ordinary input movement directions pass through the original initial-facing map and late recovery-facing map. All six custom-body table slots can be viewed; shared recovery always uses its direct bases. Original world heights are metadata, never gallery pixel offsets. Atlas helper coverage additionally retains all eight ordinary custom-helper facing inputs, including choices not selected by these action initializers.'}


def high_ball_graphic_ids(family):
    ids = {base + offset + pose for base in family['bases']
           for offset in family['helper_direction_offsets'] for pose in family['body_pose_words']}
    for row in family['recovery_entries']:
        pose = row['pose_word']
        raw_base = 0x1044 if family['recovery_entry'] == 0x32ee8 and pose < 2 else 0x0f7c
        ids.update((raw_base + (pose << 3) + direction) & 65535 for direction in range(8))
    return ids
