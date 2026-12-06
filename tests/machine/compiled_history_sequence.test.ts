import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { compileJavaScriptRegion } from '../../machine/ts/machine/cpu/compiled_region';
import { createDecodedInstructionPage } from '../../machine/ts/machine/cpu/execution_image';
import { HASH_NODE_BYTES, HASH_NODE_VALUE_WORD, HASH_NODE_VALUE_TAG } from '../../machine/ts/machine/cpu/table';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { valueTag, ValueTag, valueBool, valueInteger, valueNil, valueString } from '../../machine/ts/machine/cpu/value';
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
	const compile = (firstWord = 0, endWord = operations.length) => compileJavaScriptRegion([
		{ page, firstWord, endWord, pc: 0x1000 + firstWord * INSTRUCTION_BYTES,
			skippedInstructionWidth: 0, fallthrough: false },
	], frame.executionImage, cpu, globals, globals, cop0, -1);
	const registers = new ValueSlots(8), constants = frame.executionImage.constWords;
	const run = (region: ReturnType<typeof compile>, pool = constants) => {
		const state = { remainingCycles: 1000, registerTop: 0, memoryAddress: 0 };
		return region.exits[region.execute(registers, pool, page, frame, 0, state)];
	};
	return { cpu, memory, page, compile, registers, run, key: constants[0], tables: cpu.gc.tables };
}

test('rewind restores repeated field writes through a copied or rebound receiver', () => {
	const f = fixture([[OpCode.SETFIELD, 0, 0, 1], [OpCode.MOV, 3, 0, 0], [OpCode.SETFIELD, 3, 0, 2]]);
	const table = f.cpu.createTable(0, 256), other = f.cpu.createTable(0, 256);
	f.tables.setStringKey(table, f.key, valueInteger(17)); f.tables.setStringKey(other, f.key, valueInteger(17));
	f.registers.setTable(0, table); f.registers.setInteger(1, 29); f.registers.set(2, valueBool(false));
	const region = f.compile(), archive = new RamHistory(); archive.start(f.memory);
	const before = archive.capture(f.memory, null);
	assert.equal(f.run(region).exit, CompiledBlockExit.Continue);
	assert.equal(f.tables.getStringKey(table, f.key), f.registers.get(2));
	const after = archive.capture(f.memory, before);
	archive.restore(f.memory, after, before);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(17));
	archive.restore(f.memory, before, after);
	assert.equal(f.tables.getStringKey(table, f.key), f.registers.get(2));
	archive.restore(f.memory, after, before);

	assert.equal(f.run(f.compile(0, 2)).exit, CompiledBlockExit.Continue);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(29));
	const prefix = archive.capture(f.memory, before);
	assert.equal(f.run(f.compile(2)).exit, CompiledBlockExit.Continue);
	assert.equal(valueTag(f.tables.getStringKey(table, f.key)), ValueTag.False);
	const resumed = archive.capture(f.memory, prefix);
	archive.restore(f.memory, resumed, prefix);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(29));
	archive.restore(f.memory, prefix, before);
	f.registers.setTable(0, other);
	assert.equal(f.run(region).exit, CompiledBlockExit.Continue);
	assert.equal(valueTag(f.tables.getStringKey(other, f.key)), ValueTag.False);
	const rebound = archive.capture(f.memory, before);
	archive.restore(f.memory, rebound, before);
	assert.equal(f.tables.getStringKey(other, f.key), valueInteger(17));
});

test('rewind restores writes to both receivers', () => {
	const f = fixture([[OpCode.SETFIELD, 0, 0, 1], [OpCode.MOV, 0, 4, 0], [OpCode.SETFIELD, 0, 0, 2]]);
	const table = f.cpu.createTable(0, 256), other = f.cpu.createTable(0, 256);
	for (const receiver of [table, other]) f.tables.setStringKey(receiver, f.key, valueInteger(17));
	f.registers.setTable(0, table); f.registers.setTable(4, other);
	f.registers.setInteger(1, 29); f.registers.setInteger(2, 41);
	const archive = new RamHistory(); archive.start(f.memory);
	const before = archive.capture(f.memory, null);
	assert.equal(f.run(f.compile()).exit, CompiledBlockExit.Continue);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(29));
	assert.equal(f.tables.getStringKey(other, f.key), valueInteger(41));
	const after = archive.capture(f.memory, before);
	archive.restore(f.memory, after, before);
	assert.equal(f.tables.getStringKey(table, f.key), valueInteger(17));
	assert.equal(f.tables.getStringKey(other, f.key), valueInteger(17));
});

