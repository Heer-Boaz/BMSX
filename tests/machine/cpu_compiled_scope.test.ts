import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { asClosure, valueBuiltinFunction, valueInteger } from '../../machine/ts/machine/cpu/value';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

test('generated loops close real iterator resources and captures, preserve empty scopes and normalize numeric control', () => {
	const source = readFileSync('tests/benchmarks/native_trace/fixtures/scope_and_for.lua', 'utf8');
	const image = linkTestSystemBlua32(compileLuaSource(source, 'scope_and_for.lua', 3));
	const charges: number[][] = [];
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		// The bindings installed by base.lua, without booting a whole ROM.
		cpu.setGlobalByKey(cpu.stringPool.intern('setmetatable'), valueBuiltinFunction(BuiltinFunctionId.SetMetatable));
		cpu.setGlobalByKey(cpu.stringPool.intern('pcall'), valueBuiltinFunction(BuiltinFunctionId.PCall));
		runGuestToHalt(cpu, 100000);
		const [fn] = materializeCpuCompletionValues(cpu);
		cpu.setGlobalByKey(cpu.stringPool.intern('fixture'), fn);
		const debit: number[] = [];
		for (let i = 0; i < 8; ++i) {
			cpu.beginCompletionCall(asClosure(fn));
			runGuestToHalt(cpu, 100000);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(2304)]);
			debit.push(100000 - cpu.instructionBudgetRemaining);
		}
		charges.push(debit);
	}
	assert.deepEqual(charges[0], charges[1]);
});

test('a scope exit closes the captures of its own level and leaves a lower capture open', () => {
	// `low` is captured for the whole loop, below the loop body's level. `inner` is captured
	// at that level on some laps only. Both closures escape, so both captures are real.
	const source = `return function()
	local total = 0
	local low = 0
	local readers = {}
	readers[1] = function() return low end
	local kept = {}
	for i = 1, 300 do
		local inner = i
		if i % 100 == 0 then kept[#kept + 1] = function() return inner end end
		low = low + 1
		total = total + readers[1]()
	end
	return total + kept[1]() + kept[2]() + kept[3]()
end`;
	const image = linkTestSystemBlua32(compileLuaSource(source, 'scope_levels.lua', 3));
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		runGuestToHalt(cpu, 100000);
		const [fn] = materializeCpuCompletionValues(cpu);
		for (let i = 0; i < 4; ++i) {
			cpu.beginCompletionCall(asClosure(fn));
			runGuestToHalt(cpu, 1000000);
			// 1 + 2 + ... + 300 through the open capture, and 100 + 200 + 300 from the closed ones.
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(45750)]);
		}
	}
});
