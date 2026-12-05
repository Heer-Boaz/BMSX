import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { asClosure, valueBuiltinFunction, valueInteger } from '../../machine/ts/machine/cpu/value';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

test('generated loops close real iterator resources and captures, preserve empty scopes and normalize numeric control', () => {
	const source = readFileSync(new URL('../benchmarks/native_trace/fixtures/scope_and_for.lua', import.meta.url), 'utf8');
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
			cpu.beginCompletionCall(asClosure(fn, cpu.gc));
			runGuestToHalt(cpu, 100000);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(2304)]);
			debit.push(100000 - cpu.instructionBudgetRemaining);
		}
		charges.push(debit);
	}
	assert.deepEqual(charges[0], charges[1]);
});
