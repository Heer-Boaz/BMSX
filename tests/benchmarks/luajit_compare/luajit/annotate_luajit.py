#!/usr/bin/env python3
"""Join captured ARM words, QEMU observations and LuaJIT IR into Dutch notes.

No target execution is performed. Every observed native word must equal the
corresponding final binary word; all annotations are derived from that capture.
"""
import argparse
import csv
import hashlib
import json
import re
import shutil
from collections import defaultdict
from pathlib import Path

from summarize_luajit import categories

CONDITIONS = {
    0: ("eq", "Z=1: gelijk"), 1: ("ne", "Z=0: ongelijk"),
    2: ("cs", "C=1: unsigned groter dan of gelijk"),
    3: ("cc", "C=0: unsigned kleiner"),
    4: ("mi", "N=1: negatief"), 5: ("pl", "N=0: niet-negatief"),
    6: ("vs", "V=1: signed overloop"), 7: ("vc", "V=0: geen signed overloop"),
    8: ("hi", "C=1 en Z=0: unsigned groter"),
    9: ("ls", "C=0 of Z=1: unsigned kleiner dan of gelijk"),
    10: ("ge", "N=V: signed groter dan of gelijk"),
    11: ("lt", "N≠V: signed kleiner"),
    12: ("gt", "Z=0 en N=V: signed groter"),
    13: ("le", "Z=1 of N≠V: signed kleiner dan of gelijk"),
    14: ("al", "altijd"), 15: ("unconditional", "onvoorwaardelijke BLX-encoding"),
}
TAGS = {1: "nil", 2: "false", 3: "true", 5: "string", 9: "functie", 12: "tabel", 14: "integer"}
MANUALLY_REVIEWED_SHAPES = {
    "scalar_loop": "0c061d42669eb36aa38d6d48d7488cb490bf6b4b11412a10484784f9dbbe0313",
    "field_loop": "d6e37a293584661e1ae3155e69114e416b239622974fc4cec96c0acd599aa1ed",
    "actor_update_inline": "bfd39dd020ab5efb9a0c1810a42a7b4188de811e64c5367ba7d136c79086a9e5",
    "actor_update_calls": "6c91f792cdb96a55c8e9761fcea0c424be9635273a974e254d26eb351e0143b7",
}
HELPERS = {
    "lj_vm_modi": {
        "description_nl": "Bereken de Lua-modulo van twee integers; r0 is deeltal en resultaat, r1 is deler.",
        "source": "src/vm_arm.dasc", "source_line": 2439,
    },
    "lj_tab_dup": {
        "description_nl": "Alloceer een nieuwe tabel en kopieer de template; argumenten lua_State* en template-GCtab*, resultaat GCtab* in r0.",
        "source": "src/lj_tab.c", "source_line": 164,
    },
    "lj_tab_newkey": {
        "description_nl": "Maak een nieuwe tabelsleutel/waardeslot; kan de hashtabel vergroten. Argumenten L, tabel en sleutel; resultaat TValue* in r0.",
        "source": "src/lj_tab.c", "source_line": 436,
    },
    "lj_gc_step_jit": {
        "description_nl": "Voer één of meer GC-stappen uit vanuit JIT-code; argumenten global_State* en stapbudget. Resultaat 1 dwingt een trace-exit af bij atomic/finalize.",
        "source": "src/lj_gc.c", "source_line": 768,
    },
    "lj_gc_barrieruv": {
        "description_nl": "Voer de GC-writebarrière uit voor een gewijzigde gesloten upvalue; bewaak de kleurrelatie tussen de upvalue en het opgeslagen GC-object.",
        "source": "src/lj_gc.c", "source_line": 823,
    },
}

