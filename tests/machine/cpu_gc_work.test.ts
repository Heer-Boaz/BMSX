import { THREAD_INITIAL_FRAMES } from '../../toolchain/ts/firmware/stock_thread';
import { GcPhase, GC_PACE_PAID, GC_TRACE_RECORD } from '../helpers/native_heap/gc_heap';
import { FIRMWARE_IMAGE_BACKING_BYTES_OFFSET, FIRMWARE_IMAGE_BACKING_RAM_STRING_END_OFFSET, FIRMWARE_IMAGE_BACKING_SIZE, firmwareImageBackingOffset, HEAP_GC_CONTROL_OFFSET, HEAP_COLLECTION_TARGET_OFFSET, HEAP_STRING_MARK_WORK_OFFSET } from '../helpers/firmware_heap_layout';
import { nativeHeapReference } from '../helpers/native_heap/reference';
import { createReferenceTable } from '../helpers/cpu_heap_reference';
import { setReferenceGlobal } from '../helpers/global_bank_reference';
import { BIOS_FAULT_INVALID_ARGUMENT } from '../helpers/bios_fault_reason';
import { BIOS_FAULT_OUT_OF_MEMORY } from '../helpers/bios_fault_reason';
import { textToByteString } from '../../machine/ts/common/byte_string';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult, CPU, CpuRunKind } from '../../machine/ts/machine/cpu/cpu';
import { LUA_OUT_OF_MEMORY_SIGNAL } from '../../machine/ts/machine/cpu/errors';
import { GC_STEP_WORDS } from '../helpers/native_heap/lua_heap';
import { GcDiagnostics } from '../helpers/native_heap/gc_diagnostics';
import { GC_COLOR_MASK, GC_COLOR_OFFSET, GC_OBJECT_PREFIX } from '../../toolchain/ts/firmware/stock_object_layout';
import { TableRecords } from '../../toolchain/ts/firmware/stock_tables';
import { THREAD_HEAP_BYTES, ThreadField } from '../../machine/ts/machine/cpu/thread_record';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { readLE32, writeLE32 } from '../../machine/ts/common/endian';
import { valueBool, valueFloatBits, valueNil, valueInteger, valueTable, valueString, valueThread, type Value } from '../../machine/ts/machine/cpu/value';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { executionImageBindingOffset, EXECUTION_IMAGE_BINDING_SIZE, EXECUTION_IMAGE_BINDING_STRINGS_OFFSET, SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import {
	BLUA32_CONSTANT_PAYLOAD_OFFSET, BLUA32_CONSTANT_RECORD_SIZE, BLUA32_GLOBAL_NAME_ADDRESS_OFFSET,
	BLUA32_IMAGE_CONSTANT_COUNT_OFFSET, BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET, BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET, BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_STRING_LENGTH_OFFSET, BLUA32_STRING_NEXT_OFFSET, BLUA32_STRING_RECORD_HEADER_SIZE,
} from '../../machine/ts/spec/blua32/image_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { CART_ROM_BASE, CART_ROM_SIZE, CPU_RESET_BANK_ADDRESS, MAIN_RAM_SIZE, RAM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { createTestSystemCpu, linkRawTestBlua32Pair, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { admitTestHeapServiceCpu, bindReferenceImageOperands, createTestHeapServiceCpu } from '../helpers/heap_service_system';
import { cartridgeSlots } from '../helpers/cartridge';
import { captureCpuCheckpoint, restoreCpuCheckpoint } from '../helpers/cpu_execution';
import { runGuestToHalt } from '../helpers/cpu_test_harness';
import { allocateThreadRecordReference, reserveThreadStorageReference } from '../helpers/thread_allocation_reference';
import { assistPhysicalPressureAtTickReference } from '../helpers/gc_vblank_reference';

// Native measurements deliberately assemble an image without resident GC services.
function source(operation: OpCode = OpCode.HALT, wide = false) {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	let word = 0;
	if (wide) writeInstruction(text, word++, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, word++, operation, 0, 1, 1);
	writeInstruction(text, word++, OpCode.KSMI, 7, 0, 37);
	writeInstruction(text, word++, OpCode.HALT, 0, 0, 0);
	return { text, functions: [{ firstWord: 0, wordCount: word, maxStack: 8 }], constants: [null, integerConstant(12), 'ROM text does not own guest text bytes'],
		systemGlobalNames: ['system', 'system'], globalNames: ['global', 'global'] };
}

// The root Thread owns an 80-byte header, 40 bytes for eight Value slots
// and 112 bytes for two reserved activations. The remainder is
// 17 RAM String records, two names and a map of their slots and the String binding.
// Both lookup indexes are storage, not logical occupancy.
const bootThreadBytes = 80 + 40 + 112;
const bootBytes = bootThreadBytes + 4 + 697 + 8 + 2 * 9;
// Two Thread traces of its header and one active frame, an atomic trace
// that also clears eight Value slots, two remark visits and one sweep visit.
const bootCollectionWork = 2 * (20 + 14) + (20 + 14 + 10) + 2 + 1 + 6 + 2 * 17 + 32;

test('String mark work follows its reached records through a CPU checkpoint', () => {
	const { cpu, memory } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const strings = nativeHeapReference(cpu).stringPool;
	const first = strings.intern('mark-work-before-checkpoint');
	const second = strings.intern('mark-work-after-checkpoint');
	const workOffset = nativeHeapReference(cpu).heapAllocator.managementOffset() + HEAP_STRING_MARK_WORK_OFFSET;

	strings.beginReachabilityEpoch();
	strings.markReachable(first);
	strings.markReachable(first);
	assert.equal(memory.readRamRecordWord(workOffset), 1, 'only a newly reached String contributes work');
	const checkpoint = captureCpuCheckpoint(cpu);

	assert.equal(strings.takeMarkWork(), 1);
	strings.markReachable(second);
	assert.equal(strings.takeMarkWork(), 1);
	assert.equal(strings.takeMarkWork(), 0);

	restoreCpuCheckpoint(cpu, checkpoint);
	assert.equal(strings.takeMarkWork(), 1, 'restoring the mark also restores unconsumed work');
	strings.markReachable(first);
	assert.equal(strings.takeMarkWork(), 0, 'the restored String is already marked');
	strings.markReachable(second);
	assert.equal(memory.readRamRecordWord(workOffset), 1, 'a mark beyond the checkpoint is undone');
	strings.resumeMarkWork(0);
	assert.equal(strings.takeMarkWork(), 0, 'returning zero work replaces a previous latch value');
	strings.resumeMarkWork(1);
	assert.equal(strings.takeMarkWork(), 1, 'borrowed work can be returned and consumed once');
});

test('physical GC work counts canonical scans, reclamation and one global bank pass without a cycle debit', () => {
	const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes, 'charge allocated Strings and names, not their indexes');
	cpu.instructionBudgetRemaining = 7;
	assert.equal(nativeHeapReference(cpu).gc.collect(), bootCollectionWork, 'object records and the RAM intern index are swept separately');
	assert.equal(cpu.instructionBudgetRemaining, 7);
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes, 'read-only ROM Strings are not allocated');
	const frame = cpu.rootThread.currentFrame!;
	frame.registers.setTable(0, createReferenceTable(cpu, 2, 3)); //32+10+4×10=82 logical bytes.
	frame.registers.setString(1, nativeHeapReference(cpu).stringPool.intern(textToByteString('é😀'))); //6 canonical UTF8 bytes, not3 UTF16 units.
	frame.top = 2;
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes + 82 + 22);
	assert.equal(nativeHeapReference(cpu).gc.collect(), bootCollectionWork + (9 + 2 + 8 + 1) + 2 + 2 * 3,
		'trace the live Values, scan the Table, mark the String leaf and visit each record');
	assert.equal(cpu.instructionBudgetRemaining, 7);
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes + 82 + 22);
	assert.equal(nativeHeapReference(cpu).luaHeap.collectionTarget(), 1048576);
	cpu.instructionBudgetRemaining = 123; nativeHeapReference(cpu).gc.collect();
	assert.equal(cpu.instructionBudgetRemaining, 123, 'raw host collection is unbilled');
	const state = cpu.captureRuntimeState(); cpu.restoreRuntimeState(state);
	assert.equal(cpu.instructionBudgetRemaining, 123); assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes + 82 + 22);
	cpu.reset();
	assert.equal(cpu.rootThread.address, CPU_RESET_BANK_ADDRESS);
	assert.equal(cpu.instructionBudgetRemaining, 123, 'reset maintenance does not implicitly collect or bill the retained transient grant');
});

