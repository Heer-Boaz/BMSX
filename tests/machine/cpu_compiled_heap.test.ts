import { valueTag, ValueTag, type Value } from '../../machine/ts/spec/blua32/value';
import { frameOnStack } from '../helpers/frame_view';
import { assertPublishedCpuState, compiledEntryAt } from '../helpers/cpu_execution';
import { textToByteString } from '../../machine/ts/common/byte_string';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CompiledBlockExit, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { valueBool, valueFloat, valueFloatBits, valueInteger, valueString } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET } from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { CPU_CAUSE_CODE_TRAP, LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../machine/ts/spec/blua32/cop0';
import { IO_BASE, MAIN_RAM_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import { createTestSystemCpu, installRamFunction, linkRawTestSystemBlua32, RAM_CODE_FIXTURE_BYTES, TEST_RAM_FUNCTION, writeABC, writeAD, writeAJ } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function assertParity(js: CPU, ref: CPU): void {
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState(), 'published roots, control latches and pending heap effects');
	assert.equal(js.readCurrentInstructionPc(), ref.readCurrentInstructionPc());
	assert.equal(js.lastPc, ref.lastPc);
}

for (const destination of [0, 1, 2]) test(`compiled CONCAT joins numbers and byte strings before an overlapping write (A=${destination})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 8, 1);
	writeABC(text, 1, Bc.CONCAT, destination, 0, 1);
	writeAJ(text, 2, Bc.JMP, 0, -3);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 16 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const pc = image.image.functions[0].codeAddress, entry = 0;
	for (const cpu of [js, ref]) for (let warm = 0; warm < 12; ++warm) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		cpu.rootThread.currentFrame!.registers.setInteger(0, 1); cpu.rootThread.currentFrame!.registers.setInteger(1, 2);
		cpu.run(4);
	}
	const frame = js.rootThread.currentFrame!, block = frame.code!.compiledBlocks!.entries[entry]!;
	assert.ok(block, 'the JS backend actually compiled the fixture');
	const numbers: [Value, string][] = [[valueInteger(0), '0'], [valueFloat(-0), '-0.0'], [valueFloatBits(0xffa12345), 'nan'],
		[valueFloat(Infinity), 'inf'], [valueFloat(-Infinity), '-inf'], [valueFloat(1.234565), '1.234565']];
	for (let kind = 0; kind <= numbers.length; ++kind) {
		const expected = kind < numbers.length ? numbers[kind][1] : 'λ\0🍻';
		for (const cpu of [js, ref]) {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			const root = cpu.rootThread.currentFrame!, r = root.registers; root.top = 0;
			if (kind < numbers.length) r.set(0, numbers[kind][0]);
			else r.setString(0, cpu.stringPool.intern(textToByteString(expected)));
			r.setString(1, cpu.stringPool.intern('!'));
		}
		for (const cpu of [js, ref]) {
			assert.equal(cpu.run(4), RunResult.Yielded);
			const root = cpu.rootThread.currentFrame!;
			assert.equal(root.registers.getTag(destination), ValueTag.String);
			assert.equal(cpu.stringPool.toString(root.registers.getStringId(destination)), expected + '!');
			assert.equal(root.pc, pc + 2 * INSTRUCTION_BYTES);
			assert.equal(cpu.instructionBudgetRemaining, 4 - BASE_CYCLES[OpCode.KSMI] - BASE_CYCLES[OpCode.CONCAT],
				'each backend pays the fixed opcode cost once');
		}
		assertParity(js, ref);
	}
});

for (const count of [0, 3, 128]) test(`compiled CONCATN reads exactly its register range before overwriting it (C=${count})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 7, 1);
	writeABC(text, 1, Bc.CONCATN, 33, 32, count);
	writeAJ(text, 2, Bc.JMP, 0, -3);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 160 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const pc = image.image.functions[0].codeAddress;
	let expected = '';
	for (let i = 0; i < count; ++i) expected += i === 0 ? 'L' : i === 1 ? '-34' : String(i % 10);
	for (let warm = 0; warm < 12; ++warm) {
		for (const cpu of [js, ref]) {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			const root = cpu.rootThread.currentFrame!, r = root.registers; root.top = 0;
			for (let i = 0; i < count; ++i) {
				if (i === 0) r.setString(32, cpu.stringPool.intern('L'));
				else if (i === 1) r.setInteger(33, -34); else r.setInteger(32 + i, i % 10);
			}
		}
		for (const cpu of [js, ref]) {
			assert.equal(cpu.run(5), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 5 - BASE_CYCLES[OpCode.KSMI] - BASE_CYCLES[OpCode.CONCATN],
				'a counted source range pays the same fixed price');
		}
		assertParity(js, ref);

		for (const cpu of [js, ref]) {
			const root = cpu.rootThread.currentFrame!;
			assert.equal(root.registers.getTag(33), ValueTag.String);
			assert.equal(cpu.stringPool.toString(root.registers.getStringId(33)), expected);
			assert.equal(root.pc, pc + 2 * INSTRUCTION_BYTES);
		}
	}
	const frame = js.rootThread.currentFrame!, entry = 0;
	assert.ok(frame.code!.compiledBlocks!.entries[entry]);
});

