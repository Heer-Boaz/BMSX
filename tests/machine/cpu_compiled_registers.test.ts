import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeRegisterStores } from '../helpers/cpu_execution';
import { CompiledBlockExit, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { ValueTag, valueFloatBits } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { IO_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
test('output locals become observable only after their definition, including helper continuations', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeABC(text, 0, Bc.LDU32, 0, 1, 0);
	writeAD(text, 1, Bc.MOV, 20, 2);
	writeAJ(text, 2, Bc.JMP, 0, 0);
	writeAD(text, 3, Bc.MOV, 21, 20);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 22 }] }, 4);
	const address = image.image.header.bssAddress;
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const frame = cpu.rootThread.frameAtDepth(0);
	frame.registers.setInteger(1, address);
	cpu.runUntilDepth(0, 1024);
	const page = frame.code!, first = 0;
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
				assert.equal(state.remainingCycles, grant - BASE_CYCLES[OpCode.LOAD_MEM_D] - BASE_CYCLES[OpCode.MOV] - BASE_CYCLES[OpCode.JMP]);
				assert.equal(r.get(21), valueFloatBits(0x80000000)); assert.equal(state.registerTop, 21);
			} else {
				assert.equal(r.getPayload(21), source); assert.equal(state.registerTop, 22);
			}
		}
	}
});
