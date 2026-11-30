import assert from 'node:assert/strict';
import test from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { SsaValueType as T } from '../../toolchain/ts/lua/compiler/optimizer/value_types';
import { IndirectCallEmitter } from '../../toolchain/ts/lua/compiler/indirect_calls';
import { WordCallRegister as R, tupleCallScratch } from '../../toolchain/ts/lua/compiler/call_abi';
import { emitDirectTuple, emitWordTuple } from '../../toolchain/ts/lua/compiler/word_values';
import { linkRawTestSystemBlua32, createTestSystemCpu } from '../helpers/blua32';

for (const recordWords of [0, 6]) test(`ABI tuple placement across ${recordWords} activation-record words preserves every result`, () => {
	const frame = {
		bases: Uint32Array.of(20, 21 + recordWords, 23 + recordWords, 23 + recordWords, 24 + recordWords),
		widths: Uint8Array.of(1, 2, 0, 1, 1),
		homeTypes: Uint16Array.of(T.Integer, T.Any, T.Nil, T.Boolean, T.String),
		formalCount: 1, wordCount: 25 + recordWords, scratch: tupleCallScratch,
	};
	const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
	for (let dest = 14; dest <= 26; ++dest) {
		const rows: Instruction[] = [];
		emitWordTuple(rows, origin, frame, 0, dest, 5, 3);
		const text = new Uint8Array((rows.length + 1) * INSTRUCTION_BYTES);
		for (const [i, row] of rows.entries()) {
			if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
			else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c);
		}
		writeInstruction(text, rows.length, OpCode.HALT, 0, 0, 0);
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
			text, functions: [{ firstWord: 0, wordCount: rows.length + 1, maxStack: 36 }],
		}));
		const backing = cpu.backingAddress;
		for (const [i, value] of [0xffffffff, 0xffa12345, ValueTag.Float, 1, 177].entries())
			memory.writeRamRecordWord(backing + 4 * (20 + i + (i === 0 ? 0 : recordWords)), value);
		assert.equal(cpu.run(1000), RunResult.Halted);
		assert.deepEqual(Array.from({ length: 10 }, (_, i) => memory.readRamRecordWord(backing + 4 * (dest + i))),
			[0xffffffff, ValueTag.Integer, 0xffa12345, ValueTag.Float, 0, ValueTag.Nil, 0, ValueTag.True, 177, ValueTag.String],
			`pair vector at R${dest}`);
	}
});

test('entry pads missing formals and moves an overlapping variadic tail before local initialization', () => {
	const rows: Instruction[] = [];
	const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
	new IndirectCallEmitter(rows, origin).enter(2, true)!.b = 22;
	const text = new Uint8Array((rows.length + 1) * INSTRUCTION_BYTES);
	for (const [i, row] of rows.entries()) {
		if (row.op === OpCode.JMP) {
			const disp = row.target! - i - 1;
			writeInstruction(text, i, row.op, 0, disp >> 6 & 63, disp & 63, disp >> 12 & 255);
		} else if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
		else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c);
	}
	writeInstruction(text, rows.length, OpCode.HALT, 0, 0, 0);
	for (const supplied of [0, 1, 2, 5]) {
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
			text, functions: [{ firstWord: 0, wordCount: rows.length + 1, maxStack: 32 }],
		}));
		const backing = cpu.backingAddress;
		memory.writeRamRecordWord(backing + 4 * R.Count, supplied);
		for (let i = 0; i < 12; ++i) memory.writeRamRecordWord(backing + 4 * (R.FirstLocal + i), 700 + i);
		assert.equal(cpu.run(1000), RunResult.Halted);
		const read = (lane: number) => memory.readRamRecordWord(backing + 4 * lane);
		assert.equal(read(R.ExtraCount), Math.max(0, supplied - 2));
		assert.equal(read(R.ExtraLane), 22);
		for (let i = 0; i < 4; ++i) assert.equal(read(R.FirstLocal + i), i < 2 * supplied ? 700 + i : 0);
		for (let i = 0; i < 2 * (supplied - 2); ++i) assert.equal(read(22 + i), 704 + i);
	}
});

