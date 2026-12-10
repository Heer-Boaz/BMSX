import { materializeCpuCompletionValues } from '../helpers/cpu_test_harness';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { captureCpuCheckpoint, restoreCpuCheckpoint } from '../helpers/cpu_execution';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import * as v from '../../machine/ts/machine/cpu/value';
import { valueTag, valuePayload } from '../../machine/ts/spec/blua32/value';

const bootSource = 'return {pcall=__bmsx_pcall,error=__bmsx_error,select=__bmsx_select}';
const modules = ['number/parse', 'math', 'math/random', 'math/trig', 'math/trig/reduce'].map(path => {
	const source = readFileSync(`machine/bios/${path}.lua`, 'utf8');
	return { path, source, chunk: parseLuaChunk(source, `${path}.lua`).chunk };
});
modules.push({ path: 'test/boot', source: bootSource, chunk: parseLuaChunk(bootSource, 'test/boot.lua').chunk });
function compile(source: string, optLevel: 0 | 3) {
	const program = compileLuaChunkToProgram(parseLuaChunk(source, 'math32.lua').chunk, modules,
		{ entrySource: source, programDomain: 'system', optLevel });
	return linkTestSystemBlua32(program);
}
function run(source: string, opt: 0 | 3, backend: CpuExecutionBackend) {
	const image = compile(source, opt), { cpu } = createTestSystemCpu(image, backend);
	cpu.installBootPrimitives();
	assert.equal(cpu.run(100000), RunResult.Halted);
	const results = materializeCpuCompletionValues(cpu);
	assert.equal(cpu.readLuaFaultReasonWord(), 0);
	return { image, cpu, results };
}
const math = "local boot<const> = require('test/boot'); error=boot.error; select=boot.select; local math<const> = require('math')\n";
const numericSource = readFileSync('tests/fixtures/compiler32/math.lua', 'utf8');
const numericExpected = [v.valueInteger(2147483647), v.valueInteger(-2147483648),
'integer', 'float', 'float', 'float', v.valueNil(),
v.valueInteger(2), v.valueInteger(-2147483648), v.valueNil(), v.valueNil(), v.valueNil(), v.valueInteger(2),
v.valueInteger(-2147483648), v.valueFloat(0), v.valueFloat(2.5),
v.valueInteger(-2147483648), v.valueInteger(-2147483648), v.valueInteger(-2147483648),
v.valueInteger(2), v.valueInteger(-2), v.valueInteger(-3), v.valueInteger(3),
v.valueInteger(8388607), v.valueInteger(8388608), v.valueFloat(2147483648),
v.valueInteger(-1), v.valueInteger(1), v.valueInteger(0),
v.valueFloat(-1), v.valueFloat(1), v.valueFloatBits(0x80000000),
v.valueBool(true), v.valueBool(false), v.valueInteger(0),
v.valueFloat(0), v.valueFloatBits(0x80000000), v.valueFloatBits(0x80000000), v.valueFloat(0), v.valueFloat(0), v.valueInteger(-2), v.valueFloat(-0.5)];

for (const opt of [3] as const) for (const backend of [CpuExecutionBackend.Interpreter]) {
	test(`BIOS math O${opt} ${backend}: stored subtypes, signed limits and elementary Number32 operations`, () => {
		const { cpu, results } = run(numericSource, opt, backend);
		assert.deepEqual(results.map(value => v.valueIsString(value) ? cpu.stringPool.toString(v.asStringId(value)) : value), numericExpected);
	});
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`BIOS math ${backend}: public random stream matches 32-bit PUC Lua 5.5.1`, () => {
		const source = readFileSync('tests/fixtures/compiler32/random.lua', 'utf8');
		assert.deepEqual(run(source, 3, backend).results, [
			v.valueInteger(-1), v.valueInteger(0x12345678), v.valueFloatBits(1055082848),
			...[1315773499, 5, -945938717, 1446187065, 91, 32, 0, -1414985305, -1100694902].map(v.valueInteger),
		]);
	});
	test(`BIOS math ${backend}: distinguish missing arguments from nil; return reproducible seed pairs`, () => {
		const { results } = run(math + `local pcall<const> = boot.pcall
local x,y = math.randomseed()
local word = math.random(0)
math.randomseed(x,y)
local count = select('#', math.randomseed(x,y))
local again = math.random(0)
local a = pcall(math.random, nil)
local b = pcall(math.random, 1, nil)
local c = pcall(math.random, 1, 2, 3)
local d = pcall(math.random, -1)
local e = pcall(math.random, 3, 2)
local f = pcall(math.random, 1.5)
local g = pcall(math.randomseed, nil)
local h = pcall(math.randomseed, 1, {})
local i = pcall(math.abs, {})
local j = pcall(math.sign, {})
local k = pcall(math.atan, false, 0)
local l = pcall(math.atan, 1, false)
return word == again, count, a,b,c,d,e,f,g,h,i,j,k,l`, 3, backend);
		assert.deepEqual(results, [v.valueBool(true), v.valueInteger(2), ...Array(12).fill(v.valueBool(false))]);
	});
}

test('rewinding a running program restores the random sequence, not a particular storage address', () => {
	const image = compile(math + `
math.randomseed(91)
math.random()
halt_until_irq
return math.random(), math.random(1, 17), math.random(), math.random(1, 17)`, 3);
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		assert.equal(cpu.run(100000), RunResult.Halted);
		assert.ok(cpu.isHaltedUntilIrq());
		const checkpoint = captureCpuCheckpoint(cpu);
		const draw = () => {
			cpu.clearHaltUntilIrq();
			assert.equal(cpu.run(100000), RunResult.Halted);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
			const values = materializeCpuCompletionValues(cpu);
			assert.equal(values.length, 4);
			return values;
		};
		const first = draw();
		restoreCpuCheckpoint(cpu, checkpoint);
		assert.deepEqual(draw(), first);
	}
});

const native = process.env.BMSX_CPU32_RUNNER;
for (const fixture of ['math', 'random']) for (const opt of [3] as const) test(`BIOS ${fixture} O${opt}: C++ runs the same guest BIOS and charges the same cycles`, { skip: !native }, () => {
	const source = readFileSync(`tests/fixtures/compiler32/${fixture}.lua`, 'utf8');
	const { image, cpu, results } = run(source, opt, CpuExecutionBackend.Interpreter);
	const expected = [`budget ${cpu.instructionBudgetRemaining} fault 0`, ...results.map(value => v.valueIsString(value)
		? 'S ' + cpu.stringPool.toString(v.asStringId(value)) : `${valueTag(value).toString(16)} ${valuePayload(value).toString(16)}`)].join('\n') + '\n';
	assert.equal(execFileSync(native!, ['--execute-rom', '--boot-primitives'], { input: image.romBytes, encoding: 'utf8' }), expected);
});
