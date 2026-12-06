import { VALUE_BYTES } from '../../machine/ts/machine/cpu/value';
import { textToByteString } from '../../machine/ts/common/byte_string';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLE32 } from '../../machine/ts/common/endian';
import { publishedValue, runFixedOffer, runFixtureSchedule } from '../helpers/cpu_execution';
import { CpuExecutionBackend, CompiledBlockExit, COMPILED_BLOCK_THRESHOLD } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { isNil, valuePayload, valueTag, ValueTag, asClosure, valueBool, valueBuiltinFunction, valueFloat, valueFloatBits, asInteger, valuesEqual, valueInteger, valueNil, valueString, valueTable } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_MASK, MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { LUA_FAULT_REASON_INDEX_NIL, LUA_FAULT_REASON_METATABLE_LOOP, LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../machine/ts/spec/blua32/cop0';
import { INSTRUCTION_BYTES, instructionOpcode, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { createTestSystemCpu, linkRawTestSystemBlua32, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

test('compiled generic-for preserves next deletion, captured loop locals and ordinary iterator fallback', () => {
	const source = `
return function(next)
local t = { [1] = 10, [3] = 30, [false] = 40 }
local sum, captures = 0, {}
for k, v, missing in next, t do
	if missing ~= nil then return -1 end
	sum = sum + v
	t[k] = nil
	captures[#captures + 1] = function() return v end
end
local seeded = 0
for k, v in next, {11, 22, 33}, 1 do seeded = seeded + v end
local calls = 0
local function next(_, control)
	calls = calls + 1
	if control == nil then return 1, 9 end
end
local custom = 0
for k, v in next, t do custom = custom + v end
return sum, captures[1]() + captures[2]() + captures[3](), seeded, custom, calls
end
`;
	for (const level of [0, 3] as const) {
		const compiled = compileLuaSource(source, 'table-iterator.lua', level);
		const code = compiled.program.code;
		let iterations = 0;
		for (let offset = 0; offset < code.length; offset += INSTRUCTION_BYTES)
			if (instructionOpcode(readLE32(code, offset)) === OpCode.ITERN) ++iterations;
		assert.ok(iterations > 0, 'the compiler emits the guarded native iterator for ordinary next');
		const image = linkTestSystemBlua32(compiled);
		for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
			const { cpu } = createTestSystemCpu(image, backend);
			runGuestToHalt(cpu, 100_000);
			const [closure] = materializeCpuCompletionValues(cpu);
			cpu.beginCompletionCall(asClosure(closure, cpu.gc), [valueBuiltinFunction(BuiltinFunctionId.Next)]);
			runGuestToHalt(cpu, 100_000);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [80, 80, 55, 9, 2].map(valueInteger));
		}
	}
});

test('compiled ITERN resumes its physical table cursor and preserves its scalar fallback edge', () => {
	const text = new Uint8Array(7 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.ISNEXT, 0, 0, 1);
	writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
	writeInstruction(text, 2, OpCode.ITERN, 0, 4, 3);
	writeInstruction(text, 3, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, 4, OpCode.KSMI, 7, 0, 55);
	writeInstruction(text, 5, OpCode.HALT, 0, 0, 0);
	writeInstruction(text, 6, OpCode.RET, 0, 1, 0);
	const image = linkRawTestSystemBlua32({ text, verifiedControlFlow: true,
		functions: [{ firstWord: 0, wordCount: 7, numParams: 2, maxStack: 8 }] });
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.frameAtDepth(0), registers = frame.registers;
		const pc = frame.pc;
		const table = cpu.createTable(3, 2);
		registers.setBuiltinFunction(0, BuiltinFunctionId.Next);
		registers.setTable(1, table);
		registers.setInteger(7, -7);
		frame.top = 8;
		const step = (word: number) => {
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc + word * INSTRUCTION_BYTES);
			assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		};
		// Warm the production function entry, not an arbitrary interior PC.
		const args = [registers.get(0), registers.get(1)];
		for (let visit = 0; visit <= COMPILED_BLOCK_THRESHOLD; ++visit) {
			cpu.beginCompletionCall(frame.closureAddress, args);
			assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
			cpu.abortCompletionCall(1);
			cpu.clearHaltUntilIrq();
		}
		step(0);
		if (backend === CpuExecutionBackend.JavaScript)
			assert.ok(frame.decodedPage!.compiledBlocks!.entries[((pc + 2 * INSTRUCTION_BYTES) & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
		cpu.gc.tables.setInteger(table, 1, valueBool(false));
		cpu.gc.tables.setInteger(table, 3, valueInteger(33));
		cpu.gc.tables.setInteger(table, -4, valueInteger(99));
		registers.setNil(2);
		const pending = new Map([[1, valueBool(false)], [3, valueInteger(33)], [-4, valueInteger(99)]]);
		for (let i = 0; i < 4; ++i) {
			registers.setInteger(6, -7);
			step(i === 0 ? 0 : 2);
			assert.equal(registers.getInteger(7), -7);
			assert.equal(registers.getTag(6), ValueTag.Nil);
			if (pending.size) {
				assert.equal(registers.getTag(4), ValueTag.Integer);
				const key = asInteger(registers.get(4));
				assert.ok(pending.has(key) && valuesEqual(registers.get(5), pending.get(key)!));
				pending.delete(key);
				cpu.gc.tables.setInteger(table, key, valueNil());
			} else {
				assert.equal(registers.getTag(4), ValueTag.Nil);
				assert.equal(registers.getTag(5), ValueTag.Nil);
			}
		}
		registers.setInteger(2, 1);
		step(2);
		assert.equal(registers.getInteger(7), 55);
		assert.equal(registers.getTag(4), ValueTag.Nil);
		registers.set(2, valueBool(false));
		registers.setInteger(4, 91);
		step(0);
		assert.equal(registers.getTag(2), ValueTag.False);
		assert.equal(registers.getInteger(4), 91);
	}
});

test('compiled LOADK, LOADKR and RK stores preserve the owning image literal', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.LOADK, 0, 0, 0);
	writeInstruction(text, 1, OpCode.LOADKR, 1, 2, 0);
	writeInstruction(text, 2, OpCode.SETI, 3, 1, 63, 7); // RK(C) = K[0].
	writeInstruction(text, 3, OpCode.JMP, 0, 63, 60, 255);
	const grant = BASE_CYCLES[OpCode.LOADK] + BASE_CYCLES[OpCode.LOADKR] + BASE_CYCLES[OpCode.SETI] + BASE_CYCLES[OpCode.JMP];
	for (const [literal, value] of [
		[integerConstant(13), valueInteger(13)], [{ kind: 'float', word: 0xffa12345 }, valueFloatBits(0xffa12345)], [false, valueBool(false)],
	] as const) {
		const image = linkRawTestSystemBlua32({ text, constants: [literal], functions: [{ firstWord: 0, wordCount: 4, maxStack: 4 }] });
		const pc = image.image.functions[0].codeAddress;
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
		const scalar = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		const frames = [js.rootThread.frameAtDepth(0), scalar.rootThread.frameAtDepth(0)];
		const tables = [js, scalar].map((cpu, i) => {
			const table = cpu.createTable(1);
			cpu.gc.tables.setInteger(table, 1, valueInteger(0));
			frames[i].registers.setInteger(2, 0);
			frames[i].registers.setTable(3, table);
			return table;
		});
		runFixedOffer(js, scalar, grant * 64);
		assert.ok(frames[0].decodedPage!.compiledBlocks!.entries[(pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
		runFixedOffer(js, scalar, grant);
		for (const [i, cpu] of [js, scalar].entries()) {
			assert.equal(frames[i].pc, pc);
			assert.equal(frames[i].registers.get(0), value);
			assert.equal(frames[i].registers.get(1), value);
			assert.equal(cpu.gc.tables.getInteger(tables[i], 1), value);
		}
	}
});

test('negative integer keys use hash storage without disturbing the array', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.GETT, 3, 0, 1);
	writeInstruction(text, 1, OpCode.SETT, 0, 1, 2);
	writeInstruction(text, 2, OpCode.GETT, 4, 0, 1);
	writeInstruction(text, 3, OpCode.GETT, 6, 5, 7);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 8 }] });
	const pc = image.image.functions[0].codeAddress, key = -0x7ffffffe;
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.frameAtDepth(0), r = frame.registers;
		const table = cpu.createTable(1, 1), child = cpu.createTable(), meta = cpu.createTable(0, 1);
		cpu.gc.tables.setInteger(table, 1, valueInteger(61));
		cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(table));
		cpu.gc.tables.setMetatableAddress(child, meta);
		r.setTable(0, table); r.setInteger(1, 1); r.setInteger(2, 89); r.setTable(5, child); r.setInteger(7, 1);
		cpu.runUntilDepth(0, 1024);
		if (backend === CpuExecutionBackend.JavaScript)
			assert.ok(frame.decodedPage!.compiledBlocks!.entries[(pc & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES]);
		cpu.gc.tables.setInteger(table, 1, valueInteger(61));
		cpu.gc.tables.setInteger(table, key, valueInteger(73));
		r.setInteger(1, key);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		cpu.runUntilDepth(0, 3 * BASE_CYCLES[OpCode.GETT] + BASE_CYCLES[OpCode.SETT] + BASE_CYCLES[OpCode.JMP]);
		assert.equal(r.getInteger(3), 73);
		assert.equal(r.getInteger(4), 89);
		assert.equal(cpu.gc.tables.getInteger(table, key), valueInteger(89));
		assert.equal(cpu.gc.tables.getInteger(table, 1), valueInteger(61), 'the array lane remains untouched');
		assert.equal(r.getInteger(6), 61, 'inheritance still sees the live positive array value');
		assert.equal(frame.pc, pc);
	}
});