# Manually checked against the exact final assembly, its register-allocated IR
# and the unchanged source. Index is the instruction's byte offset divided by 4.
SCALAR_NOTES = {
    0: "Reserveer 8 bytes trace-spillruimte.",
    1: "Bewaar de oorspronkelijke Lua-BASE-pointer uit r9; de lus hergebruikt r9 later voor x.",
    2: "Laad de lusstap step uit Lua-slot 4 naar r10.",
    3: "Lees x als TValue: r4 krijgt de integerpayload, r5 de tag.",
    4: "Controleer de integertag van x.", 5: "Verlaat de specialisatie als x geen integer is.",
    6: "Bereken x = x + 3.", 7: "Vang integeroverloop bij x + 3 af.",
    8: "Lees y als TValue: r6 krijgt de payload, r7 de tag.",
    9: "Controleer de integertag van y.", 10: "Verlaat de specialisatie als y geen integer is.",
    11: "Bereken y = y + 5.", 12: "Vang integeroverloop bij y + 5 af.",
    13: "Lees total als TValue: r0 krijgt de payload, r1 de tag.",
    14: "Controleer de integertag van total.", 15: "Verlaat de specialisatie als total geen integer is.",
    16: "Bereken het tussenresultaat total + x in r11.",
    17: "Vang overloop in total + x af.",
    18: "Voltooi total = total + x + y in r11.",
    19: "Vang overloop na de toevoeging van y af.",
    20: "Verhoog step in r10; de begrensde for-lus vereist hier geen overflowguard.",
    21: "Toets de volgende step aan de bovengrens 512.",
    22: "Neem de lus-exit als de invoerprefix al voorbij step 512 komt.",
    23: "Bewaar de vorige total in r7 voor de PHI-/snapshottoestand van deze iteratie.",
    24: "Bewaar de vorige y in r8.", 25: "Bewaar de vorige x in r9.",
    26: "Bereken de nieuwe x uit de vorige x in r9.",
    27: "Vang overloop van de nieuwe x af; geen gewone functieaanroep.",
    28: "Bereken de nieuwe y uit de vorige y in r8.",
    29: "Vang overloop van de nieuwe y af.",
    30: "Bereken nieuwe x + vorige total in r11.",
    31: "Vang overloop van die optelling af.",
    32: "Voeg nieuwe y toe: r11 bevat de nieuwe total.",
    33: "Vang overloop van de nieuwe total af.",
    34: "Verhoog step voor de volgende lusronde.",
    35: "Toets step aan 512.",
    36: "Herhaal de registerlus zolang step ≤ 512.",
    37: "Normale afsluiting van de for-lus via snapshot 3; de exitstub materialiseert x, y en total voor de VM.",
}
FIELD_NOTES = {
    0: "Reserveer 8 bytes trace-spillruimte.",
    1: "Bewaar de Lua-BASE-pointer in r6; r9 wordt later x.",
    2: "Begin het constante stringadres voor sleutel vx in r3 op te bouwen.",
    3: "Voltooi het stringadres voor vx; r3 wordt na de lookup hergebruikt voor de waarde vx.",
    4: "Begin het constante stringadres voor sleutel x in r2 op te bouwen.",
    5: "Voltooi het stringadres voor x.",
    6: "Maak de LuaJIT-integertag −14 in r1; deze tag wordt samen met x en y teruggeschreven.",
    7: "Leid het constante stringadres voor sleutel vy af uit het nabije vx-stringadres.",
    8: "Laad step naar r8 vanuit Lua-slot 2.",
    9: "Laad de huidige Lua-closure vanuit BASE−8 naar r4.",
    10: "Laad de eerste upvalue, die p bevat, uit de closure.",
    11: "Lees de closed-byte van de upvalue.",
    12: "Bereken het adres van de in de gesloten upvalue opgeslagen TValue.",
    13: "Controleer dat de upvalue gesloten is (closed == 1).",
    14: "Verlaat deze UREFC-specialisatie als p niet in een gesloten upvalue staat.",
    15: "Laad de tag van upvalue p.",
    16: "Laad de payload, de pointer naar tabel p, in r4.",
    17: "Controleer dat p de tabeltag −12 heeft.",
    18: "Verlaat de trace als de upvalue geen tabel bevat.",
    19: "Laad p.hmask, het masker van het hashgedeelte.",
    20: "De gespecialiseerde tabel heeft hmask=3, dus vier hashbuckets.",
    21: "Verlaat de trace als de hashgrootte is veranderd.",
    22: "Laad p.node: de basis van de hashbuckets in r5.",
    23: "Leid het constante stringadres voor sleutel y af.",
    24: "Lees de sleutel-TValue van bucket 1 voor x: r10=stringpointer, r11=tag.",
    25: "Controleer dat de bucketsleutel een string is.",
    26: "Vergelijk bij een stringtag de sleutelpointer met de geïnterneerde string x.",
    27: "Verlaat de trace als bucket 1 niet de verwachte sleutel x bevat.",
    28: "r2 wordt het adres van de waarde-TValue voor p.x (p.node+24).",
    29: "Lees de tag van p.x.", 30: "Lees de integerpayload van p.x in r7.",
    31: "Controleer de integertag van p.x.", 32: "Verlaat de integer-specialisatie bij een ander type voor x.",
    33: "Lees de sleutel-TValue van bucket 3 voor vx.",
    34: "Controleer de stringtag van de vx-bucketsleutel.",
    35: "Vergelijk de sleutelpointer met de constante string vx.",
    36: "Verlaat de trace als de gespecialiseerde vx-bucket niet klopt.",
    37: "Lees de tag van p.vx.", 38: "Lees de integerwaarde vx in r3; het sleuteladres is nu niet meer nodig.",
    39: "Controleer de integertag van vx.", 40: "Verlaat de integer-specialisatie als vx een ander type heeft.",
    41: "Bereken nieuwe x = vx + oude x in r9.", 42: "Vang overloop van x + vx af.",
    43: "Schrijf de integertag naar de TValue van p.x.",
    44: "Schrijf de nieuwe x-payload naar p.x; r2 blijft het stabiele bestemmingsadres.",
    45: "Lees de sleutel-TValue van bucket 2 voor y.",
    46: "Controleer de stringtag van de y-bucketsleutel.",
    47: "Vergelijk de sleutelpointer met de constante string y.",
    48: "Verlaat de trace als de gespecialiseerde y-bucket niet klopt.",
    49: "r4 wordt het adres van de waarde-TValue voor p.y (p.node+48).",
    50: "Lees de tag van p.y.", 51: "Lees de oude y-payload in r12.",
    52: "Controleer de integertag van y.", 53: "Verlaat de integer-specialisatie als y een ander type heeft.",
    54: "Lees de sleutel-TValue van bucket 0 voor vy.",
    55: "Controleer de stringtag van de vy-bucketsleutel.",
    56: "Vergelijk de sleutelpointer met de constante string vy in r0.",
    57: "Verlaat de trace als de gespecialiseerde vy-bucket niet klopt.",
    58: "Lees de tag van p.vy.", 59: "Lees de integerwaarde vy in r0; dit vervangt het sleuteladres.",
    60: "Controleer de integertag van vy.", 61: "Verlaat de integer-specialisatie als vy een ander type heeft.",
    62: "Spill de lusinvariante vy naar stackslot sp+8 wegens registerdruk.",
    63: "Bereken nieuwe y = vy + oude y in r10.", 64: "Vang overloop van y + vy af.",
    65: "Schrijf de integertag naar de TValue van p.y.",
    66: "Schrijf de nieuwe y-payload naar p.y; r4 blijft het stabiele bestemmingsadres.",
    67: "Lees de tag van de lokale total uit Lua-slot 1.",
    68: "Lees de payload van total in r5; de hashbasis is vanaf hier niet meer nodig.",
    69: "Controleer de integertag van total.", 70: "Verlaat de trace als total geen integer is.",
    71: "Bereken total + nieuwe x in r11.", 72: "Vang overloop van total + x af.",
    73: "Voeg nieuwe y toe aan total in r11.", 74: "Vang overloop van total + x + y af.",
    75: "Verhoog step in r8.", 76: "Toets step aan de bovengrens 512.",
    77: "Verlaat de lus als deze eerste trace-iteratie de grens overschrijdt.",
    78: "Begin de herhaalde lus: herlaad de gespilde, onveranderde vy uit sp+8.",
    79: "Bewaar de vorige total in r7 voor deze iteratie en eventuele exits.",
    80: "Bereken x = x + vx; beide waarden blijven in registers.",
    81: "Vang overloop van x + vx af via snapshot 4.",
    82: "Schrijf de integertag van p.x terug naar het al bekende TValue-adres.",
    83: "Schrijf de nieuwe x-payload terug; hier is geen nieuwe hashlookup nodig.",
    84: "Bereken y = y + vy met de zojuist herladen vy.",
    85: "Vang overloop van y + vy af via snapshot 5.",
    86: "Hergebruik r0 voor de integertag −14; vy blijft bewaard in sp+8.",
    87: "Schrijf de integertag van p.y terug.",
    88: "Schrijf de nieuwe y-payload terug naar het al bekende adres r4.",
    89: "Bereken nieuwe x + vorige total in r11.",
    90: "Vang overloop van die optelling af via snapshot 6.",
    91: "Voeg nieuwe y toe: r11 bevat de nieuwe total.",
    92: "Vang overloop van de nieuwe total af via snapshot 6.",
    93: "Verhoog step voor de volgende iteratie.", 94: "Toets step aan 512.",
    95: "Herhaal de korte lus zolang step ≤ 512; de tabel- en sleutelguards staan vóór dit luslabel.",
    96: "Normale lusafsluiting via snapshot 7; geen Lua-functieaanroep.",
}


