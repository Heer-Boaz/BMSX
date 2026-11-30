import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeLE32 } from '../../machine/ts/common/endian';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { fixedRegisterExtent, findRomFunctionExtentAtPc, isRomInstructionHead, RomFunctionLane } from '../../machine/ts/machine/cpu/execution_image';
import { valueInteger, ValueTag } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_MASK, MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_FLAGS_OFFSET, BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, BLUA32_IMAGE_MAPPED_CODE_FLAG,
} from '../../machine/ts/spec/blua32/image_format';
import { BASE_BX_BITS, INSTRUCTION_BYTES, MAX_LOW_OPERAND, MAX_OPERAND_BITS, MAX_BX_BITS, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO, CPU_CAUSE_CODE_RESERVED_INSTRUCTION, CPU_CAUSE_CODE_TRAP } from '../../machine/ts/spec/blua32/cop0';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, disassembleTestBlua32Functions, linkRawTestSystemBlua32 } from '../helpers/blua32';

function validImage() {
	const text = new Uint8Array(2 * MAPPED_PAGE_BYTE_SIZE);
	const source = { verifiedControlFlow: true, text, functions: [
		{ firstWord: 0, wordCount: 1, maxStack: 2 }, { firstWord: 0, wordCount: 1 },
	] };
	const { textAddress } = linkRawTestSystemBlua32(source).image.header;
	const prefix = (MAPPED_PAGE_BYTE_SIZE - (textAddress & MAPPED_PAGE_BYTE_MASK)) / INSTRUCTION_BYTES - 1;
	for (let word = 0; word < prefix; ++word) writeInstruction(text, word, OpCode.K0, 0, 0, 0);
	writeInstruction(text, 0, OpCode.K1, 1, 0, 0);
	writeInstruction(text, prefix - 1, OpCode.IEQ, 1, 0, 1);
	writeInstruction(text, prefix, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, prefix + 1, OpCode.KSMI, 0, 0, 17);
	writeInstruction(text, prefix + 2, OpCode.JMP, 0, 63, 63, 255);
	writeInstruction(text, prefix + 4, OpCode.K1, 0, 0, 0);
	writeInstruction(text, prefix + 5, OpCode.JMP, 0, 63, 63, 255);
	source.functions[0].wordCount = prefix + 3;
	source.functions[1].firstWord = prefix + 4;
	source.functions[1].wordCount = 2;
	const image = linkRawTestSystemBlua32(source);
	assert.equal(image.image.header.textAddress, textAddress);
	return { image, prefix, textAddress };
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`verified function keeps a cross-page WIDE head and skips its whole instruction (${backend})`, () => {
		const { image, prefix, textAddress } = validImage();
		const { cpu } = createTestSystemCpu(image, backend);
		const dir = cpu['systemImage'].romFunctions;
		const head = textAddress + prefix * INSTRUCTION_BYTES, body = head + INSTRUCTION_BYTES;
		assert.equal(head & MAPPED_PAGE_BYTE_MASK, MAPPED_PAGE_BYTE_SIZE - INSTRUCTION_BYTES);
		assert.equal(dir.mappedCode, false);
		assert.equal(findRomFunctionExtentAtPc(dir, head), 0);
		assert.equal(findRomFunctionExtentAtPc(dir, body), 0);
		assert.equal(findRomFunctionExtentAtPc(dir, body + 2 * INSTRUCTION_BYTES), -1, 'padding belongs to no function');
		assert.equal(findRomFunctionExtentAtPc(dir, body + 3 * INSTRUCTION_BYTES), RomFunctionLane.Count);
		assert.equal(isRomInstructionHead(dir, head), true);
		assert.equal(isRomInstructionHead(dir, head + 2), false);
		assert.equal(isRomInstructionHead(dir, body), false);
		assert.equal(isRomInstructionHead(dir, body + INSTRUCTION_BYTES), true);
		assert.equal(cpu.run(4000), RunResult.Yielded);
		assert.equal(cpu.pc, body + INSTRUCTION_BYTES);
		assert.equal(cpu.registers.get(0), valueInteger(0));
	});
}