test('compiled generic arrays and string-cache probes retain all kinds across key changes, rehashing and nil writes', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 9, 0, 0);
	writeInstruction(text, 1, OpCode.SETI, 0, 2, 9);
	writeInstruction(text, 2, OpCode.SETT, 0, 1, 2);
	writeInstruction(text, 3, OpCode.GETT, 3, 0, 1);
	writeInstruction(text, 4, OpCode.LEN, 4, 0, 0);
	writeInstruction(text, 5, OpCode.MOV, 5, 9, 0);
	writeInstruction(text, 6, OpCode.JMPIFNOT, 10, 63, 57, 255);
	writeInstruction(text, 7, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 8, maxStack: 12 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const pc = image.image.functions[0].codeAddress;
	for (const cpu of [js, ref]) {
		const r = cpu.rootThread.frameAtDepth(0).registers;
		r.setTable(0, cpu.createTable(4, 1)); r.setInteger(1, 1); r.setInteger(2, 3);
	}
	const loopCycles = BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.SETI] + BASE_CYCLES[OpCode.SETT]
		+ BASE_CYCLES[OpCode.GETT] + BASE_CYCLES[OpCode.LEN] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMPIFNOT];
	runFixedOffer(js, ref, 64 * loopCycles);
	const frame = js.rootThread.frameAtDepth(0), page = frame.decodedPage!;
	const entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	const block = page.compiledBlocks!.entries[entry]!;
	assert.equal(block.sourceWords, 7);
	for (const key of [valueInteger(1), valueInteger(2), valueInteger(4), valueInteger(5), valueInteger(0),
		valueFloat(-0), valueInteger(-7), valueFloat(1), valueFloat(1.5), valueInteger(0x7fffffff), valueInteger(16777217),
		valueFloat(16777216), valueFloat(2 ** 31), valueFloat(2 ** 32), valueFloat(Infinity),
		valueFloat(-Infinity), valueBool(false), valueBool(true), 'field'] as const) {
		for (const value of [valueNil(), valueBool(false), valueBool(true), valueFloat(-0), valueFloatBits(0xffc01234), valueFloat(Infinity), 'value'] as const) {
			for (const cpu of [js, ref]) {
				const r = cpu.rootThread.frameAtDepth(0).registers;
				cpu.clearHaltUntilIrq();
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
				r.set(1, key === 'field' ? valueString(cpu.stringPool.intern(key)) : key);
				r.set(2, value === 'value' ? valueString(cpu.stringPool.intern(value)) : value);
				r.setBoolean(10, true);
				assert.equal(runFixtureSchedule(cpu, [1, 100_000]).result, RunResult.Halted);
				assert.equal(cpu.readLuaFaultReasonWord(), 0);
				assert.equal(cpu.readFramePc(0), pc + 8 * INSTRUCTION_BYTES);
				assert.equal(publishedValue(r.get(3)), publishedValue(r.get(2)), `generic key ${key}, value ${value}`);
				assert.equal(publishedValue(cpu.gc.tables.get(r.getPayload(0), r.get(1))), publishedValue(r.get(2)));
				assert.equal(r.getInteger(5), 1, 'the array store forwards its pending numeric source');
			}
		}
	}
	for (const cpu of [js, ref]) {
		const r = cpu.rootThread.frameAtDepth(0).registers;
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		r.setTable(1, cpu.createTable()); r.setTable(2, cpu.createTable());
		assert.equal(runFixtureSchedule(cpu, [9, 1, 2, 1, 2, 1, 1, 1, 100_000]).result, RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		assert.equal(r.get(3), r.get(2), 'the stored reference keeps its identity');
		assert.equal(cpu.gc.tables.get(r.getPayload(0), r.get(1)), r.get(2), 'a reference key retrieves its own mapping');
	}
	assert.ok(page.compiledBlocks!.entries[entry], 'the loop remains compiled after cold continuations become demanded roots');
});

