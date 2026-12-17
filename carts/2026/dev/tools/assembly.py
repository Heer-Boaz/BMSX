"""Private World 2.2O CPU listings and control-flow index. No graphics or samples."""
import argparse
import csv
from collections import deque
from pathlib import Path
import struct

import capstone as cs
from capstone import m68k
from intcup94 import load_regions

# Longword directories in the 68020 image; sizes count slots, not unique handlers.
MAIN_TABLES = {
    0xc70: 81, 0x1020: 4, 0x73b4: 8, 0x77b4: 6, 0xbd18: 16, 0xbf0c: 16, 0xd31a: 7,
    0x106f2: 3, 0x10f12: 7, 0x169f2: 8, 0x23fb4: 22,
    0x2e292: 40, 0x2f0fa: 9, 0x2f132: 4, 0x30420: 2,
    0x2f84a: 8, 0x2fa72: 4, 0x30630: 8, 0x3085e: 4,
}


def analyze(data, base, mode, vectors, tables, out):
    cpu = cs.Cs(cs.CS_ARCH_M68K, cs.CS_MODE_BIG_ENDIAN | mode)
    cpu.detail = True
    pending = deque()
    instructions = {}
    reserved = {}
    covered = bytearray(len(data))
    edges = []
    issues = []
    branches = []

    def reserve(pc, end, kind):
        reserved[pc] = (end, kind)
        covered[pc-base:end-base] = bytes([1]) * (end-pc)

    def transfer(source, target, kind):
        edges.append((source, target, kind))
        branches.append((source, kind, f'{target:06X}'))
        if base <= target < base + len(data) and not target & 1:
            pending.append(target)
        else:
            issues.append((source, 'external', f'{kind} {target:08x}'))

    reserve(base, base+4*vectors, 'vectors')
    for index in range(1, vectors):
        target, = struct.unpack_from('>I', data, index*4)
        if target not in (0, 0xffffffff):
            transfer(base+index*4, target, 'vector')
    for table, count in tables.items():
        reserve(table, table+4*count, 'table')
        for index in range(count):
            slot = table+4*index
            target, = struct.unpack_from('>I', data, slot-base)
            if target:
                transfer(slot, target, 'table')
    if mode == cs.CS_MODE_M68K_020:
        # Replay PIC, Hyper jump, the two sets of three Super strips
        # and their byte-sized costume offsets (FF terminator).
        reserve(0x10652, 0x106d2, 'picture')
        reserve(0x108c2, 0x108cc, 'poses')
        reserve(0x10954, 0x1099a, 'poses')
        reserve(0x10a22, 0x10a64, 'poses')
        reserve(0x10bc6, 0x10bd0, 'costumes')
        reserve(0x10bdc, 0x10be6, 'costumes')
        # Isolated keeper code between returns and the next decoded routine.
        # Index its branches without inventing calls from the live keeper task.
        pending.extend((0x11634, 0x1210e, 0x12a58))
        # 11934 / 11950: two jump profiles, each ending in height words.
        reserve(0x1182e, 0x11850, 'jump_profile')
        reserve(0x11850, 0x11878, 'jump_profile')
        # Ball/body draw order per save and landing stage (11D04).
        for start, end in ((0x11c56, 0x11c66), (0x11d34, 0x11d6c),
                           (0x11dfc, 0x11e02), (0x11e60, 0x11e64)):
            reserve(start, end, 'catch_order')
        # 1231C: low catch; 12890: stick nibble; 127F4 / 129F8:
        # two range/speed pairs; 1296E: three layer orders per octant.
        reserve(0x122b8, 0x122f0, 'catch_order')
        reserve(0x128cc, 0x128dc, 'directions')
        reserve(0x12936, 0x1293e, 'delivery')
        reserve(0x1293e, 0x12956, 'throw_order')
        # 12BB0 / 12BBA: stretch poses and DBRA counters; 12C04: folded arms.
        reserve(0x12bde, 0x12bf2, 'poses')
        reserve(0x12c2e, 0x12c34, 'poses')
        # The shirt clock loops past a spare sleep; the ceremony
        # dispatchers branch past two spare task exits.
        pending.extend((0x26016, 0x26730, 0x26c74))
        # Five-word lens keys: victory lap, medal ceremony and shirt exchange.
        reserve(0x2618e, 0x261c0, 'lens')
        reserve(0x26294, 0x262d0, 'lens')
        reserve(0x263ec, 0x26446, 'lens')
        reserve(0x26736, 0x2674e, 'lap_marks')
        reserve(0x269d4, 0x26a84, 'shirt_pairs')
        reserve(0x26a84, 0x26b26, 'poses')
        reserve(0x26cf0, 0x26cfc, 'partner_marks')
        reserve(0x26ee2, 0x26f50, 'poses')
        reserve(0x26f50, 0x26f64, 'medals')
        reserve(0x27054, 0x27062, 'poses')
        reserve(0x27368, 0x2738c, 'confetti')
        # Two 96-byte character maps at 27E62 and 27E20.
        reserve(0x274dc, 0x2759c, 'glyphs')
        reserve(0x2759c, 0x275cc, 'text')
        # 27C62 pushes the dispatcher continuation before drawing the
        # regional title. 27C90 calls relative to each command word in A4.
        transfer(0x27c62, 0x27c88, 'credit return')
        credit_handlers = set()
        slot = 0x275cc
        while slot < 0x27c46:
            displacement, = struct.unpack_from('>h', data, slot)
            handler = slot + displacement
            transfer(slot, handler, 'credit command')
            credit_handlers.add(handler)
            end = slot + 2
            if handler == 0x27e0a:
                end = data.index(0, end+2) + 2
            elif handler in (0x27eb0, 0x27ece, 0x27ee0):
                end += 4
            elif handler in (0x27c9a, 0x27cc0, 0x27d64, 0x27de4, 0x27e78):
                end += 2
            reserve(slot, end, 'credits')
            slot = end
        # Unused wait, detached sweep, alternate font. No World command
        # selects these three adjacent handlers.
        pending.extend((0x27ca6, 0x27cb4, 0x27e4c))
        # Isolated fade, alternate confetti and colour transforms.
        pending.extend((0x27164, 0x27420, 0x27fae, 0x27ffa))
        for push in (0x27d8e, 0x27e7c, 0x27eb4, 0x27ed4, 0x27f68):
            transfer(push, push, 'credit return')
        # The last outward zoom replaces its stacked return with PF clear.
        transfer(0x27ec2, 0x2a5a, 'credit return')
        # 18DC / 1A78 scale the descriptor byte by two. The JSR uses
        # the table base; 1AC8C instead adds the offset to its own slot.
        for table, count in ((0x1878, 5), (0x1a4e, 5), (0x1ac70, 12)):
            end = table + count*2
            reserve(table, end, 'offsets')
            for slot in range(table, end, 2):
                displacement, = struct.unpack_from('>h', data, slot)
                origin = slot if table == 0x1ac70 else table
                transfer(slot, origin+displacement, 'table')
        # 5CFE: dimensions, title, then aligned labels with tagged pointers.
        # 5D84 draws tagged rows; 5E24 invokes untagged actions on selection.
        for menu in (0x4e64, 0x4ef0, 0x50f2, 0x51ec, 0x5560, 0x5630):
            last, = struct.unpack_from('>H', data, menu+2)
            label = (data.index(0, menu+4)+2) & ~1
            for _ in range(last+1):
                slot = (data.index(0, label)+2) & ~1
                handler, = struct.unpack_from('>I', data, slot)
                if handler:
                    transfer(slot, handler & 0xffffff, 'menu draw' if handler >> 24 else 'menu action')
                label = slot+4
            reserve(menu, label, 'menu')
        # 21BBC copies sixteen-byte scene records. The last longword
        # becomes +4 in the live object; 21C10 dispatches through it.
        last, = struct.unpack_from('>H', data, 0x21ca4)
        end = 0x21ca6 + (last+1)*16
        reserve(0x21ca4, end, 'objects')
        for slot in range(0x21ca6+12, end, 16):
            target, = struct.unpack_from('>I', data, slot)
            transfer(slot, target, 'scene object')
        # Object entry replacements at +4, including the flag's shared
        # detached part (25B4A stores through A0 instead of A2).
        for store in (0xe2ea, 0x22202, 0x22af6, 0x23288, 0x25a44, 0x25b00,
                      0x25b4a, 0x25b58, 0x25b86):
            target, = struct.unpack_from('>I', data, store+2)
            transfer(store, target, 'scene continuation')
        # Coaches, goal-line staff and substitutes dispatch on +8(A6).
        # The two zoom paths in each family share the same jump base.
        reserve(0x221d4, 0x221e0, 'offsets')
        for slot in range(0x221d6, 0x221e0, 2):
            offset, = struct.unpack_from('>H', data, slot)
            transfer(slot, 0x21fd6+offset, 'scene phase')
        for origin, stores in (
            (0x21fd6, (0x221fc, 0x222e4, 0x22328, 0x22344, 0x223ca)),
            (0x22aea, (0x22b04, 0x22b0c, 0x22baa, 0x22bbc, 0x22bf6, 0x22c02,
                       0x22c3c, 0x22c4e, 0x22c58, 0x22c72, 0x22c84, 0x22cdc, 0x22cf2)),
            # 22E42 and 22FBE dispatch on D7 relative to the same crew base.
            (0x22d88, (0x22e2a, 0x22ef4, 0x22f0a, 0x22f98, 0x23184, 0x231aa,
                       0x231ca, 0x23200)),
            (0x2324e, (0x23282, 0x2333e, 0x2335c, 0x23368)),
            # Task 32: 257CA dispatches from 2560A, not the nearby 257D0.
            (0x2560a, (0x2576a, 0x2587c, 0x2588c, 0x25926, 0x25966, 0x25988, 0x259b4)),
        ):
            for store in stores:
                offset, = struct.unpack_from('>H', data, store+2)
                transfer(store, origin+offset, 'scene phase')
        # 110B8 uses the selected word as its own displacement base.
        # Entry zero doubles as the BRA.W displacement at 110D0.
        reserve(0x110d4, 0x110d8, 'offsets')
        for slot in range(0x110d2, 0x110d8, 2):
            displacement, = struct.unpack_from('>h', data, slot)
            transfer(slot, slot+displacement, 'table')
        # 1110A indexes the seven round skills starting at 11119 + 1.
        reserve(0x1111a, 0x11122, 'skills')
        # 16FDC indexes the team score modulo three, followed by padding.
        reserve(0x16faa, 0x16fae, 'cues')
        # 17484 and 17C84 supply C7FA with DBRA counters and a negative end word.
        reserve(0x174d6, 0x174dc, 'poses')
        reserve(0x17c92, 0x17c9a, 'poses')
        # 1D31C / 1D33C: mirrored and ordinary raster pivot offsets.
        reserve(0x1d300, 0x1d310, 'offsets')
        # 1F54C/1F576: three minute:second words for each of four seat counts.
        reserve(0x1f514, 0x1f52c, 'clock')
        # Referee: 21126 blush palette, 20D40/20D44 motion vectors,
        # 2137A spin octants and 2132C turn durations.
        reserve(0x20b3e, 0x20b7e, 'palette')
        reserve(0x20cea, 0x20d2a, 'steps')
        reserve(0x212ac, 0x212ca, 'spin')
        # 216C6/2169A read duration and pose pairs. A negative duration
        # loops; a terminal zero may still have a held pose after it.
        for start, end in ((0x21100, 0x21126), (0x211f0, 0x2125e),
                           (0x213bc, 0x21410), (0x214c4, 0x214da),
                           (0x21518, 0x2152a), (0x2157a, 0x21588),
                           (0x215ce, 0x215d8), (0x2160c, 0x2161c)):
            reserve(start, end, 'poses')
        # Card pose durations and the protest offsets, facings, graphics
        # and four timing strips indexed by 2454E through 245C6.
        reserve(0x24438, 0x24448, 'poses')
        reserve(0x244fe, 0x24542, 'protest')
        # 2422E and 24344 invoke the gait stored at +78(A2).
        for store in (0x241fa, 0x24296, 0x251bc, 0x251d8, 0x252d6, 0x25438):
            target, = struct.unpack_from('>I', data, store+2)
            transfer(store, target, 'gait callback')
        # Task 31 loads one of four scroll callbacks into A4 before the
        # two directional loops. LEA displacement is relative to its word.
        for load in (0x23c48, 0x23c52, 0x23c70, 0x23c7a):
            displacement, = struct.unpack_from('>h', data, load+2)
            transfer(load, load+2+displacement, 'scroll callback')
        # 7776 calls the first longword of each effect. The effects
        # themselves replace it with a new entry for the next field turn.
        for store in (0x8672, 0x10d56, 0x10e00, 0x10e34, 0x18350, 0x1836e, 0x18398, 0x2c6f2):
            target, = struct.unpack_from('>I', data, store+2)
            transfer(store, target, 'effect continuation')
        # CA64, CAB6, CB3E and CBCC call A4 once per airborne pose.
        # Only these PC-relative LEAs supply code; other strips use A4 for durations.
        for load in (0xa862, 0xad56, 0xae18, 0xb08c, 0xb172, 0xb1fc, 0xb40c,
                     0xb472, 0xb68c, 0xbfb6, 0xc06c, 0xc116, 0xc47c, 0x1079a):
            displacement, = struct.unpack_from('>h', data, load+2)
            transfer(load, load+2+displacement, 'airborne callback')
        # 8988/8994 select A4 after matching one of the two sequences.
        reserve(0x8a9e, 0x8abe, 'inputs')
        # 17B00 indexes one heading byte per corner (X sign and Y half).
        reserve(0x17ae4, 0x17ae8, 'inputs')
        # 1819A masks UDLR to four bits; 1819E indexes sixteen signed
        # heading words relative to the extension word at 181A0.
        reserve(0x181a6, 0x181c6, 'inputs')
        transfer(0x8988, 0x89de, 'input handler')
        transfer(0x8994, 0x89b6, 'input handler')
        transfer(0x1d0, 0x1dc, 'boot continuation')

    while pending:
        pc = pending.popleft()
        while pc not in instructions and pc < base + len(data):
            offset = pc-base
            ins = next(cpu.disasm(data[offset:offset+32], pc, count=1), None)
            if not ins or not ins.id:
                issues.append((pc, 'undecoded', ''))
                break
            end = pc+ins.size
            if end > base+len(data) or any(covered[offset:end-base]):
                issues.append((pc, 'overlap', ins.mnemonic))
                break
            covered[offset:end-base] = bytes([1])*ins.size
            instructions[pc] = (end, ins.mnemonic + ' ' + ins.op_str)
            # Task 28 resumes through 208CE: PC + signed displacement
            # FE2A + D7.W. Follow only reachable MOVE.W #phase,D7 writes.
            if 0x20874 <= pc < 0x217aa and data.startswith(b'\x3e\x3c', offset):
                phase, = struct.unpack_from('>h', data, offset+2)
                transfer(pc, 0x206fa+phase, 'referee phase')
            # 1BE22 dispatches each station; 1BE3E then dispatches the
            # board. Both use a word relative to 1B234 in the A6 record.
            if (pc in (0x1b746, 0x1b752, 0x1b758, 0x1b760, 0x1b766, 0x1b76c, 0x1b772)
                    or 0x1bc3a <= pc < 0x1c594 and data.startswith(b'\x3c\xbc', offset)):
                phase, = struct.unpack_from('>H', data, offset+2)
                transfer(pc, 0x1b234+phase, 'selection phase')
            if 0x1be44 <= pc < 0x1bf64 and data.startswith(b'\x48\x7a', offset):
                # The prompt routines return via PEA to the next station.
                disp, = struct.unpack_from('>h', data, offset+2)
                transfer(pc, pc+2+disp, 'selection return')
            op = ins.mnemonic.partition('.')[0]
            if op in ('rts', 'rtd', 'rtr', 'rte', 'rtm', 'illegal', 'trap'):
                branches.append((pc, op, ''))
                break
            operands = ins.operands
            operand = operands[-1] if operands else None
            if operand and operand.type == m68k.M68K_OP_BR_DISP:
                transfer(pc, pc+2+operand.br_disp.disp, op)
                if op.startswith('db'):
                    # The condition can bypass the decrement. DBRA only tests the counter.
                    if op != 'dbra':
                        branches.append((pc, 'condition true', f'{end:06X}'))
                    branches.append((pc, 'counter expired', f'{end:06X}'))
                elif op not in ('bra', 'bsr'):
                    branches.append((pc, 'fallthrough', f'{end:06X}'))
            elif op in ('jmp', 'jsr'):
                if operand.address_mode == m68k.M68K_AM_PCI_DISP:
                    target = pc+2+operand.mem.disp
                elif operand.address_mode == m68k.M68K_AM_ABSOLUTE_DATA_LONG:
                    target = operand.imm
                elif operand.address_mode == m68k.M68K_AM_ABSOLUTE_DATA_SHORT:
                    target, = struct.unpack_from('>h', data, offset+2)
                    target &= 0xffffffff
                elif pc == 0x106ec:
                    # The receiver variant indexes the longwords after JMP.
                    for entry in struct.unpack_from('>3I', data, end):
                        transfer(pc, entry, op)
                    target = None
                elif pc == 0x27c90:
                    for handler in sorted(credit_handlers):
                        transfer(pc, handler, 'jsr')
                    target = None
                elif pc == 0x267d8:
                    # A0 starts with straight travel; every subsequent
                    # lap marker uses the turning approach loaded at 267DC.
                    for load in (0x267b2, 0x267dc):
                        entry, = struct.unpack_from('>I', data, load+2)
                        transfer(pc, entry, 'jsr')
                    target = None
                elif pc == 0x11c02:
                    # 11AF0 saves A0 in (A6). Two paths select the same parry.
                    targets = set()
                    for lea in (0x11aa8, 0x11ab2, 0x11ab8, 0x11ac4, 0x11ace, 0x11ada, 0x11aec):
                        disp, = struct.unpack_from('>h', data, lea+2)
                        targets.add(lea+2+disp)
                    for entry in sorted(targets):
                        transfer(pc, entry, 'save style')
                    target = None
                else:
                    issues.append((pc, 'indirect', op+' '+ins.op_str))
                    branches.append((pc, op, 'indirect'))
                    target = None
                if target is not None:
                    transfer(pc, target, op)
                    # AE8 stores the address pushed by PEA in the current
                    # task's +6 vector. PEA 0.w clears it; two PC-relative
                    # sites have a NOP before the call.
                    if target == 0xae8:
                        arg_end = offset-2 if data.startswith(b'\x4e\x71', offset-2) else offset
                        if data.startswith(b'\x48\x7a', arg_end-4):
                            disp, = struct.unpack_from('>h', data, arg_end-2)
                            transfer(base+arg_end-4, base+arg_end-2+disp, 'task vector')
                        elif data.startswith(b'\x48\x79', arg_end-6):
                            entry, = struct.unpack_from('>I', data, arg_end-4)
                            transfer(base+arg_end-6, entry, 'task vector')
                    # Both task allocators end at A12, which places the
                    # argument after the slot handler. DB4 is RTS, so only
                    # those slots consume this longword as a continuation.
                    if (target in (0x9e6, 0x9f0, 0xa56, 0xa60)
                            and data.startswith(b'\x3f\x3c', offset-4)
                            and data.startswith(b'\x2f\x3c', offset-10)):
                        slot, = struct.unpack_from('>H', data, offset-2)
                        handler, = struct.unpack_from('>I', data, 0xc70+4*slot)
                        if handler == 0xdb4:
                            entry, = struct.unpack_from('>I', data, offset-8)
                            transfer(pc-10, entry, f'task {slot:X}')
                    # Task exit branches to 8f4 and switches stacks, never returns here.
                    if target == 0xa82:
                        break
                    # Red card: C890 holds the fourth pose for 0x8000 turns.
                    # 1B124 replaces the task before it can return to 244FE.
                    if pc == 0x244f8:
                        break
                    # Both printers consume a NUL-terminated string via the saved return PC.
                    if op == 'jsr' and target in (0x24b8, 0x29a24):
                        resume = (data.index(0, end)+2) & ~1
                        reserve(end, resume, 'text')
                        end = resume
            if op in ('jmp', 'bra'):
                break
            pc = end

    # Linear sweep only between known boundaries. Never follow speculative branches.
    cpu.detail = False
    cpu.skipdata = True
    gaps = []
    with out.with_suffix('.asm').open('w') as stream:
        def emit(pc, end, kind, text):
            raw = data[pc-base:end-base].hex()
            print(f'{pc:06x}  {raw:40} {kind:9} {text.rstrip()}', file=stream)

        pc = base
        while pc < base+len(data):
            if pc in instructions:
                end, text = instructions[pc]
                emit(pc, end, 'flow', text)
            elif pc in reserved:
                end, kind = reserved[pc]
                for addr in range(pc, end, 4):
                    emit(addr, min(addr+4, end), kind, '')
            else:
                end = covered.find(b'\x01', pc-base)
                end = base+(len(data) if end == -1 else end)
                gaps.append((pc, end, end-pc))
                for addr, size, mnemonic, args in cpu.disasm_lite(data[pc-base:end-base], pc):
                    emit(addr, addr+size, 'unknown', mnemonic+' '+args)
            pc = end

    entries = [(target, source, kind) for source, target, kind in edges
               if kind.startswith('task ') or kind in ('vector', 'table', 'boot continuation',
                           'input handler', 'effect continuation', 'airborne callback',
                           'menu draw', 'menu action', 'scene object', 'scene continuation',
                           'scene phase', 'referee phase', 'selection phase', 'selection return',
                           'save style', 'gait callback', 'scroll callback', 'credit command',
                           'credit return', 'jsr', 'bsr')]
    for suffix, header, rows in (
        ('entries', ('entry', 'referenced_by', 'kind'), entries),
        ('edges', ('source', 'target', 'kind'), edges),
        ('open', ('pc', 'reason', 'instruction'), issues),
        ('gaps', ('start', 'end_exclusive', 'bytes'), gaps),
    ):
        with out.with_suffix('.'+suffix+'.csv').open('w', newline='') as stream:
            writer = csv.writer(stream)
            writer.writerow(header)
            for a, b, c in sorted(rows):
                writer.writerow((f'{a:06x}', b if suffix == 'open' else f'{b:06x}', c))
    with out.with_suffix('.branches.csv').open('w', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(('cpu', 'pc', 'route', 'target'))
        for pc, route, target in sorted(branches):
            writer.writerow((out.name, f'{pc:06X}', route, target))
    print(out.name, len(data), 'bytes,', len(instructions), 'flow instructions,',
          len(issues), 'open sites,', len(gaps), 'unclassified ranges')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rom', type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    audio = 'taito_en:audiocpu'
    regions, ends = load_regions(args.rom, 'maincpu', audio)
    analyze(bytes(regions['maincpu'][:ends['maincpu']]), 0, cs.CS_MODE_M68K_020,
            48, MAIN_TABLES, args.out/'main')
    # Taito Ensoniq: first two 128 KiB banks at reset, not the region's load offset.
    analyze(bytes(regions[audio][0x100000:ends[audio]]), 0xc00000, cs.CS_MODE_M68K_000,
            77, {}, args.out/'sound')
