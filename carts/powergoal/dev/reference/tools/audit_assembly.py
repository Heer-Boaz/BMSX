#!/usr/bin/env python3
"""Independent catalogue checks around the original MAME/C source export.

This checks declared code/data separation across all modules, not just within
each record. It also checks scoped-flow end alignment, C implementation aliases,
the seven manually resolved keeper selector tables and known external bodies.
It does not replace the exporter's byte-for-byte MAME listing receipt or the
original-instruction execution validators.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re

import export_assembly as E

ROOT=Path(__file__).resolve().parents[1]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/assembly/catalog-audit.json')
    parser.add_argument('--require-current-mame',action='store_true')
    args=parser.parse_args()
    program=ROOT/'build/pwrgoal/regions/maincpu.bin'
    rom=program.read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest()==E.PROGRAM_SHA256
    records,loaded,pending=E.load_catalog(rom)
    errors=[];flow_scopes=0;aliases=0
    decoder=E.decoder()
    for record in records:
        aliases+=len(record['aliases'])
        for flow in record['flows']:
            flow_scopes+=1
            instructions,_,_=E.discover_flow(decoder,rom,flow,list(record['tables']))
            for pc,size in instructions.items():
                if pc+size>flow['high']:
                    errors.append(dict(kind='flow_end_cuts_instruction',record=record['id'],
                        entry=hex(flow['entry']),instruction=hex(pc),size=size,
                        end_exclusive=hex(flow['high'])))
    instructions,sources=E.collect(rom,records)
    table_references=0
    for record in records:
        for table in record['tables']:
            table_references+=1
            a,b=table['start'],table['end_exclusive']
            clashes=[pc for pc,n in instructions.items() if pc+n>a and pc<b]
            if clashes:
                errors.append(dict(kind='cross_module_code_data_overlap',record=record['id'],
                    table_start=hex(a),table_end_exclusive=hex(b),
                    instructions=[hex(pc) for pc in clashes]))
        for entry in record['entries']:
            if entry not in instructions:
                errors.append(dict(kind='declared_entry_not_listed',record=record['id'],entry=hex(entry)))
    ids=[r['id'] for r in records]
    if len(set(ids))!=len(ids):errors.append(dict(kind='duplicate_record_id'))

    selectors=[]
    selector=next(r for r in records if r['c_function']=='powergoal_keeper_select_animation')
    selector_instructions=set(selector['instruction_addresses'])
    for table in (0x2000a,0x202f2,0x207c0,0x207e0,0x20a78,0x20a98,0x21360):
        targets=[int.from_bytes(rom[a:a+4],'big') for a in range(table,table+32,4)]
        for target in targets:
            if target not in selector_instructions:
                errors.append(dict(kind='keeper_selector_target_missing',table=hex(table),target=hex(target)))
        selectors.append(dict(table=hex(table),targets=[hex(x) for x in targets],all_targets_listed=True))

    external_ranges=[(0x1c7e6,0x1c814,'Untranslated keeper aerial draw'),
                     (0x8640,0x869c,'Announcement diagnostic/error text path')]
    for a,b,meaning in external_ranges:
        clashes=[pc for pc in instructions if a<=pc<b]
        if clashes:
            errors.append(dict(kind='external_body_mislabeled_as_translated',start=hex(a),
                end_exclusive=hex(b),meaning=meaning,instructions=[hex(pc) for pc in clashes]))

    public=set()
    for header in (ROOT/'logic').glob('recovered_*.h'):
        public.update(re.findall(r'\b(powergoal_\w+)\s*\(',E.mask_c(header.read_text())))
    mapped={r['c_function'] for r in records}|{f for r in records for f in r['aliases']}
    missing=sorted(public-mapped)
    if missing and not pending:errors.append(dict(kind='public_functions_unmapped',functions=missing))

    mame_path=ROOT/'build/pwrgoal/assembly/disassembler-receipt.json'
    mame=json.loads(mame_path.read_text()) if mame_path.exists() else {}
    current_mame=(mame.get('passed') is True and
        mame.get('program_sha256')==E.PROGRAM_SHA256 and
        mame.get('instruction_count')==len(instructions) and
        mame.get('opcode_bytes_checked')==sum(instructions.values()))
    if current_mame:
        expected={f'{a:06x}-{b:06x}.asm' for a,b in E.contiguous(instructions)}
        current_mame=(expected==set(mame['files']) and all(
            (ROOT/'build/pwrgoal/assembly/mame'/name).exists() and
            sha(ROOT/'build/pwrgoal/assembly/mame'/name)==digest
            for name,digest in mame['files'].items()))
    if args.require_current_mame and not current_mame:
        errors.append(dict(kind='current_mame_listing_receipt_required'))

    result=dict(passed=not errors,program_sha256=E.PROGRAM_SHA256,
        catalogue_records=len(records),unique_instructions=len(instructions),
        unique_opcode_bytes=sum(instructions.values()),flow_scopes_checked=flow_scopes,
        cross_module_table_references_checked=table_references,
        implementation_aliases_checked=aliases,source_files=len(sources),
        public_functions=len(public),mapped_public_functions=len(public&mapped),
        unmapped_public_functions=missing,pending_maps=pending,
        keeper_indirect_selectors=selectors,
        excluded_external_bodies=[dict(start=hex(a),end_exclusive=hex(b),meaning=m) for a,b,m in external_ranges],
        current_mame_byte_receipt=current_mame,
        mame_receipt_sha256=sha(mame_path) if current_mame else None,
        catalog_source_sha256=sha(ROOT/'tools/assembly_catalog.py'),
        exporter_source_sha256=sha(ROOT/'tools/export_assembly.py'),
        audit_source_sha256=sha(Path(__file__)),
        loaded_map_sha256={p:sha(ROOT/p) for p in loaded},
        errors=errors,
        reviewed_corrections=[
            'AI walk caller ends at15780, after its final RTS;15780 is data.',
            'Keeper hand offsets1e72c..1e74c are32 bytes;1e74c is code.',
            'Keeper normal/reaction/catch/return flows include their translated tails and explicit continuations.',
            'Keeper aerial body1c7e6 remains external; its instructions are not attributed to the C controller.',
            'Keeper throw/kick indirect selector bodies and eight-pointer tables are listed explicitly.',
            'Throw/kick body data extends through21e94; the final48-byte kick sequence is retained.',
            'Six legacy end bounds that cut a final branch/JMP were corrected to instruction ends.',
            'Nontrivial static C implementations are available beside thin public wrappers.',
            'Translated math/keeper/announcement/match helpers have explicit source links.',
            'Renderer event boundaries remain distinct from translated renderer bodies.'
        ],
        scope='Static source/byte-layout audit. MAME opcode equality is separately reported; execution equivalence remains the linked subsystem validators.')
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n')
    print(json.dumps({k:result[k] for k in ('passed','catalogue_records','unique_instructions',
        'unique_opcode_bytes','implementation_aliases_checked','unmapped_public_functions',
        'current_mame_byte_receipt','errors')},indent=2))
    if errors:raise SystemExit(1)


if __name__=='__main__':main()
