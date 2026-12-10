import { valueTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { valueBool } from '../../machine/ts/machine/cpu/value';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { parseLuaChunk, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';

test('neither the BIOS nor the raw boot namespace exposes the collector', () => {
	// Declare the slots without assigning either. This tests live boot
	// bindings, not just rejection of unknown names in source.
	const source = `if false then collectgarbage = false; __bmsx_collect_garbage = false end
require('base')
return collectgarbage == nil and __bmsx_collect_garbage == nil and type(assert) == 'function'`;
	const modules = [...BASE_FIRMWARE_MODULES,
		{ path: 'tty/console', source: 'return { write = function() end, end_line = function() end }' }];
	const image = linkTestSystemBlua32(compileLuaChunkToProgram(parseLuaChunk(source),
		modules.map(m => ({ ...m, chunk: parseLuaChunk(m.source, m.path) })),
		{ entrySource: source, optLevel: 3, programDomain: 'system' }));
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		runGuestToHalt(cpu, 100000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true)]);
	}
	const runner = process.env.BMSX_CPU32_RUNNER;
	if (runner) {
		const [status, value] = execFileSync(runner, ['--execute-rom', '--boot-primitives'],
			{ input: image.romBytes, encoding: 'utf8' }).trim().split('\n');
		assert.match(status, / fault 0$/);
		assert.equal(value, valueTag(valueBool(true)).toString(16) + ' 0');
	}
});
