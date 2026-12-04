import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { CompiledBlockPage, CompiledCodeCache } from '../../machine/ts/machine/cpu/compiled_code_cache';
import { compileJavaScriptRegion, type CompiledRegion } from '../../machine/ts/machine/cpu/compiled_region';
import { createDecodedInstructionPage } from '../../machine/ts/machine/cpu/execution_image';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { valueFloat, valueInteger, ValueTag } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';

for (const additions of [8, 160]) test(`a fully funded chain of ${additions} integer additions keeps its operands local`, () => {
	const wordCount = additions + 4, text = new Uint8Array(wordCount * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.LOADK, 0, 0, 0);
	writeInstruction(text, 1, OpCode.K1, 1, 0, 0);
	for (let i = 0; i < additions; ++i) writeInstruction(text, i + 2, OpCode.ADD, 0, 0, 1);
	writeInstruction(text, additions + 2, OpCode.MUL, 2, 0, 0);
	const displacement = -wordCount;
	writeInstruction(text, wordCount - 1, OpCode.JMP, 0, (displacement >>> 6) & 63, displacement & 63, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount, maxStack: 3 }],
		constants: [integerConstant(0x7fffffff)] });
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	cpu.runUntilDepth(0, 20000);
	const frame = cpu.rootThread.frameAtDepth(0), page = frame.decodedPage!;
	const entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	const block = page.compiledBlocks!.entries[entry]!;
	assert.equal(block.sourceWords, wordCount);
	const registers = new ValueSlots(3);
	for (let i = 0; i < 3; ++i) registers.setEncoded(i, ValueTag.String, 0x1234);
	Object.defineProperties(registers, {
		t: { value: () => { throw new Error('proved arithmetic read a register tag'); } },
		p: { value: () => { throw new Error('proved arithmetic reloaded its local operand'); } },
	});
	const cycles = BASE_CYCLES[OpCode.LOADK] + BASE_CYCLES[OpCode.K1] + additions * BASE_CYCLES[OpCode.ADD]
		+ BASE_CYCLES[OpCode.MUL] + BASE_CYCLES[OpCode.JMP];
	const state = { remainingCycles: cycles, registerTop: 0, memoryAddress: 0 };
	const exit = block.region.exits[block.region.execute(registers, frame.executionImage.constWords, page, frame, block.entry, state)];
	assert.equal(exit.exit, CompiledBlockExit.Continue);
	assert.equal(state.remainingCycles, 0);
	assert.equal(state.registerTop, 3);
	const result = (0x7fffffff + additions) | 0;
	assert.equal(registers.get(0), valueInteger(result));
	assert.equal(registers.get(2), valueInteger(Math.imul(result, result)));
	if (additions === 8) {
		assert.doesNotMatch(block.region.execute.toString(), /\bfr\(/, 'the constant-defined chain needs no float rounding');
	} else {
		// A later public entry has not executed LOADK/K1. Exercise its floating path directly.
		const tail = block.region.entries.find(item => page.ops[item.firstWord] === OpCode.ADD)!;
		const addsLeft = entry + 2 + additions - tail.firstWord;
		const input = new ValueSlots(3);
		input.set(0, valueFloat(0.5)); input.setInteger(1, 1);
		const grant = { remainingCycles: addsLeft * BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.MUL] + BASE_CYCLES[OpCode.JMP],
			registerTop: 2, memoryAddress: 0 };
		const exit = tail.region.exits[tail.region.execute(input, frame.executionImage.constWords, page, frame, tail.entry, grant)];
		assert.equal(exit.exit, CompiledBlockExit.Continue);
		assert.equal(grant.remainingCycles, 0);
		assert.equal(input.get(0), valueFloat(0.5 + addsLeft));
		assert.equal(input.get(2), valueFloat((0.5 + addsLeft) ** 2));
	}
});

test('long generated source owners retire for distant writes and newly demanded interior entries', () => {
	const text = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1 }] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const frame = cpu.rootThread.currentFrame!;
	const page = createDecodedInstructionPage({ key: 0, cacheable: true, readBytes: null,
		readByteOffset: 0, writeWatches: null, writeWatchIndex: 0 });
	page.widths.fill(1); page.ops.fill(OpCode.K1);
	page.ops[219] = OpCode.JMP;
	const resident = page.compiledBlocks = new CompiledBlockPage();
	const globals = new ValueSlots(0), cop0 = new Uint32Array(0);
	const compile = (firstWord: number) => compileJavaScriptRegion([
		{ page, firstWord, endWord: 220, pc: firstWord * INSTRUCTION_BYTES, skippedInstructionWidth: 0, fallthrough: false },
	], frame.executionImage, memory, cpu.stringPool, globals, globals, cop0, cpu.gc);
	const cache = new CompiledCodeCache(), none = new Set<CompiledRegion>(), whole = compile(0);
	assert.ok(cache.install(whole, none));
	cache.retirePage(page, 200, 201);
	assert.equal(resident.entries[0], null, 'a write near the end retires the entire long owner');
	assert.equal(resident.sourceUnits, 0);
	assert.ok(cache.install(whole, none));
	const suffix = compile(160);
	assert.ok(cache.install(suffix, none));
	assert.equal(resident.entries[0], null, 'an interior entry replaces the overlapping owner even without a write');
	assert.equal(resident.entries[160], suffix.entries[0]);
	assert.equal(resident.entryCount, 1);
	assert.equal(resident.sourceUnits, suffix.sourceUnits);
});
