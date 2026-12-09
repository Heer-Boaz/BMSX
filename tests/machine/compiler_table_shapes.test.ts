import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueBool, valueBuiltinFunction, valueInteger, valueIsTable, valueNil } from '../../machine/ts/machine/cpu/value';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileCoroutineTest } from '../helpers/coroutine';
import { compileLuaSource, materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

// lj_parse.c expr_table / lj_tab_dup: constant fields come from the template,
// a nil constant leaves no mapping, and every evaluation yields its own table.
// A store into a key the template holds with a nil value still reaches __newindex.
test('constructors with constant parts yield independent tables with Lua field semantics', () => {
	const source = `
local function id(value) return value end
local function make(i) return { kind = 1, hole = nil, count = i, flag = true, 10, 20, 30 } end
local first<const>, second<const> = make(4), make(5)
first.kind = 7
first[2] = 99
local fields, key = 0, next(second)
while key ~= nil do fields = fields + 1; key = next(second, key) end
local log, backing = {}, {}
local guarded<const> = setmetatable({ present = 1, hole = nil, late = id(3) }, {
	__newindex = function(_, k, v) log[#log + 1] = k; backing[k] = v end,
})
guarded.hole = 5
guarded.present = 2
return second.kind, second[2], #second, second.count, first.count, second.hole == nil, fields,
	#log, log[1] == "hole", backing.hole, guarded.hole == nil, guarded.present, guarded.late`;
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		for (const level of [0, 3] as const) {
			const { cpu } = createTestSystemCpu(compileCoroutineTest(source, level), backend);
			cpu.installBootPrimitives();
			assert.equal(cpu.run(1_000_000), RunResult.Halted);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [
				valueInteger(1), valueInteger(20), valueInteger(3), valueInteger(5), valueInteger(4), valueBool(true), valueInteger(6),
				valueInteger(1), valueBool(true), valueInteger(5), valueBool(true), valueInteger(2), valueInteger(3),
			], `backend ${backend}, level ${level}`);
		}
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
		assert.equal(cpu.run(10_000), RunResult.Halted);
		const results = materializeCpuCompletionValues(cpu);
		assert.deepEqual(results.slice(0, -1), [7, 13, 12, 14, 15, 20].map(valueInteger));
	}
});