test('ROM publication preserves the running PC and executes replacement TEXT', () => {
	const { image, prefix, textAddress } = validImage();
	const { cpu, memory, executionAddressSpace } = createTestSystemCpu(image);
	const replacement = image.romBytes.slice();
	writeInstruction(replacement, textAddress / INSTRUCTION_BYTES + prefix - 1, OpCode.IEQ, 0, 0, 1);
	memory.installSystemRom(replacement);
	assert.throws(() => cpu.run(4000), /ROM must be published/);
	assert.equal(cpu.pc, textAddress);
	cpu.replaceExecutionImages([executionAddressSpace.resolveSystemDomain()]);
	assert.equal(cpu.pc, textAddress);
	assert.equal(cpu.run(4000), RunResult.Yielded);
	assert.equal(cpu.registers.get(0), valueInteger(17));
});

test('RFE fetches from the exact EPC even at a WIDE suffix', () => {
	const { image, prefix, textAddress } = validImage();
	const irq = image.romBytes.slice();
	writeInstruction(irq, textAddress / INSTRUCTION_BYTES, OpCode.RFE, 0, 0, 0);
	const { cpu, memory } = createTestSystemCpu({ romBytes: irq });
	cpu.requestNonMaskableInterrupt();
	assert.equal(cpu.enterPendingInterrupt(), true);
	const body = textAddress + (prefix + 1) * INSTRUCTION_BYTES;
	cpu.writeEpcWord(body);
	const faults = memory.readBusFaultSequence();
	assert.equal(cpu.run(BASE_CYCLES[OpCode.RFE] + 1), RunResult.Yielded);
	assert.equal(cpu.pc, body + INSTRUCTION_BYTES);
	assert.equal(cpu.registers.get(0), valueInteger(17));
	assert.equal(memory.readBusFaultSequence(), faults);
});

test('published functions reject cross-boundary flow and incomplete width before execution', () => {
	const { image, prefix, textAddress } = validImage();
	const pc = textAddress / INSTRUCTION_BYTES;
	const record = image.symbols.functionAddresses[0], sibling = image.symbols.functionAddresses[1];
	const cases: [string, (rom: Uint8Array) => void, RegExp][] = [
		['branch to WIDE suffix', rom => {
			writeInstruction(rom, pc + prefix - 1, OpCode.JMP, 0, 0, 1);
		}, /branch target is not an instruction/],
		['skip past the function', rom => {
			writeLE32(rom, record + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, (prefix + 2) * INSTRUCTION_BYTES);
		}, /comparison skip does not reach/],
		['visible fallthrough after HALT', rom => {
			writeInstruction(rom, pc + prefix + 2, OpCode.HALT, 0, 0, 0);
		}, /fallthrough does not reach/],
		['WIDE without a body', rom => {
			writeLE32(rom, record + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, (prefix + 1) * INSTRUCTION_BYTES);
		}, /incomplete WIDE instruction/],
		['double WIDE', rom => {
			writeInstruction(rom, pc + prefix + 1, OpCode.WIDE, 0, 0, 0);
		}, /incomplete WIDE instruction/],
		['partially overlapping functions', rom => {
			writeLE32(rom, sibling + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, textAddress + (prefix + 1) * INSTRUCTION_BYTES);
		}, /extents overlap/],
		['missing published directory', rom => {
			writeLE32(rom, image.image.address + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, 0);
		}, /has no function directory/],
	];
	for (const [name, damage, error] of cases) {
		const romBytes = image.romBytes.slice();
		damage(romBytes);
		assert.throws(() => createTestSystemCpu({ romBytes }), error, name);
	}
});