test('inactive frame reserve does not consume automatic GC quanta', () => {
	const image = linkRawTestSystemBlua32(source());
	const collect = (reservedFrames: number) => {
		const { cpu, memory } = createTestHeapServiceCpu(image), { rootThread: thread } = cpu, { gc } = nativeHeapReference(cpu);
		const retained = createReferenceTable(cpu), doomed = allocateThreadRecordReference(cpu, 0);
		if (reservedFrames !== THREAD_INITIAL_FRAMES) {
			reserveThreadStorageReference(cpu, thread.address, 0, reservedFrames, valueNil());
			thread.bindStack();
			reserveThreadStorageReference(cpu, doomed, 0, reservedFrames, valueThread(doomed));
		}
		thread.currentFrame!.registers.setTable(0, retained);
		thread.currentFrame!.top = 1;
		cpu.instructionBudgetRemaining = 9;
		const steps: [GcPhase, number][] = [];
		do {
			const phase = gc.phase();
			const work = gc.finalMarkPending() ? gc.stepFinalMark() : gc.step();
			steps.push([phase, work]);
			assert.ok(steps.length < 32, 'the automatic cycle drains in bounded quanta');
		} while (gc.active());
		assert.equal(cpu.instructionBudgetRemaining, 9);
		assert.equal(gc.tableRecordAddress(retained), retained);
		assert.equal(gc.threadRecordAddress(doomed), 0);
		assert.equal(memory.readRamRecordWord(thread.address + ThreadField.FrameCapacity), reservedFrames,
			'automatic collection keeps the live reservation');
		return steps;
	};
	assert.deepEqual(collect(THREAD_INITIAL_FRAMES), collect(1024));
});

test('allocation admission and GC use logical bytes, not physical chunk extents', () => {
	const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const logical = nativeHeapReference(cpu).luaHeap.usedBytes(), physical = nativeHeapReference(cpu).heapAllocator.occupiedBytes();
	const logicalCharge = (32 + 2 * 5 + 4 * 10) + (32 + 512 * 5);
	nativeHeapReference(cpu).luaHeap.setCollectionTarget(logical + logicalCharge);
	cpu.instructionBudgetRemaining = 23;
	const first = createReferenceTable(cpu, 2, 3), second = createReferenceTable(cpu, 512, 0);
	assert.equal(cpu.instructionBudgetRemaining, 23, 'the allocations fit at the exact logical threshold');
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), logical + logicalCharge);
	const arena = nativeHeapReference(cpu).heapAllocator, tables = nativeHeapReference(cpu).gc.tables;
	const extent = (table: number) => arena.allocationBytes(table - GC_OBJECT_PREFIX) + arena.allocationBytes(tables.arrayAddress(table)) + (tables.hashAddress(table) ? arena.allocationBytes(tables.hashAddress(table)) : 0);
	assert.equal(arena.occupiedBytes(), physical + extent(first) + extent(second));
	nativeHeapReference(cpu).gc.collect();
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), logical, 'reclaim the exact charges');
	assert.equal(arena.occupiedBytes(), physical, 'release both the headers and the backing chunks');
});

