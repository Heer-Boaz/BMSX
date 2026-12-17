import { ValueTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ValueSlots } from '../../machine/ts/machine/cpu/values/value_slots';
import { MAPPED_BUS_MASTER_DMA } from '../../machine/ts/machine/memory/bus_signals';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { RamHistory } from '../../machine/ts/machine/runtime/history/ram_history';
import { MAIN_RAM_SIZE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';

test('rewind shares unchanged pages, sees every write, and branches from the installed version', () => {
	const memory = new Memory({ systemRom: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const archive = new RamHistory();
	archive.start(memory);
	const first = archive.capture(null);
	const code = 0x80;
	const dma = 0x3ffc;
	const record = 0x71f0;
	memory.writeRamRecordWord(RAM_BASE + code, 1);
	memory.writeRamRecordByte(RAM_BASE + code, 1);
	memory.writeU32(RAM_BASE + code + 4, 2);
	memory.transferDmaBlock(0, RAM_BASE + dma, 2, 4, 4, MAPPED_BUS_MASTER_DMA, MAPPED_BUS_MASTER_DMA);
	memory.writeRamRecordByte(RAM_BASE + record, 9);
	const second = archive.capture(first);
	const changed = new Set([code, dma, dma + 4, record].map(offset => offset >>> 12));
	for (let index = 0; index < first.length; ++index)
		assert.equal(first[index] !== second[index], changed.has(index), `checkpoint page ${index}`);
	archive.restore(first);
	assert.deepEqual([memory.readRamRecordWord(RAM_BASE + dma), memory.readRamRecordWord(RAM_BASE + dma + 4), memory.readRamRecordByte(RAM_BASE + record)], [0, 0, 0]);
	memory.writeRamRecordWord(RAM_BASE + code, 3);
	const branch = archive.capture(first);
	assert.equal(branch[dma >>> 12], first[dma >>> 12]);
	archive.restore(second);
	assert.deepEqual([memory.readRamRecordWord(RAM_BASE + code), memory.readRamRecordWord(RAM_BASE + dma), memory.readRamRecordWord(RAM_BASE + dma + 4),
		memory.readRamRecordByte(RAM_BASE + record)], [1, 0x04030201, 0x08070605, 9]);
	memory.writeRamRecordWord(RAM_BASE + code, 4);
	archive.capture(second, second);
	archive.restore(branch);
	assert.equal(memory.readRamRecordWord(RAM_BASE + code), 3);
	archive.restore(second);
	assert.equal(memory.readRamRecordWord(RAM_BASE + code), 4);
});

test('a private slot preserves numeric bits through copy and rewind', () => {
	const memory = new Memory({ systemRom: Uint8Array.of(1, 2, 3, 4), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const page = 4096, boundary = MAIN_RAM_SIZE - 8 * page, slots = page / 8;
	memory.setRamBusEnd(RAM_BASE + boundary);
	const registers = new ValueSlots(0);
	const archive = new RamHistory();
	archive.start(memory);
	const before = archive.capture(null);
	registers.bindRam(memory, RAM_BASE + boundary, slots);
	registers.setFloatBits(0, 0x80000000);
	assert.equal(memory.readRamRecordWord(RAM_BASE + boundary), 0x80000000);
	const copy = new ValueSlots(0);
	copy.bindRam(memory, RAM_BASE + boundary + 3 * page, slots);
	copy.copySlotFrom(registers, 0, 0);
	const after = archive.capture(before);
	archive.restore(before);
	assert.equal(copy.getTag(0), ValueTag.Nil);
	archive.restore(after);
	assert.equal(copy.getTag(0), ValueTag.Float);
	assert.equal(copy.getPayload(0), 0x80000000);
});
