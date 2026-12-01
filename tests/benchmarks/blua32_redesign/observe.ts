import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CPU, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { ALL_EXECUTION_DOMAINS_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { MemoryAccessKind } from '../../../machine/ts/spec/blua32/memory_access_kind';
import { RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import type { Blua32ImageLayout } from '../../../toolchain/ts/rompack/blua32_image';
import { blua32InlineCallSitesAtPc, type Blua32SymbolsImage } from '../../../toolchain/ts/rompack/blua32_symbols';
import { decodeBlua32InstructionAtPc, type DecodedInstruction } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { OPCODE_NAMES } from '../../../toolchain/ts/lua/opcode_metadata';
import { stockHeapManagementOffset, STOCK_ARENA_OCCUPIED_OFFSET } from '../../../toolchain/ts/firmware/stock_heap_layout';
import { readSoftwareStack } from '../../../ide/runtime/stack_trace';
import type { Blua32InstalledMedia } from '../../../ide/runtime/sources';

export type Image = { domain: -1 | 0; layout: Blua32ImageLayout; symbols: Blua32SymbolsImage };
type Count = { instructions: number; cycles: number };
const count = (): Count => ({ instructions: 0, cycles: 0 });
const normalized = (path: string) => path.replace(/\.lua$/, '');
const isReference = (tag: number) => tag === 5 || tag === 6 || tag === 7 || tag === 9 || tag === 13 || tag === 14;
function category(path: string): string {
  if (/kernel\/gc_(root|operand|stopped|stack_map|thread_trace)/.test(path) || path === 'kernel/root_activation') return 'gc.roots';
  if (/kernel\/gc_(table_trace|table_head|managed_trace|capture_trace|trace)$/.test(path)) return 'gc.trace';
  if (path === 'kernel/gc_mark') return 'gc.marker';
  if (/kernel\/gc_(remark|atomic|weak|table_mode)/.test(path)) return 'gc.remark_weak';
  if (path === 'kernel/gc_strings') return 'gc.string_mark_and_sweep';
  if (/kernel\/gc_(objects|sweep)/.test(path)) return 'gc.sweep';
  if (path === 'kernel/gc_barrier') return 'gc.barrier';
  if (/kernel\/(gc_|heap_admission)/.test(path)) return 'gc.pacing_dispatch';
  if (/kernel\/dlmalloc/.test(path)) return 'allocator';
  if (/kernel\/(table_|bios_table|rawset)/.test(path)) return 'table';
  if (path.startsWith('kernel/')) return 'firmware.other';
  if (path.startsWith('cartlib/')) return 'cartlib';
  return 'program_and_library';
}
type Instruction = {
  decoded: DecodedInstruction; path: string; line: number; text: string; owner: string; entry: boolean;
  bytes: number; category: string; marker: boolean; store: boolean; load: boolean; image: Image;
};

/** Observes the ordinary CPU hook and guest RAM. Never changes guest state, roots, policy or code. */
export function observe(cpu: CPU, images: Image[], phaseAddress: number, entryPath: string,
  source: string, names: string[], extraSnapshots: () => unknown = () => undefined) {
  const memory = cpu.memory, management = stockHeapManagementOffset(memory), control = management + 0x344;
  const word = (offset: number) => memory.readRamRecordWord(offset);
  const byte = (offset: number) => memory.readRamRecordByte(offset);
  const lines = source.split('\n');
  const markers = new Set(lines.flatMap((line, i) => /^\*phase = \d+$/.test(line) ? [i + 1] : []));
  const linePhases = lines.map(() => 0);
  let lexicalPhase = 0;
  lines.forEach((line, i) => { const match = /^\*phase = (\d+)$/.exec(line); if (match) lexicalPhase = +match[1]; linePhases[i] = lexicalPhase; });
  const sourceLines = new Map<string, string[]>([[normalized(entryPath), lines]]);
  const attached = images.map(image => ({ layout: image.layout, symbols: image.symbols,
    sourceContextId: `probe:${image.domain}`, sources: new Map(), globalRegisterFileByName: new Map() }));
  const stackMedia: Blua32InstalledMedia = {
    system: attached[images.findIndex(image => image.domain === -1)],
    cartridgeSlots: [attached[images.findIndex(image => image.domain === 0)] ?? null, null],
  };
  const infoByDomain = new Map<number, Map<number, Instruction>>();
  const staticSourceBytes = names.map(() => 0);
  for (const image of images) {
    const instructions = new Map<number, Instruction>();
    image.layout.functions.forEach((fn, owner) => {
      for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
        const decoded = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
        const range = image.symbols.metadata.debugRanges[(pc - image.layout.header.textAddress) / 4];
        const path = normalized(range?.path ?? 'unmapped'), line = range?.start.line ?? 0;
        if (!sourceLines.has(path) && path.startsWith('kernel/')) sourceLines.set(path, readFileSync(`machine/bios/${path}.lua`, 'utf8').split('\n'));
        const bytes = decoded.pc + 4 - pc, marker = path === normalized(entryPath) && markers.has(line);
        if (path === normalized(entryPath) && !marker) staticSourceBytes[linePhases[line - 1] ?? 0] += bytes;
        instructions.set(pc, { decoded, path, line, text: sourceLines.get(path)?.[line - 1] ?? '',
          owner: image.symbols.metadata.functionIds[owner], entry: pc === fn.codeAddress, bytes,
          category: category(path), marker,
          store: [OpCode.STORE_MEM, OpCode.STORE_MEM_D, OpCode.STORE_PAIR, OpCode.STORE_MEM_WORDS, OpCode.STORE_MEM_WORDS_D].includes(decoded.op),
          load: decoded.op === OpCode.LOAD_MEM || decoded.op === OpCode.LOAD_MEM_D, image });
        pc += bytes;
      }
    });
    infoByDomain.set(image.domain, instructions);
  }
  const anchorPredicates: Record<string, (i: Instruction) => boolean> = {
    arraySlot: i => i.load && i.path === 'kernel/gc_table_trace' && i.decoded.c === MemoryAccessKind.U8 && i.text.includes('array_tags[slot]'),
    hashTagPair: i => i.load && i.path === 'kernel/gc_table_trace' && i.decoded.c === MemoryAccessKind.U8 && i.text.includes('tags[key], tags[value]'),
    referenceMark: i => i.load && i.path === 'kernel/gc_mark' && i.text.includes('local header<const> = *record'),
    ramStringMark: i => i.load && i.path === 'kernel/gc_strings' && i.decoded.c === MemoryAccessKind.U8 && i.text.includes('(*mark_byte & string_gc_epoch_mask) == epoch then return 0'),
    objectSweep: i => i.load && i.path === 'kernel/gc_objects' && i.text.includes('local header<const> = *header_word'),
    objectPop: i => i.store && i.path === 'kernel/gc_capture_trace' && i.text.includes('*head = packed & gray_index_mask'),
    objectPublish: i => i.store && i.path === 'kernel/gc_control' && i.text.includes('state.object_head = address'),
    allocation: i => i.store && i.path === 'kernel/dlmalloc' && i.text.includes('s.occupied + (head & ~flags)'),
    free: i => i.store && i.path === 'kernel/dlmalloc' && i.text.includes('s.occupied - size'),
    captureMark: i => i.load && i.path === 'kernel/gc_capture_trace' && i.decoded.c === MemoryAccessKind.U8 && i.text.includes('unmarked(control, record.color)'),
    openCapture: i => i.load && i.path === 'kernel/gc_capture_trace' && i.decoded.c === MemoryAccessKind.U8 && i.text.includes('unmarked(control, cell.color)'),
    fixedFrameRoot: i => i.load && i.path === 'kernel/gc_stack_map' && i.decoded.c === MemoryAccessKind.U16LE && i.text.includes('local root<const> = roots[index]'),
  };
  const allInstructions = [...infoByDomain.values()].flatMap(map => [...map.values()]);
  // The active production tracer handles both managed kinds. Classification is
  // the executed immutable descriptor load, never a host guessed object shape.
  anchorPredicates.managedKind=i=>i.load&&i.path==='kernel/gc_managed_trace'
    &&i.text.includes('array<const> = descriptor.kind');
  anchorPredicates.managedEdge=i=>i.load&&i.path==='kernel/gc_managed_trace'
    &&i.decoded.c===MemoryAccessKind.U8&&i.text.includes('local tag = edge.kind');
  anchorPredicates.managedValueTag=i=>i.load&&i.path==='kernel/gc_managed_trace'&&i.text.includes('tag = value[1]');
  anchorPredicates.managedPayload=i=>i.load&&i.path==='kernel/gc_managed_trace'&&i.text.includes('local payload<const> = value[0]');
  const anchors = Object.fromEntries(Object.entries(anchorPredicates).map(([name, matches]) => {
    const sites = allInstructions.filter(matches).map(i => ({ domain:i.image.domain, pc:i.decoded.pc,
      path:i.path, line:i.line, opcode:OPCODE_NAMES[i.decoded.op] }));
    assert.ok(sites.length > 0, `required measurement anchor disappeared: ${name}`);
    return [name, sites];
  }));
  const phases = names.map(name => ({ name, raw: count(), markers: count(), categories: new Map<string, Count>(),
    functions: new Map<string, Count & { entries: number }>(), opcodes: new Map<string, number>(), footprint: new Map<string, number>(),
    allocation: { allocations: 0, allocatedBytes: 0, frees: 0, freedBytes: 0, resizes: 0, resizedBytes: 0 },
    objects: {} as Record<string, { count: number; objectBytes: number; backings: number; backingBytes: number; declaredBodyBytes: number }>,
    constructors: new Map<string, { allocations: number; allocatedBytes: number; objects: number; objectBytes: number; backings: number; backingBytes: number }>(),
    tracing: { arraySlots: 0, hashTagLoads: 0, liveHashSlots: 0, referenceTagsInLiveTableSlots: 0,
      referenceMarkAttempts: 0, ramStringMarkVisits: 0, captureCellMarkAttempts: 0, openCaptureSlotVisits: 0,
      fixedFrameRootEntries: 0, sweepObjectVisits: 0, objectPops: 0, rescans: 0,
      recordEdges: 0, recordValueTagWords: 0, recordPayloadWords: 0,
      arrayEdges: 0, arrayValueTagWords: 0, arrayPayloadWords: 0, arrayObjectPops: 0, scalarArrayPops: 0 },
    peakPhysicalBytes: 0, peakLogicalBytes: 0,
  }));
  const snapshot = () => ({ phase: byte(control), logicalBytes: word(management + 0x3f0),
    physicalBytes: word(management + STOCK_ARENA_OCCUPIED_OFFSET), capacityBytes: RAM_BASE + management - memory.ramBusEnd(),
    freeBytes: RAM_BASE + management - memory.ramBusEnd() - word(management + STOCK_ARENA_OCCUPIED_OFFSET),
    objects: word(control + 0x70), targetBytes: word(management + 0x340), ...{ observations: extraSnapshots() } });
  const boundaries: { phase: number; name: string; heap: ReturnType<typeof snapshot> }[] = [];
  const transitions: { from: number; to: number; phase: number; cycles: number; triggerKind: string; trigger: string[]; heap: ReturnType<typeof snapshot> }[] = [];
  const stack = () => readSoftwareStack(memory, stackMedia, cpu.activeCartridgeSlot(), cpu.pc,
    cpu.backingAddress, cpu.registerBase + cpu.registers.capacity(), cpu.registerBase);
  const stackSources = () => stack().reverse().flatMap(frame => {
    const image = frame.toolingImage;
    const range = image.symbols!.metadata.debugRanges[(frame.tracePc - image.layout.header.textAddress) / 4];
    const inlined = blua32InlineCallSitesAtPc(image.symbols!, image.layout.header.textAddress, frame.tracePc);
    return [`${normalized(range?.path ?? 'unmapped')}:${range?.start.line ?? 0}`,
      ...inlined.slice().reverse().map(site => `${normalized(site.callRange.path)}:${site.callRange.start.line}`)];
  });
  const origin = () => stackSources().find(path => !path.startsWith('kernel/')) ?? 'firmware-no-source-caller';
  const constructor = (p: typeof phases[number], key: string) => {
    let c = p.constructors.get(key);
    if (!c) { c = { allocations: 0, allocatedBytes: 0, objects: 0, objectBytes: 0, backings: 0, backingBytes: 0 }; p.constructors.set(key, c); }
    return c;
  };
  let previous: { info: Instruction; phase: number; budget: number } | undefined;
  let totalCycles = 0, currentPhase = -1, gcPhase = byte(control), physical = word(management + STOCK_ARENA_OCCUPIED_OFFSET);
  let hashKeyTag: number | undefined;
  let managedTraceKind = 0;
  const seenInEpoch = new Set<number>();
  const flush = () => {
    if (!previous) return;
    const {info, phase, budget} = previous, p = phases[phase];
    const cycles = budget - cpu.instructionBudgetRemaining;
    previous = undefined;
    if (cycles === 0) return; // stopped before executing or a decoder-only retry
    assert.ok(cycles > 0);
    totalCycles += cycles; p.raw.instructions++; p.raw.cycles += cycles;
    if (info.marker) { p.markers.instructions++; p.markers.cycles += cycles; }
    else {
      const cat = p.categories.get(info.category) ?? count(); cat.instructions++; cat.cycles += cycles; p.categories.set(info.category, cat);
      const fn = p.functions.get(info.owner) ?? { ...count(), entries: 0 }; fn.instructions++; fn.cycles += cycles; if (info.entry) fn.entries++; p.functions.set(info.owner, fn);
      const op = OPCODE_NAMES[info.decoded.op]; p.opcodes.set(op, (p.opcodes.get(op) ?? 0) + 1);
      p.footprint.set(`${info.image.domain}:${info.decoded.pc}`, info.bytes);
    }
    if (info.load && info.path === 'kernel/gc_table_trace' && info.decoded.c === MemoryAccessKind.U8) {
      const tag = cpu.registers.readWord(info.decoded.a);
      if (info.text.includes('array_tags[slot]')) { p.tracing.arraySlots++; if (isReference(tag)) p.tracing.referenceTagsInLiveTableSlots++; }
      if (info.text.includes('tags[key], tags[value]')) {
        p.tracing.hashTagLoads++;
        if (hashKeyTag === undefined) hashKeyTag = tag;
        else { if (hashKeyTag !== 0 && tag !== 0) { p.tracing.liveHashSlots++; p.tracing.referenceTagsInLiveTableSlots += +isReference(hashKeyTag) + +isReference(tag); } hashKeyTag = undefined; }
      }
    }
    if (info.load && info.path === 'kernel/gc_mark' && info.text.includes('local header<const> = *record')) p.tracing.referenceMarkAttempts++;
    if (info.load && info.path === 'kernel/gc_strings' && info.decoded.c === MemoryAccessKind.U8 && info.text.includes('(*mark_byte & string_gc_epoch_mask) == epoch then return 0')) p.tracing.ramStringMarkVisits++;
    if (info.load && info.path === 'kernel/gc_objects' && info.text.includes('local header<const> = *header_word')) p.tracing.sweepObjectVisits++;
    if (anchorPredicates.captureMark(info)) p.tracing.captureCellMarkAttempts++;
    if (anchorPredicates.openCapture(info)) p.tracing.openCaptureSlotVisits++;
    if (anchorPredicates.fixedFrameRoot(info)) p.tracing.fixedFrameRootEntries++;
    if (anchorPredicates.managedKind(info)) {
      managedTraceKind = cpu.registers.readWord(info.decoded.a);
      assert.ok(managedTraceKind === 1 || managedTraceKind === 2, 'admitted managed descriptor kind');
    }
    if (anchorPredicates.managedEdge(info)) {
      if (managedTraceKind === 2) p.tracing.arrayEdges++; else p.tracing.recordEdges++;
    }
    if (anchorPredicates.managedValueTag(info)) {
      if (managedTraceKind === 2) p.tracing.arrayValueTagWords++; else p.tracing.recordValueTagWords++;
    }
    if (anchorPredicates.managedPayload(info)) {
      if (managedTraceKind === 2) p.tracing.arrayPayloadWords++; else p.tracing.recordPayloadWords++;
    }
    if (!info.store || !info.path.startsWith('kernel/')) return;
    if (info.path === 'kernel/dlmalloc') {
      const next = word(management + STOCK_ARENA_OCCUPIED_OFFSET), delta = next - physical;
      if (delta !== 0) {
        if (info.text.includes('s.occupied + (head & ~flags)')) {
          p.allocation.allocations++; p.allocation.allocatedBytes += delta;
          const c = constructor(p, origin()); c.allocations++; c.allocatedBytes += delta;
        } else if (info.text.includes('s.occupied - size')) { p.allocation.frees++; p.allocation.freedBytes -= delta; }
        else { p.allocation.resizes++; p.allocation.resizedBytes += delta; }
        physical = next;
      }
    }
    const logical = word(management + 0x3f0);
    p.peakPhysicalBytes = Math.max(p.peakPhysicalBytes, physical); p.peakLogicalBytes = Math.max(p.peakLogicalBytes, logical);
    if (info.path === 'kernel/gc_control') {
      const next = word(control + 0x6c);
      if (info.text.includes('state.object_head = address')) {
        const kind = byte(next), objectBytes = word(next - 12) & ~7;
        let backingBytes = 0, backings = 0;
        const backingOffsets = kind === 6 ? [12,32] : kind === 4 ? [20] : [];
        for (const offset of backingOffsets) { const backing = word(next + offset); if (backing) { backings++; backingBytes += word(backing - 4) & ~7; } }
        const o = p.objects[kind] ??= { count: 0, objectBytes: 0, backings: 0, backingBytes: 0, declaredBodyBytes: 0 };
        o.count++; o.objectBytes += objectBytes; o.backings += backings; o.backingBytes += backingBytes;
        if(kind===13 || kind===14){
          const descriptor=word(next+8);
          o.declaredBodyBytes+=kind===13 ? memory.readMappedWord(descriptor+4)
            : Math.ceil((16 + word(next+12) * memory.readMappedWord(descriptor+12))/8)*8;
        }
        const c = constructor(p, origin()); c.objects++; c.objectBytes += objectBytes; c.backings += backings; c.backingBytes += backingBytes;
      }
    }
    const nextPhase = byte(control);
    if (nextPhase !== gcPhase) {
      if (gcPhase === 0 && nextPhase === 1) seenInEpoch.clear();
      const trigger = stackSources();
      const bridgeTriggers: Record<number,string> = {88:'vblank-maintenance',96:'allocation-assist-continuation',
        98:'allocation-atomic',100:'allocation-recovery',109:'explicit-step',111:'explicit-full-quantum'};
      const bridge = trigger.find(s => s.startsWith('kernel/exception_bridge:'));
      const triggerKind = bridge ? bridgeTriggers[+bridge.split(':')[1]] ?? 'unclassified-bridge' :
        trigger.includes('kernel/allocate_record:84') ? 'logical-debt-allocation-assist' : 'direct-collector';
      transitions.push({ from: gcPhase, to: nextPhase, phase, cycles: totalCycles, triggerKind, trigger, heap: snapshot() });
      gcPhase = nextPhase;
    }
    // The pop owns one admitted object visit; cursor resumes are not additional objects.
    if (info.path === 'kernel/gc_capture_trace' && info.text.includes('*head = packed & gray_index_mask')) {
      p.tracing.objectPops++;
      const popped = previousTraceHead;
      const object = popped << 3; // the gray head stores an eight-byte heap index
      if (byte(object) === 14) {
        p.tracing.arrayObjectPops++;
        if (memory.readMappedWord(word(object + 8) + 16) === 0) p.tracing.scalarArrayPops++;
      }
      if (seenInEpoch.has(popped)) p.tracing.rescans++; else seenInEpoch.add(popped);
    }
    previousTraceHead = word(control + 4);
  };
  let previousTraceHead = word(control + 4);
  cpu.setExecutionHook((domain, pc) => {
    flush();
    const phase = word(phaseAddress);
    assert.ok(phase < names.length, `unknown phase ${phase}`);
    if (phase !== currentPhase) {
      currentPhase = phase; boundaries.push({phase, name:names[phase], heap:snapshot()});
      phases[phase].peakPhysicalBytes = physical;
      phases[phase].peakLogicalBytes = word(management + 0x3f0);
      process.stderr.write(JSON.stringify({phase: names[phase]}) + '\n');
    }
    const info = infoByDomain.get(domain)?.get(pc);
    assert.ok(info, `unmapped executable ${domain}:${pc.toString(16)}`);
    previous = {info, phase, budget: cpu.instructionBudgetRemaining};
    return false;
  }, ALL_EXECUTION_DOMAINS_MASK, 0);
  const start = performance.now();
  let outcome = RunResult.Yielded, grantedCycles = 0;
  for (let slice = 0; outcome === RunResult.Yielded && slice < 2000; ++slice) {
    outcome = cpu.run(1_000_000); flush();
    grantedCycles += 1_000_000 - cpu.instructionBudgetRemaining;
  }
  cpu.setExecutionHook(null, 0, 0);
  assert.equal(outcome, RunResult.Halted, `workload did not finish in ${grantedCycles} cycles`);
  assert.equal(cpu.captureRuntimeState().hardHalted, false);
  assert.equal(cpu.captureRuntimeState().exceptionActive, false);
  assert.equal(totalCycles, grantedCycles, 'hook costs reconcile with every submitted CPU grant');
  assert.equal(hashKeyTag, undefined, 'both key and value tag loads were observed');
  const finalHeap = snapshot();
  assert.deepEqual(boundaries.map(b => b.phase), names.map((_,i) => i), 'each measurement phase executes once in order');
  const serial = phases.map((p, index) => {
    const instructions = p.raw.instructions - p.markers.instructions, cycles = p.raw.cycles - p.markers.cycles;
    assert.equal([...p.categories.values()].reduce((sum, c) => sum + c.cycles, 0), cycles, 'exclusive source categories partition costs');
    assert.equal(p.tracing.hashTagLoads % 2, 0);
    const endHeap = boundaries[index + 1]?.heap ?? finalHeap;
    const netBytes = p.allocation.allocatedBytes - p.allocation.freedBytes + p.allocation.resizedBytes;
    assert.equal(endHeap.physicalBytes - boundaries[index].heap.physicalBytes, netBytes,
      `${p.name}: physical allocator ledger reconciles with RAM`);
    assert.equal([...p.constructors.values()].reduce((s,c) => s+c.allocations,0),p.allocation.allocations);
    assert.equal([...p.constructors.values()].reduce((s,c) => s+c.objects,0),Object.values(p.objects).reduce((s,c) => s+c.count,0));
    return { name:p.name, instructions, cycles, raw:p.raw, markers:p.markers, staticSourceBytes:staticSourceBytes[index],
      executedCodeBytes:[...p.footprint.values()].reduce((a,b)=>a+b,0), categories:Object.fromEntries(p.categories),
      functions:Object.fromEntries(p.functions), opcodes:Object.fromEntries(p.opcodes), allocation:p.allocation, objects:p.objects,
      constructors:Object.fromEntries(p.constructors), tracing:{...p.tracing,hashSlots:p.tracing.hashTagLoads/2},
      peakPhysicalBytes:p.peakPhysicalBytes,peakLogicalBytes:p.peakLogicalBytes };
  });
  return { mode:'instruction-observed', grantCycles:1_000_000, maximumGrants:2000, anchors,
    hostProfiledMs: performance.now() - start, totalCycles, phases:serial, boundaries, finalHeap,
    gc:{starts:transitions.filter(t=>t.from===0&&t.to===1).length,completions:transitions.filter(t=>t.from===5&&t.to===0).length,transitions} };
}