def split_operands(text):
    parts, depth, start = [], 0, 0
    for index, character in enumerate(text):
        if character in "[{": depth += 1
        elif character in "]}": depth -= 1
        elif character == "," and depth == 0:
            parts.append(text[start:index].strip()); start = index + 1
    parts.append(text[start:].strip())
    return parts


def next_register(register):
    number = {"sp": 13, "lr": 14, "pc": 15}.get(register)
    if number is None: number = int(register[1:])
    return {13: "sp", 14: "lr", 15: "pc"}.get(number+1, "r" + str(number+1))


def value_operand(parts):
    value = parts[0].removeprefix("#")
    if len(parts) == 1: return value
    shift = " ".join(parts[1:])
    match = re.fullmatch(r"(lsl|lsr|asr|ror) #?(\d+)", shift)
    if not match: raise ValueError(f"Unknown shifted operand: {parts}")
    kind, amount = match.groups()
    return {"lsl": f"({value} << {amount})", "lsr": f"({value} logisch >> {amount})",
            "asr": f"({value} signed >> {amount})", "ror": f"({value} roteer rechts {amount})"}[kind]


def memory_expression(operand):
    match = re.fullmatch(r"\[([^]]+)\](!?)", operand)
    if not match: raise ValueError(f"Unknown memory operand: {operand}")
    parts = split_operands(match[1])
    expression = parts[0]
    if len(parts) > 1:
        offset = value_operand(parts[1:])
        expression += " − " + offset[1:] if offset.startswith("-") else " + " + offset
    return expression, bool(match[2])


def opcode_base(mnemonic, word):
    condition, _ = CONDITIONS[word >> 28]
    if word & 0x0e000000 == 0x0a000000:
        if word >> 28 == 15: return "blx", condition
        return ("bl" if word & 0x01000000 else "b"), condition
    if condition not in ("al", "unconditional"):
        assert mnemonic.endswith(condition), (mnemonic, condition)
        return mnemonic[:-len(condition)], condition
    return mnemonic, condition


