import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { asClosure, valueBool, valueInteger } from '../../machine/ts/machine/cpu/value';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { createTestSystemCpu, disassembleTestBlua32Functions, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues, parseLuaChunk, runCompletionClosure, runWithHostCollections, runGuestToHalt } from '../helpers/cpu_test_harness';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';

const kernels = [
	{
		name: 'branch values and loop-local nil initialization',
		source: `return function(count)
			local total = 0
			for index = 1, count do
				local point = {base = index, value = index + 1}
				local alias = point
				if index % 2 == 0 then alias.value = point.base * 3; point.extra = index
				else point.value = point.base - 2 end
				for step = 1, index % 3 + 1 do
					if step % 2 == 0 then point.value = point.value + point.base
					else point.value = point.value + 1 end
				end
				total = total + alias.value + (point.extra or 0)
			end
			return total
		end`,
		expected(count: number) {
			let total = 0;
			for (let index = 1; index <= count; ++index) {
				let value = index % 2 === 0 ? index * 3 : index - 2;
				for (let step = 1; step <= index % 3 + 1; ++step) value += step % 2 === 0 ? index : 1;
				total += value + (index % 2 === 0 ? index : 0);
			}
			return total;
		},
	},
	{
		name: 'one private object carried around a runtime loop',
		source: `return function(count)
			local state = {value = 3, previous = 1}
			for index = 1, count do
				state.previous = state.value
				if index % 3 == 0 then state.value = state.previous - index
				else state.value = state.previous + index end
			end
			return state.value * 2 + state.previous
		end`,
		expected(count: number) {
			let value = 3, previous = 1;
			for (let index = 1; index <= count; ++index) { previous = value; value += index % 3 === 0 ? -index : index; }
			return value * 2 + previous;
		},
	},
	{
		name: 'known nonescaping callee branches share scalar fields',
		source: `return function(count)
		local function select_sum(point, positive)
			if positive then return point.left + point.right end
			return point.left - point.right
		end
			local total = 0
			for index = 1, count do
				local point = {left = index, right = index * 2}
				total = total + select_sum(point, index % 2 == 0)
			end
			return total
		end`,
		expected(count: number) {
			let total = 0;
			for (let index = 1; index <= count; ++index) total += index % 2 === 0 ? index * 3 : -index;
			return total;
		},
	},
	{
		name: 'dense lengths and fixed array slots merge through branches',
		source: `return function(count)
			local total = 0
			for index = 1, count do
				local values = {1, 2, 3}
				local before
				if index % 2 == 0 then values[2] = 7; before = #values; values[3] = nil
				else values[3] = 9; before = #values; values[3] = nil end
				total = total + before * 10 + #values + values[2]
			end
			return total
		end`,
		expected(count: number) { return count * 34 + Math.floor(count / 2) * 5; },
	},
	{
		name: 'stores snapshot a source before its later reassignment',
		source: `return function(count)
			local total = 0
			for index = 1, count do
				local value = index
				local point = {value = value}
				if index % 2 == 0 then value = value + 9 else value = value - 4 end
				total = total + point.value * 3 + value
			end
			return total
		end`,
		expected(count: number) {
			let total = 0;
			for (let index = 1; index <= count; ++index) total += index * 4 + (index % 2 === 0 ? 9 : -4);
			return total;
		},
	},
];

for (const kernel of kernels) test(`O3 scalar replacement removes runtime allocations: ${kernel.name}`, context => {
	for (const opt of [0, 3] as const) {
		const image = linkTestSystemBlua32(compileLuaSource(`probe = (function() ${kernel.source} end)(); return probe`, 'scalar-cfg.lua', opt));
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			runGuestToHalt(cpu, 100_000);
			const closure = asClosure(materializeCpuCompletionValues(cpu)[0], cpu.gc);
			for (const count of [0, 1, 2, 19]) {
				runCompletionClosure(cpu, closure, [valueInteger(count)]);
				assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(kernel.expected(count))], `O${opt}, backend ${backend}, count ${count}`);
			}
			const measurement = profileWarmGuestKernel(cpu, closure, 128);
			if (backend === CpuExecutionBackend.Interpreter)
				context.diagnostic(`O${opt}: ${measurement.reservations} reservations, ${measurement.reservedBytes} bytes, ${measurement.cycles} cycles for 128 iterations`);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(kernel.expected(128))]);
			if (opt === 3) {
				assert.equal(measurement.reservations, 0, `the optimized kernel must allocate no Table/storage/stack objects: ${JSON.stringify(measurement)}\n${measurement.reservations === 0 ? '' : disassembleTestBlua32Functions(image, image.symbols.functionAddresses)}`);
				assert.equal(measurement.reservedBytes, 0);
				assert.equal(measurement.stackCapacityAfter, measurement.stackCapacityBefore);
			} else assert.ok(measurement.reservations > 0, 'the same unoptimized workload actually allocates its private objects');
		}
	}
});