test('a WIDE relative branch uses the sign and origin of the two-word form', () => {
	const { image, prefix, textAddress } = validImage();
	const romBytes = image.romBytes.slice(), head = textAddress / INSTRUCTION_BYTES + prefix;
	writeInstruction(romBytes, head, OpCode.WIDE, 0, 63, 0);
	writeInstruction(romBytes, head + 1, OpCode.JMP, 0, 63, 62, 255); // -2 words, back to the prefix.
	assert.doesNotThrow(() => createTestSystemCpu({ romBytes }));
});

test('generated code links bounded windows around a WIDE split in a large published function', () => {
	const text = new Uint8Array(5 * MAPPED_PAGE_BYTE_SIZE);
	const source = { verifiedControlFlow: true, text, functions: [{ firstWord: 0, wordCount: text.length / INSTRUCTION_BYTES }] };
	const { textAddress } = linkRawTestSystemBlua32(source).image.header;
	const windowEnd = (textAddress & ~MAPPED_PAGE_BYTE_MASK) + 4 * MAPPED_PAGE_BYTE_SIZE;
	const prefix = (windowEnd - textAddress) / INSTRUCTION_BYTES - 1;
	for (let i = 0; i < source.functions[0].wordCount; ++i) writeInstruction(text, i, OpCode.JMP, 0, 63, 63, 255);
	writeInstruction(text, prefix, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, prefix + 1, OpCode.KSMI, 0, 0, 41);
	for (const [from, to] of [[0, prefix], [prefix + 2, 0]]) {
		const bx = (to - from - 1) & ((1 << BASE_BX_BITS) - 1);
		writeInstruction(text, from, OpCode.JMP, 0,
			(bx >>> MAX_OPERAND_BITS) & MAX_LOW_OPERAND, bx & MAX_LOW_OPERAND, bx >>> MAX_BX_BITS);
	}
	const linked = linkRawTestSystemBlua32(source);
	const { cpu } = createTestSystemCpu(linked, CpuExecutionBackend.JavaScript);
	assert.equal(cpu.run(2_000), RunResult.Yielded);
	assert.equal(cpu.registers.get(0), valueInteger(41));
	const lookup = cpu['systemImage'].compiledCodeLookup!;
	const first = lookup.find(textAddress, 0)!.compiledBlocks!.entries[(textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES];
	const across = lookup.find(windowEnd - INSTRUCTION_BYTES, 0)!.compiledBlocks!.entries[MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES - 1];
	assert.ok(first && across);
	assert.notEqual(first.region, across.region);
	assert.ok(lookup.find(windowEnd, 0)!.compiledBlocks!.entries[0] === null, 'the body word is not an entry');
});

test('the same executable extent may be named by multiple record addresses', () => {
	const { image, prefix, textAddress } = validImage();
	const romBytes = image.romBytes.slice(), sibling = image.symbols.functionAddresses[1];
	writeLE32(romBytes, sibling + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, textAddress);
	writeLE32(romBytes, sibling + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, (prefix + 3) * INSTRUCTION_BYTES);
	const { cpu } = createTestSystemCpu({ romBytes });
	const dir = cpu['systemImage'].romFunctions;
	assert.deepEqual([...dir.codeOrder], [0]);
	assert.equal(dir.versions[RomFunctionLane.EndPc], textAddress + (prefix + 3) * INSTRUCTION_BYTES);
	assert.equal(dir.versions.length, 2 * RomFunctionLane.Count);
});

test('a relative branch can reach an instruction inside another ROM function', () => {
	for (const op of [OpCode.JMP, OpCode.JAL]) {
		const text = new Uint8Array(7 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.KTRUE, 1, 0, 0);
		writeInstruction(text, 1, OpCode.WIDE, op === OpCode.JMP ? 1 : 0, 0, 0);
		writeInstruction(text, 2, op, 1, 0, 2);
		writeInstruction(text, 3, OpCode.JMP, 0, 63, 63, 255);
		writeInstruction(text, 4, OpCode.K0, 0, 0, 0);
		writeInstruction(text, 5, OpCode.K1, 0, 0, 0);
		writeInstruction(text, 6, OpCode.JMP, 0, 63, 63, 255);
		const image = linkRawTestSystemBlua32({ text, verifiedControlFlow: true,
			functions: [{ firstWord: 0, wordCount: 4, maxStack: 2 }, { firstWord: 4, wordCount: 3 }] });
		const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		cpu.run(16);
		assert.equal(cpu.registers.get(0), valueInteger(1));
		assert.equal(cpu.pc, image.image.header.textAddress + 6 * INSTRUCTION_BYTES);
	}
});


test('a comparison can fall through or skip a WIDE across adjacent ROM function extents', () => {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.IEQ, 1, 0, 1);
	writeInstruction(text, 1, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, 2, OpCode.K1, 2, 0, 0);
	writeInstruction(text, 3, OpCode.K1, 3, 0, 0);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 63, 255);
	const rom = linkRawTestSystemBlua32({ text, verifiedControlFlow: true,
		functions: [{ firstWord: 0, wordCount: 1, maxStack: 4 }, { firstWord: 1, wordCount: 2 }, { firstWord: 3, wordCount: 2 }] });
	for (const equal of [true, false]) {
		const { cpu } = createTestSystemCpu(rom, CpuExecutionBackend.Interpreter);
		const regs = cpu.registers;
		regs.setInteger(0, 0); regs.setInteger(1, equal ? 0 : 1); regs.setInteger(2, 17);
		cpu.run(14);
		assert.equal(regs.get(2), valueInteger(equal ? 1 : 17));
		assert.equal(regs.get(3), valueInteger(1));
	}
});