test('table replacement admits just its logical increase, even when both layouts need backing', () => {
	for (const packArrayIntoHash of [false, true]) {
		const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
		const table = packArrayIntoHash ? createReferenceTable(cpu, 8, 0) : createReferenceTable(cpu, 1, 0);
		const frame = cpu.rootThread.currentFrame!, tables = nativeHeapReference(cpu).gc.tables;
		frame.registers.setTable(0, table); frame.top = 1;
		const residentKey = packArrayIntoHash ? 8 : 1, trigger = packArrayIntoHash ? 9 : 2;
		tables.setInteger(table, residentKey, valueInteger(100 + residentKey));
		const arena = nativeHeapReference(cpu).heapAllocator;
		const logical = nativeHeapReference(cpu).luaHeap.usedBytes(), physical = arena.occupiedBytes();
		const oldStorage = arena.allocationBytes(tables.arrayAddress(table));
		const target = logical + (packArrayIntoHash ? 0 : 5);
		nativeHeapReference(cpu).luaHeap.setCollectionTarget(target);
		tables.setInteger(table, trigger, valueInteger(73));
		assert.equal(nativeHeapReference(cpu).luaHeap.collectionTarget(), target, 'replacing a layout must not cause a gratuitous GC assist');
		assert.equal(nativeHeapReference(cpu).gc.active(), false);
		assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), logical + (packArrayIntoHash ? -20 : 5));
		const newStorage = arena.allocationBytes(packArrayIntoHash ? tables.hashAddress(table) : tables.arrayAddress(table));
		assert.equal(arena.occupiedBytes(), physical - oldStorage + newStorage);
		assert.equal(tables.getInteger(table, residentKey), valueInteger(100 + residentKey));
		assert.equal(tables.getInteger(table, trigger), valueInteger(73));
	}
});

test('table growth retries its actual physical reserve before starting a fresh GC epoch', () => {
	for (const pressure of ['reclaimable', 'floating', 'unavailable', 'explicit'] as const) {
		const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
		const { gc, heapAllocator: arena } = nativeHeapReference(cpu), { tables } = gc;
		const table = createReferenceTable(cpu, 512, 0);
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setTable(0, table); frame.top = 1;
		for (let key = 1; key <= 512; ++key) tables.setInteger(table, key, valueInteger(key));
		const garbage = pressure !== 'unavailable' ? createReferenceTable(cpu, 1024, 0) : 0;
		while (arena.allocate(TableRecords.storageBytes(1024, 0), true) !== 0) {}
		assert.ok(nativeHeapReference(cpu).luaHeap.usedBytes() + 2560 < nativeHeapReference(cpu).luaHeap.capacity(), 'the replacement fits the logical budget');

		const white = gc.white();
		const initialRoot = pressure === 'floating' || pressure === 'explicit' ? valueTable(garbage) : valueNil();
		const diagnostics = gc.diagnostics = new GcDiagnostics(() => 0);
		gc.step(initialRoot, valueNil(), valueNil(), 0, false, 1);
		assert.equal(gc.phase(), GcPhase.Mark);
		cpu.instructionBudgetRemaining = 41;
		if (pressure === 'explicit') {
			gc.collect();
			assert.equal(gc.white(), white, 'deliberate full collection runs the fresh epoch');
			assert.equal(gc.tableRecordAddress(garbage), 0, 'a fresh epoch reclaims floating garbage');
		} else if (pressure === 'unavailable') {
			assert.throws(() => tables.setInteger(table, 513, valueInteger(73)), e => e === LUA_OUT_OF_MEMORY_SIGNAL);
			assert.equal(gc.white(), white, 'an impossible reserve retries once after a fresh epoch');
			assert.equal(tables.arrayCapacity(table), 512);
			assert.equal(tables.getInteger(table, 513), valueNil(), 'no insertion publishes on failure');
		} else {
			tables.setInteger(table, 513, valueInteger(73));
			assert.equal(gc.white(), pressure === 'reclaimable' ? white ^ 1 : white,
				'only a request that still misses after the old epoch starts a fresh one');
			assert.equal(tables.arrayCapacity(table), 1024);
			assert.equal(tables.getInteger(table, 512), valueInteger(512));
			assert.equal(tables.getInteger(table, 513), valueInteger(73));
		}
		assert.equal(gc.active(), false);
		assert.equal(cpu.instructionBudgetRemaining, 41);
		assert.equal(frame.registers.get(0), valueTable(table));
		assert.equal(diagnostics.fullCollections, 1, 'one synchronous request regardless of the number of epochs');
	}
});

test('physical reservations pace marking while the logical budget is below its threshold', () => {
	const { cpu, memory } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const { gc, heapAllocator: arena, luaHeap: heap } = nativeHeapReference(cpu);
	const frame = cpu.rootThread.currentFrame!;
	const live = createReferenceTable(cpu, 131072, 0);
	frame.registers.setTable(0, live); frame.top = 1;
	gc.collect(); // calibrate a completed epoch with a long mark.
	// Only the physical pace may advance marking.
	const slots = 1024, runwayRequests = 96, ballastBytes = 4088;
	do assert.notEqual(arena.allocate(ballastBytes, true), 0);
	while (arena.unoccupiedBytes() > runwayRequests * (5 * slots + 64));
	heap.setCollectionTarget(heap.capacity());
	const roots = [createReferenceTable(cpu), createReferenceTable(cpu), createReferenceTable(cpu)];
	const white = gc.white();
	const started = gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1);
	assert.equal(gc.phase(), GcPhase.Mark);
	assert.ok(started > 0);
	assert.equal(memory.readRamRecordWord(arena.managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_PACE_PAID), started,
		'the first marking quantum pays the new pace');
	const block = heap.reserveBacking(2048, 0, valueTable(roots[0]), valueTable(roots[1]), valueTable(roots[2]));
	for (const root of roots) assert.ok(gc.isAlive(root), 'physical reservation traces each temporary root');
	arena.free(block);
	const runway = arena.unoccupiedBytes();
	cpu.instructionBudgetRemaining = 29;
	for (let requests = 0; !gc.finalMarkPending(); ++requests) {
		assert.ok(requests < runwayRequests && gc.white() === white,
			'reservations reach the final mark before the physical runway is exhausted');
		createReferenceTable(cpu, slots, 0);
	}
	assert.ok(arena.unoccupiedBytes() >= runway / 4, 'marking keeps room for the final mark and reclamation');
	assert.equal(heap.collectionTarget(), heap.capacity());
	assert.equal(cpu.instructionBudgetRemaining, 29);
	assert.equal(frame.registers.get(0), valueTable(live));
});

