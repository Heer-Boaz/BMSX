#!/usr/bin/env python3
"""Annotate captured Thumb-2, without running or modifying the target.

Requires Capstone 5. All address/count joins include the exact machine bytes.
Source locations are block-level, not a claimed instruction-level source map.
"""
import argparse
import bisect
import collections
import csv
import json
import pathlib
import re

import capstone
from capstone.arm import ARM_OP_IMM, ARM_OP_MEM, ARM_OP_REG

CONDITIONS = {
    'eq': 'gelijk (Z=1)', 'ne': 'ongelijk (Z=0)',
    'hs': 'groter of gelijk zonder teken (C=1)', 'cs': 'carry gezet (C=1)',
    'lo': 'kleiner zonder teken (C=0)', 'cc': 'carry niet gezet (C=0)',
    'hi': 'groter zonder teken (C=1 en Z=0)', 'ls': 'kleiner of gelijk zonder teken (C=0 of Z=1)',
    'gt': 'groter met teken (Z=0 en N=V)', 'ge': 'groter of gelijk met teken (N=V)',
    'lt': 'kleiner met teken (N≠V)', 'le': 'kleiner of gelijk met teken (Z=1 of N≠V)',
    'mi': 'negatief (N=1)', 'pl': 'niet-negatief (N=0)',
    'vs': 'overflow met teken (V=1)', 'vc': 'geen overflow met teken (V=0)',
}
STACK_NAMES = {
    'coldExit': 'bewaarde verwijzing naar de exitbeschrijving',
    'state': 'verwijzing naar NativeBlockRunState',
    'floatControl': 'bewaarde floating-pointomgeving',
}


def split_ops(s):
    return re.split(r',\s*(?![^\[\]{}]*[\]}])', s)


def counts(path):
    out = {}
    for r in csv.DictReader(path.open(), delimiter='\t'):
        key = (int(r['address'], 16), r['bytes'])
        values = {
            k: int(v) for k, v in r.items()
            if k not in ('address', 'bytes', 'disassembly')
        }
        if key in out:
            for k, v in values.items():
                if k != 'size':
                    out[key][k] += v
        else:
            out[key] = values
    return out


def symbols(path, bias):
    out = []
    for line in path.read_text().splitlines():
        m = re.match(r'^([0-9a-f]+) ([0-9a-f]+) [tTwW] (.*)$', line)
        if m:
            start, size, name = m.groups()
            out.append((int(start, 16) + bias, int(size, 16), name))
    return sorted(out)


def memory_note(i, stack):
    for o in i.operands:
        if o.type != ARM_OP_MEM:
            continue
        base = i.reg_name(o.mem.base)
        if o.mem.index:
            return 'Het tweede register draagt bij aan het effectieve geheugenadres.'
        d = o.mem.disp
        if base == 'r4' and d >= 0 and d % 4 == 0:
            return f'Dit is de 32-bit waarde van VM-register r{d // 4} in de woordbank.'
        if base == 'r5' and d >= 0:
            return f'Dit is de afzonderlijke typebyte van VM-register r{d}.'
        if base == 'sp':
            if d in stack:
                return 'Stackslot: ' + stack[d] + '.'
            return f'Tijdelijk slot op offset {d} in het native stackframe.'
        if base == 'r8':
            return 'r8 is de vastgehouden basis van het RAM-/heapgeheugen van BMSX.'
    return ''