test('exact Float array keys retain the Integer price while fractional and out-of-range keys use the hash', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.SETT, 0, 1, 2);
	writeInstruction(text, 1, OpCode.GETT, 3, 0, 1);
	writeInstruction(text, 2, OpCode.JMP, 0, 63, 61, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 4 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const baseCycles = BASE_CYCLES[OpCode.SETT] + BASE_CYCLES[OpCode.GETT] + BASE_CYCLES[OpCode.JMP];
	for (const cpu of [js, ref]) {
		const registers = cpu.rootThread.frameAtDepth(0).registers;
		registers.setTable(0, cpu.createTable(2, 8)); registers.setInteger(1, 1); registers.setInteger(2, 73);
	}
	runFixedOffer(js, ref, 64 * baseCycles);
	for (const key of [valueInteger(1), valueFloat(1), valueFloat(-0), valueFloat(1.5), valueFloat(2 ** 31), valueFloat(Infinity)]) {
		for (const value of [valueNil(), valueBool(false), valueInteger(73)]) {
			for (const cpu of [js, ref]) {
				const table = cpu.createTable(2, 8), registers = cpu.rootThread.frameAtDepth(0).registers;
				cpu.gc.tables.setInteger(table, 1, valueInteger(99));
				registers.setTable(0, table); registers.set(1, key); registers.set(2, value);
			}

			const inArray = key === valueInteger(1) || key === valueFloat(1);
			runFixedOffer(js, ref, baseCycles);
			assert.equal(js.instructionBudgetRemaining, 0, 'key representation cannot change the cost of the same array hit');
			for (const cpu of [js, ref]) {
				const table = cpu.rootThread.frameAtDepth(0).registers.getPayload(0);
				assert.equal(cpu.readFrameRegister(0, 3), value);
				assert.equal(cpu.gc.tables.get(table, key), value);
				if (!inArray) assert.equal(cpu.gc.tables.getInteger(table, 1), valueInteger(99), 'non-integral keys cannot alias an array slot');
			}
		}
	}
});