test('physical occupancy advances a large live epoch before a table replacement needs recovery', () => {
	const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const { gc, heapAllocator: arena } = nativeHeapReference(cpu), { tables } = gc;
	const owner = createReferenceTable(cpu, 512, 0);
	const frame = cpu.rootThread.currentFrame!;
	frame.registers.setTable(0, owner); frame.top = 1;
	for (let key = 1; key <= 512; ++key) tables.setInteger(owner, key, valueInteger(key));
	frame.registers.setTable(1, createReferenceTable(cpu, 225280, 0)); frame.top = 2;
	const garbage = createReferenceTable(cpu, 65536, 0);
	frame.registers.setTable(2, garbage); frame.top = 3;
	// One 4096-byte chunk, including its header, without stranding a hole.
	const initialIntervals = 140, pressureBytes = 4088;
	let ballast: number;
	do {
		const before = arena.occupiedBytes();
		ballast = arena.allocate(pressureBytes, true);
		assert.notEqual(ballast, 0);
		assert.ok(arena.occupiedBytes() >= before + pressureBytes, 'reserve actual storage outside the language budget');
	} while (arena.unoccupiedBytes() > initialIntervals * pressureBytes);
	assistPhysicalPressureAtTickReference(cpu);
	gc.collect();
	frame.top = 2;
	const white = gc.white();
	cpu.instructionBudgetRemaining = 89;
	let physicalSteps = 0, exercisedHalt = false;
	const paid = arena.managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_PACE_PAID;
	for (let tick = 0; tick + 1 < initialIntervals; ++tick) {
		assert.notEqual(arena.allocate(pressureBytes, true), 0);
		const wasActive = gc.active();
		const halted = !exercisedHalt && gc.phase() === GcPhase.Mark && physicalSteps >= 2;
		const before = cpu.memory.readRamRecordWord(paid);
		if (halted) cpu.haltUntilIrq();
		assistPhysicalPressureAtTickReference(cpu);
		if (halted) {
			assert.equal(cpu.memory.readRamRecordWord(paid) - before, 4 * GC_STEP_WORDS);
			assert.ok(cpu.isHaltedUntilIrq());
			cpu.clearHaltUntilIrq();
			exercisedHalt = true;
		}
		if (wasActive || gc.active()) ++physicalSteps;
		for (let steps = 0; gc.finalMarkPending(); ++steps) {
			assert.ok(steps < 8);
			gc.stepFinalMark();
		}
	}
	assert.ok(exercisedHalt && physicalSteps >= 50 && !gc.active() && gc.white() === (white ^ 1));
	assert.equal(gc.tableRecordAddress(garbage), 0);
	assert.ok(arena.unoccupiedBytes() > 2 * pressureBytes);
	assistPhysicalPressureAtTickReference(cpu);
	assert.equal(gc.active(), false, 'no change in occupancy does not trigger another epoch');
	arena.free(ballast);
	assistPhysicalPressureAtTickReference(cpu);
	assert.equal(gc.active(), false, 'a net release is not positive allocation pressure');
	const recoveredWhite = gc.white();
	tables.setInteger(owner, 513, valueInteger(73));
	assert.equal(gc.white(), recoveredWhite, 'the real backing grow requires no synchronous recovery');
	assert.equal(tables.getInteger(owner, 512), valueInteger(512));
	assert.equal(tables.getInteger(owner, 513), valueInteger(73));
	assert.equal(cpu.instructionBudgetRemaining, 89);
});

test('allocation assist target is only restored by the RAM checkpoint', () => {
	const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const target = nativeHeapReference(cpu).heapAllocator.managementOffset() + HEAP_COLLECTION_TARGET_OFFSET;
	const ram = cpu.memory.captureSaveState(), checkpoint = cpu.captureRuntimeState();
	cpu.memory.writeRamRecordWord(target, 2048);
	cpu.restoreRuntimeState(checkpoint);
	assert.equal(nativeHeapReference(cpu).luaHeap.collectionTarget(), 2048);
	cpu.memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(checkpoint);
	assert.equal(nativeHeapReference(cpu).luaHeap.collectionTarget(), 1048576);
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes);
});

test('fixed admission distinguishes an impossible size from a recoverable shortage', () => {
	const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const doomed = createReferenceTable(cpu, 16384, 0), used = nativeHeapReference(cpu).luaHeap.usedBytes();
	cpu.instructionBudgetRemaining = 1;
	for (const active of [false, true]) {
		if (active) nativeHeapReference(cpu).gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1);
		assert.throws(() => nativeHeapReference(cpu).luaHeap.admit(nativeHeapReference(cpu).luaHeap.capacity() + 1), e => e === LUA_OUT_OF_MEMORY_SIGNAL);
		assert.equal(nativeHeapReference(cpu).gc.active(), active);
		assert.equal(nativeHeapReference(cpu).gc.tableRecordAddress(doomed), doomed);
		assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), used);
	}
	// Exactly capacity is not oversized. Recovery must reclaim before it can fault.
	assert.throws(() => nativeHeapReference(cpu).luaHeap.admit(nativeHeapReference(cpu).luaHeap.capacity()), e => e === LUA_OUT_OF_MEMORY_SIGNAL);
	assert.equal(nativeHeapReference(cpu).gc.tableRecordAddress(doomed), 0);
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes);
	assert.equal(cpu.instructionBudgetRemaining, 1, 'host admission is outside guest execution');
	runGuestToHalt(cpu, 1); assert.equal(cpu.instructionBudgetRemaining, -1);
});

