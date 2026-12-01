import { nativeHeapReference } from '../../helpers/native_heap/reference';
import { readStockGlobalValue } from '../../../toolchain/ts/firmware/stock_global_bank';
import { STOCK_ARENA_OCCUPIED_OFFSET, stockHeapManagementOffset } from '../../../toolchain/ts/firmware/stock_heap_layout';
import { StockStringIndex } from '../../../toolchain/ts/firmware/stock_string_index';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashBytes } from '../../../machine/ts/common/hash';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { GC_COLOR_MASK, GC_COLOR_OFFSET, GC_RECORD_SHIFT, StockTableField } from '../../../toolchain/ts/firmware/stock_object_layout';
import { TableRecords } from '../../../toolchain/ts/firmware/stock_tables';
import { hashCanonicalTableKey } from '../../../toolchain/ts/firmware/stock_table_key';
import { ValueTag, valueInteger, valueNil, valuePayload, valueString, valueTable, valueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { applyRuntimeSaveState, captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../../machine/ts/spec/blua32/memory_access_kind';
import { BASE_CYCLES, OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { IO_IRQ_MASK } from '../../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE, RAM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../../toolchain/ts/lua/compiler';
import { decodeBlua32RomImage } from '../../../toolchain/ts/rompack/blua32_image';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';
import { linkCartBlua32Image } from '../../../toolchain/ts/rompack/blua32_linker';
import { blua32SourceRangeAtPc } from '../../../toolchain/ts/rompack/blua32_symbols';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { parseLuaChunk } from '../../helpers/cpu_test_harness';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';
import { HEAP_GC_CONTROL_OFFSET, HEAP_LOGICAL_OCCUPIED_OFFSET } from '../../helpers/firmware_heap_layout';

const enum CollectorField { Phase = 0, White = 1, TraceHead = 4, ChangedHead = 8, TraceRecord = 0x34, TraceCursor = 0x38, ModeMeta = 0x4c, ModeNode = 0x50 }
const markAgain = 2;
const hashSlots = 4;
const home = (key: number) => hashCanonicalTableKey(valueInteger(key)) & (hashSlots - 1);
const negativeKeys = Array.from({ length: 64 }, (_, i) => -i - 1);
const [anchor, displaced] = negativeKeys.filter(key => home(key) === 0);
const incoming = negativeKeys.find(key => home(key) === 3)!;
const source = `bss command: word
store_subject = {2, edge = 14, [1000000] = false}
store_reference = {}
erase_subject = {41, 42}
-- The nil field requests the four-slot hash lane without claiming a node.
displacement_subject = { [${anchor}] = 11, [${displaced}] = 22, [${incoming}] = nil }
store_key = ${incoming}
local loaded = assert(load('return function(t,k,v) t[k]=v end'))()
local field = assert(load('return function(t,v) t.edge=v end'))()
local sparse = assert(load('return function(t,v) t[1000000.0]=v end'))()
mem[${IO_IRQ_MASK}] = 0
while *command == 0 do halt_until_irq end
local subject, value = store_subject, store_reference
if *command == 1 or *command == 4 then
	subject[1] = value
	return subject[1], #subject
elseif *command >= 11 then
	local hint<const>: *word = blua32.payload(subject) + ${StockTableField.LengthHint}
	*hint = 999999
	local key = 1000000
	if *command == 13 then key = 1000000.0 end
	if *command == 12 then sparse(subject, value) else loaded(subject, key, value) end
	local stored, raised = subject[1000000], *hint
	if *command == 12 then sparse(subject, nil) else loaded(subject, key, nil) end
	return stored, raised, *hint
elseif *command >= 9 then
	loaded(subject, 'edge', value)
	return subject.edge, #subject
elseif *command >= 7 then
	field(subject, value)
	return subject.edge, #subject
elseif *command >= 5 then
	loaded(subject, 1, value)
	return subject[1], #subject
elseif *command == 2 then
	subject[1] = *command + 59
	subject[1] = false
	subject[1] = 61
	erase_subject[2] = nil
	subject.edge = value
	return subject.edge, subject[1], #subject
else
	subject = displacement_subject
	subject[store_key] = 77
	return subject[store_key]
end`;
const board = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

test('stock table stores leave marked reference writes and displaced-node collisions to the BIOS', async t => {
	t.mock.method(WebAssembly, 'Instance', () => assert.fail('stock table stores must not instantiate the allocator oracle'));
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-table-reference-window-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	execFileSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts',
		'--mode', 'bios', '-respath', 'machine/bios/res', '--debug', '-O3', '--output-dir', directory,
		'--store-dir', join(directory, 'store')], { encoding: 'utf8' });
	const systemPath = join(directory, 'system', 'bmsx-bios.debug.rom'), system = readFileSync(systemPath);
	await t.test('the complete stock firmware contains no retired table opcodes', () => {
		const layout = decodeBlua32RomImage(system, SYSTEM_ROM_BASE, -1)!;
		const retired = new Set([OpCode.GETI, OpCode.GETT, OpCode.GETFIELD, OpCode.SELF, OpCode.LEN, OpCode.RESERVED_0A,
			OpCode.SETI, OpCode.SETT, OpCode.SETFIELD]);
		for (const fn of layout.functions) {
			for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
				const row = decodeBlua32InstructionAtPc(system, SYSTEM_ROM_BASE, pc);
				if (retired.has(row.op))
					assert.fail(`stock firmware emitted retired opcode ${row.op} at ${pc.toString(16)}`);
				pc = row.pc + INSTRUCTION_BYTES;
			}
		}
	});
	const bios = readBlua32BiosImports(system);
	const assign = bios.functions.find(entry => entry.path === 'kernel/bios_table_store' && entry.exportPathKey === 'assign');
	assert.ok(assign?.codeAddress !== undefined);
	const program = compileLuaChunkToProgram(parseLuaChunk(source, 'table-store.lua'), [], {
		entrySource: source, optLevel: 3, biosFunctions: bios.functions,
	});
	const linked = linkCartBlua32Image(bios, encodeCompiledProgramObject(program), program.metadata,
		CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
	const cart = writeTestBlua32Rom(linked), cartPath = join(directory, 'cart.rom');
	writeFileSync(cartPath, cart);
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	const entryIndex = linked.symbols.metadata.functionDisplayNames.indexOf('entry');
	const entry = linked.layout.functions[entryIndex].codeAddress;
	const callSites = linked.symbols.metadata.softwareFramesByFunction[entryIndex]!.calls;
	const sourceLines = source.split('\n');
	for (const [label, mode, statement] of [['array reference', 1, 'subject[1] = value'], ['hash reference', 2, 'subject.edge = value'],
		['scalar displacement', 3, 'subject[store_key] = 77'], ['unmarked reference hit', 4],
		['load: unmarked reference hit', 5], ['load: marked reference barrier', 6],
		['load: field reference hit', 7], ['load: field reference barrier', 8],
		['load: dynamic String hit', 9], ['load: dynamic String barrier', 10], ['load: sparse positive Integer hit', 11], ['load: fixed integral Float hash hit', 12],
		['load: dynamic integral Float hash hit', 13]] as const) await t.test(label, () => {
		const runtime = new Runtime({ systemRomBytes: system, cartridgeSlots: cartridgeSlots(cart), machineModel: PSX_MACHINE_SPEC }, board);
		runtime.boot();
		const { cpu, memory, gxGpu, scheduler } = runtime.machine;
		const tables = nativeHeapReference(cpu).gc.tables;
		for (let i = 0; i < 1024 && !(cpu.activeCartridgeSlot() === 0 && cpu.isHaltedUntilIrq()); ++i) {
			if (gxGpu.backendCommandDrainPending()) gxGpu.retireExecutedCommands();
			runtime.frameScheduler.runCyclesToNextLogicalTick(65536);
		}
		assert.equal(cpu.activeCartridgeSlot(), 0);
		assert.ok(cpu.isHaltedUntilIrq());
		const strings = new StockStringIndex(memory);
		const reference = valuePayload(readStockGlobalValue(memory, strings.find('store_reference')!));
		const receiver = valuePayload(readStockGlobalValue(memory, strings.find(mode === 3 ? 'displacement_subject' : 'store_subject')!));
		const key = mode >= 11 ? valueInteger(1000000) : mode === 2 || mode >= 7 ? valueString(strings.find('edge')!) : valueInteger(mode === 3 ? incoming : 1);
		if (mode === 3) {
			assert.equal(tables.hashSize(receiver), hashSlots);
			const words = tables.hashAddress(receiver);
			assert.equal(memory.readRamRecordWord(words), anchor >>> 0);
			assert.equal(memory.readRamRecordWord(words + 3 * 4), displaced >>> 0, 'guest populated the displaced home-3 node');
			assert.equal(tables.get(receiver, key), valueNil(), 'the incoming key does not already exist');
		}
		const management = stockHeapManagementOffset(memory), control = management + HEAP_GC_CONTROL_OFFSET;
		const occupiedOffset = management + STOCK_ARENA_OCCUPIED_OFFSET, chargeOffset = management + HEAP_LOGICAL_OCCUPIED_OFFSET;
		const recolor = (record: number, shade: number) => memory.writeRamRecordByte(record + GC_COLOR_OFFSET,
			(memory.readRamRecordByte(record + GC_COLOR_OFFSET) & ~GC_COLOR_MASK) | shade);
		const color = (record: number) => memory.readRamRecordByte(record + GC_COLOR_OFFSET) & GC_COLOR_MASK;
		memory.writeRamRecordByte(control + CollectorField.Phase, (memory.readRamRecordByte(control + CollectorField.Phase) & ~7) | markAgain);
		recolor(reference, memory.readRamRecordByte(control + CollectorField.White) & 1);
		recolor(receiver, mode === 4 || mode === 5 || mode === 7 || mode === 9 || mode >= 11 ? 0 : 3);
		memory.writeRamRecordWord(control + CollectorField.TraceHead, 0);
		memory.writeRamRecordWord(control + CollectorField.ChangedHead, 0);
		memory.writeRamRecordPair(control + CollectorField.TraceRecord, mode === 3 ? receiver : 0, mode === 3 ? 2 : 0);
		memory.writeRamRecordPair(control + CollectorField.ModeMeta, mode === 3 ? receiver : 0, mode === 3 ? 3 : 0);
		const depth = cpu.getFrameDepth() - 1, owner = cpu.activeThread.address;
		memory.writeMappedWord(linked.layout.header.bssAddress, mode);
		cpu.clearHaltUntilIrq();
		const commands = ['X'], rows: string[] = [];
		const grant = (cycles: number) => {
			const result = scheduler.runCpuSlice(0, cycles, 0, CpuRunKind.Scheduled);
			commands.push(`E ${cycles}`);
			rows.push([result, cycles - cpu.instructionBudgetRemaining, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
			return result;
		};
		if (mode >= 4) {
			const state = join(directory, `reference-${mode}.state`), trace = join(directory, `reference-${mode}.trace`);
			writeFileSync(state, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
			const white = color(reference);
			const needsBarrier = color(receiver) === GC_COLOR_MASK;
			let calls = 0;
			for (let i = 0; i < 4096 && tables.get(receiver, key) !== valueTable(reference); ++i) {
				if (cpu.readFramePc(cpu.getFrameDepth() - 1) === assign.codeAddress) ++calls;
				assert.equal(grant(1), RunResult.Yielded);
				assert.equal(cpu.fixedInterruptActive(), false);
			}
			assert.equal(calls, needsBarrier ? 1 : 0, 'only the black receiver needs the firmware barrier');
			assert.equal(tables.get(receiver, key), valueTable(reference));
			assert.equal(color(reference), needsBarrier ? 2 : white);
			const traceHead = control + CollectorField.TraceHead;
			const head = needsBarrier ? (reference - RAM_BASE) >>> GC_RECORD_SHIFT : 0;
			assert.equal(memory.readRamRecordWord(traceHead), head);
			commands.push(`H ${traceHead} ${traceHead + 4}`); rows.push(String(hashBytes(memory.ramData(), traceHead, 4)));
			if (mode >= 11) {
				for (let i = 0; i < 4096 && tables.get(receiver, key) !== valueNil(); ++i) {
					assert.notEqual(cpu.readFramePc(cpu.getFrameDepth() - 1), assign.codeAddress, 'frontier erasure stays in loaded code');
					assert.equal(grant(1), RunResult.Yielded);
				}
				assert.equal(tables.get(receiver, key), valueNil());
			}
			assert.equal(grant(4096), RunResult.Halted);
			const result = mode >= 11 ? [valueTable(reference), valueInteger(1000000), valueInteger(999999)] : [valueTable(reference), valueInteger(1)];
			assert.deepEqual(runtime.readCompletionValues(), result);
			commands.push('c');
			rows.push([result.length, ...result.flatMap(v => [valueTag(v), valuePayload(v)])].join(' '));
			writeFileSync(trace, commands.join('\n'));
			assert.deepEqual(execFileSync(native, [systemPath, trace, state, cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), rows);
			return;
		}
		const line = sourceLines.findIndex(text => text.trim() === statement) + 1;
		const site = callSites.find(call => call.biosTarget?.path === assign.path && call.biosTarget.exportPathKey === assign.exportPathKey
			&& blua32SourceRangeAtPc(linked.symbols, linked.layout.header.textAddress,
				entry + call.wordOffset * INSTRUCTION_BYTES)?.start.line === line);
		assert.ok(site, statement);
		const issuePc = entry + site.wordOffset * INSTRUCTION_BYTES;
		const successor = entry + site.continuationWordOffset * INSTRUCTION_BYTES;
		const issue = decodeBlua32InstructionAtPc(cart, CART_ROM_BASE, issuePc);
		assert.deepEqual([issue.op, issue.c], [OpCode.JREG, RegisterJumpMode.Link]);
		const beforeStore = join(directory, 'before-dynamic-hit.state');
		if (mode === 2) writeFileSync(beforeStore, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
		const scalarLine = sourceLines.findIndex(text => text.trim() === 'subject[1] = *command + 59') + 1;
		const changedTagWrites: number[] = [];
		const changeLine = sourceLines.findIndex(text => text.trim() === 'subject[1] = false') + 1;
		const initialHint = memory.readRamRecordWord(receiver + StockTableField.LengthHint);
		const scalarArray = tables.arrayAddress(receiver), scalarTag = scalarArray + 4 * tables.arrayCapacity(receiver);
		let scalarCalls = 0, scalarStores = 0;
		const scalarHeaderLoads: number[] = [];
		for (let i = 0; i < 4096 && cpu.readFramePc(depth) !== issuePc; ++i) {
			const pc = cpu.readFramePc(depth);
			if (mode === 2) {
				if (pc === assign.codeAddress) ++scalarCalls;
				if (pc >= CART_ROM_BASE && blua32SourceRangeAtPc(linked.symbols, linked.layout.header.textAddress, pc)?.start.line === changeLine) {
					const row = decodeBlua32InstructionAtPc(cart, CART_ROM_BASE, pc);
					if (row.op === OpCode.STORE_MEM) {
						changedTagWrites.push(row.c);
						if (row.c === MemoryAccessKind.U8) {
							assert.equal(memory.readRamRecordWord(scalarArray), 0);
							assert.equal(memory.readRamRecordByte(scalarTag), ValueTag.Integer);
						}
					}
				}
				if (pc >= CART_ROM_BASE && blua32SourceRangeAtPc(linked.symbols, linked.layout.header.textAddress, pc)?.start.line === scalarLine) {
					const row = decodeBlua32InstructionAtPc(cart, CART_ROM_BASE, pc);
					assert.ok(cpu.isUserMode(), 'the inline sequence is ordinary cartridge execution');
					assert.ok(row.op !== OpCode.CALL && row.op !== OpCode.JAL && row.op !== OpCode.JREG && row.op !== OpCode.SVC
						&& row.op !== OpCode.MFC0 && row.op !== OpCode.MTC0, 'no safepoint, helper call or privilege change on the hit');
					const registers = cpu.activeThread.currentFrame!.registers;
					if (row.op === OpCode.LOAD_MEM_D && registers.getPayload(row.b) === receiver) scalarHeaderLoads.push(4 * row.disp);
					if (row.op === OpCode.STORE_MEM) {
						assert.equal(row.c, MemoryAccessKind.Word);
						assert.equal(registers.getPayload(row.b), scalarArray);
						assert.equal(memory.readRamRecordWord(scalarArray), 2, 'the array has not been edited before its payload store');
						++scalarStores;
					}
				}
			}
			assert.equal(grant(1), RunResult.Yielded);
			assert.equal(cpu.fixedInterruptActive(), false);
		}
		assert.equal(cpu.readFramePc(depth), issuePc);
		if (mode === 2) {
			assert.equal(scalarCalls, 0);
			const erased = valuePayload(readStockGlobalValue(memory, strings.find('erase_subject')!));
			assert.equal(tables.getInteger(erased, 2), valueNil());
			assert.equal(memory.readRamRecordWord(erased + StockTableField.LengthHint), 1);
			assert.deepEqual(scalarHeaderLoads, [StockTableField.ArrayCapacity,
				StockTableField.ArrayStorage, StockTableField.LengthHint]);
			assert.equal(scalarStores, 1);
			assert.deepEqual(changedTagWrites, [MemoryAccessKind.Word, MemoryAccessKind.U8]);
			assert.equal(memory.readRamRecordByte(scalarTag), ValueTag.Integer);
			assert.equal(memory.readRamRecordWord(receiver + StockTableField.LengthHint), initialHint);
			assert.equal(tables.getInteger(receiver, 1), valueInteger(61), 'the preceding scalar array write did not trigger a barrier');
			assert.equal(color(receiver), 3);
		}
		const previous = tables.get(receiver, key);
		const allocated = memory.readRamRecordWord(occupiedOffset), charged = memory.readRamRecordWord(chargeOffset);
		const hashAddress = tables.hashAddress(receiver) - RAM_BASE;
		const hashBytesCount = TableRecords.hashStorageBytes(tables.hashSize(receiver));
		const previousHash = hashBytes(memory.ramData(), hashAddress, hashBytesCount);
		const snapshot = (label: string) => {
			const path = join(directory, `${mode}-${label}.state`);
			writeFileSync(path, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
			return path;
		};
		if (mode === 2) {
			const trace = join(directory, 'before-dynamic-hit.trace');
			writeFileSync(trace, commands.join('\n'));
			assert.deepEqual(execFileSync(native, [systemPath, trace, beforeStore, cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), rows);
		}
		const seed = snapshot('seed');
		commands.length = 1;
		rows.length = 0;
		assert.equal(grant(1), RunResult.Yielded);
		assert.equal(1 - cpu.instructionBudgetRemaining, BASE_CYCLES[OpCode.JREG]);
		const ordinary = () => {
			assert.equal(cpu.fixedInterruptActive(), false);
			assert.equal(cpu.activeThread.address, owner);
			assert.equal(cpu.getFrameDepth(), depth + 1);
			assert.ok(cpu.isUserMode());
		};
		ordinary();
		assert.equal(cpu.readFramePc(depth), assign.codeAddress);
		const frame = cpu.activeThread.currentFrame!;
		assert.deepEqual([0, 1, 2, 3].map(i => frame.registers.get(i)), [
			valueInteger(successor), valueTable(receiver), key, mode === 3 ? valueInteger(77) : valueTable(reference),
		]);
		assert.equal(tables.get(receiver, key), previous, 'neither Value lane was published by the issuer');
		assert.equal(color(receiver), 3);
		assert.equal(memory.readRamRecordWord(control + CollectorField.TraceRecord), mode === 3 ? receiver : 0);
		assert.equal(hashBytes(memory.ramData(), hashAddress, hashBytesCount), previousHash);
		// Save after firmware has started the collector side effect but
		// before the selected Table Value is stored or the hash is moved.
		const barrierStarted = () => mode === 3 ? memory.readRamRecordWord(control + CollectorField.TraceRecord) === 0
			: color(reference) === 2;
		for (let i = 0; i < 4096 && !barrierStarted(); ++i) {
			assert.equal(grant(1), RunResult.Yielded);
			ordinary();
			assert.notEqual(cpu.readFramePc(depth), successor);
		}
		assert.ok(barrierStarted());
		assert.equal(tables.get(receiver, key), previous);
		assert.equal(hashBytes(memory.ramData(), hashAddress, hashBytesCount), previousHash);
		const stopped = snapshot('partial'), portable = join(directory, `${mode}-cpp.state`);
		const prefix = commands.length, rowPrefix = rows.length;
		const finish = () => {
			for (let i = 0; i < 4096 && cpu.readFramePc(depth) !== successor; ++i) {
				assert.equal(grant(1), RunResult.Yielded);
				ordinary();
			}
			assert.equal(cpu.readFramePc(depth), successor);
			assert.equal(memory.readRamRecordWord(occupiedOffset), allocated);
			assert.equal(memory.readRamRecordWord(chargeOffset), charged);
			if (mode === 3) {
				assert.equal(memory.readRamRecordWord(control + CollectorField.TraceRecord), 0);
				assert.equal(memory.readRamRecordWord(control + CollectorField.TraceCursor), 0);
				assert.equal(memory.readRamRecordWord(control + CollectorField.ModeMeta), 0);
				assert.equal(memory.readRamRecordWord(control + CollectorField.ModeNode), 0);
				assert.equal(memory.readRamRecordWord(control + CollectorField.ChangedHead), (receiver - RAM_BASE) >>> GC_RECORD_SHIFT);
				assert.equal(color(receiver), 2);
				assert.equal(tables.get(receiver, valueInteger(anchor)), valueInteger(11));
				assert.equal(tables.get(receiver, valueInteger(displaced)), valueInteger(22));
				assert.equal(tables.get(receiver, key), valueInteger(77));
			} else {
				assert.equal(memory.readRamRecordWord(control + CollectorField.TraceHead), (reference - RAM_BASE) >>> GC_RECORD_SHIFT);
				assert.equal(memory.readRamRecordWord(control + CollectorField.ChangedHead), 0);
				assert.equal(color(reference), 2);
				assert.equal(tables.get(receiver, key), valueTable(reference));
			}
			for (const [first, length] of [[control, CollectorField.ModeNode + 4], [receiver - RAM_BASE, TableRecords.HEADER_BYTES],
				[hashAddress, hashBytesCount], [occupiedOffset, 4], [chargeOffset, 4]]) {
				commands.push(`H ${first} ${first + length}`);
				rows.push(String(hashBytes(memory.ramData(), first, length)));
			}
			assert.equal(grant(4096), RunResult.Halted);
			const result = mode === 3 ? [valueInteger(77)] : mode === 2
				? [valueTable(reference), valueInteger(61), valueInteger(1)] : [valueTable(reference), valueInteger(1)];
			assert.deepEqual(runtime.readCompletionValues(), result);
			commands.push('c');
			rows.push([result.length, ...result.flatMap(v => [valueTag(v), valuePayload(v)])].join(' '));
		};
		finish();
		const tail = commands.slice(prefix), tailRows = rows.slice(rowPrefix);
		const replay = (state: string, script: string[], want: string[]) => {
			const trace = join(directory, `${mode}.trace`);
			writeFileSync(trace, script.join('\n'));
			assert.deepEqual(execFileSync(native, [systemPath, trace, state, cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), want);
		};
		replay(seed, commands, rows);
		replay(stopped, ['X', `x ${portable}`, ...tail], tailRows);
		applyRuntimeSaveState(runtime, decodeRuntimeSaveState(readFileSync(portable), PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
		commands.length = prefix;
		rows.length = rowPrefix;
		finish();
		assert.deepEqual(rows.slice(rowPrefix), tailRows);
	});
});