for (const generic of [false, true]) test(`compiled array reads resolve inherited nil slots but bypass inheritance for own values (generic=${generic})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, generic ? OpCode.GETT : OpCode.GETI, 3, 0, 1);
	writeInstruction(text, 1, OpCode.MOV, 4, 3, 0);
	writeInstruction(text, 2, OpCode.JMP, 0, 63, 61, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 5 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		const own = cpu.createTable(2, 0), parent = cpu.createTable(2, 0), meta = cpu.createTable(0, 1);
		cpu.gc.tables.setInteger(parent, 1, valueInteger(73)); cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(parent)); cpu.gc.tables.setMetatableAddress(own, meta);
		cpu.rootThread.frameAtDepth(0).registers.setTable(0, own); cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 1);
	}
	const loopCycles = BASE_CYCLES[generic ? OpCode.GETT : OpCode.GETI] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
	runFixedOffer(js, ref, 64 * loopCycles);
	for (const value of [valueBool(false), valueInteger(0), valueNil(), valueBool(true), valueInteger(19), valueNil()]) {
		for (const cpu of [js, ref]) {
			cpu.gc.tables.setInteger(cpu.rootThread.frameAtDepth(0).registers.getPayload(0), 1, value);
			const charge = loopCycles;
			assert.deepEqual(runFixtureSchedule(cpu, [1, charge - 1]), { result: RunResult.Yielded, consumed: charge });
			assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress);
			assert.equal(cpu.readFrameRegister(0, 3), isNil(value) ? valueInteger(73) : value);
			assert.equal(cpu.readFrameRegister(0, 4), isNil(value) ? valueInteger(73) : value);
		}
	}
	const frame = js.rootThread.frameAtDepth(0), entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	const region = frame.decodedPage!.compiledBlocks!.entries[entry]!.region;
	assert.deepEqual(region.entries.flatMap(source => Array.from({ length: source.sourceWords }, (_, i) => source.firstWord + i)),
		[entry, entry + 1, entry + 2], 'the field load and cold continuation retain complete source ownership');
});

test('compiled array stores update the sequence and length searches preserve live registers', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 8, 0, 0);
	writeInstruction(text, 1, OpCode.SETI, 0, 2, 2);
	writeInstruction(text, 2, OpCode.LEN, 3, 0, 0);
	writeInstruction(text, 3, OpCode.ADD, 4, 8, 3);
	writeInstruction(text, 4, OpCode.JMPIFNOT, 7, 63, 59, 255);
	writeInstruction(text, 5, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 9 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const pc = image.image.functions[0].codeAddress;
	for (const cpu of [js, ref]) {
		const table = cpu.createTable(2, 4);
		for (let i = 1; i <= 5; ++i) cpu.gc.tables.setInteger(table, i, valueInteger(i));
		cpu.rootThread.frameAtDepth(0).registers.setTable(0, table); cpu.rootThread.frameAtDepth(0).registers.setInteger(2, 2);
	}
	const loopCycles = BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.SETI] + BASE_CYCLES[OpCode.LEN]
		+ BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JMPIFNOT];
	runFixedOffer(js, ref, 64 * loopCycles);
	for (const value of [valueNil(), valueBool(false), valueNil(), valueInteger(2)]) {
		for (const cpu of [js, ref]) {
			const registers = cpu.rootThread.frameAtDepth(0).registers;
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			registers.set(2, value); registers.setBoolean(7, true);
			const charge = loopCycles + BASE_CYCLES[OpCode.HALT];
			assert.deepEqual(runFixtureSchedule(cpu, [1, charge - 1]), { result: RunResult.Halted, consumed: charge });
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
			const boundary = registers.getInteger(3), table = registers.getPayload(0);
			assert.ok(boundary === 0 || !isNil(cpu.gc.tables.get(table, valueInteger(boundary))));
			assert.equal(valueTag(cpu.gc.tables.get(table, valueInteger(boundary + 1))), ValueTag.Nil);
			if (!isNil(value)) assert.equal(boundary, 5);
			assert.equal(registers.get(4), valueInteger(boundary + 1), 'the live native definition survives the length helper');
		}
	}
});

test('compiled byte length retains live definitions and destination/source aliases', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.KSMI, 4, 0, 7);
	writeInstruction(text, 1, OpCode.MOV, 2, 1, 0);
	writeInstruction(text, 2, OpCode.LEN, 2, 2, 0);
	writeInstruction(text, 3, OpCode.ADD, 3, 2, 4);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 5 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		cpu.rootThread.frameAtDepth(0).registers.setString(1, cpu.stringPool.intern(textToByteString('Aé雪\0😀')));
	}
	const loopCycles = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.LEN]
		+ BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JMP];
	runFixedOffer(js, ref, 64 * loopCycles);
	for (const cpu of [js, ref]) {
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress);
		assert.equal(cpu.readFrameRegister(0, 2), valueInteger(11));
		assert.equal(cpu.readFrameRegister(0, 3), valueInteger(18));
	}
	const frame = js.rootThread.frameAtDepth(0), entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	assert.equal(frame.decodedPage!.compiledBlocks!.entries[entry]!.sourceWords, 5);
});

test('compiled SELF publishes its original receiver and top before a failing inherited lookup', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.MOV, 6, 9, 0);
	writeInstruction(text, 1, OpCode.SELF, 6, 6, 0);
	writeInstruction(text, 2, OpCode.JMP, 0, 63, 61, 255);
	writeInstruction(text, 32, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 10 },
		{ firstWord: 32, wordCount: 1 }], constants: ['method'], exceptionFunctionIndex: 1 });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		const table = cpu.createTable(0, 1); cpu.gc.tables.setStringKey(table, cpu.stringPool.intern('method'), valueInteger(73));
		cpu.rootThread.frameAtDepth(0).registers.setTable(9, table); cpu.runUntilDepth(0, 32 * (BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.SELF] + BASE_CYCLES[OpCode.JMP]));
	}
	const frame = js.rootThread.frameAtDepth(0), entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	assert.equal(frame.decodedPage!.compiledBlocks!.entries[entry]!.sourceWords, 3);
	assert.equal(frame.registers.get(7), frame.registers.get(9));
	for (const cpu of [js, ref]) {
		const root = cpu.rootThread.frameAtDepth(0), table = root.registers.getPayload(9), meta = cpu.createTable(0, 1);
		cpu.gc.tables.setStringKey(table, cpu.stringPool.intern('method'), valueNil()); cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(table));
		cpu.gc.tables.setMetatableAddress(table, meta); root.top = 0;
	}
	for (const cpu of [js, ref]) {
		assert.equal(runFixtureSchedule(cpu, [1, 10_000]).result, RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_METATABLE_LOOP);
		assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		const root = cpu.rootThread.frameAtDepth(0);
		assert.equal(root.top, 8); assert.equal(root.registers.get(7), root.registers.get(9));
		assert.equal(root.registers.get(6), root.registers.get(9), 'failed lookup does not replace the method destination with a transient missing value');
	}
});

for (const [op, key] of [
	[OpCode.GETT, valueInteger(1)], [OpCode.GETT, valueFloat(1.5)], [OpCode.GETT, valueBool(false)], [OpCode.GETT, 'field'],
	[OpCode.GETI, valueInteger(1)], [OpCode.GETFIELD, 'field'],
] as const) test(`table chain exhaustion preserves the read destination (${op}, ${key})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.MOV, 6, 9, 0);
	writeInstruction(text, 1, op, 3, 0, op === OpCode.GETFIELD ? 0 : 1);
	writeInstruction(text, 2, OpCode.MOV, 4, 3, 0);
	writeInstruction(text, 3, OpCode.JMP, 0, 63, 60, 255);
	writeInstruction(text, 32, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 10 },
		{ firstWord: 32, wordCount: 1 }], constants: ['field'], exceptionFunctionIndex: 1 });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const cpu = createTestSystemCpu(image, backend).cpu;
		const frame = cpu.rootThread.frameAtDepth(0), r = frame.registers;
		const table = cpu.createTable(2, 1);
		const encodedKey = key === 'field' ? valueString(cpu.stringPool.intern(key)) : key;
		cpu.gc.tables.set(table, encodedKey, valueInteger(73));
		r.setTable(0, table); r.set(1, encodedKey); r.setInteger(9, 17);
		cpu.runUntilDepth(0, 32 * (2 * BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[op] + BASE_CYCLES[OpCode.JMP]));
		if (backend === CpuExecutionBackend.JavaScript) {
			const entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
			assert.ok(frame.decodedPage!.compiledBlocks!.entries[entry], 'exercise an adopted generated loop');
		}
		cpu.gc.tables.set(table, encodedKey, valueNil());
		const meta = cpu.createTable(0, 1);
		cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(table)); cpu.gc.tables.setMetatableAddress(table, meta);
		r.setInteger(3, 91); r.setInteger(4, 57); frame.top = 0;
		assert.equal(runFixtureSchedule(cpu, [1, 10_000]).result, RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_METATABLE_LOOP);
		assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		assert.equal(r.getInteger(3), 91, 'an exhausted lookup has no result to publish');
		assert.equal(r.getInteger(4), 57, 'the following instruction did not execute');
		assert.equal(r.getInteger(6), 17, 'the completed prefix remains visible');
		assert.equal(frame.top, 7);
	}
});

