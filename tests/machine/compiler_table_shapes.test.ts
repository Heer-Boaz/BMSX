import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueBuiltinFunction, valueInteger, valueIsTable, valueNil } from '../../machine/ts/machine/cpu/value';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

test('forwarded writes and numeric keys preserve table contents', () => {
	const source = `
local forwarded<const> = {}
local mt<const> = { __newindex = forwarded }
local receiver<const> = setmetatable({}, mt)
receiver.x = 31
receiver["x"] = 32
receiver.z = nil
local plain = {}
plain.alpha = 41
plain["beta"] = 42
plain[1] = 51
plain[2.0] = 52
plain[10] = 60
return receiver.x, forwarded.x, plain.alpha, plain.beta, plain[1], plain[2], plain[10], plain
`;
	for (const optLevel of [0, 3] as const) {
		const image = linkTestSystemBlua32(compileLuaSource(source, 'table_shapes.lua', optLevel));
		const { cpu } = createTestSystemCpu(image);
		cpu.setGlobalByKey(cpu.stringPool.find('setmetatable')!, valueBuiltinFunction(BuiltinFunctionId.SetMetatable));
		assert.equal(cpu.runUntilDepth(0, 1_000), RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		const results = materializeCpuCompletionValues(cpu);
		assert.deepEqual(results.slice(0, -1), [valueNil(), ...[32, 41, 42, 51, 52, 60].map(valueInteger)]);
		assert.ok(valueIsTable(results.at(-1)!));
	}
});

test('stores on a dynamic factory result use the actual returned table', () => {
	const source = `
local factory<const> = {}
factory.make = function() return { original = 3 } end
local function build()
	local instance<const>, aux<const> = factory.make()
	instance.one = 11
	instance["two"] = 12
	instance.one = 13
	instance.three = 14
	instance.skip = nil
	instance.four = 15
	return instance, aux
end
local function alternate() return { original = 7 }, 20 end
factory.make = alternate
local result<const>, status<const> = build()
return result.original, result.one, result.two, result.three, result.four, status, result
`;
	for (const level of [0, 3] as const) {
		const image = linkTestSystemBlua32(compileLuaSource(source, 'table_growth_request.lua', level));
		const { cpu } = createTestSystemCpu(image);
		assert.equal(cpu.runUntilDepth(0, 10_000), RunResult.Halted);
		const results = materializeCpuCompletionValues(cpu);
		assert.deepEqual(results.slice(0, -1), [7, 13, 12, 14, 15, 20].map(valueInteger));
	}
});