test('a reserved encoding in immutable TEXT faults on execution at its WIDE head', () => {
	const retired = [OpCode.RESERVED_0A, OpCode.RESERVED_1D, OpCode.RESERVED_20, OpCode.RESERVED_21];
	for (const [op, prefix, low, ext] of [[OpCode.JREG, 0, 2, 0], [OpCode.JREG, 0, 1, 1], [OpCode.JREG, 1, 0, 0],
		...retired.map(op => [op, 63, 63, 255])]) {
		const text = new Uint8Array(3 * INSTRUCTION_BYTES);
		writeInstruction(text, 1, OpCode.WIDE, 63, 63, prefix);
		writeInstruction(text, 2, op, 63, 63, low, ext);
		writeInstruction(text, 0, OpCode.RFE, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, verifiedControlFlow: true, exceptionFunctionIndex: 1,
			functions: [{ firstWord: 1, wordCount: 2 }, { firstWord: 0, wordCount: 1 }] });
		const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		cpu.run(1);
		assert.equal(cpu.instructionBudgetRemaining, -1);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
		assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress);
	}
});

test('pair transfers admit both data slots and only a register address contributes to the window', () => {
	for (const op of [OpCode.LOAD_PAIR, OpCode.STORE_PAIR]) {
		assert.equal(fixedRegisterExtent(op, 7, -1, 0), 9);
		assert.equal(fixedRegisterExtent(op, 7, 11, 0), 12);
	}
});

test('LOAD_PAIR writes two raw words or raises Address Error without writing either', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.LOAD_PAIR, 0, 2, 0);
	writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 3 }] });
	const address = DYNAMIC_RAM_BASE + 0x100;
	for (const offset of [0, 4]) {
		const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		memory.writeMappedWord(address, 0x01234567);
		memory.writeMappedWord(address + 4, 0x89abcdef);
		const backing = cpu.registers;
		backing.setInteger(0, 19);
		backing.setInteger(1, 20);
		backing.setInteger(2, address + offset);
		const words = backing.payloadPlane;
		const base = backing.ramOffset() >>> 2;
		cpu.run(BASE_CYCLES[OpCode.LOAD_PAIR]);
		if (offset === 0) {
			assert.equal(backing.getPayload(0), 0x01234567);
			assert.equal(backing.getPayload(1), 0x89abcdef);
		} else {
			const state = cpu.captureRuntimeState();
			assert.equal(state.badAddressWord, address + 4);
			assert.equal(state.causeWord, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD);
			assert.deepEqual([words[base], words[base + 1]], [19, 20]);
		}
	}
});