def explain(i, targets, stack, helper=None):
    m = i.mnemonic.removesuffix('.w')
    a = split_ops(i.op_str)
    flag = ' Werk ook de conditievlaggen bij.' if i.update_flags else ''
    if m == 'ite':
        return f'Voer de volgende instructie uit bij {CONDITIONS[a[0]]}, of de instructie daarna bij de omgekeerde conditie.'
    if m.startswith('mov') and m[3:] in CONDITIONS:
        return f'Kopieer {a[1]} naar {a[0]} bij {CONDITIONS[m[3:]]}.' + flag
    if m == 'ror':
        return f'Roteer {a[1]} over {a[2]} bits naar rechts in {a[0]}.' + flag
    if m == 'it':
        return f'Voer de volgende instructie alleen uit bij {CONDITIONS.get(a[0], a[0])}; deze instructie berekent geen Lua-waarde.'
    if m in ('bx', 'bxgt', 'blx'):
        dest = helper or a[0]
        if m == 'bxgt':
            return f'Spring indirect naar {dest} bij {CONDITIONS["gt"]}; bit 0 kiest ARM/Thumb. Anders doorgaan.'
        if m == 'blx':
            return f'Roep {dest} aan; zet het retouradres in lr en kies ARM/Thumb via het doeladres.'
        return f'Spring indirect naar {dest}; bit 0 kiest ARM/Thumb, lr blijft ongewijzigd.'
    if m == 'bl':
        addr = i.operands[0].imm
        dest = targets.get(addr, f'0x{addr:08x}')
        return f'Roep {dest} aan; bewaar het Thumb-retouradres in lr.'
    if m == 'b' or (m.startswith('b') and m[1:] in CONDITIONS):
        addr = i.operands[0].imm
        dest = targets.get(addr, f'0x{addr:08x}')
        return (f'Spring onvoorwaardelijk naar {dest}.' if m == 'b' else
                f'Spring naar {dest} bij {CONDITIONS[m[1:]]}; anders doorgaan.')
    if m in ('movw', 'movt'):
        return (f'Zet {a[0]} op {a[1]}; de bovenste 16 bits worden nul.' if m == 'movw' else
                f'Zet de bovenste 16 bits van {a[0]} op {a[1]}; behoud de onderste 16 bits.')
    if m in ('mov', 'movs'):
        return f'Kopieer {a[1]} naar {a[0]}.' + flag
    if m in ('mvn', 'mvns'):
        return f'Keer alle bits van {a[1]} om en schrijf het resultaat naar {a[0]}.' + flag
    if m.startswith(('ldr', 'str')) or m in ('vldr', 'vstr'):
        load = m.startswith(('ldr', 'vldr'))
        if m in ('vldr', 'vstr'):
            width = 64 if a[0].startswith('d') else 32
        else:
            width = 8 if m in ('ldrb', 'strb') else 16 if m in ('ldrh', 'ldrsh', 'strh') else 32
        text = (f'Lees {width} bits uit {a[1]} naar {a[0]}' if load else
                f'Schrijf de laagste {width} bits van {a[0]} naar {a[1]}')
        if load and width < 32:
            text += '; vul de hoge bits aan met het tekenbit' if m == 'ldrsh' else '; vul de hoge bits met nul'
        note = memory_note(i, stack)
        return text + '.' + (' ' + note if note else '')
    if m == 'ubfx':
        lo, width = i.operands[2].imm, i.operands[3].imm
        return f'Haal bits {lo}–{lo + width - 1} uit {a[1]} naar de lage {width} bits van {a[0]}; maak de overige bits nul.'
    if m == 'uxtb':
        return f'Neem de laagste 8 bits van {a[1]} over in {a[0]}; maak de bovenste 24 bits nul.'
    if m in ('cmp', 'cmn', 'tst'):
        op = '-' if m == 'cmp' else '+' if m == 'cmn' else 'bitgewijs AND'
        return f'Bereken {a[0]} {op} {a[1]} alleen voor de conditievlaggen; bewaar geen resultaatregister.'
    base = m[:-1] if m in ('adds', 'subs', 'ands', 'orrs', 'lsls', 'lsrs', 'eors') else m
    base = {'addw': 'add', 'subw': 'sub'}.get(base, base)
    if base in ('add', 'sub', 'and', 'orr', 'eor', 'lsl', 'lsr', 'mul', 'sdiv'):
        dest = a[0]
        left, right = (a[0], a[1]) if len(a) == 2 else (a[1], ', '.join(a[2:]))
        if base in ('lsl', 'lsr'):
            return f'Schuif {left} logisch {"links" if base == "lsl" else "rechts"} over {right} bits naar {dest}; vul met nullen.' + flag
        op = {'add': '+', 'sub': '−', 'and': 'AND', 'orr': 'OR', 'eor': 'XOR', 'mul': '×', 'sdiv': '÷ (met teken, afronden naar nul)'}[base]
        shift = ''
        if ', lsl ' in right:
            right, n = right.split(', lsl ')
            right = f'({right} << {n})'
        return f'Bereken {dest} = {left} {op} {right} als 32-bit bewerking.' + flag
    if m in ('push', 'pop', 'vpush', 'vpop'):
        save = m in ('push', 'vpush')
        nbytes = len(i.operands) * (8 if m.startswith('v') else 4)
        return (f'Verlaag sp met {nbytes} bytes en bewaar {i.op_str} op de stack.' if save else
                f'Herstel {i.op_str} van de stack en verhoog sp met {nbytes} bytes.' + (' Het laden van pc keert terug.' if 'pc' in i.op_str else ''))
    if m == 'vmov':
        return f'Kopieer het bitpatroon van {a[1]} naar {a[0]}; dit is geen numerieke conversie.'
    if m == 'vmrs':
        if a[0] == 'apsr_nzcv':
            return 'Kopieer de floating-pointconditievlaggen uit FPSCR naar APSR_NZCV; volgende ARM-branches gebruiken die vergelijking.'
        return f'Kopieer de volledige 32-bit floating-pointstatus en besturingsbits uit {a[1]} naar {a[0]}; de ARM-conditievlaggen veranderen niet.'
    if m == 'vmsr':
        return f'Schrijf de floating-pointstatus en besturingsbits uit {a[1]} naar {a[0]}.'
    if m in ('vcmp.f32', 'vcmp.f64'):
        return f'Vergelijk {a[0]} en {a[1]} als {m[-2:]}-bit floats; zet de conditievlaggen in FPSCR.'
    if m == 'vcvt.f64.f32':
        return f'Converteer de 32-bit float in {a[1]} naar een 64-bit float in {a[0]}.'
    if m == 'vcvt.f64.s32':
        return f'Converteer het signed 32-bit gehele getal in {a[1]} naar een 64-bit float in {a[0]}.'
    raise ValueError(f'No explanation for {i.mnemonic} {i.op_str}')