test('ROM constants need no collector visits even with multiple resident images', () => {
	const system = source();
	const first = linkRawTestBlua32Pair(system, { ...source(), constants: [null, integerConstant(1), integerConstant(2), 'card0'], globalNames: ['global', 'card0', 'card0'] });
	const second = linkRawTestBlua32Pair(system, { ...source(), constants: ['card1'], globalNames: ['global', 'card1'] });
	const memory = new Memory({ systemRom: first.systemRomBytes, cartridgeSlots: cartridgeSlots(first.cartRomBytes, second.cartRomBytes) }, PSX_MACHINE_SPEC.ramBytes);
	const addresses = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, new IrqController(memory), addresses);
	cpu.reset();
	admitTestHeapServiceCpu(cpu, addresses);
	cpu.writeFrameExecution(0, 0, first.cartSymbols.functionAddresses[0], first.cartImage.functions[0].codeAddress);
	cpu.writeFrameExecution(0, 1, second.cartSymbols.functionAddresses[0], second.cartImage.functions[0].codeAddress);
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, first.systemSymbols.functionAddresses[0], first.systemImage.functions[0].codeAddress);
	nativeHeapReference(cpu).gc.collect();
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes + (4 + 12) + (4 + 12) + 2 * 9, 'each card charges its String bindings, name-slot map and new unique global');
	cpu.instructionBudgetRemaining = 5;
	const work = bootCollectionWork + 3 * 2;
	assert.equal(nativeHeapReference(cpu).gc.collect(), work, 'only the registered namespace slots add root work');
	assert.equal(cpu.instructionBudgetRemaining, 5);
	const state = cpu.captureRuntimeState(); cpu.restoreRuntimeState(state);
	assert.equal(nativeHeapReference(cpu).gc.collect(), work);
	assert.equal(cpu.instructionBudgetRemaining, 5);
});

test('absolute ROM String references resolve even when backing and directory owner differ', () => {
	const bios = { ...source(), constants: ['system-shared', 'directory-link'], globalNames: [], systemGlobalNames: [] };
	const text = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.GETGL, 0, 0, 0);
	writeInstruction(text, 1, OpCode.LOADK, 1, 0, 0);
	writeInstruction(text, 2, OpCode.LOADK, 2, 0, 1);
	writeInstruction(text, 3, OpCode.HALT, 0, 0, 0);
	const media = { text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 3 }],
		constants: ['unused', 'slot-zero'], globalNames: ['unused'] };
	const first = linkRawTestBlua32Pair(bios, media);
	const second = linkRawTestBlua32Pair(bios, { ...media, constants: ['unused', 'slot-one!'] });
	const biosHeader = first.systemImage.address;
	const biosConstants = readLE32(first.systemRomBytes, biosHeader + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET);
	const shared = readLE32(first.systemRomBytes, biosConstants + BLUA32_CONSTANT_PAYLOAD_OFFSET);
	const bridge = readLE32(first.systemRomBytes, biosConstants + BLUA32_CONSTANT_RECORD_SIZE + BLUA32_CONSTANT_PAYLOAD_OFFSET);
	const bridgeBytes = BLUA32_STRING_RECORD_HEADER_SIZE + readLE32(first.systemRomBytes, bridge + BLUA32_STRING_LENGTH_OFFSET);
	const cartHeader = second.cartImage.address - CART_ROM_BASE;
	const cartConstants = readLE32(second.cartRomBytes, cartHeader + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET) - CART_ROM_BASE;
	const cartNames = readLE32(second.cartRomBytes, cartHeader + BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET) - CART_ROM_BASE;
	const local = readLE32(second.cartRomBytes, cartConstants + BLUA32_CONSTANT_RECORD_SIZE + BLUA32_CONSTANT_PAYLOAD_OFFSET);
	assert.equal(readLE32(first.cartRomBytes, cartConstants + BLUA32_CONSTANT_RECORD_SIZE + BLUA32_CONSTANT_PAYLOAD_OFFSET), local);
	writeLE32(second.cartRomBytes, cartConstants + BLUA32_CONSTANT_PAYLOAD_OFFSET, shared);
	writeLE32(second.cartRomBytes, cartNames + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, shared);

	const directory = (first.systemRomBytes.length + 7) & ~7, link = directory + 8;
	const shortDirectory = (link + bridgeBytes + 7) & ~7, shortRecord = shortDirectory + 8;
	const localOffset = local - CART_ROM_BASE;
	const localBytes = BLUA32_STRING_RECORD_HEADER_SIZE + readLE32(second.cartRomBytes, localOffset + BLUA32_STRING_LENGTH_OFFSET);
	const systemRom = new Uint8Array(shortRecord + localBytes - 1);
	systemRom.set(first.systemRomBytes);
	systemRom.copyWithin(link, bridge, bridge + bridgeBytes);
	systemRom.set(second.cartRomBytes.subarray(localOffset, localOffset + localBytes - 1), shortRecord);
	writeLE32(systemRom, shortDirectory, shortRecord);
	writeLE32(systemRom, directory, link);
	writeLE32(systemRom, link + BLUA32_STRING_NEXT_OFFSET, local);
	writeLE32(second.cartRomBytes, local - CART_ROM_BASE + BLUA32_STRING_NEXT_OFFSET, 0);
	writeLE32(second.cartRomBytes, cartHeader + BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET, directory);
	writeLE32(second.cartRomBytes, cartHeader + BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET, 1);

	const memory = new Memory({ systemRom, cartridgeSlots: cartridgeSlots(first.cartRomBytes, second.cartRomBytes) }, PSX_MACHINE_SPEC.ramBytes);
	const addresses = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, new IrqController(memory), addresses);
	cpu.reset();
	admitTestHeapServiceCpu(cpu, addresses);
	setReferenceGlobal(cpu, shared, valueInteger(19));
	cpu.writeFrameExecution(0, 0, first.cartSymbols.functionAddresses[0], first.cartImage.functions[0].codeAddress);
	const bank0 = cpu.rootThread.currentFrame!.executionImage!;
	cpu.writeFrameExecution(0, 1, second.cartSymbols.functionAddresses[0], second.cartImage.functions[0].codeAddress);
	runGuestToHalt(cpu, 100);
	assert.equal(cpu.readFrameRegister(0, 0), valueInteger(19), 'the system-ROM name reuses the existing slot');
	assert.equal(cpu.readFrameRegister(0, 1), valueString(shared), 'socket one does not retag a system-ROM String ID');
	assert.equal(bank0.constWords[1], local);
	assert.equal(cpu.readFrameRegister(0, 2), valueString((local | 0x80000000) >>> 0));
	assert.equal(cpu.stringPool.toString(local), 'slot-zero');
	assert.equal(cpu.stringPool.toString((local | 0x80000000) >>> 0), 'slot-one!');

	const strings = nativeHeapReference(cpu).stringPool;
	assert.throws(() => strings.activateRomTable(1, RAM_BASE, 1), { message: 'BLua32 String bucket table is invalid.' });
	assert.equal(strings.find('slot-one!'), (local | 0x80000000) >>> 0, 'failed directory admission leaves the index installed');
	assert.throws(() => strings.resolveImageRecord(1, RAM_BASE), { message: 'BLua32 ROM String header is invalid.' });
	assert.throws(() => strings.resolveImageRecord(1, shortRecord), { message: 'BLua32 ROM String is truncated.' });
	strings.activateRomTable(1, shortDirectory, 1);
	assert.throws(() => strings.find('slot-one!'), { message: 'BLua32 ROM String is truncated.' });
});