for (const scalar of [false, true]) test(`variadic caller preserves its extras across a nested ${scalar ? 'scalar' : 'pair'} signature`, () => {
	const rows: Instruction[] = [];
	const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
	const frame = { bases: Uint32Array.of(16, 18), widths: Uint8Array.of(2, 2), homeTypes: Uint16Array.of(T.Any, T.Any), formalCount: 0, wordCount: 20, scratch: tupleCallScratch };
	let call: Instruction;
	new IndirectCallEmitter(rows, origin).invokeAboveTuple(frame, 0, 16, 1, 1, () => {
		call = { ...origin, op: OpCode.JAL, a: R.Link }; rows.push(call);
		return 20;
	}, 0, undefined, scalar ? { ...frame, formalCount: 1, bases: Uint32Array.of(9), widths: Uint8Array.of(1),
		homeTypes: Uint16Array.of(T.Integer), scalarResult: T.Integer } : undefined);
	rows.push({ ...origin, op: OpCode.HALT });
	call!.target = rows.length;
	// The scalar signature returns its one argument word in Count.
	if (scalar) rows.push({ ...origin, op: OpCode.MOV, a: R.Count, b: 9 });
	rows.push({ ...origin, op: OpCode.JREG, a: R.Link });
	const text = new Uint8Array(rows.length * INSTRUCTION_BYTES);
	for (const [i, row] of rows.entries()) {
		if (row.op === OpCode.JMP || row.op === OpCode.JAL) {
			const disp = row.target! - i - 1;
			writeInstruction(text, i, row.op, row.a, disp >> 6 & 63, disp & 63, disp >> 12 & 255);
		} else if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
		else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c);
	}
	const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
		text, functions: [{ firstWord: 0, wordCount: rows.length, maxStack: 60 }], constants: [23],
	}));
	const backing = cpu.backingAddress;
	const put = (lane: number, word: number) => memory.writeRamRecordWord(backing + 4 * lane, word);
	const read = (lane: number) => memory.readRamRecordWord(backing + 4 * lane);
	put(R.ExtraLane, 20); put(R.ExtraCount, 4);
	put(16, 900); put(17, ValueTag.Closure); put(18, 72); put(19, ValueTag.Integer);
	for (let i = 0; i < 8; ++i) put(20 + i, 800 + i);
	assert.equal(cpu.run(2000), RunResult.Halted);
	assert.deepEqual([read(16), read(17)], [72, ValueTag.Integer]);
	for (let i = 0; i < 8; ++i) assert.equal(read(20 + i), 800 + i);
	assert.equal(read(28 + R.FrameDelta), 28);
	assert.deepEqual([read(28 + R.Callable), read(28 + R.CallableTag)], [900, ValueTag.Closure]);
});

test('direct Boolean return uses one word and expands at the consuming call', () => {
	for (const wanted of [3, -1]) {
		const rows: Instruction[] = [];
		const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
		let call: Instruction;
		new IndirectCallEmitter(rows, origin).invoke(0, R.Count, 0, wanted, () => {
			call = { ...origin, op: OpCode.JAL, a: R.Link };
			rows.push(call);
			return 2;
		}, 0, undefined, 1, 0, R.Index, { type: T.Boolean, slot: 0, frame: {
			bases: Uint32Array.of(R.Count, R.Count + 2, R.Count + 4), widths: Uint8Array.of(2, 2, 2),
			homeTypes: Uint16Array.of(T.Any, T.Any, T.Any), scratch: tupleCallScratch, formalCount: 0, wordCount: R.Count + 6,
		} });
		rows.push({ ...origin, op: OpCode.HALT });
		call!.target = rows.length;
		rows.push({ ...origin, op: OpCode.K1, a: R.Count }, { ...origin, op: OpCode.JREG, a: R.Link });
		const text = new Uint8Array(rows.length * INSTRUCTION_BYTES);
		for (const [i, row] of rows.entries()) {
			if (row.op === OpCode.JAL) {
				const disp = row.target! - i - 1;
				writeInstruction(text, i, row.op, row.a, disp >> 6 & 63, disp & 63, disp >> 12 & 255);
			} else if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
			else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c);
		}
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
			text, functions: [{ firstWord: 0, wordCount: rows.length, maxStack: 24 }], constants: [71],
		}));
		const backing = cpu.backingAddress;
		assert.equal(cpu.run(1000), RunResult.Halted);
		const read = (slot: number) => memory.readRamRecordWord(backing + 4 * slot);
		assert.deepEqual([read(R.Count), read(R.Count + 1)], [0, ValueTag.True]);
		if (wanted < 0) assert.equal(read(R.Limit), R.Count + 2);
		else assert.deepEqual([2, 3, 4, 5].map(i => read(R.Count + i)), [0, 0, 0, 0]);
	}
});