test('STORE_PAIR writes raw words in five cycles and rejects a misaligned address before writing', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.STORE_PAIR, 0, 2, 0);
	writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 3 }] });
	const address = DYNAMIC_RAM_BASE + 0x100;
	for (const offset of [0, 4]) {
		const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		cpu.registers.setInteger(0, 0x01234567);
		cpu.registers.setInteger(1, 0x89abcdef);
		cpu.registers.setInteger(2, address + offset);
		cpu.run(5);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		const words = [0, 4, 8].map(byte => memory.readMappedWord(address + byte));
		if (offset === 0) {
			assert.deepEqual(words, [0x01234567, 0x89abcdef, 0]);
		} else {
			assert.deepEqual(words, [0, 0, 0]);
			const state = cpu.captureRuntimeState();
			assert.equal(state.badAddressWord, address + offset);
			assert.equal(state.causeWord, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE);
		}
	}
});

test('word comparisons skip using unsigned or binary32 words rather than tags', () => {
	for (const [op, left, right, expected] of [
		[OpCode.LTU, 0x80000000, 1, 0],
		[OpCode.LTU, 1, 0x80000000, 1],
		[OpCode.LTU, 0xffffffff, 0xffffffff, 0],
		[OpCode.LEU, 0xffffffff, 0xffffffff, 1],
		[OpCode.FEQ, 0, 0x80000000, 1],
		[OpCode.FLT, 0xbf800000, 0, 1],
		[OpCode.FLE, 0xbf800000, 0xbf800000, 1],
		[OpCode.FEQ, 0x7fc00001, 0x7fc00001, 0],
		[OpCode.FLT, 0x7fc00001, 0, 0],
		[OpCode.FLE, 0, 0x7fc00001, 0],
	] as const) {
		const text = new Uint8Array(3 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, op, 1, 1, 2);
		writeInstruction(text, 1, OpCode.K1, 0, 0, 0);
		writeInstruction(text, 2, OpCode.HALT, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }] });
		const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		cpu.registers.setInteger(0, 0);
		cpu.registers.setFloatBits(1, left);
		cpu.registers.setInteger(2, right);
		cpu.run(10);
		assert.equal(cpu.registers.getPayload(0), expected);
		assert.equal(cpu.captureRuntimeState().exceptionActive, false);
	}
});

test('binary32 datapath writes raw words and traps on inexact FTOI', () => {
	for (const [op, left, right, expected] of [
		[OpCode.FADD, 0x3f800000, 0x33800000, 0x3f800000],
		[OpCode.FDIV, 0x3f800000, 0x80000000, 0xff800000],
		[OpCode.FDIV, 0, 0, 0x7fc00000],
		[OpCode.FSUB, 0x3f800000, 0x40000000, 0xbf800000],
		[OpCode.FMUL, 0x80000000, 0x40000000, 0x80000000],
		[OpCode.FMUL, 0x7f800000, 0, 0x7fc00000],
		[OpCode.FNEG, 0x7fc00001, 0, 0xffc00001],
		[OpCode.ITOF, 16777217, 0, 0x4b800000],
		[OpCode.FTOI, 0xcf000000, 0, 0x80000000],
		[OpCode.FTOI, 0x3f000000, 0, null],
	] as const) {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, op, 0, 1, op === OpCode.FADD || op === OpCode.FSUB || op === OpCode.FMUL || op === OpCode.FDIV ? 2 : 0);
		writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 3 }] });
		const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		const registers = cpu.registers;
		registers.setInteger(0, 17);
		registers.setInteger(1, left);
		registers.setInteger(2, right);
		const words = registers.payloadPlane;
		const base = registers.ramOffset() >>> 2;
		cpu.run(BASE_CYCLES[op]);
		assert.equal(words[base], expected ?? 17, `opcode ${op}`);
		assert.equal(cpu.captureRuntimeState().causeWord, expected === null ? CPU_CAUSE_CODE_TRAP : 0);
	}
});