test('image replacement rejects an unrepresentable individual plane before changing runtime records', () => {
	const image = linkRawTestSystemBlua32(source());
	for (const constants of [false, true]) {
		const { cpu, memory, executionAddressSpace } = createTestSystemCpu(image);
		const rom = image.romBytes.slice();
		const header = image.image.address - SYSTEM_ROM_BASE;
		if (constants) {
			writeLE32(rom, header + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET, ((CART_ROM_SIZE / BLUA32_CONSTANT_RECORD_SIZE) | 0) + 1);
		} else {
			// Only the extent of the individual operand plane is a machine bound.
			writeLE32(rom, header + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET, MAIN_RAM_SIZE / 4 + 1);
		}
		memory.installSystemRom(rom);
		const boot = executionAddressSpace.resolveSystemDomain();
		const before = cpu.captureRuntimeState(), ram = memory.captureSaveState();
		assert.throws(() => cpu.replaceExecutionImages([boot]), { message: constants ? 'BLua32 constant table exceeds the ROM address window.' : 'BLua32 image bank extents exceed main RAM.' });
		assert.deepEqual(cpu.captureRuntimeState(), before);
		assert.deepEqual(memory.captureSaveState(), ram);
	}
});

test('ROM literals use no guest backing and survive checkpoints in both execution backends', () => {
	const program = source();
	writeInstruction(program.text, 0, OpCode.LOADK, 0, 0, 1);
	writeInstruction(program.text, 1, OpCode.ADD, 1, 0, 0);
	writeInstruction(program.text, 2, OpCode.JMP, 0, 63, 61, 255);
	program.globalNames = [];
	program.systemGlobalNames = [];
	const image = linkRawTestSystemBlua32({ ...program, constants: [integerConstant(31), integerConstant(12), integerConstant(1024)] });
	const bare = linkRawTestSystemBlua32({ ...program, constants: [] });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu, memory } = createTestHeapServiceCpu(image, backend);
		const empty = createTestHeapServiceCpu(bare, backend).cpu;
		const occupied = nativeHeapReference(empty).heapAllocator.occupiedBytes();
		assert.equal(nativeHeapReference(cpu).heapAllocator.occupiedBytes(), occupied);
		assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), nativeHeapReference(empty).luaHeap.usedBytes());
		const installed = executionImageBindingOffset(SYSTEM_EXECUTION_DOMAIN_ID);
		assert.ok(cpu.isExecutionDomainResident(SYSTEM_EXECUTION_DOMAIN_ID));
		assert.deepEqual(memory.ramData().subarray(installed, installed + EXECUTION_IMAGE_BINDING_SIZE), new Uint8Array(EXECUTION_IMAGE_BINDING_SIZE));
		const backing = firmwareImageBackingOffset(nativeHeapReference(cpu).heapAllocator.managementOffset(), SYSTEM_EXECUTION_DOMAIN_ID);
		assert.deepEqual(memory.ramData().subarray(backing, backing + FIRMWARE_IMAGE_BACKING_SIZE), new Uint8Array(FIRMWARE_IMAGE_BACKING_SIZE));
		const ram = memory.captureSaveState(), state = cpu.captureRuntimeState();
		for (let replay = 0; replay < 2; ++replay) {
			cpu.runUntilDepth(0, 4000);
			assert.equal(cpu.readFrameRegister(0, 1), valueInteger(24));
			if (backend === CpuExecutionBackend.JavaScript) assert.ok(cpu.rootThread.currentFrame!.decodedPage!.compiledBlocks);
			memory.restoreSaveState(ram); cpu.restoreRuntimeState(state);
			assert.deepEqual(memory.captureSaveState().ram, ram.ram, 'restoring the literal cache performs no guest writes');
			assert.equal(nativeHeapReference(cpu).heapAllocator.occupiedBytes(), occupied);
		}
		cpu.reset(); cpu.reset();
		assert.equal(nativeHeapReference(cpu).heapAllocator.occupiedBytes(), occupied);
	}
});