test('scalar replacement preserves aliases, overlapping loop generations, and captured identities', () => {
	const source = `
local function generations(count)
	local previous, total = nil, 0
	for index = 1, count do
		local current = {value = index}
		if previous ~= nil then total = total + previous.value end
		previous = current
	end
	return total + previous.value
end
local function choose(flag, external)
	local private = {value = 7}
	local alias = external
	if flag then alias = private end
	alias.value = 11
	return private.value, external.value
end
local function capture(value)
	local record = {value = value}
	return function() record.value = record.value + 1; return record.value end
end
local external = {value = 3}
local a, b = choose(false, external)
local c, d = choose(true, external)
local first, second = capture(20), capture(40)
return generations(19), a, b, c, d, first(), second(), first()
`;
	for (const opt of [0, 3] as const) {
		const image = linkTestSystemBlua32(compileLuaSource(source, 'scalar-identity.lua', opt));
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			runGuestToHalt(cpu, 200_000);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [190, 7, 11, 11, 11, 21, 41, 22].map(valueInteger));
		}
	}
});

test('scalar replacement keeps RHS faults/effects and weakly exposed object identity', () => {
	const boot = 'protect = __bmsx_pcall; setmeta = __bmsx_setmetatable';
	const source = `require('boot')
local calls = 0
local function effect() calls = calls + 1; return 5 end
local function fault(value)
	local record = {first = effect(), second = value + 1}
	if value then record.first = 40 end
	return 73
end
local weak = setmeta({}, {__mode = 'v'})
local function exposed(value)
	local record = {value = value}
	weak[1] = record
	halt_until_irq
	return weak[1] == record, record.value
end
local ok = protect(fault, false)
local same, value = exposed(37)
return calls, ok, same, value
`;
	for (const opt of [0, 3] as const) {
		const program = compileLuaChunkToProgram(parseLuaChunk(source, 'scalar-effects.lua'),
			[{ path: 'boot', source: boot, chunk: parseLuaChunk(boot, 'boot.lua') }],
			{ entrySource: source, optLevel: opt, programDomain: 'system' });
		const image = linkTestSystemBlua32(program);
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			cpu.installBootPrimitives();
			assert.equal(runWithHostCollections(cpu, 200_000), 1);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(1), valueBool(false), valueBool(true), valueInteger(37)]);
		}
	}
});

test('a live private container still owns unobserved referents across collection and length callbacks', () => {
	const boot = 'setmeta = __bmsx_setmetatable';
	for (const lengthCallback of [false, true]) {
	const source = `require('boot')
local weak = setmeta({}, {__mode = 'v'})
local function keep(churn)
	local held = {answer = 37}
	weak[1] = held
	local private = {held = held, count = 1}
	held = nil
	${lengthCallback ? 'local alive = #churn == 1' : 'churn(); local alive = weak[1] ~= nil'}
	return alive, #private
end
return keep(${lengthCallback ? 'setmeta({}, {__len = function() halt_until_irq; return weak[1] ~= nil and 1 or 0 end})' : 'function() halt_until_irq end'})
`;
	for (const opt of [0, 3] as const) {
		const program = compileLuaChunkToProgram(parseLuaChunk(source, 'scalar-roots.lua'),
			[{ path: 'boot', source: boot, chunk: parseLuaChunk(boot, 'boot.lua') }],
			{ entrySource: source, optLevel: opt, programDomain: 'system' });
		const image = linkTestSystemBlua32(program);
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			cpu.installBootPrimitives();
			assert.equal(runWithHostCollections(cpu, 200_000), 1);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true), valueInteger(0)]);
		}
	}
	}
});
