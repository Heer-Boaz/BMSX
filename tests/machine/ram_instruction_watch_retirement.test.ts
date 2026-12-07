import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueInteger } from '../../machine/ts/machine/cpu/value';

import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { MAPPED_PAGE_BYTE_SHIFT, MAPPED_PAGE_BYTE_SIZE, MappedPageWriteWatches } from '../../machine/ts/machine/memory/mapped_page';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { DYNAMIC_RAM_BASE, MAIN_RAM_SIZE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BUS_FAULT_UNMAPPED, IO_SYS_BUS_FAULT_CODE, IO_SYS_BUS_FAULT_ADDR } from '../../machine/ts/spec/bmsx/io';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { cartridgeSlots } from '../helpers/cartridge';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { compiledEntryAt } from '../helpers/cpu_execution';
test('shrinking public RAM retires code watches without disarming history', () => {
	const memory = new Memory({ systemRom: new Uint8Array(4), cartridgeSlots: cartridgeSlots() }, PSX_MACHINE_SPEC.ramBytes);
	let codeWrites = 0;
	const ranges: number[][] = [];
	memory.attachMappedPageInvalidator({
		invalidateMappedWords: () => { ++codeWrites; },
		invalidateMappedRange: (first, end) => { ranges.push([first, end]); },
	});
	const watches = memory.ramWriteWatches(), first = DYNAMIC_RAM_BASE - RAM_BASE;
	const retired = first + MAPPED_PAGE_BYTE_SIZE;
	watches.armCodeRange(first, 4); watches.armCodeRange(retired, 8); watches.armHistoryWrites();
	memory.setRamBusEnd(RAM_BASE + retired);
	assert.deepEqual(ranges, [[RAM_BASE + retired, RAM_BASE + MAIN_RAM_SIZE]]);
	assert.equal(watches.anyWatched(first, 4), true);
	assert.equal(watches.anyWatched(retired, 8), false);
	assert.equal(watches.historyPageDirty(retired >>> MAPPED_PAGE_BYTE_SHIFT, (retired >>> MAPPED_PAGE_BYTE_SHIFT) + 1), false);
	memory.writeRamRecordWord(retired, 7);
	assert.equal(codeWrites, 0, 'a private record write has no obsolete fetch watch');
	assert.equal(watches.historyPageDirty(retired >>> MAPPED_PAGE_BYTE_SHIFT, (retired >>> MAPPED_PAGE_BYTE_SHIFT) + 1), true);
	memory.writeRamRecordWord(first, 9); assert.equal(codeWrites, 1);
});

test('retirement clears exactly its code-word range across watch groups and pages', () => {
	const watches = new MappedPageWriteWatches(3 * MAPPED_PAGE_BYTE_SIZE);
	watches.armCodeRange(0, 3 * MAPPED_PAGE_BYTE_SIZE); watches.armHistoryWrites();
	const first = 31 * 4, end = 2 * MAPPED_PAGE_BYTE_SIZE + 4;
	watches.clearCodeRange(first, end - first);
	for (let word = 0; word < 3 * MAPPED_PAGE_BYTE_SIZE / 4; ++word)
		assert.equal(watches.anyWatched(word * 4, 4), word * 4 < first || word * 4 >= end);
	assert.equal(watches.historyPageDirty(0, 3), false);
});

test('ordinary writes cannot mutate private image maps or embedded constants', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.GETGL, 0, 0);
	writeAD(text, 1, Bc.LOADK, 1, 0);
	writeABC(text, 2, Bc.ADDVV, 2, 0, 1);
	writeAJ(text, 3, Bc.JMP, 0, -4);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 3 }],
		constants: [integerConstant(7)], globalNames: ['first', 'second'] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const frame = cpu.rootThread.frameAtDepth(0), execution = frame.executionImage;
	cpu.setGlobalByKey(cpu.stringPool.find('first')!, valueInteger(10));
	cpu.setGlobalByKey(cpu.stringPool.find('second')!, valueInteger(20));
	assert.equal(cpu.runUntilDepth(0, 4096), RunResult.Yielded);
	assert.equal(frame.registers.getInteger(2), 17);
	assert.ok(compiledEntryAt(frame, image.image.functions[0].codeAddress), 'the fixture exercises a real compiled region');
	for (const [address, replacement] of [[execution.globalMapBase, memory.readRamRecordWord(execution.globalMapBase + 4)], [execution.constantBase, 13]]) {
		assert.ok(address >= memory.ramBusEnd()); const before = memory.readRamRecordWord(address);
		memory.clearBusFault(); memory.writeMappedU32LE(address, replacement);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), address);
		assert.equal(memory.readRamRecordWord(address), before, 'private image words are not a public mutation interface');
	}
	cpu.runUntilDepth(0, 128);
	assert.equal(frame.registers.getInteger(2), 17, 'compiled guest lookup and constants retain their original semantics');
});
