"""Keeper sequence graphics, held-ball overlays and ordinary receiving poses.

Every pose and duration comes from the supplied program tables. Four keeper
render words and one player render word use an explicitly supplied palette
snapshot. The atlas is a rendering input, not a reconstruction of projection,
the sprite queue or the state machine selecting each sequence.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import struct

from powergoal.animations import FRAME_RATE, read_sequence, render_graphic
from powergoal.frame_assets import _write_rgba_png
from powergoal.goal_animations import goal_metadata,goal_graphic_ids


KEEPER_FAMILIES = {
    'standing': {'label': 'Keeper · wachten', 'tables': [0x218ac, 0x218bc, 0x218cc]},
    'moving': {'label': 'Keeper · bewegen', 'tables': [0x218dc, 0x218f8, 0x21914]},
    'ready': {'label': 'Keeper · voorbereiden', 'tables': [0x21930, 0x2195c, 0x21988]},
    'held_ball': {'label': 'Keeper · bal vasthouden', 'tables': [0x21f24, 0x21f2c, 0x21f2c],
                  'overlay': 0x226f0},
    'catch_transition': {'label': 'Keeper · vangreeks', 'tables': [0x21f34, 0x21f44, 0x21f44],
                         'overlay': 0x226f2},
    'single_stance': {'label': 'Keeper · vaste pose 0x218a4', 'tables': [0x218a4]},
    'airborne_observed': {'label': 'Keeper · vastgelegde sprong', 'tables': [0x22170],
                         'plain': True},
    'recovery_observed': {'label': 'Keeper · herstelreeks 0x222b4', 'tables': [0x222b4],
                         'plain': True},
    'carrying_reposition': {'label': 'Keeper · teruglopen met bal',
                            'tables': [0x219b4, 0x219e0, 0x21a0c], 'overlay': 0x22780},
    'state6_contact': {'label': 'Keeper · reactie van state6',
                       'tables': [0x21f14, 0x21f14, 0x21f14]},
}
KEEPER_RENDER_WORDS = (2, 5, 0x31, 0x32)
HOLD_SELECTORS = (0x20ab8, 0x20b6a, 0x20c1c, 0x20cce)
RELEASE_SELECTORS = {0x1fd42: 0x2000a, 0x2002a: 0x202f2, 0x21098: 0x21360}
DEFLECT_SELECTORS = (0x20800, 0x20ec8)
DIVE_SELECTORS = (0x20312, 0x20d2c)


def jumping_deflection_selector(rom: bytes, team: int, ball_direction: int,
                                 seed_low3: int, lod: int) -> dict:
    """ROM21514: ball byte, team, seed and LOD select E6/context.byte32.

    Team0 uses unsigned BCC after ADD.B32/CMP.B64; team1 uses signed BLT
    after SUB.B32/CMP.B64. Actor facing/EC is preserved and is added later
    by the existing directional interpreter228e2, not by this selector.
    The private native keeper helper is tested by validate_keeper_jump.py.
    """
    if team not in (0,1) or not 0<=ball_direction<=255 or not 0<=seed_low3<=7 or not 0<=lod<=65535:
        raise ValueError('Original selector inputs must keep their byte/word domains')
    angle=(ball_direction+(-32 if team else 32))&255
    candidate=(64<=angle<128) if team else angle<64
    directed=candidate and seed_low3==0
    slot=0 if lod==0 else 1 if lod==1 else 2
    if candidate and seed_low3:
        literal_move=(0x21604,0x21616,0x21620)[slot]
    elif directed:
        literal_move=((0x2159c,0x215ae,0x215b8) if team else (0x21532,0x21544,0x2154e))[slot]
    else:
        literal_move=((0x215ce,0x215e0,0x215ea) if team else (0x21566,0x21578,0x21582))[slot]
    assert rom[literal_move:literal_move+2]==b'\x25\x7c' and rom[literal_move+6:literal_move+8]==b'\x00\xe6'
    return {'selector_address':0x21514,'sequence_address':struct.unpack_from('>I',rom,literal_move+2)[0],
            'sequence_address_literal_address':literal_move+2,'written_context_byte_32':int(directed)}


def jumping_deflection_family(rom: bytes) -> dict:
    family={'label':'Keeper · springende afweer','kind':'keeper','directions':8,
            'routine_address':0x228e2,'selector_address':0x21514,
            'selector_input_kind':'ball_byte_and_seed','caller_addresses':[0x1cfc6,0x1cfd4],
            'graphic_rule':'Selected table[index].graphic + actor.word[0xec]',
            'render_words':list(KEEPER_RENDER_WORDS),'default_render_word':5,
            'timing_rule':'Draw before decrement; stored countdown+1 updates. These are complete table cycles; caller limits actual jump duration.',
            'caller_timing_note':'Entry index=-1/countdown=0 adds an initial first-pose draw; context counter24 tests the end before another jump body draw.',
            'lod_note':'LOD0 selects the first table in each branch; every nonzero LOD selects the second. Direction indexEC remains a separate body addition.',
            'selector_rule':'Team0: unsigned((ballbyte+32)&255)<64. Team1: signed((ballbyte-32)&255)>=64. The directed table is retained only when seed&7==0; otherwise context.byte32 is cleared and the ordinary table selected.',
            'actor_height_table':0x227e6,'actor_height_words':list(struct.unpack_from('>24H',rom,0x227e6)),
            'last_height_probe':{'counter':24,'address':0x22816,'word':struct.unpack_from('>H',rom,0x22816)[0],
                                 'note':'The next table header is read as height before the original end test. No jump body is submitted for this counter.'},
            'height_cache_note':'Loaded actor height is not necessarily the same-interval body draw height. Interpreter228e2 uses the projection cached by the actor front door; the caller projects the shadow independently at ground height before movement.',
            'shadow':{'graphic_id':0x3d5,'render_word':0,'world_offset':[0,0],
                      'caller_address':0x1cff4,'queue_entry':0x3220,
                      'anchor':'Current actorX/Y before movement, height0; body retains its separate cached projection.',
                      'original_submission_order':['shadow','body'],'gallery_layer_order':['shadow','body']},
            'gallery_anchor_note':'Native sprite pivots are aligned without a world-height trajectory. Cached body projection and independent ground-shadow projection are runtime inputs, not pixel offsets.',
            'variants':[],'selections':[]}
    pointers=(0x21f74,0x21f80,0x21f8c,0x21fac)
    for pointer in pointers:
        family['variants'].append({'label':f'Tabel 0x{pointer:x}',**_sequence_variant(rom,pointer)})
    # Boundary representatives are exported for inspection. The sequence
    # validator separately binds all12288 original ROM/native selector cases.
    angles=(0,31,32,63,64,95,96,127,128,159,160,191,192,223,224,255)
    for team in (0,1):
        for lod in (0,1,2):
            for ball in angles:
                for seed in (0,1):
                    selected=jumping_deflection_selector(rom,team,ball,seed,lod)
                    family['selections'].append({'team_flag':team,'lod':lod,'ball_direction':ball,'seed_low3':seed,
                                                 'variant':pointers.index(selected['sequence_address']),**selected})
    return family


def selector_pointers(rom: bytes, entry: int, team: int, direction: int, lod: int,
                      *, facing: int | None = None, shot_direction: int = 0) -> dict:
    """Read the exact MOVE.L immediates selected by the original short branches.

    This is a bounded parser for these known selector routines, not a
    general disassembler. The instruction address and destination field are
    checked before the literal is accepted. Differential C tests separately
    exercise the complete original selectors, including raw integer inputs.
    """
    if team not in (0, 1) or not 0 <= direction <= 65535 or not 0 <= lod <= 65535:
        raise ValueError('Selector inputs must preserve the original word/flag values')
    if entry in HOLD_SELECTORS[:3]:
        leaf = entry + (6 if team else 0x5c)
    elif entry == 0x20cce:
        leaf = entry + (0x32 if team else 6)
    elif entry in RELEASE_SELECTORS:
        leaf = struct.unpack_from('>I', rom, RELEASE_SELECTORS[entry] + (direction & 7) * 4)[0]
        if leaf in (0x1ff58, 0x20240, 0x212ae):
            leaf += 0x5c if team else 6
    elif entry in DIVE_SELECTORS:
        if not 0 <= shot_direction <= 65535:
            raise ValueError('Original shot direction must be a word')
        negative = bool(shot_direction & 0x80)
        if entry == 0x20312:
            leaf = struct.unpack_from('>I', rom, (0x207e0 if team else 0x207c0) + (direction & 7) * 4)[0]
            branches = {0x20558: (0x20330, 0x204fc), 0x20568: (0x203e8, 0x20444),
                        0x207a0: (0x20578, 0x20744), 0x207b0: (0x20630, 0x2068c)}
            if leaf in branches:leaf = branches[leaf][0 if negative else 1]
        else:
            facing = (direction * 32) & 65535 if facing is None else facing
            if not 0 <= facing <= 65535:raise ValueError('Original facing must be a word')
            second = bool(facing & 0x80)
            if (facing & 255) == (0 if team else 0x80):second = not negative
            leaf = (0x20e1c if team else 0x20d52) + (0x56 if second else 0)
    elif entry in DEFLECT_SELECTORS:
        facing = (direction * 32) & 65535 if facing is None else facing
        if not 0 <= facing <= 65535 or not 0 <= shot_direction <= 65535:
            raise ValueError('Original facing and shot direction must be words')
        negative = bool(shot_direction & 0x80)
        if entry == 0x20800:
            quantized = ((facing & 0xff00) | ((facing + 16) & 255)) >> 5
            table = 0x20a98 if team else 0x20a78
            leaf = struct.unpack_from('>I', rom, table + (quantized & 7) * 4)[0]
            branches = {0x20930: (0x20828, 0x20904), 0x20940: (0x20880, 0x208ac),
                        0x20a58: (0x20950, 0x20a2c), 0x20a68: (0x209a8, 0x209d4)}
            if leaf in branches:leaf = branches[leaf][0 if negative else 1]
        else:
            second = bool(facing & 0x80)
            if (facing & 255) == (0 if team else 0x80):second = not negative
            leaf = (0x20f64 if team else 0x20eee) + (0x2c if second else 0)
    else:
        raise ValueError('Unknown keeper sequence selector')
    slot = 0 if lod == 0 else 1 if lod == 1 else 2
    result = {'selector_address': entry, 'leaf_address': leaf}
    if entry in DIVE_SELECTORS:
        result['shot_direction'] = shot_direction
        if entry == 0x20312:
            if rom[leaf + 84:leaf + 86] != b'\x35\x7c' or rom[leaf + 88:leaf + 90] != b'\x00\xec':
                raise ValueError(f'Original EC-write signature differs at {leaf + 84:#x}')
            result['written_direction_word'] = struct.unpack_from('>H', rom, leaf + 86)[0]
            result['written_direction_literal_address'] = leaf + 86
        else:result['facing'] = facing
    if entry in DEFLECT_SELECTORS:
        result.update(facing=facing, shot_direction=shot_direction)
        if entry == 0x20800:result['written_direction_word'] = quantized
    fields = ((0xf6, (6, 24, 34)), (0xe6, (48, 66, 76))) if entry in DIVE_SELECTORS else ((0xe6, (6, 24, 34)), (0xf6, (48, 66, 76)))
    for field, offsets in fields:
        if entry in (0x20cce, *DEFLECT_SELECTORS) and field == 0xf6:
            continue
        address = leaf + offsets[slot]
        if rom[address:address + 2] != b'\x25\x7c' or rom[address + 6:address + 8] != struct.pack('>H', field):
            raise ValueError(f'Original selector signature differs at {address:#x}')
        key = 'sequence_address' if field == 0xe6 else 'overlay_table'
        result[key] = struct.unpack_from('>I', rom, address + 2)[0]
        result[key + '_literal_address'] = address + 2
    return result


def _sequence_variant(rom: bytes, pointer: int, overlay: int | None = None) -> dict:
    sequence = read_sequence(rom, pointer)
    variant = {'sequence_address': pointer, 'entries': sequence['entries'],
               'termination': sequence['termination'], 'cycle_ticks': sequence['cycle_ticks']}
    if overlay is not None:
        variant.update(overlay_table=overlay,
                       overlay_entries=[struct.unpack_from('>H', rom, overlay + i * 2)[0]
                                        for i in range(len(sequence['entries']))],
                       overlay_render_word=0,
                       overlay_order='Ball helper is called before the keeper body interpreter')
    return variant


def family_metadata(rom: bytes) -> dict:
    families = {}
    for name, spec in KEEPER_FAMILIES.items():
        plain = spec.get('plain', False)
        family = {'label': spec['label'], 'kind': 'keeper', 'directions': 1 if plain else 8,
                  'routine_address': 0x22996 if plain else 0x228e2,
                  'graphic_rule': 'table[index].graphic' if plain else 'table[index].graphic + actor.word[0xec]',
                  'render_words': list(KEEPER_RENDER_WORDS), 'default_render_word': 5,
                  'variants': [], 'timing_rule': 'Draw before decrement; each stored countdown takes countdown + 1 updates'}
        for lod, pointer in enumerate(spec['tables']):
            sequence = read_sequence(rom, pointer)
            variant = {'lod': lod, 'sequence_address': pointer, 'entries': sequence['entries'],
                       'termination': sequence['termination'], 'cycle_ticks': sequence['cycle_ticks']}
            if 'overlay' in spec:
                base = spec['overlay']
                variant['overlay_table'] = base
                variant['overlay_entries'] = [struct.unpack_from('>H', rom, base + i * 2)[0]
                                              for i in range(len(sequence['entries']))]
                variant['overlay_render_word'] = 0
                variant['overlay_order'] = 'Ball helper is called before the keeper body interpreter'
            family['variants'].append(variant)
        if len(spec['tables']) == 1:
            family['lod_note'] = 'Single selected table; this does not establish a general LOD selector'
        else:
            family['lod_note'] = 'Selector 0, 1, otherwise 2; duplicate table addresses are original aliases'
        if plain:
            family['direction_note'] = 'Explicit-pose table: the interpreter does not add actor+0xec'
        if name == 'state6_contact':
            family['caller_addresses'] = [0x1dc96, 0x1dcce]
            family['caller_timing_note'] = 'Entry index=-1/countdown=0 adds one initial first-pose draw: the initialized caller has24 draws, while the table cycle is23. The caller separately requests an affected actor body through21380 while the post-advance index is below2; that body has its own actor owner, XYZ and renderword.'
            family['initial_index'] = -1
            family['initial_countdown'] = 0
            family['initialized_draw_updates'] = 24
            family['other_actor_renderer'] = 0x21380
            family['shadow_note'] = 'This state6 contact loop does not request a ground shadow or held-ball overlay.'
        families[name] = family

    recovery = {'label': 'Keeper · vervolgpose na loslaten', 'kind': 'keeper', 'directions': 8,
                'routine_address': 0x228e2, 'caller_addresses': [0x1eac2, 0x1ec0e],
                'graphic_rule': 'table[index].graphic + actor.word[0xec]',
                'render_words': list(KEEPER_RENDER_WORDS), 'default_render_word': 5,
                'timing_rule': 'Draw before decrement; caller controls recovery duration',
                'variants': []}
    for lod, pointer in enumerate((0x21894, 0x2189c, 0x218a4)):
        recovery['variants'].append({'lod': lod, **_sequence_variant(rom, pointer)})
    families['release_recovery'] = recovery
    families['jumping_deflection'] = jumping_deflection_family(rom)

    for entry in (*HOLD_SELECTORS, *RELEASE_SELECTORS, *DEFLECT_SELECTORS, *DIVE_SELECTORS):
        names = {0x1fd42: ('throw', 'Keeper · uitworp'), 0x2002a: ('keeper_kick', 'Keeper · uittrap'),
                 0x20800: ('deflection', 'Keeper · afweer en doorglijden'),
                 0x20ec8: ('deflection_recovery', 'Keeper · opstaan na afweer'),
                 0x20312: ('dive_catch', 'Keeper · duikvangst'),
                 0x20d2c: ('dive_catch_recovery', 'Keeper · opstaan met bal'),
                 0x21098: ('state6_possession_recovery', 'Keeper · balbezit na state6')}
        name, label = names[entry] if entry in names else (f'hold_{entry:05x}', f'Keeper · houdreeks 0x{entry:x}')
        family = {'label': label, 'kind': 'keeper', 'directions': 1,
                  'routine_address': 0x22996, 'overlay_routine_address': 0x22a5c,
                  'selector_address': entry, 'graphic_rule': 'Selected table[index].graphic; no direction addition',
                  'direction_note': 'Team and quantized direction select a table; they are not added to the graphic ID',
                  'render_words': list(KEEPER_RENDER_WORDS), 'default_render_word': 5,
                  'timing_rule': 'Draw before decrement; stored countdown + 1 updates, with caller-controlled entry and termination',
                  'variants': [], 'selections': []}
        if entry in (*DEFLECT_SELECTORS, *DIVE_SELECTORS):
            if entry in DEFLECT_SELECTORS:family.pop('overlay_routine_address')
            family['direction_note'] = 'Facing and signed low shot-direction byte select the original table; the plain interpreter adds no direction offset.'
            family['caller_timing_note'] = 'The action starts index=-1/countdown=0, adding one initial first-pose draw. Its caller owns movement, contact and the end condition; this gallery displays complete initialized table durations.'
        if entry == 0x20312:
            family['direction_note'] = 'Incoming actor+EC modulo8 and signed low shot-direction byte select the original table. The selector replaces EC with its original literal; the plain interpreter adds no direction offset.'
            family['shadow'] = {'graphic_id': 0x3d5, 'render_word': 0, 'world_offset': [0, 0],
                                'caller_address': 0x1cd2a, 'queue_entry': 0x3220,
                                'anchor': 'Ground actorX/Y; body and held ball retain their separate cached actor projection, which can include height',
                                'original_submission_order': ['optional-held-ball', 'body', 'shadow'],
                                'gallery_layer_order': ['shadow', 'optional-held-ball', 'body']}
            family['gallery_anchor_note'] = 'Native sprite pivots are aligned without a world-height trajectory. Ground-shadow projection and height-bearing body/ball projection are separate runtime inputs, not pixel offsets.'
        if entry == 0x20800:
            family['shadow'] = {'graphic_id': 0x3d5, 'render_word': 0, 'world_offset': [0, 0],
                                'caller_address': 0x1cbf8, 'queue_entry': 0x3220,
                                'anchor': 'Same pre-move actor+6/+8 ground anchor as the keeper body',
                                'original_submission_order': ['body', 'shadow'], 'gallery_layer_order': ['shadow', 'body']}
        if entry == 0x21098:
            family['caller_addresses'] = [0x1d914, 0x1da12]
            family['caller_timing_note'] = 'The inside-field state5 continuation selected after state6 initializes index=-1/countdown=0. The plain held-ball helper22a5c runs before body22996; each body table has50 initialized draws (49 normal-cycle draws). The final packed held state is a separate caller transition.'
            family['lod_note'] = 'All three original LOD branches alias the same selected pair. Direction EC is preserved.'
            family['initial_index'] = -1
            family['initial_countdown'] = 0
        variant_keys = []
        for team in (0, 1):
            for lod in (0, 1, 2):
                for direction in range(8):
                    for shot in ((0x7f, 0x80) if entry in (*DEFLECT_SELECTORS, *DIVE_SELECTORS) else (0,)):
                        selected = selector_pointers(rom, entry, team, direction, lod, shot_direction=shot)
                        key = (selected['sequence_address'], selected.get('overlay_table'))
                        if key not in variant_keys:
                            variant_keys.append(key)
                            variant = _sequence_variant(rom, *key)
                            variant['label'] = f'Tabel 0x{key[0]:x}'
                            variant['selector_address'] = entry
                            if entry == 0x20cce:
                                variant['overlay_note'] = 'This selector preserves F6; the caller at 0x1e874 draws the body and uses the separately moving ball'
                            family['variants'].append(variant)
                        family['selections'].append({'team_flag': team, 'direction': direction,
                                                     'lod': lod, 'variant': variant_keys.index(key), **selected})
        for index, variant in enumerate(family['variants']):
            selections = [item for item in family['selections'] if item['variant'] == index]
            variant['selector_inputs'] = [{field: item[field] for field in ('team_flag', 'direction', 'lod', 'facing', 'shot_direction') if field in item}
                                         for item in selections]
        families[name] = family

    bases = list(struct.unpack_from('>4H', rom, 0x1696c))
    for name, label, table in (('receive_low', 'Speler · lage bal opvangen', 0x16a9c),
                               ('receive_high', 'Speler · hoge bal opvangen', 0x16a8e)):
        durations = list(struct.unpack_from('>3H', rom, table))
        if struct.unpack_from('>H', rom, table + 6)[0] != 0xffff:
            raise ValueError('Receiving countdown table has no original sentinel')
        poses = list(struct.unpack_from('>3H', rom, table + 8))
        family = {'label': label, 'kind': 'player_receive', 'directions': 8,
                  'routine_address': 0x16994, 'renderer_address': 0x17368,
                  'base_table': 0x1696c, 'bases': bases, 'duration_table': table,
                  'pose_table': table + 8, 'pose_offsets': [pose * 8 for pose in poses],
                  'height_condition': 'signed ball height < 192' if name == 'receive_low' else 'signed ball height >= 192',
                  'render_words': [6], 'default_render_word': 6,
                  'graphic_rule': 'base[lod] + pose_table[index] * 8 + quantized_direction',
                  'timing_rule': 'DBRA after one coroutine yield: stored word + 1 updates',
                  'variants': []}
        for lod, base in enumerate(bases):
            entries = [{'index': i, 'graphic_id': base + pose * 8, 'countdown': durations[i],
                        'ticks': durations[i] + 1, 'pose_offset': pose * 8,
                        'rom_address': table + 8 + i * 2} for i, pose in enumerate(poses)]
            family['variants'].append({'lod': lod, 'entries': entries,
                                       'termination': 'return_to_player_dispatch',
                                       'cycle_ticks': sum(item['ticks'] for item in entries)})
        families[name] = family
    return families


def _pack(rom: bytes, indices: bytes, palette: bytes, ids: set[int], render_word: int,
          output_dir: Path, *, atlas_width: int = 2048) -> tuple[dict, dict]:
    records, images = {}, []
    x, y, shelf_height, used_width = 2, 2, 0, 0
    for graphic_id in sorted(ids):
        meta, rgba = render_graphic(rom, indices, palette, graphic_id, render_word=render_word)
        width, height = meta['width'], meta['height']
        if x + width + 2 > atlas_width:
            x, y, shelf_height = 2, y + shelf_height + 2, 0
        record = {'graphic_id': graphic_id, 'render_word': render_word,
                  'rect': [x, y, width, height],
                  'anchor': [-meta['anchor_left'], -meta['anchor_top']],
                  'record_address': meta['record_address'], 'tile_list_address': meta['tile_list_address'],
                  'tile_ids': meta['tile_ids'], 'palette_bank': meta['palette_bank'],
                  'native_rgba_sha256': hashlib.sha256(rgba).hexdigest()}
        records[str(graphic_id)] = record
        images.append((record, rgba))
        x += width + 2
        used_width = max(used_width, x)
        shelf_height = max(shelf_height, height)
    width, height = used_width, y + shelf_height + 2
    if not images or height > 8192:
        raise ValueError('Empty or oversized keeper atlas')
    canvas = bytearray(width * height * 4)
    name = f'render-{render_word:04x}.png'
    for record, rgba in images:
        x, y, crop_width, crop_height = record['rect']
        for row in range(crop_height):
            destination = ((y + row) * width + x) * 4
            canvas[destination:destination + crop_width * 4] = rgba[row * crop_width * 4:(row + 1) * crop_width * 4]
        record['atlas'] = name
    _write_rgba_png(output_dir / name, width, height, canvas)
    page = {'file': name, 'render_word': render_word, 'width': width, 'height': height,
            'graphic_count': len(images)}
    return records, page


def export_keeper_atlases(rom: bytes, sprite_indices: bytes, palette_dump: bytes,
                          output_dir: Path) -> dict:
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    families = family_metadata(rom)
    keeper_ids, receive_ids, overlay_ids = set(), set(), set()
    counts = {'keeper_pose_entries': 0, 'receive_pose_entries': 0}
    for family in families.values():
        ids = keeper_ids if family['kind'] == 'keeper' else receive_ids
        count_key = 'keeper_pose_entries' if family['kind'] == 'keeper' else 'receive_pose_entries'
        if 'shadow' in family:overlay_ids.add(family['shadow']['graphic_id'])
        for variant in family['variants']:
            for entry in variant['entries']:
                counts[count_key] += family['directions']
                ids.update(entry['graphic_id'] + direction for direction in range(family['directions']))
            for graphic in variant.get('overlay_entries', []):
                overlay_ids.update(graphic + direction for direction in range(family['directions']))
    goal=goal_metadata(rom);goal_ids=goal_graphic_ids(goal,keeper=True)
    keeper_ids.update(goal_ids)
    manifest = {'families': families, 'graphics': {}, 'atlases': [], 'render_variants': {},
                'render_word': 5, 'palette_sha256': hashlib.sha256(palette_dump).hexdigest(),
                'program_sha256': hashlib.sha256(rom[:0x100000]).hexdigest(),
                'screen_flip': True, 'pen_mask': 63,
                'clock_hz': {'numerator': FRAME_RATE.numerator, 'denominator': FRAME_RATE.denominator},
                'scope': 'Original graphic records and table durations. Runtime selection, queue priority, projection and palette changes remain separate contracts.',
                'goal_keeper_support':{'programs':{k:v for k,v in goal['programs'].items() if k.startswith('other_keeper_')},
                                       'graphic_ids':sorted(goal_ids),'interpreter':'Original10584 pose/count control and10dd6 image helper; these are not228e2 keeper sequence tables.'},
                'counts': {**counts, 'keeper_distinct_graphic_ids': len(keeper_ids),
                           'receive_distinct_graphic_ids': len(receive_ids),
                           'overlay_distinct_graphic_ids': len(overlay_ids)}}
    for word, ids in [(0, overlay_ids), *[(word, keeper_ids) for word in KEEPER_RENDER_WORDS], (6, receive_ids)]:
        graphics, page = _pack(rom, sprite_indices, palette_dump, ids, word, output_dir)
        manifest['render_variants'][str(word)] = {'render_word': word, 'graphics': graphics}
        manifest['atlases'].append(page)
    manifest['graphics'] = manifest['render_variants']['5']['graphics']
    manifest['pose_entries'] = sum(counts.values())
    manifest['distinct_graphic_ids'] = len(keeper_ids | receive_ids | overlay_ids)
    manifest['rendered_images'] = sum(len(item['graphics']) for item in manifest['render_variants'].values())
    (output_dir / 'atlases.json').write_text(json.dumps(manifest, indent=2) + '\n')
    return manifest


def write_keeper_gallery(manifest: dict, atlas_dir: Path, gallery_dir: Path) -> Path:
    gallery_dir = Path(gallery_dir)
    gallery_dir.mkdir(parents=True, exist_ok=True)
    prefix = Path(os.path.relpath(Path(atlas_dir).resolve(), gallery_dir.resolve())).as_posix()
    compact = {'families': manifest['families'], 'clock_hz': manifest['clock_hz'],
               'counts': manifest['counts'], 'atlas_prefix': prefix,
               'render_variants': {word: {key: {field: graphic[field] for field in ('atlas', 'rect', 'anchor', 'graphic_id')}
                                          for key, graphic in variant['graphics'].items()}
                                   for word, variant in manifest['render_variants'].items()}}
    template = Path(__file__).with_name('keeper_gallery.html').read_text()
    serialized = json.dumps(compact, separators=(',', ':')).replace('<', '\\u003c')
    output = gallery_dir / 'index.html'
    output.write_text(template.replace('__KEEPER_DATA__', serialized), encoding='utf-8')
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rom', type=Path, required=True)
    parser.add_argument('--sprite-indices', type=Path, required=True)
    parser.add_argument('--palette', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--gallery-dir', type=Path)
    args = parser.parse_args()
    result = export_keeper_atlases(args.rom.read_bytes(), args.sprite_indices.read_bytes(),
                                   args.palette.read_bytes(), args.out)
    result['palette_source'] = str(args.palette)
    (args.out / 'atlases.json').write_text(json.dumps(result, indent=2) + '\n')
    if args.gallery_dir is not None:
        write_keeper_gallery(result, args.out, args.gallery_dir)
    print(json.dumps({key: result[key] for key in ('counts', 'pose_entries', 'distinct_graphic_ids', 'rendered_images', 'atlases')}, indent=2))


if __name__ == '__main__':
    main()
