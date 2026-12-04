import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CompiledBlockExit, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import * as ClosureRecord from '../../machine/ts/machine/cpu/closure';
import * as Upvalue from '../../machine/ts/machine/cpu/upvalue';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { ValueTag, valueTag, valuePayload, valueFloatBits, valueFromTag, valueInteger, valueString, valueTable } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { IO_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { observeRegisterStores, publishedValue } from '../helpers/cpu_execution';

test('both open and closed upvalue paths define output-only region bindings', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.MOV, 8, 2, 0);
	writeInstruction(text, 1, OpCode.GETUP, 20, 0, 0);
	writeInstruction(text, 2, OpCode.JMP, 0, 0, 0);
	writeInstruction(text, 3, OpCode.MOV, 21, 20, 0);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 22 }] });
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const frame = cpu.rootThread.frameAtDepth(0), r = frame.registers;
	const bound = frame.closure;
	const cells = new Uint32Array(1);
	const replacement = cpu.luaHeap.allocateClosureRecord(1, false, cells, cells.length);
	const upvalue = cells[0];
	Upvalue.bindOpen(cpu.memory, upvalue, frame.thread.address, frame.stackBase + 8, 0, false);
	ClosureRecord.initializeRecord(cpu.memory, replacement, cpu.captureClosureBinding(bound), false, cpu.gc.white(), 1);
	ClosureRecord.setCaptureAddress(cpu.memory, replacement, 0, upvalue);
	frame.closureAddress = replacement;
	cpu.runUntilDepth(0, 1024);
	const page = frame.decodedPage!, first = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	const block = page.compiledBlocks!.entries[first]!;
	const other = cpu.bindThread(cpu.createThread(0));
	other.resizeStack(22);
	const values = [valueFromTag(ValueTag.False, 37), valueInteger(-1), valueFloatBits(0x80000000), valueFloatBits(0xffc01234),
		valueString(cpu.stringPool.intern('upvalue')), valueTable(cpu.createTable())];
	for (const source of ['own', 'other', 'closed']) for (const value of values) {
		if (source === 'closed') {
			if (Upvalue.isOpen(cpu.memory, upvalue)) Upvalue.close(cpu.gc, upvalue);
		} else {
			Upvalue.bindOpen(cpu.memory, upvalue, source === 'own' ? frame.thread.address : other.address, source === 'own' ? frame.stackBase + 8 : 8, 0, false);
		}
		Upvalue.store(cpu.gc, upvalue, valueTag(value), valuePayload(value));
		for (const grant of [1, 64]) {
			r.set(2, value);
			r.setInteger(8, 73); r.setInteger(20, 74); r.setInteger(21, 75);
			const state = { remainingCycles: grant, registerTop: 3, memoryAddress: 0 };
			block.region.execute(r, frame.executionImage.constWords, page, frame, block.entry, state);
			for (const register of grant === 1 ? [8, 20] : [8, 20, 21]) {
				assert.equal(publishedValue(r.get(register)), publishedValue(value), `${source} upvalue R${register}`);
			}
			if (grant === 1) assert.equal(r.getInteger(21), 75, 'an unexecuted successor leaves its destination intact');
		}
	}
});

test('output locals become observable only after their definition, including helper continuations', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.LOAD_MEM, 0, 1, MemoryAccessKind.U32LE);
	writeInstruction(text, 1, OpCode.MOV, 20, 2, 0);
	writeInstruction(text, 2, OpCode.JMP, 0, 0, 0);
	writeInstruction(text, 3, OpCode.MOV, 21, 20, 0);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 22 }] }, 4);
	const address = image.image.header.bssAddress;
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const frame = cpu.rootThread.frameAtDepth(0);
	frame.registers.setInteger(1, address);
	cpu.runUntilDepth(0, 1024);
	const page = frame.decodedPage!, first = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	const block = page.compiledBlocks!.entries[first]!;
	const old = cpu.createTable(), source = cpu.createTable();
	for (const mapped of [false, true]) for (const grant of [1, 64]) {
		const r = new ValueSlots(22);
		r.setEncoded(0, ValueTag.False, 37);
		r.setInteger(1, mapped ? address : IO_BASE);
		r.setTable(2, source); r.setTable(20, old);
		r.set(21, valueFloatBits(0x80000000));
		memory.writeMappedWord(address, 71);
		const writes = new Uint32Array(22);
		observeRegisterStores(r, register => { ++writes[register]; });
		const state = { remainingCycles: grant, registerTop: 3, memoryAddress: 0 };
		const exit = block.region.exits[block.region.execute(r, frame.executionImage.constWords, page, frame, block.entry, state)];
		if (!mapped) {
			assert.equal(exit.exit, CompiledBlockExit.ReadMemory);
			assert.equal(r.getTag(0), ValueTag.False); assert.equal(r.getPayload(0), 37);
			assert.equal(r.getPayload(20), old); assert.equal(writes[20], 0);
			assert.equal(r.get(21), valueFloatBits(0x80000000)); assert.equal(state.registerTop, 3);
		} else {
			assert.equal(r.getInteger(0), 71);
			assert.equal(r.getPayload(20), source, 'the successful inline load continues through its admitted source group');
			if (grant === 1) {
				assert.equal(writes[20], 1);
				assert.equal(state.remainingCycles, grant - BASE_CYCLES[OpCode.LOAD_MEM] - BASE_CYCLES[OpCode.MOV] - BASE_CYCLES[OpCode.JMP]);
				assert.equal(r.get(21), valueFloatBits(0x80000000)); assert.equal(state.registerTop, 21);
			} else {
				assert.equal(r.getPayload(21), source); assert.equal(state.registerTop, 22);
			}
		}
	}
});