test('integer ALU consumes payload words without consulting operand tags', () => {
	const text = new Uint8Array(10 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.ADD, 2, 0, 1);
	writeInstruction(text, 1, OpCode.SUB, 3, 0, 1);
	writeInstruction(text, 2, OpCode.MUL, 4, 0, 1);
	writeInstruction(text, 3, OpCode.BNOT, 5, 1, 0);
	writeInstruction(text, 4, OpCode.BAND, 6, 0, 1);

writeInstruction(text, 5, OpCode.BOR, 7, 0, 1);

writeInstruction(text, 6, OpCode.BXOR, 8, 0, 1);

writeInstruction(text, 7, OpCode.SHL, 9, 0, 1);

writeInstruction(text, 8, OpCode.SHR, 10, 0, 1);
	writeInstruction(text, 9, OpCode.HALT, 0, 0, 0);
	const rom = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 10, maxStack: 11 }] });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(rom, backend);
		cpu.registers.setEncoded(0, ValueTag.Table, 0xffffffff);
		cpu.registers.setEncoded(1, ValueTag.Float, 2);
		cpu.run(64);
		assert.equal(cpu.readCauseWord(), 0);
		assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10].map(slot => cpu.registers.get(slot)),
			[1, -3, -2, -3, 2, -1, -3, -4, 0x3fffffff].map(valueInteger));
	}
});

test('disassembly renders word ISA operand forms', () => {
	const ops = [
		[OpCode.LOAD_PAIR, 3, 4, 0],
		[OpCode.STORE_PAIR, 3, 4, 0],
		[OpCode.FADD, 3, 4, 5],
		[OpCode.FDIV, 3, 4, 5],
		[OpCode.ITOF, 3, 4, 0],
		[OpCode.LEU, 1, 4, 5],
		[OpCode.FLE, 0, 4, 5],
	] as const;
	const text = new Uint8Array(ops.length * INSTRUCTION_BYTES);
	ops.forEach(([op, a, b, c], i) => writeInstruction(text, i, op, a, b, c));
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: ops.length, maxStack: 6 }] });
	const asm = disassembleTestBlua32Functions(image, [image.symbols.functionAddresses[0]]);
	for (const line of ['LOAD_PAIR r3, r4', 'STORE_PAIR r3, r4', 'FADD r3, r4, r5', 'FDIV r3, r4, r5', 'ITOF r3, r4',
		'LEU true, r4, r5', 'FLE false, r4, r5']) assert.ok(asm.includes(line), asm);
});

for (const op of [OpCode.RESERVED_14, OpCode.RESERVED_1F, OpCode.RESERVED_20, OpCode.RESERVED_21, OpCode.RESERVED_23, OpCode.RESERVED_24, OpCode.RESERVED_25, OpCode.RESERVED_29, OpCode.RESERVED_2A]) test(`retired operation ${op} traps as a reserved instruction`, () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, op, 63, 63, 63);
	writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 1 }] });
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	cpu.run(2);
	assert.equal(cpu.captureRuntimeState().causeWord, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	assert.equal(cpu.instructionBudgetRemaining, 0);
});

