import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { valueBool, valueInteger } from '../../machine/ts/machine/cpu/value';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { parseLuaChunk, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

test('a mutable String method keeps the original self, byte contents, callbacks and escaping results', () => {
	const source = String.raw`
local boot = require('test/boot')
local original = { alias = boot.sub }
boot.index(original)
local row = 'a#\0\xff'
local function scan(s)
	local n = 0
	for i = 1, 4 do
		if s:alias(i, i) == '#' then n = n + 1 end
		if '\xff' == s:alias(i, i) then n = n + 4 end
	end
	return n
end
local hits = 0
for lap = 1, 48 do hits = hits + scan(row) end
local escaped = { row:alias(3, 4) }
local multi = row:alias(0, -2)
local lib = {}
boot.meta(lib, { __index = original })
boot.index(lib)
hits = hits + scan(row)
original.alias = boot.byte
hits = hits + scan(row)
local calls = 0
lib.alias = function(self, first, last)
	if self == row and first == last then calls = calls + 1 end
	return first == 1 and '#' or '.'
end
hits = hits + scan(row)
lib.alias = nil
original.alias = boot.sub
return hits, calls, escaped[1] == '\0\xff' and multi == 'a#\0' and row:alias(7, 7) == ''`;
	const boot = 'return { sub=__bmsx_string_sub, byte=__bmsx_string_byte, meta=__bmsx_setmetatable, index=__bmsx_set_string_index }';
	const image = linkTestSystemBlua32(compileLuaChunkToProgram(parseLuaChunk(source, 'string-method.lua'),
		[{ path: 'test/boot', source: boot, chunk: parseLuaChunk(boot, 'test/boot') }],
		{ entrySource: source, optLevel: 3, programDomain: 'system' }));
	const grant = 2_000_000;
	const [remaining, jsRemaining] = [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript].map(backend => {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		runGuestToHalt(cpu, grant);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(246), valueInteger(8), valueBool(true)]);
		return cpu.instructionBudgetRemaining;
	});
	assert.equal(jsRemaining, remaining);
	const runner = process.env.BMSX_CPU32_RUNNER;
	if (runner) {
		const output = execFileSync(runner, ['--execute-rom', '--boot-primitives', String(grant)],
			{ input: image.romBytes, encoding: 'utf8' }).trimEnd().split('\n');
		assert.equal(output[0], `budget ${remaining} fault 0`);
		assert.deepEqual(output.slice(1, 3).map(line => line.split(' ').map(word => parseInt(word, 16))), [[3, 246], [3, 8]]);
		assert.match(output[3], /^2 [0-9a-f]+$/);
	}
});
