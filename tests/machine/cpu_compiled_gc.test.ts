import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPILED_BLOCK_THRESHOLD, CompiledBlockExit, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { type CPU, CpuRunKind, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { GcPhase } from '../../machine/ts/machine/cpu/gc_heap';
import { GC_COLOR_OFFSET, GC_RECORD_LINK, GC_RECORD_SHIFT } from '../../machine/ts/machine/cpu/gc_object';
import { ValueTag, isNil, valueBool, valueInteger, valueNil, valueString, valueTable } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_MASK } from '../../machine/ts/machine/memory/mapped_page';
import { RamHistory } from '../../machine/ts/machine/runtime/history/ram_history';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { RAM_RECORD_WORD_MASK } from '../../machine/ts/spec/bmsx/memory_map';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';

const markPasses = [['Mark', GcPhase.Mark], ['MarkAgain', GcPhase.MarkAgain]] as const;

function color(cpu: CPU, record: number): number {
	return cpu.memory.readRamRecordByte(record + GC_COLOR_OFFSET);
}

function reachBlackOwner(cpu: CPU, record: number, phase: GcPhase): void {
	for (let step = 0; step < 4096 && (cpu.gc.phase() !== phase || color(cpu, record) !== 3); ++step)
		cpu.gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1);
	assert.equal(cpu.gc.phase(), phase);
	assert.equal(color(cpu, record), 3, 'the real collector has finished tracing the receiver');
}

function finishCollection(cpu: CPU): void {
	for (let step = 0; step < 64 && cpu.gc.active(); ++step) cpu.gc.step();
	assert.equal(cpu.gc.phase(), GcPhase.Pause);
}