test('hot immediate CLOSURE resolves the function constant to a canonical static closure', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 7, 1);
	writeAD(text, 1, Bc.CLOSURE, 0, 0);
	writeAD(text, 2, Bc.MOV, 1, 0);
	writeAD(text, 3, Bc.CLOSURE, 2, 0);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	const target = TEST_RAM_FUNCTION;
	const ramCode = new Uint8Array(INSTRUCTION_BYTES);
	writeAD(ramCode, 0, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 8 }],
		closureRelocations: [{ wordIndex: 1, functionAddress: target }, { wordIndex: 3, functionAddress: target }] }, RAM_CODE_FIXTURE_BYTES);
	const left = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), right = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	for (const { memory } of [left, right]) installRamFunction(memory, ramCode, 1);
	const js = left.cpu, ref = right.cpu;
	const loopCycles = BASE_CYCLES[OpCode.KSMI] + 2 * BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
	for (const cpu of [js, ref]) {
		assert.equal(cpu.run(32 * loopCycles), RunResult.Yielded);
		const root = cpu.rootThread.currentFrame!;
		assert.equal(root.registers.getTag(0), ValueTag.Closure);
		assert.equal(root.registers.get(0), root.registers.get(1)); assert.equal(root.registers.get(0), root.registers.get(2));
		assert.equal(cpu.captureClosureBinding(root.registers.getClosure(0)).functionAddress, target);
		assert.equal(root.pc, image.image.functions[0].codeAddress);
		assert.equal(cpu.instructionBudgetRemaining, 0, 'each complete STATIC loop pays two closure bases and no captures');
	}
	assertParity(js, ref);
	assert.ok(compiledEntryAt(js.rootThread.currentFrame!, image.image.functions[0].codeAddress));
});

for (const range of [false, true]) for (const bytes of [3 << 19, (2 << 20) - 1, 2 << 20, (2 << 20) + 1])

for (const over of [false, true]) test(`CONCATN faults on an unallocatable mixed result (over=${over})`, () => {
	const text = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.CONCATN, 0, 1, 32);
	writeAD(text, 1, Bc.RET, 0, 1);
	writeAD(text, 2, Bc.HALT, 0, 0);
	writeAJ(text, 3, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 33 },
		{ firstWord: 2, wordCount: 2 }], exceptionFunctionIndex: 1 });
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.currentFrame!, id = cpu.stringPool.intern('x'.repeat(135300));
		for (let i = 1; i <= 31; ++i) frame.registers.setString(i, id);
		// Four bytes remain; the String length must be strictly smaller than RAM.
		frame.registers.set(32, valueInteger(over ? 12345 : 123));
		assert.equal(cpu.run(BASE_CYCLES[OpCode.CONCATN]), RunResult.Yielded);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_TRAP);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_OUT_OF_MEMORY);
		assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(valueTag(frameOnStack(cpu, cpu.activeThread, 0).registers.get(0)), ValueTag.Nil); assert.equal(cpu.activeThread.multres, 0);
	}
});
