import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { compileJavaScriptRegion } from '../../machine/ts/machine/cpu/compiled_region';
import { createDecodedInstructionPage } from '../../machine/ts/machine/cpu/execution_image';
import { HASH_NODE_SHIFT, HASH_NODE_VALUE_WORD, HASH_NODE_VALUE_TAG, TableHeader } from '../../machine/ts/machine/cpu/table';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { ValueTag, valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SHIFT } from '../../machine/ts/machine/memory/mapped_page';
import { RamHistory } from '../../machine/ts/machine/runtime/history/ram_history';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { RAM_RECORD_WORD_MASK } from '../../machine/ts/spec/bmsx/memory_map';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';

function fixture(operations: readonly [op: OpCode, a: number, b: number, c: number][]) {
	const text = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, constants: ['sequence field'], functions: [{ firstWord: 0, wordCount: 1 }] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const frame = cpu.rootThread.currentFrame!;
	const page = createDecodedInstructionPage({ key: 0, cacheable: true, readBytes: null,
		readByteOffset: 0, writeWatches: null, writeWatchIndex: 0 });
	page.widths.fill(1);
	for (let word = 0; word < operations.length; ++word) {
		const [op, a, b, c] = operations[word];
		page.ops[word] = op; page.a[word] = a; page.b[word] = b; page.c[word] = c;
	}
	const globals = new ValueSlots(0), cop0 = new Uint32Array(0);
	const compile = (firstWord = 0) => compileJavaScriptRegion([
		{ page, firstWord, endWord: operations.length, pc: 0x1000 + firstWord * INSTRUCTION_BYTES,
			skippedInstructionWidth: 0, fallthrough: false },
	], frame.executionImage, memory, cpu.stringPool, globals, globals, cop0, cpu.gc);
	const registers = new ValueSlots(8), constants = frame.executionImage.constWords;
	const run = (region: ReturnType<typeof compile>, pool = constants) => {
		const state = { remainingCycles: 1000, registerTop: 0, memoryAddress: 0 };
		return region.exits[region.execute(registers, pool, page, frame, 0, state)];
	};
	const markWrites: number[] = [];
	Object.defineProperties(memory, {
		wd: { value: (address: number, value: number) => { markWrites.push(address); memory.writeRamRecordWord(address, value); } },
		wb: { value: (address: number, value: number) => { markWrites.push(address); memory.writeRamRecordByte(address, value); } },
	});
	return { cpu, memory, page, compile, registers, run, markWrites, key: constants[0], tables: cpu.gc.tables };
}

test('a repeated field shares history admission through a receiver copy and re-admits after capture or cold exit', () => {
	const f = fixture([[OpCode.SETFIELD, 0, 0, 1], [OpCode.MOV, 3, 0, 0], [OpCode.SETFIELD, 3, 0, 2]]);
	const table = f.cpu.createTable(0, 256), other = f.cpu.createTable(0, 256);
	f.tables.setStringKey(table, f.key, valueInteger(17)); f.tables.setStringKey(other, f.key, valueInteger(17));
	const slot = { value: valueNil(), slot: -1 };
	f.tables.getStringKeyCached(table, f.key, -1, slot);
	f.page.tableCacheSlots[0] = f.page.tableCacheSlots[2] = slot.slot;
	f.registers.setTable(0, table); f.registers.setInteger(1, 29); f.registers.setEncoded(2, ValueTag.False, 73);
	const region = f.compile(), archive = new RamHistory(); archive.start(f.memory);
	const before = archive.capture(f.memory, null);
	assert.equal(f.run(region).exit, CompiledBlockExit.Continue);
	assert.equal(f.markWrites.length, 2, 'only the first successful payload/tag pair performs history admission');
	assert.equal(f.tables.getStringKey(table, f.key), f.registers.get(2));
	const after = archive.capture(f.memory, before);
	archive.restore(f.memory, after, before);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(17));
	archive.restore(f.memory, before, after);
	assert.equal(f.tables.getStringKey(table, f.key), f.registers.get(2));
	archive.restore(f.memory, after, before);

	f.page.tableCacheSlots[2] = -1; f.markWrites.length = 0;
	assert.equal(f.run(region).exit, CompiledBlockExit.WriteField);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(29), 'a later miss preserves the completed prefix');
	const prefix = archive.capture(f.memory, before);
	f.page.tableCacheSlots[2] = slot.slot; f.markWrites.length = 0;
	assert.equal(f.run(f.compile(2)).exit, CompiledBlockExit.Continue);
	assert.equal(f.markWrites.length, 2, 'the independent semantic continuation owns a fresh admission');
	const resumed = archive.capture(f.memory, prefix);
	archive.restore(f.memory, resumed, prefix);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(29));
	archive.restore(f.memory, prefix, before);
	f.registers.setTable(0, other); f.markWrites.length = 0;
	assert.equal(f.run(region).exit, CompiledBlockExit.Continue);
	assert.equal(f.markWrites.length, 2, 'a later execution starts with an empty write proof');
	const rebound = archive.capture(f.memory, before);
	archive.restore(f.memory, rebound, before);
	assert.equal(f.tables.getStringKey(other, f.key), valueInteger(17));
});