def context_overrides(insns, state_offset):
    """Recognize exact emitter sequences, never infer values from counts alone."""
    out = {}
    for n, i in enumerate(insns):
        seq = insns[n:n+17]
        if len(seq) == 17 and seq[0].op_str == f'r2, [sp, #{state_offset:#x}]' and seq[1].op_str == 'ip, [r2, #0x34]' and seq[2].mnemonic == 'addw' and seq[2].operands[2].imm >= 12 and seq[14].op_str == 'r0, [r2, #4]' and seq[15].op_str == 'r1, [r2, #3]':
            capture = (seq[2].operands[2].imm - 12) // 4
            texts = [
                'Laad de verwijzing naar de huidige native runstate uit het stackframe.',
                'Laad de heapreferentie van de huidige Lua-closure uit runstate.closure.',
                f'Bereken de offset van capture u{capture} binnen het closure-record.',
                'Neem bits 2–21 van die offset; verwijder overige adres-/uitlijnbits.',
                'Schuif 2 terug: maak van de uitgepakte index weer een 4-byte uitgelijnde RAM-offset.',
                'Tel de vastgehouden RAM-basis r8 op; r2 wijst nu naar de captureverwijzing.',
                f'Laad de referentie naar de upvaluecel van u{capture}.',
                'Pak bits 3–21 van de upvaluereferentie uit; de cel is 8-byte uitgelijnd.',
                'Schuif 3 terug om de uitgelijnde offset te herstellen.',
                'Tel de RAM-basis op; r2 is nu het hostadres van de upvaluecel.',
                'Laad de vlaggenbyte van de upvaluecel.',
                'Behoud alleen bit 0: UPVALUE_OPEN.',
                'Controleer of de upvalue nog naar een open stackslot verwijst.',
                'Spring bij een open upvalue naar het uitgebreidere stackpad; een gesloten upvalue valt door.',
                'Laad het 32-bit waardedeel van de gesloten upvalue in r0.',
                'Laad de afzonderlijke typebyte van de gesloten upvalue in r1.',
                'Sla het open-upvaluepad over; de waarde is als payload r0 en tag r1 beschikbaar.',
            ]
            for x, text in zip(seq, texts):
                out[x.address] = (text, f'GETUP u{capture}: gesloten cel')
    return out