test('direct argument placement can widen and narrow alternating homes in place', () => {
	const caller = {
		formalCount: 0, scratch: tupleCallScratch, bases: Uint32Array.of(24, 24, 25, 27, 28),
		widths: Uint8Array.of(0, 1, 2, 1, 2), homeTypes: Uint16Array.of(T.Nil, T.Integer, T.Any, T.Integer, T.Any), wordCount: 30,
	};
	const formals = {
		formalCount: 6, scratch: tupleCallScratch, bases: Uint32Array.of(16, 18, 19, 20, 22, 23),
		widths: Uint8Array.of(2, 1, 1, 2, 1, 2), homeTypes: Uint16Array.of(T.Any, T.Integer, T.Boolean, T.Any, T.Float, T.Any), wordCount: 25,
	};
	const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
	for (let base = 1; base <= 16; ++base) {
		const rows: Instruction[] = [];
		emitDirectTuple(rows, origin, caller, 0, formals, base, 5, formals.formalCount, caller.scratch.word);
		const text = new Uint8Array((rows.length + 1) * INSTRUCTION_BYTES);
		for (const [i, row] of rows.entries()) {
			if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
			else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c);
		}
		writeInstruction(text, rows.length, OpCode.HALT, 0, 0, 0);
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
			text, functions: [{ firstWord: 0, wordCount: rows.length + 1, maxStack: 48 }],
		}));
		const backing = cpu.backingAddress;
		for (const [i, value] of [41, 0, ValueTag.True, 73, 0xffa12345, ValueTag.Float].entries())
			memory.writeRamRecordWord(backing + 4 * (24 + i), value);
		assert.equal(cpu.run(1000), RunResult.Halted);
		assert.deepEqual(Array.from({ length: 9 }, (_, i) => memory.readRamRecordWord(backing + 4 * (base + 16 + i))),
			[0, ValueTag.Nil, 41, 1, 73, ValueTag.Integer, 0xffa12345, 0, ValueTag.Nil]);
	}
});

test('a child can return an overlapping vector above its own first result lane', () => {
	for (const requested of [3, -1]) {
		const rows: Instruction[] = [];
		const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
		const base = 0, first = base + R.FirstLocal, destination = first + 1;
		let call: Instruction;
		new IndirectCallEmitter(rows, origin).invoke(base, destination, 3, requested, () => {
			call = { ...origin, op: OpCode.JAL, a: R.Link };
			rows.push(call);
			return 0;
		}, 0);
		rows.push({ ...origin, op: OpCode.HALT });
		call!.target = rows.length;
		rows.push({ ...origin, op: OpCode.JREG, a: R.Link });
		const text = new Uint8Array(rows.length * INSTRUCTION_BYTES);
		for (const [i, row] of rows.entries()) {
			if (row.op === OpCode.JAL || row.op === OpCode.JMP) {
				const disp = row.target! - i - 1;
				writeInstruction(text, i, row.op, row.a, disp >> 6 & 63, disp & 63, disp >> 12 & 255);
			} else if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
			else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c);
		}
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
			text, functions: [{ firstWord: 0, wordCount: rows.length, maxStack: 56 }], constants: [7],
		}));
		const backing = cpu.backingAddress;
		const expected = [11, ValueTag.Integer, 22, ValueTag.String, 33, ValueTag.Table];
		expected.forEach((word, i) => memory.writeRamRecordWord(backing + 4 * (first + i), word));
		assert.equal(cpu.run(2000), RunResult.Halted);
		assert.deepEqual(expected.map((_, i) => memory.readRamRecordWord(backing + 4 * (destination + i))), expected);
		if (requested < 0) assert.equal(memory.readRamRecordWord(backing + 4 * R.Limit), destination + 6);
	}
});