def architectural_note(mnemonic, operands, word, target):
    operation, condition = opcode_base(mnemonic, word)
    args = split_operands(operands)
    flags = "NZCV blijven ongewijzigd."
    if operation in ("b", "bl", "blx"):
        destination = target["symbol"] if target else operands
        if target and target["kind"] == "exit_stub":
            note = f"Verlaat de trace via {destination}; de gedeelde stub herstelt de Lua-toestand uit deze trace-snapshot."
            if operation == "bl":
                note += " De link in lr identificeert de exitlocatie; dit is een guard-/VM-overgang, geen Lua-functieaanroep."
        elif target and target["kind"] == "interpreter_entry":
            note = f"Spring naar {destination} om de VM/interpreter te hervatten na deze trace; dit is een tail-overgang zonder nieuwe call-link."
        elif target and target["kind"] in ("trace", "trace_loop", "internal_trace"):
            note = f"Spring rechtstreeks naar {destination} in gegenereerde native code."
            if operation != "b": note += " Sla het terugkeeradres op in lr."
        elif target and target["kind"] == "runtime_helper":
            note = f"Roep runtimehelper {destination} aan; zet het terugkeeradres in lr. " + HELPERS.get(destination, {}).get("description_nl", "")
        else:
            note = f"Spring naar {destination}." if operation == "b" else f"Roep adres {destination} aan en bewaar het terugkeeradres in lr."
        if operation == "blx": note += " BLX schakelt hier naar de instructieset van de helper (Thumb)."
        flags = "De sprong zelf verandert NZCV niet; na een terugkerende helperaanroep zijn vlaggen en caller-saved registers niet behouden." if target and target["kind"] == "runtime_helper" else flags
    elif operation in ("ldr", "ldrb", "ldrd", "str", "strb", "strd", "vstr"):
        register, memory = args
        address, writeback = memory_expression(memory)
        if operation == "ldr": note = f"Laad het 32-bits woord op adres {address} in {register}."
        elif operation == "ldrb": note = f"Laad de byte op adres {address} in {register} en vul de hoge 24 bits met nullen."
        elif operation == "ldrd": note = f"Laad 64 bits vanaf adres {address}: lage woord naar {register}, hoge woord naar {next_register(register)} (little-endian)."
        elif operation == "str": note = f"Schrijf het 32-bits woord uit {register} naar adres {address}."
        elif operation == "strb": note = f"Schrijf de lage 8 bits van {register} naar adres {address}."
        elif operation == "strd": note = f"Schrijf {register} en {next_register(register)} als twee opeenvolgende 32-bits woorden naar {address}."
        elif operation == "vstr": note = f"Schrijf de 64-bits VFP-registerinhoud van {register} naar adres {address}."
        if writeback: note += " Werk het basisregister bij naar het berekende adres."
    elif operation == "mov":
        note = f"Kopieer {value_operand(args[1:])} naar {args[0]}."
    elif operation == "movw":
        note = f"Zet {args[0]} op de 16-bits constante {args[1].removeprefix('#')}; maak de hoge 16 bits nul."
    elif operation == "movt":
        note = f"Zet de hoge 16 bits van {args[0]} op {args[1].removeprefix('#')}; behoud de lage 16 bits."
    elif operation == "mvn":
        note = f"Zet {args[0]} op de bitsgewijze inversie van {value_operand(args[1:])}."
        if args[1].startswith("#"):
            inverted = int(args[1][1:], 0) + 1
            if inverted in TAGS: note += f" De waarde −{inverted} is hier de LuaJIT-tag voor {TAGS[inverted]}."
    elif operation in ("add", "adds", "sub", "subs", "rsbs"):
        right = value_operand(args[2:])
        expression = f"{args[1]} + {right}" if operation.startswith("add") else f"{args[1]} − {right}"
        if operation == "rsbs": expression = f"{right} − {args[1]}"
        note = f"Bereken {args[0]} = {expression} als 32-bits resultaat."
        if operation.endswith("s"): flags = "Werk N, Z, C en V bij; de volgende guard kan V testen op signed overloop."
    elif operation in ("cmp", "cmn"):
        right = value_operand(args[1:])
        expression = f"{args[0]} − {right}" if operation == "cmp" else f"{args[0]} + {right}"
        note = f"Bereken alleen vergelijkingsvlaggen voor {expression}; schrijf geen resultaatregister."
        flags = "Werk N, Z, C en V bij."
        if operation == "cmn" and args[1].startswith("#"):
            amount = int(args[1][1:], 0)
            if amount in TAGS: note += f" Z wordt 1 bij waarde −{amount}, de LuaJIT-tag voor {TAGS[amount]}."
    elif operation in ("tst", "teq"):
        operator = "AND" if operation == "tst" else "XOR"
        note = f"Test {args[0]} {operator} {value_operand(args[1:])} zonder een resultaatregister te schrijven."
        flags = "Werk N en Z bij; C komt van de operand-shifter (zonder verschuiving behouden), V blijft gelijk."
    elif operation in ("and", "bic"):
        right = value_operand(args[2:])
        expression = f"{args[1]} AND {right}" if operation == "and" else f"{args[1]} AND NOT {right}"
        note = f"Bereken {args[0]} = {expression}."
    elif operation == "smull":
        note = f"Vermenigvuldig {args[2]} en {args[3]} als signed 32-bits waarden; zet het lage 32-bits resultaat in {args[0]} en het hoge deel in {args[1]}."
    elif operation == "vmov":
        note = f"Kopieer de 32 bits van {args[1]} naar VFP-register {args[0]}; dit is nog geen numerieke conversie."
    elif operation == "vcvt.f64.s32":
        note = f"Converteer de signed 32-bits integerbits in {args[1]} naar een 64-bits floating-pointwaarde in {args[0]}."
    else:
        raise ValueError(f"No precise annotation for {operation}: {mnemonic} {operands}")
    condition_text = CONDITIONS[word >> 28][1]
    if condition not in ("al", "unconditional"):
        note = f"Alleen als {condition_text}: " + note[0].lower() + note[1:]
        flags += " Bij een onware conditie wordt de bewerking overgeslagen en blijven de vlaggen gelijk."
    return note + " " + flags, flags, condition, condition_text