def annotate_case(directory, symbol_file, bytecode=None):
    meta = json.loads((directory / 'native.json').read_text())
    offsets = meta['frameOffsets']
    stack = {offsets[name]: description for name, description in STACK_NAMES.items()}
    for depth, home in enumerate(range(offsets['closures'], offsets['coldExit'], 4), 1):
        stack[home] = f'Lua-closure op framediepte {depth}'
    frontend = json.loads((bytecode or directory / 'bytecode.json').read_text())
    modules = json.loads((directory / 'elf-modules.json').read_text())['modules']
    syms = symbols(symbol_file, modules[0]['loadBias'])
    starts = [s[0] for s in syms]
    ct = counts(directory / 'counts.tsv')
    cs = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_THUMB)
    cs.detail = True
    targets = {x['start']: x['symbol'] for x in meta['regions'] + meta['gate']}
    source_by_pc = {i['pc']: (f['name'], i) for f in frontend['functions'] for i in f['instructions']}
    blocks, flat = [], []
    metrics = collections.defaultdict(collections.Counter)
    for kind, regs in [('region', meta['regions']), ('gate', meta['gate'])]:
        for reg in regs:
            data = (directory / reg['file']).read_bytes()
            insns = list(cs.disasm(data, reg['start']))
            if sum(i.size for i in insns) != len(data):
                raise ValueError('Undecoded bytes in ' + str(directory / reg['file']))
            overrides = context_overrides(insns, offsets['state']) if kind == 'region' else {}
            entries = {e['hostAddress']: e for e in reg.get('entries', [])}
            consts, lines = {}, []
            for i in insns:
                helper = None
                if i.mnemonic == 'blx' and i.operands[0].type == ARM_OP_REG:
                    address = consts.get(i.reg_name(i.operands[0].reg))
                    if address is not None:
                        pos = bisect.bisect_right(starts, address & ~1) - 1
                        if pos >= 0 and (address & ~1) < syms[pos][0] + syms[pos][1]:
                            helper = syms[pos][2]
                text = explain(i, targets, stack, helper)
                context = ''
                if i.address in overrides:
                    text, context = overrides[i.address]
                    if i.update_flags:
                        text += ' Werk ook de conditievlaggen bij.'
                    if i.mnemonic == 'movw':
                        text += ' De bovenste 16 bits worden nul.'
                count = ct.get((i.address, i.bytes.hex()), {})
                line = {'address': i.address, 'address_hex': f'0x{i.address:08x}',
                        'offset': i.address - reg['start'], 'bytes': i.bytes.hex(),
                        'size': i.size, 'mnemonic': i.mnemonic, 'operands': i.op_str,
                        'assembly': i.mnemonic + ' ' + i.op_str, 'comment': text,
                        'context': context, 'executions': count.get('executions', 0),
                        **{k: count.get(k, 0) for k in ('read_events', 'write_events', 'read_bytes', 'write_bytes', 'nonsequential_successors')}}
                if i.address in entries:
                    entry = entries[i.address]
                    source = source_by_pc.get(entry['firstPc'])
                    line['entry'] = entry
                    if source:
                        line['source'] = {'function': source[0], **source[1]}
                lines.append(line)
                for k in ('executions', 'read_events', 'write_events', 'read_bytes', 'write_bytes', 'nonsequential_successors'):
                    metrics[kind][k] += line[k]
                for r in i.regs_access()[1]:
                    if i.mnemonic != 'movt':
                        consts.pop(i.reg_name(r), None)
                if i.group(capstone.CS_GRP_JUMP) or i.group(capstone.CS_GRP_CALL):
                    consts.clear()
                if i.mnemonic in ('movw', 'movt'):
                    r = i.reg_name(i.operands[0].reg)
                    val = i.operands[1].imm
                    if i.mnemonic == 'movw':
                        consts[r] = val
                    elif r in consts:
                        consts[r] = (val << 16) | (consts[r] & 65535)
            blocks.append({'kind': kind, **reg, 'static_instructions': len(lines), 'instructions': lines})
            flat.append(f'\n; {reg["symbol"]} — {kind} — {reg["bytes"]} bytes, {len(lines)} instructies\n')
            for line in lines:
                flat.append(f'{line["address_hex"]}  {line["bytes"]:<8}  {line["assembly"]:<34} ; {line["executions"]:>8}× | {line["comment"]}')
    all_totals = collections.Counter()
    for val in ct.values():
        for k in ('executions', 'read_events', 'write_events', 'read_bytes', 'write_bytes', 'nonsequential_successors'):
            all_totals[k] += val[k]
    metrics['runtime'] = {k: v - metrics['region'][k] - metrics['gate'][k] for k, v in all_totals.items()}
    result = {'architecture': 'ARM Thumb-2', 'registers': {'r4': 'VM-woordbank', 'r5': 'VM-typebytes', 'r8': 'RAM-/heapbasis',
              f"r{meta['creditRegister']}": 'resterend gastcyclusbudget'},
              'annotation_scope': 'ISA-semantiek voor iedere instructie; emitterpatronen verrijkt met upvalue-/tabelbetekenis. Bronmapping is op blockniveau.',
              'counts_definition': 'QEMU-instructiebezoeken, inclusief conditioneel overgeslagen instructies. Geheugentellingen zijn werkelijk verrichte gasttransacties.',
              'metrics': dict(metrics), 'total': dict(all_totals), 'blocks': blocks}
    (directory / 'annotated.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    (directory / 'annotated.asm').write_text('; BMSX Thumb-2 — exact vastgelegde code, opmerkingen in het Nederlands\n' + '\n'.join(flat) + '\n')
    return {'fixture': directory.parent.name, 'instructions': sum(len(b['instructions']) for b in blocks), 'metrics': dict(metrics)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output_root', nargs='?', type=pathlib.Path)
    parser.add_argument('--run', type=pathlib.Path, help='annotate one captured directory instead of a suite')
    parser.add_argument('--bytecode', type=pathlib.Path, help='linked fixture bytecode.json')
    parser.add_argument('--symbols', type=pathlib.Path, help='matching nm -nSC output from the measured ELF')
    args = parser.parse_args()
    if args.run:
        if not args.symbols or args.output_root:
            parser.error("--run requires --symbols and no suite directory")
        print(json.dumps(annotate_case(args.run, args.symbols, args.bytecode)))
        raise SystemExit
    if not args.output_root:
        parser.error("provide a suite directory or --run")
    for d in sorted(args.output_root.glob('*/bmsx')):
        print(json.dumps(annotate_case(d, args.output_root / 'bmsx-runner.symbols.txt')))