function tableWriter(array: boolean, dynamic: boolean, weak = false) {
	const store = dynamic ? OpCode.SETT : array ? OpCode.SETI : OpCode.SETFIELD;
	const keyOperand = dynamic ? 3 : array ? 1 : 0;
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, store, 0, keyOperand, 1);
	writeInstruction(text, 1, store, 0, keyOperand, 2);
	writeInstruction(text, 2, OpCode.LOADNIL, 1, 2, 0);
	writeInstruction(text, 3, OpCode.K1, 4, 0, 0);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	const image = linkRawTestSystemBlua32({ text, constants: ['held'],
		functions: [{ firstWord: 0, wordCount: 5, maxStack: 8 }] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const frame = cpu.rootThread.currentFrame!, gc = cpu.gc, tables = gc.tables;
	const receiver = cpu.createTable(array ? 1 : 0, array ? 0 : 1), key = cpu.stringPool.find('held')!;
	if (array) tables.setInteger(receiver, 1, valueInteger(17));
	else tables.setStringKey(receiver, key, valueInteger(17));
	if (weak) {
		const meta = cpu.createTable(0, 1);
		tables.setStringKey(meta, cpu.stringPool.intern('__mode'), valueString(cpu.stringPool.intern('v')));
		tables.setMetatableAddress(receiver, meta);
	}
	frame.registers.setTable(0, receiver);
	frame.registers.set(3, array ? valueInteger(1) : valueString(key));
	const cycles = 2 * BASE_CYCLES[store] + BASE_CYCLES[OpCode.LOADNIL] + BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.JMP];
	for (let visit = 0; visit <= COMPILED_BLOCK_THRESHOLD; ++visit) {
		frame.registers.setInteger(1, 9); frame.registers.setInteger(2, 17);
		assert.equal(cpu.runUntilDepth(0, cycles), RunResult.Yielded);
	}
	const pc = image.image.functions[0].codeAddress, page = frame.decodedPage!;
	assert.equal(frame.pc, pc);
	const block = page.compiledBlocks!.entries[(pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]!;
	assert.ok(block);
	const execution: { calls: number; exits: CompiledBlockExit[] } = { calls: 0, exits: [] };
	const execute = block.region.execute;
	Object.defineProperty(block.region, 'execute', { value: (...args: Parameters<typeof execute>) => {
		++execution.calls;
		const result = execute(...args);
		execution.exits.push(block.region.exits[result].exit);
		return result;
	} });
	const read = () => array ? tables.getInteger(receiver, 1) : tables.getStringKey(receiver, key);
	return { cpu, memory, frame, gc, tables, receiver, cycles, execution, read };
}

for (const [phaseName, phase] of markPasses) for (const array of [false, true]) for (const dynamic of [false, true]) {
	test(`compiled ${array ? 'array' : 'field'} overwrites retain references in ${phaseName} (dynamic=${dynamic})`, () => {
		const f = tableWriter(array, dynamic), { cpu, gc, memory, frame, receiver } = f;
		const first = cpu.createTable(1), last = cpu.createTable(1), descendant = cpu.createTable();
		f.tables.setInteger(last, 1, valueTable(descendant));
		reachBlackOwner(cpu, receiver, phase);
		for (const record of [first, last, descendant]) assert.equal(gc.isAlive(record), false);
		frame.registers.setTable(1, first); frame.registers.setTable(2, last);
		const changed = memory.readRamRecordWord(gc.changedHeadOffset());
		const archive = new RamHistory(); archive.start(memory);
		const before = archive.capture(memory, null);
		const occupied = cpu.heapAllocator.occupiedBytes();
		assert.equal(cpu.runUntilDepth(0, f.cycles), RunResult.Yielded);
		assert.ok(f.execution.calls > 0, 'the actual CPU grant executes generated stores during marking');
		assert.deepEqual(f.execution.exits, [CompiledBlockExit.Continue], 'both barriers return into the generated suffix');
		assert.equal(gc.phase(), phase, 'returning barriers neither advance GC nor allocate');
		assert.equal(cpu.heapAllocator.occupiedBytes(), occupied);
		assert.equal(f.read(), valueTable(last));
		assert.equal(frame.registers.getTag(1), ValueTag.Nil); assert.equal(frame.registers.getTag(2), ValueTag.Nil);
		assert.equal(frame.registers.get(4), valueInteger(1));
		if (phase === GcPhase.MarkAgain) {
			assert.equal(color(cpu, receiver), 3, 'a strong receiver stays black in the second pass');
			assert.equal(memory.readRamRecordWord(gc.changedHeadOffset()), changed);
			assert.equal(gc.isAlive(first), true);
			assert.equal(gc.isAlive(last), true, 'the second history-admitted write still publishes its own edge');
			assert.equal(gc.isAlive(descendant), false, 'the barrier queues the object without tracing its graph');
		} else {
			assert.equal(color(cpu, receiver), 2);
			assert.equal(memory.readRamRecordWord(gc.changedHeadOffset()), (receiver & RAM_RECORD_WORD_MASK) >>> GC_RECORD_SHIFT);
			assert.equal(memory.readRamRecordWord(receiver + GC_RECORD_LINK), changed, 'repeated writes do not enqueue the same gray owner twice');
		}
		const after = archive.capture(memory, before);
		archive.restore(memory, after, before);
		assert.equal(f.read(), valueInteger(17));
		assert.equal(color(cpu, receiver), 3);
		assert.equal(memory.readRamRecordWord(gc.changedHeadOffset()), changed);
		assert.equal(gc.isAlive(last), false, 'history restores collector lanes as well as payloads');
		archive.restore(memory, before, after);
		finishCollection(cpu);
		assert.equal(f.read(), valueTable(last));
		assert.equal(gc.tableRecordAddress(last), last);
		assert.equal(gc.tableRecordAddress(descendant), descendant, 'only the table edge roots the descendant after the generated registers are cleared');
	});
}

for (const [phaseName, phase] of markPasses) for (const array of [false, true]) {
	test(`compiled weak ${array ? 'array' : 'field'} writes keep weak reachability in ${phaseName}`, () => {
		const f = tableWriter(array, false, true), { cpu, gc, frame, receiver } = f;
		const first = cpu.createTable(), last = cpu.createTable();
		reachBlackOwner(cpu, receiver, phase);
		frame.registers.setTable(1, first); frame.registers.setTable(2, last);
		assert.equal(cpu.runUntilDepth(0, f.cycles), RunResult.Yielded);
		assert.ok(f.execution.calls > 0);
		assert.deepEqual(f.execution.exits, [CompiledBlockExit.Continue]);
		assert.equal(color(cpu, receiver), 2, 'metatabled owners keep the backward barrier');
		assert.equal(gc.isAlive(first), false); assert.equal(gc.isAlive(last), false);
		finishCollection(cpu);
		assert.ok(isNil(f.read()), 'weak values are cleared after generated sources cease to be roots');
		assert.equal(gc.tableRecordAddress(first), 0); assert.equal(gc.tableRecordAddress(last), 0);
	});
}

test('a repeated generated string write credits each MarkAgain edge before the history boundary', () => {
	const f = tableWriter(false, false), { cpu, frame, receiver } = f;
	const first = cpu.stringPool.intern('first late generated string'), last = cpu.stringPool.intern('second late generated string');
	reachBlackOwner(cpu, receiver, GcPhase.MarkAgain);
	frame.registers.setString(1, first); frame.registers.setString(2, last);
	assert.equal(cpu.runUntilDepth(0, f.cycles), RunResult.Yielded);
	assert.ok(f.execution.calls > 0);
	assert.equal(cpu.stringPool.takeMarkWork(), 0, 'no host-only mark credit survives the generated store');
	finishCollection(cpu);
	assert.equal(cpu.stringPool.find('first late generated string'), first);
	assert.equal(cpu.stringPool.find('second late generated string'), last);
	assert.equal(f.read(), valueString(last));
});

const allocatingCases: readonly (readonly [string, GcPhase, boolean?, boolean?])[] = [...markPasses, ['Atomic', GcPhase.Atomic],
	['scheduled Atomic', GcPhase.Atomic, true], ['scalar scheduled Atomic', GcPhase.Atomic, true, true]];
for (const [phaseName, afterHelper, scheduled, interpreted] of allocatingCases) {
	test(`an allocating compiled helper admits its generated continuation according to ${phaseName}`, () => {
		const text = new Uint8Array(10 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.MOV, 1, 9, 0);
		writeInstruction(text, 1, OpCode.LOADNIL, 9, 1, 0);
		writeInstruction(text, 2, OpCode.NEWT, 2, 0, 0);
		writeInstruction(text, 3, OpCode.SETI, 0, 1, 1);
		writeInstruction(text, 4, OpCode.LOADNIL, 1, 1, 0);
		writeInstruction(text, 5, OpCode.LOADNIL, 2, 1, 0);
		writeInstruction(text, 6, OpCode.K1, 4, 0, 0);
		writeInstruction(text, 7, OpCode.JMPIF, 5, 0, 1);
		writeInstruction(text, 8, OpCode.JMP, 0, 63, 55, 255);
		writeInstruction(text, 9, OpCode.HALT, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 10, maxStack: 12 }] });
		const { cpu, memory } = createTestSystemCpu(image, interpreted ? CpuExecutionBackend.Interpreter : CpuExecutionBackend.JavaScript), gc = cpu.gc;
		const frame = cpu.rootThread.currentFrame!, receiver = cpu.createTable(2);
		frame.registers.setTable(0, receiver);
		const cycles = BASE_CYCLES[OpCode.MOV] + 3 * BASE_CYCLES[OpCode.LOADNIL] + BASE_CYCLES[OpCode.NEWT]
			+ BASE_CYCLES[OpCode.SETI] + BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.JMPIF] + BASE_CYCLES[OpCode.JMP];
		for (let visit = 0; visit <= COMPILED_BLOCK_THRESHOLD; ++visit) {
			frame.registers.setInteger(9, 17);
			assert.equal(cpu.runUntilDepth(0, cycles), RunResult.Yielded);
		}
		const page = frame.decodedPage!;
		const calls: { phase: GcPhase; exit: CompiledBlockExit }[] = [];
		if (!interpreted) for (const region of new Set(page.compiledBlocks!.entries.flatMap(block => block === null ? [] : [block.region]))) {
			const execute = region.execute;
			Object.defineProperty(region, 'execute', { value: (...args: Parameters<typeof execute>) => {
				const phase = gc.phase(), result = execute(...args);
				calls.push({ phase, exit: region.exits[result].exit });
				return result;
			} });
		}
		const child = cpu.createTable(1), descendant = cpu.createTable();
		gc.tables.setInteger(child, 1, valueTable(descendant));
		if (afterHelper === GcPhase.Mark) {
			frame.registers.setTable(7, cpu.createTable(32768));
		} else {
			const pending = afterHelper === GcPhase.MarkAgain ? cpu.createTable(32768) : 0;
			reachBlackOwner(cpu, receiver, GcPhase.MarkAgain);
			if (pending !== 0) gc.tables.setInteger(receiver, 2, valueTable(pending));
		}
		frame.registers.setTable(9, child);
		frame.registers.set(5, valueBool(true));
		frame.registers.setNil(4);
		cpu.luaHeap.setCollectionTarget(cpu.luaHeap.usedBytes());
		assert.equal(cpu.runUntilDepth(0, 10_000, cpu.rootThread.address, scheduled ? CpuRunKind.Scheduled : CpuRunKind.Direct),
			scheduled ? RunResult.Yielded : RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		const publishedPhase = afterHelper === GcPhase.Atomic && !scheduled ? GcPhase.Sweep : afterHelper;
		assert.equal(gc.phase(), publishedPhase, 'direct calls finish pending remark before continuing; scheduled grants publish it');
		if (!interpreted) assert.equal(calls[0].exit, CompiledBlockExit.AllocateTable, 'the dirty prefix reaches the shared allocating helper');
		if (scheduled) {
			assert.equal(calls.length, interpreted ? 0 : 1, 'Atomic blocks generated reentry after the published helper boundary');
			assert.equal(gc.nativeGrantAllowed(), false);
		} else {
			assert.ok(calls.slice(1).some(call => call.phase === publishedPhase), 'the warm suffix resumes in generated code after the assist');
			assert.equal(gc.nativeGrantAllowed(), true);
		}
		if (scheduled) {
			const credit = 10_000 - BASE_CYCLES[OpCode.MOV] - BASE_CYCLES[OpCode.LOADNIL] - BASE_CYCLES[OpCode.NEWT];
			assert.equal(frame.pc, image.image.header.textAddress + 3 * INSTRUCTION_BYTES);
			assert.equal(frame.registers.getTag(4), ValueTag.Nil);
			while (gc.finalMarkPending()) gc.stepFinalMark();
			assert.equal(cpu.instructionBudgetRemaining, credit, 'maintenance spends no guest credit');
			assert.equal(cpu.runUntilDepth(0, credit, cpu.rootThread.address, CpuRunKind.Scheduled), RunResult.Halted);
		}
		assert.equal(frame.registers.get(4), valueInteger(1));
		for (const slot of [1, 2, 9]) assert.equal(frame.registers.getTag(slot), ValueTag.Nil);
		assert.equal(gc.tables.getInteger(receiver, 1), valueTable(child));
		assert.ok(cpu.instructionBudgetRemaining > 0, 'admission was decided by the phase, not an exhausted grant');
		finishCollection(cpu);
		assert.equal(gc.tableRecordAddress(child), child);
		assert.equal(gc.tableRecordAddress(descendant), descendant, 'the published helper roots and later table barrier preserve the moved value');
		assert.equal(memory.readRamRecordByte(receiver + GC_COLOR_OFFSET), gc.white());
	});
}