test('compiled nil-key traps precede any invalid table mutation or destination write', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 7, 0, 0);
	writeInstruction(text, 1, OpCode.SETT, 0, 1, 2);
	writeInstruction(text, 2, OpCode.GETT, 3, 0, 1);
	writeInstruction(text, 3, OpCode.JMP, 0, 63, 60, 255);
	writeInstruction(text, 32, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 8 },
		{ firstWord: 32, wordCount: 1 }], exceptionFunctionIndex: 1 });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		const r = cpu.rootThread.frameAtDepth(0).registers;
		r.setTable(0, cpu.createTable(2)); r.setInteger(1, 1); r.setInteger(2, 73); cpu.runUntilDepth(0, 504);
		r.setNil(1); r.setInteger(3, 19); cpu.rootThread.frameAtDepth(0).top = 0;
	}
	for (const cpu of [js, ref]) {
		assert.equal(runFixtureSchedule(cpu, [1, 128]).result, RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INDEX_NIL);
		assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		const registers = cpu.rootThread.frameAtDepth(0).registers;
		assert.equal(registers.getInteger(3), 19);
		assert.equal(cpu.gc.tables.getInteger(registers.getPayload(0), 1), valueInteger(73));
	}
});

test('compiled NEWT materializes allocation roots and leaves destination untouched when collection cannot admit a WIDE request', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 7, 0, 0);
	writeInstruction(text, 1, OpCode.WIDE, 0, 63, 63);
	writeInstruction(text, 2, OpCode.NEWT, 8, 63, 63, 63);
	writeInstruction(text, 3, OpCode.MOV, 9, 8, 0);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	writeInstruction(text, 32, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 16 },
		{ firstWord: 32, wordCount: 1 }], globalNames: ['retained'], exceptionFunctionIndex: 1 });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) for (let visit = 0; visit < 32; visit++) cpu.runUntilDepth(0, 1);
	const frame = js.rootThread.frameAtDepth(0), page = frame.decodedPage!, entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	assert.ok(page.compiledBlocks!.entries[entry]!.region.exits.some(exit => exit.exit === CompiledBlockExit.AllocateTable));
	for (const cpu of [js, ref]) {
		const root = cpu.rootThread.frameAtDepth(0); root.registers.setInteger(8, 73); root.registers.setNil(9); root.top = 9;
		cpu.collectTrackedHeapBytes(); // Discard the tables made while warming the code.
		cpu.rootThread.resizeStack(32); // The exception frame must not allocate during the failed NEWT.
		const retained = cpu.createTable(((Math.min(cpu.heapAllocator.unoccupiedBytes(), cpu.luaHeap.capacity() - cpu.luaHeap.usedBytes()) - 128 * 1024) / VALUE_BYTES) | 0);
		cpu.setGlobalByKey(cpu.stringPool.find('retained')!, valueTable(retained));
		cpu.collectTrackedHeapBytes();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
	}
	for (const cpu of [js, ref]) {
		cpu.runUntilDepth(0, BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.NEWT]);
		assert.equal(cpu.instructionBudgetRemaining, 0, 'failed NEWT pays only its issue cost');
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_OUT_OF_MEMORY);
		assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		const root = cpu.rootThread.frameAtDepth(0);
		assert.equal(root.registers.getInteger(8), 73); assert.equal(root.top, 9);
	}
});