def trace_contexts(dump, source_lines, case):
    contexts = {}
    pattern = re.compile(r"^---- TRACE (\d+) start (.+)$", re.M)
    matches = list(pattern.finditer(dump))
    for index, match in enumerate(matches):
        trace_id = int(match[1])
        segment = dump[match.end():matches[index+1].start() if index+1 < len(matches) else len(dump)]
        # Aborted trace attempts do not have a final IR/mcode section; a later
        # successful attempt can reuse the same numeric trace identifier.
        if f"---- TRACE {trace_id} IR" not in segment:
            continue
        start = re.fullmatch(r"(?:(\d+)/(\d+|stitch) )?([^:]+):(\d+)", match[2])
        assert start, match[2]
        parent, parent_exit, filename, line_number = start.groups()
        line_number = int(line_number)
        bytecode = segment.split(f"---- TRACE {trace_id} IR", 1)[0].strip()
        ir = segment.split(f"---- TRACE {trace_id} IR", 1)[1].split(f"---- TRACE {trace_id} mcode", 1)[0].strip()
        symbols = {}
        for field, slot in re.findall(r'HREFK\s+\d+\s+"([^"\n]+)"\s+@(\d+)', ir):
            symbols[field] = int(slot)
        inlined = []
        for filename2, line2 in re.findall(r"FUNCF.*;\s+([^:\n]+):(\d+)", bytecode):
            line2 = int(line2)
            declaration = source_lines[line2-1] if line2 <= len(source_lines) else ""
            name = re.search(r"function\s+([A-Za-z_][A-Za-z0-9_]*)", declaration)
            item = {"file": filename2, "line": line2, "name": name[1] if name else "anonymous", "declaration": declaration}
            if item not in inlined: inlined.append(item)
        context = {
            "start_description": match[2], "source_file": filename,
            "source_line": line_number,
            "source_line_text": source_lines[line_number-1] if line_number <= len(source_lines) else "",
            "parent_trace": int(parent) if parent else None,
            "parent_exit": int(parent_exit) if parent_exit and parent_exit.isdigit() else parent_exit,
            "recorded_bytecode": bytecode, "register_allocated_ir": ir,
            "hash_bucket_slots": symbols, "recorded_inlined_functions": inlined,
        }
        if case.startswith("actor_update") and trace_id == 1:
            context["description_nl"] = "Hoofdtrace van de binnenste actorlus: actor laden; x/y verplaatsen; gewone grensgevallen en cooldown>0; total bijwerken; volgende actor. Afwijkende paden springen naar zijtraces."
            if case.endswith("calls"):
                context["description_nl"] += " De opgenomen bytecode toont update_actor, move en update_status als geïnlineerde Lua-functielichamen."
        elif case.startswith("actor_update") and not parent and "for i = 1, 32" in context["source_line_text"]:
            context["description_nl"] = "Resetlus: herstel de invoervelden van de 32 actors; omvat integer-modulohelpers voor de beginwaarden."
        elif case == "record_construction" and trace_id == 1:
            context["description_nl"] = "Constructielus voor 128 ontsnappende actorrecords met position- en velocity-subtabellen; template-allocatie en GC-helperaanroepen blijven echte runtimecalls."
        elif case == "record_construction" and trace_id == 2:
            context["description_nl"] = "Tweede lus over de 128 records: geneste position/velocity-velden verwerken en de checksum berekenen."
        elif parent:
            context["description_nl"] = f"Zijtrace vanaf trace {parent}, exit {parent_exit}; vervolg bij {filename}:{line_number}: {context['source_line_text'].strip()}"
        else:
            context["description_nl"] = f"Trace begint bij {filename}:{line_number}: {context['source_line_text'].strip()}"
        contexts[trace_id] = context
    return contexts


def actor_note(case, trace, instruction, trace_index, context):
    if not case.startswith("actor_update") or trace["id"] != 1: return ""
    mnemonic, operands = instruction["mnemonic"], instruction["operands"]
    offset = instruction["offset"]
    loop = offset >= trace["loop_offset"]
    node_register = "r7" if loop else ("r4" if case.endswith("inline") else "r2")
    # A Node in this exact 32-bit build is 24 bytes: TValue val at +0, key at +8.
    memory = re.search(r"\[(" + node_register + r")(?:, #(-?\d+))?\]", operands)
    if memory and mnemonic in ("ldr", "ldrd", "str", "strd"):
        byte_offset = int(memory[2] or 0)
        slot, member = divmod(byte_offset, 24)
        fields = [name for name, bucket in context["hash_bucket_slots"].items() if bucket == slot]
        if len(fields) == 1 and member in (0, 4, 8, 12):
            name = fields[0]
            # The prefix register only becomes tab.node at this known load.
            initialized = trace_index >= (33 if case.endswith("inline") else 38) or loop
            if initialized:
                component = {0: "waarde-payload", 4: "waardetag", 8: "sleutelpointer", 12: "sleuteltag"}[member]
                if mnemonic in ("ldrd", "strd"):
                    component = "waarde-TValue (payload plus tag)" if member == 0 else "sleutel-TValue (stringpointer plus tag)" if member == 8 else component
                action = "Lees" if mnemonic.startswith("ld") else "Schrijf"
                return f"{action} {component} voor actorveld {name} via hashbucket {slot}; de bucketpositie is afgeleid uit de IR HREFK en gecontroleerd met sleutelguards."
    if operands == "r10, r10, #1": return "Verhoog actorindex i; dit is de binnenste lus over 32 actors."
    if mnemonic == "cmp" and operands == "r10, #32": return "Toets actorindex i aan 32; zijtraces voeren de buitenste step-lus verder uit."
    if mnemonic == "mov" and operands == "r9, r11" and loop: return "Bewaar de vorige total in r9 voor de volgende actor en eventuele trace-exit."
    if "lsl #3" in operands and mnemonic == "add": return "Bereken het adres van actors[i]; elke array-TValue beslaat 8 bytes."
    if loop and operands == "r4, [sp, #8]": return "Herlaad de basispointer van het actors-arraygedeelte uit het spillslot."
    if mnemonic == "ldr" and operands == "r7, [r8, #20]" and loop: return "Laad het hash-nodegedeelte van de nieuw geselecteerde actor; de velden worden voor elke actor opnieuw gecontroleerd."
    if mnemonic == "subs" and operands == "r5, r5, #1": return "Bereken cooldown = cooldown − 1 op het gewone cooldown>0-pad."
    if mnemonic == "cmp" and operands == "r5, #0": return "Controleer cooldown; cooldown≤0 gaat naar de energy/herlaad-zijtrace."
    if loop and mnemonic == "cmp":
        mapping = ({"r11, #0": "x ≥ 0", "r11, #128": "x ≤ 128", "r6, #0": "y ≥ 0", "r6, #192": "y ≤ 192"}
                   if case.endswith("inline") else
                   {"r6, #0": "x ≥ 0", "r6, #128": "x ≤ 128", "r11, #0": "y ≥ 0", "r11, #192": "y ≤ 192"})
        if operands in mapping: return "Controleer het gewone bewegingspad " + mapping[operands] + "; een afwijking gaat naar een grensreflectie-zijtrace."
    if loop and mnemonic == "adds":
        mapping = ({"r11, r0, r2": "Bereken nieuwe x = vx + x.", "r6, r6, r4": "Bereken nieuwe y = vy + y.",
                    "r11, r11, r9": "Bereken nieuwe x + vorige total.", "r11, r11, r6": "Voeg nieuwe y toe aan total.",
                    "r11, r4, r11": "Voeg health toe aan total.", "r11, r6, r11": "Voeg hits toe; r11 is de nieuwe total."}
                   if case.endswith("inline") else
                   {"r6, r0, r2": "Bereken nieuwe x = vx + x uit het geïnlineerde move-lichaam.",
                    "r11, r11, r4": "Bereken nieuwe y = vy + y.", "r11, r11, r6": "Bereken het update_actor-tussenresultaat y + x.",
                    "r11, r4, r11": "Voeg health toe aan het update_actor-resultaat.",
                    "r11, r6, r11": "Voeg hits toe: het geïnlineerde update_actor-resultaat is volledig.",
                    "r11, r11, r9": "Voeg de vorige total toe aan het geïnlineerde functie-resultaat."})
        return mapping.get(operands, "")
    return ""