test('open child results and a fixed prefix reach the next call without overwriting live extras', () => {
	const rows: Instruction[] = [];
	const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
	const frame = { bases: Uint32Array.of(16, 18, 20), widths: Uint8Array.of(2, 2, 2),
		homeTypes: Uint16Array.of(T.Any, T.Any, T.Any), formalCount: 0, wordCount: 22, scratch: tupleCallScratch };
	const emitter = new IndirectCallEmitter(rows, origin);
	const calls: Instruction[] = [];
	const transfer = () => {
		const row = { ...origin, op: OpCode.JAL, a: R.Link };
		calls.push(row); rows.push(row);
		return 0;
	};
	emitter.invokeAboveTuple(frame, 2, 20, 0, -1, transfer, 0, undefined, undefined, true);
	emitter.invokeAboveTuple(frame, 0, 16, -1, 0, transfer, 0, { register: R.Limit, suffix: { startRegister: R.Source, home: 20 } });
	rows.push({ ...origin, op: OpCode.HALT });
	calls[0].target = rows.length;
	rows.push({ ...origin, op: OpCode.KSMI, a: R.Count, b: 8 }, { ...origin, op: OpCode.JREG, a: R.Link });
	calls[1].target = rows.length;
	rows.push({ ...origin, op: OpCode.HALT });
	const text = new Uint8Array(rows.length * INSTRUCTION_BYTES);
	for (const [i, row] of rows.entries()) {
		if (row.op === OpCode.JMP || row.op === OpCode.JAL) {
			const d = row.target! - i - 1;
			writeInstruction(text, i, row.op, row.a, d >> 6 & 63, d & 63, d >> 12 & 255);
		} else if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
		else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c);
	}
	const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
		text, functions: [{ firstWord: 0, wordCount: rows.length, maxStack: 120 }], constants: [23],
	}));
	const backing = cpu.backingAddress;
	const put = (lane: number, word: number) => memory.writeRamRecordWord(backing + 4 * lane, word);
	const read = (lane: number) => memory.readRamRecordWord(backing + 4 * lane);
	put(R.ExtraLane, 22); put(R.ExtraCount, 1);
	put(22, 350); put(23, ValueTag.Table);
	put(18, 71); put(19, ValueTag.Integer);
	const start = 24 + R.FirstLocal;
	for (let i = 0; i < 16; ++i) put(start + i, 700 + i);
	assert.equal(cpu.run(4000), RunResult.Halted);
	assert.deepEqual([read(22), read(23)], [350, ValueTag.Table]);
	const child = start + 16;
	assert.equal(read(child + R.Count), 9);
	assert.deepEqual(Array.from({ length: 18 }, (_, i) => read(child + R.FirstLocal + i)),
		[71, ValueTag.Integer, ...Array.from({ length: 16 }, (_, i) => 700 + i)]);
});

test('open RET with a proved physical end returns its complete pair vector and count', () => {
	for (const count of [0, 3]) {
		const first = R.FirstLocal + 2;
		const origin: Instruction = { op: OpCode.MOV, a: first, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
		const rows: Instruction[] = [];
		new IndirectCallEmitter(rows, origin).ret(origin, { constant: first + 2 * count });
		const text = new Uint8Array((2 + rows.length) * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.JAL, R.Link, 0, 1);
		writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
		for (const [i, row] of rows.entries()) {
			if (row.op === OpCode.KSMI) writeInstruction(text, i + 2, row.op, row.a, 0, row.b);
			else writeInstruction(text, i + 2, row.op as OpCode, row.a, row.b, row.c);
		}
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
			text, functions: [{ firstWord: 0, wordCount: rows.length + 2, maxStack: first + 6 }],
		}));
		const backing = cpu.backingAddress;
		const expected = [71, ValueTag.Integer, 350, ValueTag.Table, 0, ValueTag.Nil];
		expected.forEach((word, i) => memory.writeRamRecordWord(backing + 4 * (first + i), word));
		assert.equal(cpu.run(500), RunResult.Halted);
		assert.equal(memory.readRamRecordWord(backing + 4 * R.Count), count);
		assert.deepEqual(Array.from({ length: 2 * count }, (_, i) => memory.readRamRecordWord(backing + 4 * (R.FirstLocal + i))),
			expected.slice(0, 2 * count));
	}
});

