import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import * as v from '../../machine/ts/machine/cpu/value';
import { ValueTag, valueTag, valuePayload } from '../../machine/ts/spec/blua32/value';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { FORMAT32_CASES, FORMAT32_MODULES, FORMAT32_ROM_SOURCE, formatFloat32 } from '../helpers/format32';
import { materializeCpuCompletionValues, parseLuaChunk } from '../helpers/cpu_test_harness';

const sources = FORMAT32_MODULES.map(path => ({ path, source: readFileSync(`machine/bios/${path}.lua`, 'utf8') }));
sources.push({ path: 'tty/console', source: 'return {write=function() end, end_line=function() end}' },
	{ path: 'test/boot', source: "require('base'); return {pcall=__bmsx_pcall,error=__bmsx_error}" });
const modules = sources.map(m => ({ ...m, chunk: parseLuaChunk(m.source, m.path) }));

test('rational formatter reference includes exact halves, signed zero and decimal carry', () => {
	assert.equal(formatFloat32(0x3fa00000, 'f', 1), '1.2');
	assert.equal(formatFloat32(0xbfa00000, 'f', 1), '-1.2');
	assert.equal(formatFloat32(0x80000000, 'f', 3), '-0.000');
	assert.equal(formatFloat32(0x4479e000, 'g', 3), '1e+03'); // 999.5
	assert.equal(formatFloat32(0x47c35000, 'g', 6), '100000');
});

for (const optLevel of [3] as const) for (const backend of [CpuExecutionBackend.Interpreter]) {
	test(`BIOS format O${optLevel} ${backend}: edge magnitudes, exact decimal references, raw words and fields`, () => {
		const program = compileLuaChunkToProgram(parseLuaChunk(FORMAT32_ROM_SOURCE), modules,
			{ entrySource: FORMAT32_ROM_SOURCE, optLevel, programDomain: 'system' });
		const image = linkTestSystemBlua32(program);
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		const budget = 500_000_000;
		assert.equal(cpu.run(budget), RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		const results = materializeCpuCompletionValues(cpu);
		assert.equal(valueTag(results[0]), ValueTag.True, valueTag(results[1]) === ValueTag.String ? cpu.stringPool.toString(v.asStringId(results[1])) : 'protected corpus failed');
		assert.equal(results.length, 4);
		assert.equal(cpu.stringPool.toString(v.asStringId(results[2])), '0xffffffff/-2147483648');
		assert.equal(cpu.stringPool.toString(v.asStringId(results[3])), formatFloat32(1, 'f', 99));
		if (backend === CpuExecutionBackend.Interpreter && process.env.BMSX_CPU32_RUNNER) {
			const [completion, protectedResult, ...payloads] = execFileSync(process.env.BMSX_CPU32_RUNNER,
				['--execute-rom', '--boot-primitives', String(budget)], { input: image.romBytes, encoding: 'utf8' }).trimEnd().split('\n');
			assert.match(completion, /^budget -?\d+ fault 0$/);
			assert.equal(parseInt(protectedResult, 16), ValueTag.True); // the boolean's payload is unspecified
			assert.deepEqual(payloads, results.slice(1).map(value => valueTag(value) === ValueTag.String
				? `S ${cpu.stringPool.toString(v.asStringId(value))}` : `${valueTag(value).toString(16)} ${valuePayload(value).toString(16)}`));
		}
		console.log(JSON.stringify({ optLevel, backend, referenceChecks: FORMAT32_CASES.length, cycles: budget - cpu.instructionBudgetRemaining }));
	});
}

test('tostring, print and %s select Lua presentation, not an operator or mutable global', () => {
	const corpus = readFileSync('tests/fixtures/lua_presentation_contracts.lua', 'utf8');
	const source = `require('base')
string = require('string/base')
string.format = require('string/format').format
${corpus}
return true`;
	const image = linkTestSystemBlua32(compileLuaChunkToProgram(parseLuaChunk(source), modules,
		{ entrySource: source, programDomain: 'system', optLevel: 3 }));
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		assert.equal(cpu.run(2_000_000), RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [v.valueBool(true)]);
	}
	const runner = process.env.BMSX_CPU32_RUNNER;
	if (runner) assert.match(execFileSync(runner, ['--execute-rom', '--boot-primitives', '2000000'],
		{ input: image.romBytes, encoding: 'utf8' }), /^budget -?\d+ fault 0\n2 [0-9a-f]+\n$/);
});
