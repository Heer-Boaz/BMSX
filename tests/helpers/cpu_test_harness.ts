import type { Value } from '../../machine/ts/spec/blua32/value';
import { LuaLexer } from '../../toolchain/ts/lua/syntax/lexer';
import { LuaParser } from '../../toolchain/ts/lua/syntax/parser';
import assert from 'node:assert/strict';
import { type CPU } from '../../machine/ts/machine/cpu/cpu';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { publishedValue } from './cpu_execution';
import { runCompiledTestSystem } from './blua32';

export function parseLuaChunk(source: string, path = 'test.lua') {
	const lexer = new LuaLexer(source, path);
	const parser = new LuaParser(lexer.scanTokens(), path, source);
	return parser.parseChunk();
}

export function compileLuaSource(source: string, path = 'test.lua', optLevel: OptimizationLevel = 0) {
	return compileLuaChunkToProgram(parseLuaChunk(source, path), [], {
		entrySource: source,
		optLevel,
		programDomain: 'system',
	});
}

export function runCompiledLua(source: string, path = 'test.lua', optLevel: OptimizationLevel = 0): Value[] {
	const compiled = compileLuaSource(source, path, optLevel);
	const cpu = runCompiledTestSystem(compiled, 100000);
	return materializeCpuCompletionValues(cpu);
}

export function materializeCpuCompletionValues(cpu: CPU): Value[] {
	const values: Value[] = [];
	cpu.readCompletionValues(values);
	for (let i = 0; i < values.length; ++i) values[i] = publishedValue(values[i]);
	return values;
}

/** Run and require a clean halt. A guest error also ends in Halted, so the Lua fault
 * reason has to stay clear as well. */
export function runGuestToHalt(cpu: CPU, budget: number): void {
	assert.equal(cpu.run(budget), RunResult.Halted);
	assert.equal(cpu.readLuaFaultReasonWord(), 0, 'the guest halted without a Lua fault');
}

/** These fixtures use HALT as an observation point, not a guest GC service.
 * Continue with the unspent part of the original grant. */
export function runWithHostCollections(cpu: CPU, budget: number): number {
	let stops = 0;
	runGuestToHalt(cpu, budget);
	while (cpu.isHaltedUntilIrq()) {
		cpu.collectTrackedHeapBytes();
		cpu.clearHaltUntilIrq();
		++stops;
		runGuestToHalt(cpu, cpu.instructionBudgetRemaining);
	}
	return stops;
}

/** Complete one actual guest call and report its machine-cycle charge. */
export function runCompletionClosure(cpu: CPU, closure: Value, args: Value[], budget = 10_000_000): number {
	cpu.beginCompletionCall(closure, args);
	runGuestToHalt(cpu, budget);
	return budget - cpu.instructionBudgetRemaining;
}