test('fresh compiled records retain sparse operands, nil fields and table identity across iteration and collection', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE), keys = ['name', 'emitter', 'handler', 'alias'];
	writeInstruction(text, 0, OpCode.NEWT, 0, 0, keys.length);
	for (const [i, slot] of [1, 3, 7, 9].entries()) writeInstruction(text, i + 1, OpCode.SETFIELD, 0, i, slot);
	writeInstruction(text, 5, OpCode.JMP, 0, 63, 58, 255);
	const image = linkRawTestSystemBlua32({ text, constants: keys, functions: [{ firstWord: 0, wordCount: 6, maxStack: 12 }] });
	const cost = BASE_CYCLES[OpCode.NEWT] + keys.length * BASE_CYCLES[OpCode.SETFIELD] + BASE_CYCLES[OpCode.JMP];
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.frameAtDepth(0);
		const child = cpu.createTable(), ids = keys.map(k => cpu.stringPool.find(k)!);
		frame.registers.setInteger(1, 31); frame.registers.setNil(3); frame.registers.setTable(7, child); frame.registers.setTable(9, child);
		frame.top = 10;
		cpu.runUntilDepth(0, cost * 96);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		const first = valuePayload(frame.registers.get(0));
		assert.equal(cpu.gc.tables.getStringKey(first, ids[1]), valueNil());
		assert.equal(cpu.gc.tables.getStringKey(first, ids[2]), valueTable(child));
		assert.equal(cpu.gc.tables.getStringKey(first, ids[3]), valueTable(child));
		frame.registers.setTable(10, first); frame.top = 11;
		cpu.collectTrackedHeapBytes();
		frame.registers.setInteger(1, 73); frame.registers.setInteger(3, 7); frame.registers.setNil(9);
		cpu.runUntilDepth(0, cost);
		const second = valuePayload(frame.registers.get(0));
		assert.notEqual(first, second);
		assert.equal(cpu.gc.tables.getStringKey(first, ids[0]), valueInteger(31));
		assert.equal(cpu.gc.tables.getStringKey(second, ids[0]), valueInteger(73));
		assert.equal(cpu.gc.tables.getStringKey(second, ids[1]), valueInteger(7));
		assert.equal(cpu.gc.tables.getStringKey(second, ids[2]), valueTable(child));
		assert.equal(cpu.gc.tables.getStringKey(second, ids[3]), valueNil());
	}
});