test('reused ROM literal views recover the saved RAM String binding rather than the current branch', () => {
	const literal = 'canonical literal across divergent RAM histories';
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.LOADK, 0, 0, 0);
	writeInstruction(text, 1, OpCode.JMP, 0, 63, 62, 255);
	const pair = linkRawTestBlua32Pair(source(), {
		text, functions: [{ firstWord: 0, wordCount: 2 }], constants: [literal],
	});
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const memory = new Memory({ systemRom: pair.systemRomBytes, cartridgeSlots: cartridgeSlots(pair.cartRomBytes) }, PSX_MACHINE_SPEC.ramBytes);
		const addresses = new ExecutionAddressSpace(memory);
		const cpu = new CPU(memory, new IrqController(memory), addresses, backend);
		cpu.reset();
		admitTestHeapServiceCpu(cpu, addresses);
		const beforeCartridge = captureCpuCheckpoint(cpu);
		const binding = executionImageBindingOffset(0);
		const management = nativeHeapReference(cpu).heapAllocator.managementOffset();
		const backing = firmwareImageBackingOffset(management, 0);
		const systemBacking = firmwareImageBackingOffset(management, SYSTEM_EXECUTION_DOMAIN_ID);
		const systemDescriptor = memory.ramData().slice(systemBacking, systemBacking + FIRMWARE_IMAGE_BACKING_SIZE);
		const strings = () => memory.readRamRecordWord(binding + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET);
		const count = () => memory.readRamRecordWord(backing + FIRMWARE_IMAGE_BACKING_RAM_STRING_END_OFFSET);
		const activate = () => {
			// There are no cartridge names or other references to this RAM
			// String. The ROM literal is its only root after activation.
			const id = nativeHeapReference(cpu).stringPool.intern(literal);
			assert.ok(id >= RAM_BASE);
			const boot = addresses.resolveDomain(0)!;
			bindReferenceImageOperands(cpu, addresses, boot);
			assert.deepEqual(memory.ramData().subarray(systemBacking, systemBacking + FIRMWARE_IMAGE_BACKING_SIZE), systemDescriptor,
				'publishing Cart0 literals does not overwrite the preceding System backing');
			assert.equal(memory.readRamRecordWord(backing), strings(), 'with no global names the Cart0 backing begins at its literal table');
			assert.equal(memory.readRamRecordWord(backing + FIRMWARE_IMAGE_BACKING_BYTES_OFFSET), 4);
			cpu.replaceExecutionImages([boot]);
			cpu.writeFrameExecution(0, 0, pair.cartSymbols.functionAddresses[0], pair.cartImage.functions[0].codeAddress);
			assert.equal(count(), 1);
			assert.equal(memory.readRamRecordWord(strings()), id);
			return id;
		};
		const first = activate();
		nativeHeapReference(cpu).gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1);
		assert.equal(nativeHeapReference(cpu).gc.phase(), GcPhase.Mark);
		const original = captureCpuCheckpoint(cpu);
		restoreCpuCheckpoint(cpu, beforeCartridge);
		assert.equal(cpu.isExecutionDomainResident(0), false);
		nativeHeapReference(cpu).stringPool.intern('C' + literal.slice(1)); // Consume the same-sized record on the other branch.
		const second = activate();
		assert.notEqual(second, first);
		cpu.runUntilDepth(0, 4096);
		assert.equal(cpu.readFrameRegister(0, 0), valueString(second));
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(cpu.rootThread.currentFrame!.decodedPage!.compiledBlocks);
		const words = cpu['executionImageForDomain'](0)!.constWords;

		memory.restoreSaveState(original.memory);
		cpu.restoreRuntimeState(original.cpu);
		assert.deepEqual(memory.ramData(), original.memory.ram);
		const restored = cpu['executionImageForDomain'](0)!;
		assert.equal(restored.constWords, words, 'same mounted literals reuse their decoded backing');
		assert.equal(count(), 1);
		assert.equal(memory.readRamRecordWord(strings()), first);
		nativeHeapReference(cpu).gc.collect();
		assert.equal(nativeHeapReference(cpu).stringPool.find(literal), first);
		cpu.runUntilDepth(0, 4096);
		assert.equal(cpu.readFrameRegister(0, 0), valueString(first));
	}
});

test('remount invalidates a literal table in another image even when the backing array is reused', () => {
	const system = { ...source(), constants: [integerConstant(21)], globalNames: [], systemGlobalNames: [] };
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.LOADK, 0, 0, 0);
	writeInstruction(text, 1, OpCode.RET, 0, 2, 0);
	const pair = linkRawTestBlua32Pair(system, {
		text, functions: [{ firstWord: 0, wordCount: 2 }], constants: [integerConstant(41)],
	});
	const table = pair.systemImage.header.constantTableAddress;
	writeLE32(pair.cartRomBytes, pair.cartImage.address - CART_ROM_BASE + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET, table);
	const boot = () => {
		const memory = new Memory({ systemRom: pair.systemRomBytes, cartridgeSlots: cartridgeSlots(pair.cartRomBytes) }, PSX_MACHINE_SPEC.ramBytes);
		const addresses = new ExecutionAddressSpace(memory);
		const cpu = new CPU(memory, new IrqController(memory), addresses);
		cpu.reset();
		admitTestHeapServiceCpu(cpu, addresses);
		const cartridge = addresses.resolveDomain(0)!;
		bindReferenceImageOperands(cpu, addresses, cartridge);
		cpu.replaceExecutionImages([cartridge]);
		cpu.writeFrameExecution(0, 0, pair.cartSymbols.functionAddresses[0], pair.cartImage.functions[0].codeAddress);
		return cpu;
	};
	const cpu = boot(), previous = cpu['executionImageForDomain'](0)!.constWords;
	assert.equal(previous[0], 21);
	writeLE32(pair.systemRomBytes, table + BLUA32_CONSTANT_PAYLOAD_OFFSET, 73);
	cpu.memory.installSystemRom(pair.systemRomBytes);
	assert.equal(previous[0], 21, 'a media install does not rewrite already bound values');
	const replacement = captureCpuCheckpoint(boot());
	restoreCpuCheckpoint(cpu, replacement);
	runGuestToHalt(cpu, 256);
	const results: Value[] = [];
	cpu.readCompletionValues(results);
	assert.deepEqual(results, [valueInteger(73)]);
});