test('new receiver definitions keep separate history admissions', () => {
	const f = fixture([[OpCode.SETFIELD, 0, 0, 1], [OpCode.MOV, 0, 4, 0], [OpCode.SETFIELD, 0, 0, 2]]);
	const table = f.cpu.createTable(0, 256), other = f.cpu.createTable(0, 256);
	for (const receiver of [table, other]) f.tables.setStringKey(receiver, f.key, valueInteger(17));
	const slot = { value: valueNil(), slot: -1 };
	f.tables.getStringKeyCached(table, f.key, -1, slot);
	f.page.tableCacheSlots[0] = f.page.tableCacheSlots[2] = slot.slot;
	f.registers.setTable(0, table); f.registers.setTable(4, other);
	f.registers.setInteger(1, 29); f.registers.setInteger(2, 41);
	const archive = new RamHistory(); archive.start(f.memory);
	const before = archive.capture(f.memory, null);
	assert.equal(f.run(f.compile()).exit, CompiledBlockExit.Continue);
	assert.equal(f.markWrites.length, 4);
	const after = archive.capture(f.memory, before);
	archive.restore(f.memory, after, before);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(17));
	assert.equal(f.tables.getStringKey(other, f.key), valueInteger(17));
});

test('a later array write still marks its first length change and a new dynamic-key definition', () => {
	const f = fixture([[OpCode.SETI, 0, 1, 1], [OpCode.SETI, 0, 1, 2],
		[OpCode.SETT, 0, 3, 2], [OpCode.KSMI, 3, 0, 0], [OpCode.SETT, 0, 3, 2]]);
	f.page.sbx[3] = 2049;
	const table = f.cpu.createTable(4096, 0);
	f.registers.setTable(0, table); f.registers.setNil(1); f.registers.setInteger(2, 41); f.registers.setInteger(3, 2);
	f.memory.ramWriteWatches().armHistoryWrites();
	assert.equal(f.run(f.compile()).exit, CompiledBlockExit.Continue);
	const header = (table & RAM_RECORD_WORD_MASK) + TableHeader.Length;
	assert.equal(f.memory.readRamRecordWord(header), 2);
	assert.equal(f.markWrites.filter(address => address === header).length, 2,
		'the second write first changes length, and the next distinct key advances it again');
	assert.equal(f.markWrites.filter(address => address !== header).length, 6,
		'the repeated fixed index shares its lanes, while the two different dynamic keys retain theirs');
	const words = f.tables.arrayAddress(table) & RAM_RECORD_WORD_MASK, tags = words + 4096 * 4;
	for (const address of [header, words, tags, words + 2048 * 4, tags + 2048]) {
		const group = address >>> MAPPED_PAGE_BYTE_SHIFT;
		assert.ok(f.memory.ramWriteWatches().historyPageDirty(group, group + 1));
	}
});

test('a coalesced field sequence restores both archive pages of an eight-byte-aligned hash node', () => {
	const f = fixture([[OpCode.SETFIELD, 0, 0, 1], [OpCode.SETFIELD, 0, 0, 2]]);
	let table = f.cpu.createTable(0, 256);
	for (let attempt = 0; (f.tables.hashAddress(table) & 15) !== 8 && attempt < 8; ++attempt) {
		f.cpu.heapAllocator.allocate(16, true); table = f.cpu.createTable(0, 256);
	}
	const backing = f.tables.hashAddress(table) & RAM_RECORD_WORD_MASK;
	assert.equal(backing & 15, 8);
	let prediction = 0;
	while (((backing + (prediction << HASH_NODE_SHIFT) + HASH_NODE_VALUE_WORD) & 4095) !== 4092) ++prediction;
	assert.ok(prediction < 256);
	const probe = { node: -1, remaining: 0, value: valueNil(), slot: -1 };
	let key = 0;
	for (let index = 0; index < 8192; ++index) {
		const candidate = f.cpu.stringPool.intern(`sequence straddle ${index}`);
		f.tables.beginStringProbe(table, candidate, probe);
		if (probe.node === prediction) { key = candidate; break; }
	}
	assert.notEqual(key, 0);
	f.tables.setStringKey(table, key, valueInteger(17));
	f.page.tableCacheSlots[0] = f.page.tableCacheSlots[1] = prediction;
	f.registers.setTable(0, table); f.registers.setInteger(1, 29); f.registers.setEncoded(2, ValueTag.False, 73);
	const archive = new RamHistory(); archive.start(f.memory);
	const before = archive.capture(f.memory, null);
	assert.equal(f.run(f.compile(), Uint32Array.of(key)).exit, CompiledBlockExit.Continue);
	assert.equal(f.markWrites.length, 2);
	const after = archive.capture(f.memory, before), node = backing + (prediction << HASH_NODE_SHIFT);
	for (const offset of [node + HASH_NODE_VALUE_WORD, node + HASH_NODE_VALUE_TAG])
		assert.notEqual(after[offset >>> 12], before[offset >>> 12]);
	archive.restore(f.memory, after, before);
	assert.equal(f.tables.getStringKey(table, key), valueInteger(17));
	archive.restore(f.memory, before, after);
	assert.equal(f.tables.getStringKey(table, key), f.registers.get(2));
});
