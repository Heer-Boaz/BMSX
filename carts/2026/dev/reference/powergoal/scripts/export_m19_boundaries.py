#!/usr/bin/env python3
"""Byte-checked original context for next16CFE and human14C26->15DC4.

This exports explicit original code/data and four native terminal checkpoints.
It adds no C translation, new execution-equivalence cases or CPU recordings.
MAME supplies displayed instructions, including the crucial MC68020 index scale.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from export_assembly import decoder, instruction, mame_listings

PROGRAM_SHA = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
RANGES = [
    (0x16cfe, 0x16d90, 'Next victim reaction: height, original16f38 movement, body/shadow and real DBRA yields'),
    (0x16c16, 0x16c6a, 'Existing shared lying/get-up continuation reached by16cfe'),
    (0x16f30, 0x16f6e, 'Existing move/turn and direct field-movement helper entries'),
    (0x168d6, 0x168fe, 'Actual pending-reaction caller and callback registration'),
    (0x1693e, 0x1694e, 'Actual indirect handler JSR, D0/D1 saved stack and16948 return'),
    (0x14bf4, 0x14c3e, 'Human-control caller,14c10 RTS continuation and byte-selector dispatch'),
    (0x15dc4, 0x15ec8, 'Selected human action body; neutral semantic label pending execution proof'),
    (0x16042, 0x16062, 'Shared selected-action cleanup and real RTS to human caller'),
]
TABLES = [
    (0x16cf6, 0x16cfe, 2, 'Four victim body base WORDs, separate from the following code'),
    (0x16d90, 0x16d9e, 2, 'Victim duration WORDs2,10,10,3,3,3 and negative terminatorffff'),
    (0x168fe, 0x1693e, 4, 'Sixteen pending-reaction absolute LONG handlers; pendingbit3 selects16cfe'),
    (0x14c3e, 0x14c44, 2, 'Three signed relative WORD action offsets; selectorBYTE2 chooses index1'),
    (0x15d9c, 0x15da4, 2, 'Selected action body-base WORDs'),
    (0x15da4, 0x15dc4, 2, 'Eight direction-dependent signed XY offset pairs'),
    (0x15ec8, 0x15ed6, 2, 'Selected action duration WORDs2,2,14,14,2,2 and negative terminatorffff'),
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def u16(data, address):
    return struct.unpack_from('>H', data, address)[0]


def u32(data, address):
    return struct.unpack_from('>I', data, address)[0]


def signed16(value):
    return value if value < 0x8000 else value - 0x10000


def hx(value):
    return f'0x{value:x}'


def contexts(directory, rom, scale_proof):
    result = []
    for prefix, actor, complete, expected in (
            ('neutral', 0x412cc8, 6836, 0x16cfe),
            ('held8', 0x4125c8, 13131, 0x14c26)):
        for stage in ('before-next-attempt', 'at-boundary'):
            name = prefix + '-' + stage
            rp = directory / (name + '-workram.bin'); sp = directory / (name + '-snapshot.json')
            ram = rp.read_bytes(); snapshot = json.loads(sp.read_text())
            assert len(ram) == 0x20000 and snapshot['tick'] == complete
            a = actor - 0x400000
            near = next(v for v in snapshot['native_fixture_near_context'] if v['actor'] == actor)
            row = {'scenario': prefix, 'stage': stage, 'completed_updates': snapshot['tick'],
                   'first_unknown_attempt': complete + 1, 'external_entry': hx(snapshot['external_entry']),
                   'external_component': snapshot['external_component'],
                   'external_actor': hx(snapshot['team']['external_actor']), 'actor': hx(actor),
                   'score': snapshot['score'], 'match_state': snapshot['match_state'],
                   'kickoffs_completed': snapshot['team']['kickoffs_completed'],
                   'file_sha256': {rp.relative_to(ROOT).as_posix(): sha(ram),
                                   sp.relative_to(ROOT).as_posix(): sha(sp.read_bytes())},
                   'actor_bytes_hex': ram[a:a+256].hex(),
                   'actor_fields': {hx(o): hx(u32(ram, a+o) if o in (0x66, 0xb6, 0xde) else u16(ram, a+o))
                                    for o in (0, 4, 6, 8, 10, 0x20, 0x28, 0x3c, 0x46, 0x58, 0x5c,
                                              0x5e, 0x60, 0x66, 0x6e, 0x88, 0x90, 0x94, 0x9a, 0x9c, 0xb6, 0xde)},
                   'ball_words': {hx(o): hx(u16(ram, 0x13b48+o)) for o in (0, 6, 8, 10, 0x20, 0x22, 0x3e)},
                   'current_ball_owner': hx(u32(ram, 0x11b8a)),
                   'native_near_adapter': near,
                   'native_context_scope': snapshot['native_context_scope'],
                   'inactive_goal_state_is_not_live_register_input': not snapshot['goal']['active'],
                   'original_CPU_registers_measured': False,
                   'known_native_call_addresses': {'actor_A2': hx(actor), 'global_A5': '0x410000'},
                   'unknown_physical_inputs': 'All other incoming physical GPRs/SR/A7 and scheduler return addresses are unmeasured; historical inactive goal/near adapters are not evidence of this new action register file.'}
            if prefix == 'neutral':
                pending = u16(ram, a+0x3c)
                bit = pending.bit_length()-1
                target = u32(rom, 0x168fe+bit*4)
                row.update(pending_reactions=hx(pending), selected_pending_bit=bit,
                           selected_original_handler=hx(target), original_JSR_return_on_stack='0x16948',
                           native_foul_context=snapshot['native_fixture_foul_context'],
                           global_words={hx(0x410000+o): hx(u16(ram, 0x10000+o)) for o in (0x90, 0x14c, 0x14e, 0x6ea, 0x7a2)},
                           global_longs={hx(0x410000+o): hx(u32(ram, 0x10000+o)) for o in (0x140, 0x144, 0x148)},
                           next_contract='Pendingbit3 reaches16cfe via actual168d6/16942, with saved D0/D1 and caller return16948 on the stack. Preserve16d7e scheduler resume, DBRA low-WORD durations and final branch16c16 into existing lying/get-up recovery ending in JMP14ba8, not a fabricated RTS16948. The independently active foul task remains atd3fe; its D7/stack are a different task context.')
                assert pending == 8 and bit == 3 and target == 0x16cfe
                assert snapshot['native_fixture_foul_context']['active']
                assert snapshot['native_fixture_foul_context']['entry'] == 0xd3fe
            else:
                selector_word = u16(ram, a+0x60); selector_byte = ram[a+0x61]
                index = selector_byte-1
                offset_address = 0x14c3e+index*2
                offset = signed16(u16(rom, offset_address))
                target = 0x14c3e+offset
                row.update(selector_WORD=hx(selector_word), selector_BYTE=hx(selector_byte),
                           table_index=index, table_WORD_address=hx(offset_address),
                           signed_relative_offset=offset, selected_action_entry=hx(target),
                           actual_human_BSR_return='0x14c10', dispatch_scale_proof=scale_proof,
                           next_contract='14c26 zeroes D0, reads actor61, clears actor60 WORD, subtracts1, loads signed relative WORD with D0.w*2 and JMPs to selected15dc4. Keep live D4/D6/A3/A4 across body/shadow calls and exact15eb4 yields. Final16042 cleanup RTS returns to human14c10; do not insert a14ba8 reset or replace with a guessed named power.')
                assert selector_word == selector_byte == 2 and target == 0x15dc4
                assert ram[a+1] & 0x40
            if stage == 'at-boundary':
                assert snapshot['external_entry'] == expected
                assert snapshot['team']['external_actor'] == actor
            result.append(row)
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame', default='mame')
    ap.add_argument('--out', type=Path, default=ROOT / 'build/pwrgoal/m19-host/next-boundary-assembly')
    ap.add_argument('--contexts', type=Path, default=ROOT / 'captures/native-m19-boundaries')
    ap.add_argument('--force', action='store_true')
    args = ap.parse_args()
    rom = (ROOT / 'build/pwrgoal/regions/maincpu.bin').read_bytes()
    assert sha(rom) == PROGRAM_SHA
    out = args.out.resolve(); out.mkdir(parents=True, exist_ok=True)
    decoder_instance = decoder(); instructions = {}
    for start, end, meaning in RANGES:
        pc = start
        while pc < end:
            item = instruction(decoder_instance, rom, pc)
            assert pc+item.size <= end, (hx(pc), hx(end))
            instructions[pc] = item.size; pc += item.size
        assert pc == end
    rows, receipt = mame_listings(rom, instructions, out, args.mame, args.force)
    # Capstone does not reliably print the scale of these brief index modes.
    # The independent MAME text AND the literal extension WORD are authoritative.
    scale_proofs = []
    for pc, register, scale in ((0x14c32, 'D0', 2), (0x15e76, 'D0', 4), (0x15e7e, 'D0', 4)):
        row = rows[pc]; extension = u16(rom, pc+2)
        assert register.lower()+'.w*'+str(scale) in row['assembly'].lower().replace(' ', '')
        assert 1 << ((extension >> 9) & 3) == scale
        scale_proofs.append({'address': hx(pc), 'opcode_bytes_hex': row['bytes'],
                             'MAME_assembly': row['assembly'], 'extension_WORD': hx(extension),
                             'index_width': 'signed WORD', 'scale': scale,
                             'interpretation': 'OriginalMC68020 scaled index confirmed by MAME and literal opcode bits; no Capstone text inference'})
    table_rows = []
    for start, end, width, meaning in TABLES:
        data = rom[start:end]
        row = {'start': start, 'end_exclusive': end, 'width': width, 'meaning': meaning,
               'sha256': sha(data), 'bytes_hex': data.hex(),
               'values': list(struct.unpack('>'+('H' if width == 2 else 'I')*(len(data)//width), data))}
        if start in (0x16d90, 0x15ec8):
            assert row['values'][-1] == 0xffff and all(v < 0x8000 for v in row['values'][:-1])
            row['DBRA_intervals_if_body_unchanged'] = [v+1 for v in row['values'][:-1]]
            row['duration_scope'] = 'Static original DBRA interpretation; not an execution validation or complete recovery duration'
        if start == 0x14c3e:
            row['relative_base'] = hx(start)
            row['targets'] = [hx(start+signed16(v)) for v in row['values']]
        table_rows.append(row)
    (out / 'tables.json').write_text(json.dumps({'program_sha256': PROGRAM_SHA, 'tables': table_rows}, indent=2)+'\n')
    context_rows = contexts(args.contexts.resolve(), rom, scale_proofs[0])
    (out / 'contexts.json').write_text(json.dumps({'role': 'Exact selected native fixture summaries; no original CPU recording',
                                                  'contexts': context_rows}, indent=2)+'\n')
    source_names = ['scripts/export_m19_boundaries.py', 'tools/export_assembly.py',
                    'preview/team_host.inc', 'preview/team_near_host.inc',
                    'logic/recovered_player.c', 'logic/recovered_contact.c',
                    'logic/recovered_player_reaction.c', 'logic/recovered_foul.c',
                    'logic/recovered_keeper.c']
    scope = {'passed': True, 'role': 'External original context for next16CFE/14C26->15DC4; no new translation or execution-equivalence claim',
             'program_sha256': PROGRAM_SHA, 'original_instruction_cases_added': 0,
             'ranges': [{'start': a, 'end_exclusive': b, 'meaning': meaning, 'rom_sha256': sha(rom[a:b])}
                        for a, b, meaning in RANGES],
             'tables': 'tables.json', 'contexts': 'contexts.json', 'disassembler_receipt': 'disassembler-receipt.json',
             'source_sha256': {name: sha((ROOT / name).read_bytes()) for name in source_names},
             'MC68020_index_scale_checks': scale_proofs,
             'untranslated_bodies': ['0x16cfe', '0x14c26', '0x15dc4'],
             'next_contracts': {'victim': {'actor': '0x412cc8', 'caller': '0x16942', 'caller_return_on_stack': '0x16948',
                                          'scheduler_resume': '0x16d7e', 'shared_tail': '0x16c16',
                                          'shared_tail_final_jump': '0x14ba8'},
                                'human': {'actor': '0x4125c8', 'dispatcher': '0x14c26', 'selector_BYTE': 2,
                                          'selected_entry': '0x15dc4', 'scheduler_resume': '0x15eb4',
                                          'cleanup': '0x16042', 'actual_RTS': '0x14c10'}},
             'scope_limit': 'Only explicit code/data spans are decoded.15DC4 remains a generic selected action until original execution/animation analysis proves more. Foul task D7 and its relative stack belong to the separate match task. Neither inactive goal adapters nor stored native actor data supply unmeasured physical GPRs/A7. Callers, live register halves, real yields and shared returns need their own future differential tests.'}
    (out / 'scope.json').write_text(json.dumps(scope, indent=2)+'\n')
    receipt['decode_run_status'] = 'Fresh MAME listing generation' if receipt['command'] else 'Previously generated MAME listings; opcodes rechecked against verified ROM'
    receipt.update(source_sha256={'scripts/export_m19_boundaries.py': sha(Path(__file__).read_bytes()),
                                  'tools/export_assembly.py': sha((ROOT / 'tools/export_assembly.py').read_bytes())},
                   original_instruction_cases_added=0, MC68020_index_scale_checks=scale_proofs,
                   scope=scope['role'])
    (out / 'disassembler-receipt.json').write_text(json.dumps(receipt, indent=2)+'\n')
    print(json.dumps({'instructions': receipt['instruction_count'], 'opcode_bytes': receipt['opcode_bytes_checked'],
                      'listings': receipt['contiguous_listings'], 'tables': len(table_rows),
                      'contexts': len(context_rows), 'out': str(out)}))


if __name__ == '__main__':
    main()