test('mixed direct results cross the window as pair, integer, Boolean and elided nil', () => {
	const origin: Instruction = { op: OpCode.MOV, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
	for (const mode of ['boxed', 'compact', 'above-extras']) {
		const compact = mode !== 'boxed';
		const rows: Instruction[] = [];
		const wire = { bases: Uint32Array.of(9, 11, 12, 13), widths: Uint8Array.of(2, 1, 1, 0), homeTypes: Uint16Array.of(T.Any, T.Integer, T.Boolean, T.Nil) };
		const child = mode === 'above-extras' ? 40 : 20, destination = 28;
		const receiver = { bases: Uint32Array.of(2, destination, destination + 2, destination + 3, destination + 4, destination + 4),
			widths: Uint8Array.of(1, 2, 1, 1, 0, 2), homeTypes: Uint16Array.of(T.Integer, T.Any, T.Integer, T.Boolean, T.Nil, T.Any),
			scratch: tupleCallScratch, formalCount: 0, wordCount: destination + 6 };
		let link: Instruction;
		const emitter = new IndirectCallEmitter(rows, origin);
		const transfer = () => {
			link = { ...origin, op: OpCode.JAL, a: R.Link }; rows.push(link);
			return 0;
		};
		if (mode === 'above-extras')
			emitter.invokeAboveTuple(receiver, 1, destination, 0, 5, transfer, 0, undefined, { ...receiver, resultWire: wire });
		else emitter.invoke(child, destination, 0, 5, transfer, 0, undefined, 4, 0, R.Index, undefined, wire, compact ? { frame: receiver, slot: 1 } : undefined);
		rows.push({ ...origin, op: OpCode.HALT });
		link!.target = rows.length;
		const body = { ...wire, bases: Uint32Array.of(21, 23, 25, 27), widths: Uint8Array.of(2, 2, 2, 2),
			homeTypes: Uint16Array.of(T.Any, T.Any, T.Any, T.Any), scratch: tupleCallScratch, formalCount: 0, wordCount: 29 };
		emitDirectTuple(rows, origin, body, 0, wire, 0, 4, 4, R.Count);
		rows.push({ ...origin, op: OpCode.JREG, a: R.Link });
		const text = new Uint8Array(rows.length * INSTRUCTION_BYTES);
		for (const [i, row] of rows.entries()) {
			if (row.op === OpCode.JAL) {
				const d = row.target! - i - 1;
				writeInstruction(text, i, row.op, row.a, d >> 6 & 63, d & 63, d >> 12 & 255);
			} else if (row.op === OpCode.KSMI) writeInstruction(text, i, row.op, row.a, 0, row.b);
			else writeInstruction(text, i, row.op as OpCode, row.a, row.b, row.c, ((row.b >>> 6) & 7) << 3);
		}
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({
			text, functions: [{ firstWord: 0, wordCount: rows.length, maxStack: 80 }], constants: [23],
		}));
		const backing = cpu.backingAddress;
		if (mode === 'above-extras') {
			memory.writeRamRecordWord(backing + 4 * R.ExtraLane, child - 2);
			memory.writeRamRecordWord(backing + 4 * R.ExtraCount, 1);
		}
		const values = [903, ValueTag.Table, 71, ValueTag.Integer, 0, ValueTag.True, 0, ValueTag.Nil];
		values.forEach((word, i) => memory.writeRamRecordWord(backing + 4 * (child + 21 + i), word));
		assert.equal(cpu.run(1000), RunResult.Halted);
		assert.deepEqual(Array.from({ length: compact ? 6 : 10 }, (_, i) => memory.readRamRecordWord(backing + 4 * (destination + i))),
			compact ? [903, ValueTag.Table, 71, 1, 0, ValueTag.Nil] : [...values, 0, ValueTag.Nil]);
	}
});