test('integer division and modulo by zero take the dedicated hardware exception', () => {
	for (const op of [OpCode.FLOORDIV, OpCode.MOD]) {
		const text = new Uint8Array(3 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.WIDE, 0, 0, 0);
		writeInstruction(text, 1, op, 0, 1, 2);
		writeInstruction(text, 2, OpCode.HALT, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }] });
		const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		cpu.registers.setInteger(0, 17);
		cpu.registers.setNil(1);
		cpu.registers.writeWord(1, 0xffffffff);
		cpu.registers.setBoolean(2, true);
		const words = cpu.registers.payloadPlane;
		const base = cpu.registers.ramOffset() >>> 2;
		cpu.run(BASE_CYCLES[op]);
		assert.equal(words[base], 17);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readEpcWord(), image.image.header.textAddress);
		assert.equal(cpu.captureRuntimeState().causeWord, CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO);
	}
});

test('generated JavaScript divides by zero with the same cause and cycle debt as scalar execution', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.FLOORDIV, 0, 1, 2);
	writeInstruction(text, 1, OpCode.JMP, 0, 63, 62, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 3 }] });
	const entry = image.image.header.textAddress;
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const registers = cpu.registers;
	registers.setInteger(1, 17);
	registers.setInteger(2, 1);
	cpu.run(80 * (BASE_CYCLES[OpCode.FLOORDIV] + BASE_CYCLES[OpCode.JMP]));
	const page = cpu['pageForPc'](entry);
	const slot = (entry & MAPPED_PAGE_BYTE_MASK) >>> 2;
	assert.ok(page.compiledBlocks?.entries[slot], 'hot division has a generated entry');
	const runCompiled = cpu['executeCompiledBlock'];
	let entered = 0;
	cpu['executeCompiledBlock'] = function(...args) {
		entered += 1;
		return runCompiled.apply(this, args);
	};
	registers.setInteger(0, 99);
	registers.setInteger(2, 0);
	const words = registers.payloadPlane;
	const base = registers.ramOffset() >>> 2;
	cpu.run(1);
	assert.equal(entered, 1);
	assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.FLOORDIV]);
	assert.equal(cpu.captureRuntimeState().causeWord, CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO);
	assert.equal(cpu.readEpcWord(), entry);
	assert.equal(words[base], 99);
});

for (const [op, format] of [
	[OpCode.STORE_MEM, MemoryAccessKind.ReservedBinary32],
	[OpCode.STORE_MEM_D, MemoryAccessKind.ReservedBinary32],
	[OpCode.LOAD_MEM, MemoryAccessKind.ReservedBinary32],
	[OpCode.LOAD_MEM_D, MemoryAccessKind.ReservedBinary32],
	[OpCode.LOAD_MEM, MemoryAccessKind.ReservedBinary64],
	[OpCode.LOAD_MEM_D, MemoryAccessKind.ReservedBinary64],
	[OpCode.STORE_MEM, MemoryAccessKind.ReservedBinary64],
	[OpCode.STORE_MEM_D, MemoryAccessKind.ReservedBinary64],
	[OpCode.STORE_MEM, MemoryAccessKind.Value],
	[OpCode.STORE_MEM_D, MemoryAccessKind.Value],
] as const) test(`reserved memory format ${format} on opcode ${op} traps without touching RAM`, () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.STORE_PAIR, 0, 2, 0);
	writeInstruction(text, 1, op, 0, 2, format);
	writeInstruction(text, 2, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const address = DYNAMIC_RAM_BASE + 0x100;
	cpu.registers.setInteger(0, 0x89abcdef);
	cpu.registers.setInteger(1, 0xaabbccdd);
	cpu.registers.setInteger(2, address);
	cpu.run(BASE_CYCLES[OpCode.STORE_PAIR]);
	assert.deepEqual([memory.readMappedWord(address), memory.readMappedWord(address + 4)], [0x89abcdef, 0xaabbccdd]);
	cpu.run(BASE_CYCLES[op]);
	assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	assert.deepEqual([memory.readMappedWord(address), memory.readMappedWord(address + 4)], [0x89abcdef, 0xaabbccdd]);
});