test('rewind restores array writes including a changed dynamic key', () => {
	const f = fixture([[OpCode.SETI, 0, 1, 1], [OpCode.SETI, 0, 1, 2],
		[OpCode.SETT, 0, 3, 2], [OpCode.KSMI, 3, 0, 0], [OpCode.SETT, 0, 3, 2]]);
	f.page.sbx[3] = 2049;
	const table = f.cpu.createTable(4096, 0);
	f.registers.setTable(0, table); f.registers.setNil(1); f.registers.setInteger(2, 41); f.registers.setInteger(3, 2);
	const archive = new RamHistory(); archive.start(f.memory);
	const before = archive.capture(f.memory, null);
	assert.equal(f.run(f.compile()).exit, CompiledBlockExit.Continue);
	const after = archive.capture(f.memory, before);
	for (const i of [1, 2, 2049]) assert.equal(f.tables.getInteger(table, i), valueInteger(41));
	archive.restore(f.memory, after, before);
	assert.equal(f.tables.length(table), 0);
	for (const i of [1, 2, 2049]) assert.equal(valueTag(f.tables.getInteger(table, i)), ValueTag.Nil);
	archive.restore(f.memory, before, after);
	for (const i of [1, 2, 2049]) assert.equal(f.tables.getInteger(table, i), valueInteger(41));
});

test('a coalesced field sequence restores both TValue lanes at the end of an archive page', () => {
	const f = fixture([[OpCode.SETFIELD, 0, 0, 1], [OpCode.SETFIELD, 0, 0, 2]]);
	const table = f.cpu.createTable(0, 256);
	const backing = f.tables.hashAddress(table) & RAM_RECORD_WORD_MASK;
	let straddlingSlot = 0;
	while (straddlingSlot < 256 && ((backing + straddlingSlot * HASH_NODE_BYTES) & 4095) < 4096 - HASH_NODE_BYTES) ++straddlingSlot;
	assert.ok(straddlingSlot < 256);
	const probe = { node: -1, value: valueNil() };
	let key = 0;
	for (let index = 0; index < 8192; ++index) {
		const candidate = f.cpu.stringPool.intern(`sequence straddle ${index}`);
		f.tables.beginStringProbe(table, candidate, probe);
		if (probe.node === straddlingSlot) { key = candidate; break; }
	}
	assert.notEqual(key, 0);
	f.tables.setStringKey(table, key, valueInteger(17));
	f.registers.setTable(0, table); f.registers.setInteger(1, 29); f.registers.set(2, valueBool(false));
	const archive = new RamHistory(); archive.start(f.memory);
	const before = archive.capture(f.memory, null);
	assert.equal(f.run(f.compile(), Uint32Array.of(key)).exit, CompiledBlockExit.Continue);
	const after = archive.capture(f.memory, before), node = backing + (straddlingSlot * HASH_NODE_BYTES);
	for (const offset of [node + HASH_NODE_VALUE_WORD, node + HASH_NODE_VALUE_TAG])
		assert.notEqual(after[offset >>> 12], before[offset >>> 12]);
	archive.restore(f.memory, after, before);
	assert.equal(f.tables.getStringKey(table, key), valueInteger(17));
	archive.restore(f.memory, before, after);
	assert.equal(f.tables.getStringKey(table, key), f.registers.get(2));
});

test('a later field overwrite cannot discard the value seen by an intervening guard', () => {
	for (const guarded of [false, true]) {
		const f = fixture([[OpCode.SETFIELD, 0, 0, -1], guarded ? [OpCode.GETFIELD, 5, 4, 0] : [OpCode.MOV, 5, 4, 0],
			[OpCode.SETFIELD, 0, 0, 3]]);
		const t = f.cpu.createTable();
		f.registers.setTable(0, t); f.registers.setInteger(3, 10); f.registers.setNil(4);
		const exit = f.run(f.compile());
		assert.equal(exit.exit === CompiledBlockExit.Continue, !guarded);
		assert.equal(f.tables.getStringKey(t, f.key), guarded ? valueString(f.key) : valueInteger(10));
	}
});

test('an insertion through an unknown receiver invalidates the previous JS slot', () => {
	const f = fixture([[OpCode.SETFIELD, 0, 0, 1], [OpCode.SETT, 2, 3, 4], [OpCode.GETFIELD, 5, 0, 0]]);
	const t = f.cpu.createTable();
	f.registers.setTable(0, t); f.registers.setTable(2, t);
	f.registers.setInteger(1, 21); f.registers.setInteger(4, 22);
	const other = valueString(f.cpu.stringPool.intern('second')); f.registers.set(3, other);
	assert.equal(f.run(f.compile()).exit, CompiledBlockExit.Continue);
	assert.equal(f.tables.hashSize(t), 2);
	assert.equal(f.registers.get(5), valueInteger(21)); assert.equal(f.tables.get(t, other), valueInteger(22));
});

test('compiled length tests the method rather than the presence of a metatable', () => {
	const f = fixture([[OpCode.LEN, 1, 0, 0]]);
	const t = f.cpu.createTable(1), mt = f.cpu.createTable();
	f.tables.setInteger(t, 1, valueInteger(7)); f.tables.setMetatableAddress(t, mt);
	f.registers.setTable(0, t);
	const region = f.compile();
	assert.equal(f.run(region).exit, CompiledBlockExit.Continue);
	assert.equal(f.registers.get(1), valueInteger(1));
	f.tables.setStringKey(mt, f.cpu.gc.lengthKey, valueBool(false));
	f.registers.setInteger(1, 99);
	assert.equal(f.run(region).exit, CompiledBlockExit.Length);
	assert.equal(f.registers.get(1), valueInteger(99));
});