test('replacement consumes newly published global planes without changing firmware backing ownership', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.GETGL, 0, 0, 0);
	writeInstruction(text, 1, OpCode.JMP, 0, 63, 62, 255);
	const program = { text, functions: [{ firstWord: 0, wordCount: 2 }], globalNames: ['__index'], systemGlobalNames: [] };
	const next = linkRawTestSystemBlua32({ ...program, constants: ['replacement A', 'replacement B', 'replacement C'] });
	const previousMedia = next.romBytes.slice();
	writeLE32(previousMedia, next.image.address + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET, 1);
	const { cpu, memory, executionAddressSpace } = createTestHeapServiceCpu({ romBytes: previousMedia });
	const binding = executionImageBindingOffset(SYSTEM_EXECUTION_DOMAIN_ID);
	const backing = firmwareImageBackingOffset(nativeHeapReference(cpu).heapAllocator.managementOffset(), SYSTEM_EXECUTION_DOMAIN_ID);
	const before = memory.readRamRecordWord(binding);
	assert.notEqual(before, 0);
	assert.equal(memory.readRamRecordWord(backing), before);
	assert.equal(memory.readRamRecordWord(backing + FIRMWARE_IMAGE_BACKING_BYTES_OFFSET), 8);
	const key = nativeHeapReference(cpu).stringPool.intern('__index');
	setReferenceGlobal(cpu, key, valueInteger(73));
	const used = nativeHeapReference(cpu).luaHeap.usedBytes();

	memory.installSystemRom(next.romBytes);
	assert.equal(memory.readRamRecordWord(binding), before, 'mounting new bytes alone does not change installed operand ownership');
	assert.equal(memory.readRamRecordWord(backing + FIRMWARE_IMAGE_BACKING_BYTES_OFFSET), 8);
	const boot = executionAddressSpace.resolveSystemDomain();
	bindReferenceImageOperands(cpu, executionAddressSpace, boot);
	assert.notEqual(memory.readRamRecordWord(binding), before, 'the producer has already published new storage');
	assert.equal(memory.readRamRecordWord(backing + FIRMWARE_IMAGE_BACKING_BYTES_OFFSET), 16);
	const published = memory.ramData().slice();
	cpu.replaceExecutionImages([boot]);
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), used + 16, 'CPU publication does not release either allocation');
	assert.deepEqual(memory.ramData(), published);
	const replacement = captureCpuCheckpoint(cpu);
	for (let repeat = 0; repeat < 2; ++repeat) {
		assert.equal(cpu.runUntilDepth(0, 4096), RunResult.Yielded);
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(73));
		restoreCpuCheckpoint(cpu, replacement);
		assert.deepEqual(memory.ramData(), replacement.memory.ram);
	}
});

test('growing a fully traced strong table publishes just the inserted edges during the second pass', () => {
	const { cpu, memory } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const { gc } = nativeHeapReference(cpu), { tables } = gc;
	const slots = 8192, table = createReferenceTable(cpu, slots), pending = createReferenceTable(cpu, slots);
	const key = createReferenceTable(cpu), value = createReferenceTable(cpu);
	const frame = cpu.rootThread.currentFrame!;
	frame.registers.setTable(0, table);
	frame.registers.setTable(1, pending);
	frame.top = 2;
	const cursor = nativeHeapReference(cpu).heapAllocator.managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_TRACE_RECORD;
	const color = (address: number) => memory.readRamRecordByte(address + GC_COLOR_OFFSET) & GC_COLOR_MASK;
	const step = () => gc.step(valueNil(), valueNil(), valueNil(), 0, false, 256);
	for (let i = 0; i < 256 && (color(pending) !== 3 || memory.readRamRecordWord(cursor) === pending); ++i) step();
	assert.equal(gc.phase(), GcPhase.Mark);
	assert.equal(color(pending), 3);
	tables.set(pending, valueInteger(1), valueTable(table));
	for (let i = 0; i < 256 && gc.phase() === GcPhase.Mark; ++i) step();
	assert.equal(gc.phase(), GcPhase.MarkAgain);
	assert.equal(color(table), 3);
	assert.equal(gc.isAlive(key), false);
	assert.equal(gc.isAlive(value), false);
	const backing = tables.hashAddress(table), changed = memory.readRamRecordWord(gc.changedHeadOffset());
	tables.set(table, valueTable(key), valueTable(value));
	assert.notEqual(tables.hashAddress(table), backing, 'the hash insertion replaces physical storage');
	assert.equal(memory.readRamRecordWord(gc.changedHeadOffset()), changed);
	assert.equal(gc.isAlive(key), true);
	assert.equal(gc.isAlive(value), true);
	for (let i = 0; i < 256 && gc.phase() === GcPhase.MarkAgain; ++i) step();
	assert.equal(gc.phase(), GcPhase.Atomic);
	assert.ok(gc.finishFinalMark() < slots, 'the stopped pass does not scan the large table again');
	for (let i = 0; i < 256 && gc.active(); ++i) step();
	assert.equal(gc.active(), false);
	assert.equal(gc.tableRecordAddress(key), key);
	assert.equal(gc.tableRecordAddress(value), value);
	assert.equal(tables.get(table, valueTable(key)), valueTable(value));
});

test('temporary roots survive unbilled admission; unreachable allocations only add physical reclamation work', () => {
	const { cpu } = createTestHeapServiceCpu(linkRawTestSystemBlua32(source()));
	const table = createReferenceTable(cpu), id = nativeHeapReference(cpu).stringPool.intern(textToByteString('é😀'));
	const heap = [nativeHeapReference(cpu).luaHeap.usedBytes(), nativeHeapReference(cpu).luaHeap.collectionTarget()]; assert.equal(heap[0], bootBytes + 32 + 22);
	nativeHeapReference(cpu).luaHeap.setCollectionTarget(0); cpu.instructionBudgetRemaining = 1;
	nativeHeapReference(cpu).luaHeap.admit(0, valueTable(table), valueString(id));
	assert.equal(cpu.instructionBudgetRemaining, 1);
	assert.equal(nativeHeapReference(cpu).gc.isAlive(table), true, 'the first mark actually visited the temporary Table');
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes + 32 + 22); assert.equal(cpu.stringPool.toString(id), 'é😀');
	while (nativeHeapReference(cpu).gc.active()) nativeHeapReference(cpu).gc.step(valueTable(table), valueString(id));
	assert.equal(nativeHeapReference(cpu).gc.collect(), bootCollectionWork + 2);
	assert.equal(cpu.instructionBudgetRemaining, 1);
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), bootBytes);
});