def build_case(case, source_directory, fixture_directory, output_directory, summary):
    prefix = source_directory / case
    manifest = json.loads(prefix.with_suffix(".manifest.json").read_text())
    run = json.loads(prefix.with_suffix(".run.json").read_text())
    source = (fixture_directory / f"{case}.lua").read_text()
    dump = prefix.with_suffix(".warmup.dump").read_text()
    contexts = trace_contexts(dump, source.splitlines(), case)
    observations = {}
    with prefix.with_suffix(".counts.tsv").open(newline="") as handle:
        for row in csv.DictReader(handle, delimiter="\t"):
            observations[int(row["address"], 16), row["bytes"]] = row
    bodies = defaultdict(list)
    current = None
    for line in prefix.with_suffix(".final.asm").read_text().splitlines():
        header = re.match(r"---- TRACE (\d+) final", line)
        if header: current = int(header[1])
        instruction = re.match(r"^([0-9a-f]{8})\s+([0-9a-f]{8})\s+(\S+)\s+(.+)$", line)
        if instruction:
            pc, word, mnemonic, remainder = instruction.groups()
            parts = remainder.split("\t->", 1)
            bodies[current].append((int(pc, 16), word, mnemonic, parts[0].strip(), parts[1] if len(parts)>1 else None))
    symbols = {}
    traces = manifest["traces"]
    for trace in traces:
        symbols[trace["address"]] = {"symbol": f"TRACE_{trace['id']}", "kind": "trace", "trace_id": trace["id"]}
        if trace["loop_offset"]:
            symbols[trace["address"]+trace["loop_offset"]] = {"symbol": f"TRACE_{trace['id']}_LOOP", "kind": "trace_loop", "trace_id": trace["id"]}
    for body in bodies.values():
        for pc, word, mnemonic, operands, symbol in body:
            if symbol and operands.startswith("0x"):
                target_pc = int(operands, 16)
                kind = "exit_stub" if symbol.startswith("EXIT_") else "runtime_helper" if symbol.startswith("lj_") else "trace_loop" if symbol.endswith("_LOOP") else "trace"
                entry = {"symbol": symbol, "kind": kind}
                if kind == "exit_stub": entry["exit_index"] = int(symbol.removeprefix("EXIT_"))
                if kind in ("trace", "trace_loop"): entry["trace_id"] = int(symbol.split("_")[1])
                symbols[target_pc] = entry
    # Upstream asm_tail_fixup selects lj_vm_exit_interp for link==0. The final
    # branch in these unlinked return/interpreter traces is therefore resolvable
    # from the pinned emitter, even though jit.dis_arm does not name this symbol.
    for trace in traces:
        if trace["link"] == 0 and bodies[trace["id"]]:
            pc, word_hex, mnemonic, operands, symbol = bodies[trace["id"]][-1]
            if mnemonic == "b" and operands.startswith("0x"):
                symbols[int(operands, 16)] = {"symbol": "lj_vm_exit_interp", "kind": "interpreter_entry",
                    "resolution_basis": "src/lj_asm_arm.h:2237 asm_tail_fixup: link==0 selects lj_vm_exit_interp"}
    result = {
        "engine": "LuaJIT", "case": case, "isa": "ARM A32 little-endian", "language": "nl",
        "source_commit": "b82d612fe6d4d9901e63cb9fb9d7ddd201b03180", "lua_source": source,
        "measurement": run, "counts": summary,
        "counter_definition_nl": "dynamic_count telt QEMU-instructiebezoeken, inclusief conditionele instructies die niets uitvoeren. read/write_events zijn werkelijk waargenomen geheugentransacties. nonsequential_successors telt niet-sequentiële opvolgers; een sprong naar zijn eigen fall-throughadres telt daarin niet mee. Bij BL-guards is een overgang naar de exitstub een trace-exit, niet een bronfunctieaanroep.",
        "annotation_method_nl": "Elke machine-instructie is direct uit de finale byte-export gedisassembleerd. Nederlandse instructiesemantiek is aangevuld met handmatig gecontroleerde scalar-/veldrollen en conservatieve actorrollen uit register-IR en HREFK-bucketposities. Er is geen verzonnen één-op-één bronregelmapping.",
        "symbols": [], "traces": [], "runtime_helper_calls": {},
    }
    verified_rows = 0
    for trace in traces:
        body = bodies[trace["id"]]
        binary_path = Path(trace["binary"])
        binary = binary_path.read_bytes()
        assert len(binary) == trace["bytes"] == 4*len(body)
        record = {**trace, "binary": binary_path.name.removeprefix(case+"."), "source_context": contexts[trace["id"]], "instructions": []}
        shape = "\n".join(mnemonic+" "+re.sub(r"#-?(?:0x[0-9a-f]+|[0-9]+)|0x[0-9a-f]+", "#", operands) for _,_,mnemonic,operands,_ in body)
        shape_hash = hashlib.sha256(shape.encode()).hexdigest()
        reviewed = trace["id"] == 1 and MANUALLY_REVIEWED_SHAPES.get(case) == shape_hash
        record["instruction_shape_sha256"] = shape_hash
        record["manually_reviewed_source_roles_applied"] = reviewed
        for index, (pc, word_hex, mnemonic, operands, symbol) in enumerate(body):
            offset = pc-trace["address"]
            assert offset == index*4
            word = int(word_hex, 16)
            raw = word.to_bytes(4, "little")
            assert raw == binary[offset:offset+4]
            observation = observations.get((pc, raw.hex()), {})
            if observation: verified_rows += 1
            target = None
            base, condition = opcode_base(mnemonic, word)
            if base in ("b", "bl", "blx") and operands.startswith("0x"):
                target_pc = int(operands, 16)
                info = symbols.get(target_pc)
                if info is None:
                    owner = next((t for t in traces if t["address"] <= target_pc < t["address"]+t["bytes"]), None)
                    info = {"symbol": f"TRACE_{owner['id']}+0x{target_pc-owner['address']:x}", "kind": "internal_trace", "trace_id": owner["id"]} if owner else {"symbol": f"0x{target_pc:08x}", "kind": "unresolved"}
                target = {"address": target_pc, "address_hex": f"0x{target_pc:08x}", **info}
            explanation, flags, condition, condition_nl = architectural_note(mnemonic, operands, word, target)
            item = {"address": pc, "address_hex": f"0x{pc:08x}", "offset": offset,
                    "word_hex": word_hex, "bytes_hex": raw.hex(), "size": 4,
                    "mnemonic": mnemonic, "operands": operands,
                    "assembly": mnemonic + " " + operands + (" ->"+symbol if symbol else ""),
                    "condition": condition, "condition_nl": condition_nl, "flags_nl": flags,
                    "branch_target": target, "labels": [],
                    "dynamic_count": int(observation.get("executions", 0)),
                    "nonsequential_successors": int(observation.get("nonsequential_successors", 0)),
                    **{key: int(observation.get(key, 0)) for key in ("read_events", "write_events", "read_bytes", "write_bytes")}}
            if offset == 0: item["labels"].append(f"TRACE_{trace['id']}")
            if trace["loop_offset"] and offset == trace["loop_offset"]: item["labels"].append(f"TRACE_{trace['id']}_LOOP")
            semantic_note = ""
            if reviewed:
                semantic_note = SCALAR_NOTES.get(index, "") if case == "scalar_loop" else FIELD_NOTES.get(index, "") if case == "field_loop" else actor_note(case, trace, item, index, contexts[trace["id"]])
                if case == "field_loop":
                    key = {24:"x",27:"x",28:"x",33:"vx",45:"y",49:"y",54:"vy"}.get(index)
                    if key:
                        slot = contexts[trace["id"]]["hash_bucket_slots"][key]
                        semantic_note = re.sub(r"bucket \d+", f"bucket {slot}", semantic_note)
                        semantic_note = re.sub(r"p.node\+\d+", f"p.node+{slot*24}", semantic_note)
            item["semantic_note_nl"] = semantic_note
            item["explanation_nl"] = explanation + (" Bronrol: " + semantic_note if semantic_note else "")
            item["categories"] = categories(mnemonic + " " + operands)
            record["instructions"].append(item)
            if target and target["kind"] == "runtime_helper":
                helper = result["runtime_helper_calls"].setdefault(target["symbol"], {**HELPERS.get(target["symbol"], {}), "sites": [], "dynamic_calls": 0})
                helper["sites"].append({"trace_id": trace["id"], "address_hex": item["address_hex"], "dynamic_calls": item["nonsequential_successors"]})
                helper["dynamic_calls"] += item["nonsequential_successors"]
        result["traces"].append(record)
    # Verify every executed native word, not just rows that happened to match.
    native_observation_rows = 0
    for (pc, raw_hex), observation in observations.items():
        trace = next((t for t in traces if t["address"] <= pc < t["address"]+t["bytes"]), None)
        if trace:
            actual = Path(trace["binary"]).read_bytes()[pc-trace["address"]:pc-trace["address"]+int(observation["size"])]
            assert actual.hex() == raw_hex, (case, hex(pc), "observed/final instruction mismatch")
            assert int(observation["size"]) == 4
            native_observation_rows += 1
    assert native_observation_rows == verified_rows
    assert sum(i["dynamic_count"] for t in result["traces"] for i in t["instructions"]) == summary["dynamic_native"]["instructions"]
    result["validation"] = {"final_word_count": sum(len(t["instructions"]) for t in result["traces"]),
                            "observed_native_word_versions_verified": verified_rows,
                            "observed_final_byte_mismatches": 0}
    result["native_control_transfers_by_kind"] = dict.fromkeys(("exit_stub", "runtime_helper", "trace", "trace_loop", "internal_trace", "interpreter_entry", "unresolved"), 0)
    for trace in result["traces"]:
        for instruction in trace["instructions"]:
            if instruction["branch_target"]:
                result["native_control_transfers_by_kind"][instruction["branch_target"]["kind"]] += instruction["nonsequential_successors"]
    for pc, info in sorted(symbols.items()):
        result["symbols"].append({"address": pc, "address_hex": f"0x{pc:08x}", **info})
    destination = output_directory / case / "luajit"
    destination.mkdir(parents=True, exist_ok=True)
    for extension in ("run.json", "final.asm", "warmup.dump", "counts.tsv", "counts.tsv.summary.json"):
        shutil.copyfile(Path(str(prefix)+"."+extension), destination/extension)
    for trace in traces:
        original = Path(trace["binary"])
        relative = original.name.removeprefix(case+".")
        shutil.copyfile(original, destination/relative)
        trace["binary"] = relative
    (destination/"manifest.json").write_text(json.dumps(manifest, indent=2)+"\n")
    (destination/"summary.json").write_text(json.dumps(summary, indent=2)+"\n")
    (destination/"annotated.json").write_text(json.dumps(result, ensure_ascii=False, indent=2)+"\n")
    lines = [f"; LuaJIT — {case} — volledige finale A32-tracecode", "; " + result["counter_definition_nl"], "; " + result["annotation_method_nl"], ""]
    for trace in result["traces"]:
        lines += [f"; TRACE {trace['id']}: {trace['bytes']} bytes, {trace['words']} instructies, lusoffset {trace['loop_offset']}",
                  "; " + trace["source_context"]["description_nl"]]
        for item in trace["instructions"]:
            for label in item["labels"]: lines.append(label+":")
            lines.append(f"{item['address_hex']}  {item['word_hex']}  {item['assembly']}")
            lines.append("    ; " + item["explanation_nl"])
            lines.append(f"    ; bezoeken={item['dynamic_count']}; reads={item['read_events']} ({item['read_bytes']} B); writes={item['write_events']} ({item['write_bytes']} B); niet-sequentiële opvolgers={item['nonsequential_successors']}")
        lines.append("")
    if not result["traces"]: lines.append("; Geen LuaJIT-traces voor de lege kalibratiefunctie; alle gemeten instructies staan in counts.tsv.")
    (destination/"annotated.asm").write_text("\n".join(lines)+"\n")
    if case in ("scalar_loop", "field_loop") and result["traces"]:
        trace = result["traces"][0]
        loop = [i for i in trace["instructions"] if i["offset"] >= trace["loop_offset"]]
        common, prefix_count = len(loop)-1, trace["loop_offset"]//4
        repetitions = loop[0]["dynamic_count"]
        assert all(i["dynamic_count"] == repetitions for i in loop[:-1])
        evidence = {"case": case, "trace_id": trace["id"], "prefix_instruction_count": prefix_count,
                    "common_iteration_instruction_count": common, "common_iterations_observed": repetitions,
                    "terminal_exit_instruction_count": 1,
                    "native_visits_identity": f"{prefix_count} + {repetitions} * {common} + 1 = {prefix_count+repetitions*common+1}",
                    "instructions": loop,
                    "meaning_nl": "De herhaalde body bevat conditionele instructies ook bij een onware conditie. De terminale exit-BL komt één keer bij afsluiting erbij; entryprefix en overige runtime staan apart."}
        (destination/"hot_loop_evidence.json").write_text(json.dumps(evidence, ensure_ascii=False, indent=2)+"\n")
    if case == "actor_update_calls" and result["traces"]:
        trace = result["traces"][0]
        selected = []
        if trace["manually_reviewed_source_roles_applied"]:
            slot = trace["source_context"]["hash_bucket_slots"]["cooldown"]
            start_index = next(n for n, i in enumerate(trace["instructions"]) if i["offset"] >= trace["loop_offset"] and i["mnemonic"] == "ldr" and i["operands"] == f"lr, [r7, #{slot*24+4}]")
            selected = trace["instructions"][start_index:start_index+20]
        evidence = {"case":case, "trace_id":1, "trace_bytes":trace["bytes"], "trace_instructions":trace["words"],
                    "source_context":trace["source_context"], "selected_instructions":selected,
                    "explanation_nl":"De opgenomen bytecode betreedt update_actor, move en update_status. In de handmatig gecontroleerde hoofdtrace worden cooldown en de positievelden rechtstreeks verwerkt. De registers met x/y blijven beschikbaar na de geïnlineerde statusupdate. BL-guards verwijzen naar exits, niet naar die bronfuncties.",
                    "direct_runtime_helper_sites_in_trace_1":[i for i in trace["instructions"] if i["branch_target"] and i["branch_target"]["kind"]=="runtime_helper"],
                    "native_link_destinations_in_trace_1":sorted({i["branch_target"]["symbol"] for i in trace["instructions"] if i["categories"]["branch_link_opcodes"] and i["branch_target"]}),
                    "limitation_nl":"Dit bewijst inlining in deze gemeten hoofdtrace; koude en afgebogen paden kunnen interpreterframes gebruiken. Bij gewijzigde instructievorm worden handmatige bronrollen niet stilzwijgend opnieuw toegepast."}
        (destination/"inlining_evidence.json").write_text(json.dumps(evidence, ensure_ascii=False, indent=2)+"\n")
    hashes = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(destination.iterdir()) if p.is_file() and p.name != "sha256.json"}
    (destination/"sha256.json").write_text(json.dumps(hashes, indent=2)+"\n")
    return {"case": case, "directory": str(destination), **result["validation"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source_directory", type=Path)
    parser.add_argument("fixture_directory", type=Path)
    parser.add_argument("output_directory", type=Path)
    args = parser.parse_args()
    summaries = json.loads((args.source_directory/"summary.json").read_text())
    for name in sorted(summaries):
        print(json.dumps(build_case(name, args.source_directory, args.fixture_directory, args.output_directory, summaries[name])))
