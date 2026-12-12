import { valuePayload, valueTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { valueBool, valueInteger } from '../../machine/ts/machine/cpu/value';
import { compileLuaSource, runCompiledLua, materializeCpuCompletionValues, parseLuaChunk, runWithHostCollections, runGuestToHalt } from '../helpers/cpu_test_harness';
import { createTestSystemCpu, disassembleTestBlua32Functions, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';

test('scoped locals reuse the frame window, and O3 returns an existing argument directly', () => {
	const source = `local function probe(t)\n${'do local x = 1 end\n'.repeat(256)}return t\nend\nreturn probe`;
	for (const opt of [0, 3] as const) {
		const linked = linkTestSystemBlua32(compileLuaSource(source, 'frame.lua', opt));
		const index = linked.symbols.metadata.functionIds.findIndex(id => id.endsWith(':probe'));
		const listing = disassembleTestBlua32Functions(linked, [linked.symbols.functionAddresses[index]]);
		if (opt === 3) assert.match(listing, /len=4 params=1 vararg=0 stack=1 upvalues=0/);
		else assert.match(listing, /params=1 vararg=0 stack=2 upvalues=0/);
		assert.match(listing, /RET r0, 1/);
	}
});

test('O3 keeps effects, escapes, and old register values around private tables', () => {
	const boot = 'protect = __bmsx_pcall';
	const source = `
require('boot')
local function dense(churn)
	local t = {1, 2, 3}
	local length = #t
	churn()
	return length
end
local function forward(make)
	local t = { field = make() }
	local alias = t
	alias.other = 4
	return alias.field, t.other
end
local function point_sum(x, y)
	local p = {x = x, y = y}
	return p.x + p.y
end
-- A global holds no known function, so no call to it is inlined and t escapes.
function use(t)
	t[3] = 8
end
local function escaped()
	local t = {1, 2}
	use(t)
	return #t
end
local function reused_parameter(p)
	local t = { p }
	p = p + 1
	return t[1], p
end
local function reads_from_capture()
	local data
	local function read() return data.value end
	data = {value = 13}
	return read()
end
local function fault(x)
	local t = {x + 1}
	return 73
end
local calls = 0
local function make() calls = calls + 1; return 7 end
local length = dense(make)
local forwarded, other = forward(make)
local before, after = reused_parameter(8)
local ok = protect(fault, false)
return length, forwarded, other, escaped(), before, after, reads_from_capture(), calls, ok, point_sum(4, 20)
`;
	for (const opt of [0, 3] as const) {
		const image = linkTestSystemBlua32(compileLuaChunkToProgram(
			parseLuaChunk(source, 'scalar-tables.lua'),
			[{ path: 'boot', source: boot, chunk: parseLuaChunk(boot, 'boot.lua') }],
			{ entrySource: source, optLevel: opt, programDomain: 'system' },
		));
		const expected = [...[3, 7, 4, 3, 8, 9, 13, 2].map(valueInteger), valueBool(false), valueInteger(24)];
		const budget = 20_000;
		let remaining = 0;
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			runGuestToHalt(cpu, budget);
			assert.deepEqual(materializeCpuCompletionValues(cpu), expected, `O${opt}, backend ${backend}`);
			if (backend === CpuExecutionBackend.Interpreter) remaining = cpu.instructionBudgetRemaining;
			else assert.equal(cpu.instructionBudgetRemaining, remaining);
		}
		const nativeRunner = process.env.BMSX_CPU32_RUNNER;
		if (nativeRunner) {
			const output = execFileSync(nativeRunner, ['--execute-rom', String(budget)],
				{ input: image.romBytes, encoding: 'utf8' });
			assert.equal(output, [`budget ${remaining} fault 0`,
				...expected.map(value => `${valueTag(value).toString(16)} ${valuePayload(value).toString(16)}`), ''].join('\n'));
		}
	}
});

test('record literals create independent tables while preserving the original field values', () => {
	const source = `
local function record(input)
	return {left = input.x, right = input.y, source = input, enabled = false, item_id = input.id}
end
local input = {x = 7, y = 13}
local a, b = record(input), record(input)
a.left = 90
return a ~= b, b.source == input, a.left, b.left, b.right, b.enabled, b.item_id == nil
`;
	for (const opt of [0, 3] as const) {
		const image = linkTestSystemBlua32(compileLuaSource(source, 'record-constructor.lua', opt));
		const { cpu } = createTestSystemCpu(image);
		runGuestToHalt(cpu, 10_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu),
			[valueBool(true), valueBool(true), valueInteger(90), valueInteger(7),
				valueInteger(13), valueBool(false), valueBool(true)]);
	}
});

test('a call result can release its last table reference before the next collection', () => {
	const boot = 'setmeta = __bmsx_setmetatable; protect = __bmsx_pcall';
	const source = `
require('boot')
local function probe(make, churn)
	local t = make()
	local n = t.x
	churn()
	return n
end
local function captured(make, churn)
	local t = make()
	local function keep() return t.x end
	local n = t.x
	churn()
	local _, value = protect(keep)
	return n + value
end
local weak = setmeta({}, {__mode = 'v'})
local function make()
	local t = {x = 37}
	weak[1] = t
	return t
end
local function pause() halt_until_irq end
local ok, n = protect(probe, make, pause)
local released = weak[1] == nil
local captured_ok, doubled = protect(captured, make, pause)
return ok, n, released, captured_ok, doubled, weak[1] ~= nil
`;
	for (const opt of [0, 3] as const) {
		const compiled = compileLuaChunkToProgram(
			parseLuaChunk(source, 'last-table-use.lua'),
			[{ path: 'boot', source: boot, chunk: parseLuaChunk(boot, 'boot.lua') }],
			{ entrySource: source, optLevel: opt, programDomain: 'system' },
		);
		const image = linkTestSystemBlua32(compiled);
		if (opt === 3) {
			const index = compiled.metadata.protoIds.findIndex(id => id.endsWith(':probe'));
			const physical = image.symbols.metadata.functionIds.indexOf(compiled.metadata.protoIds[index]);
			const listing = disassembleTestBlua32Functions(image, [image.symbols.functionAddresses[physical]]);
			assert.match(listing, /params=2 vararg=0 stack=4/);
			assert.match(listing, /GETFIELD r2, r2, .*\n.*MOV r3, r1\n.*CALL r3/);
			const slots = compiled.metadata.localSlotsByProto[index];
			const t = slots.find(slot => slot.name === 't')!;
			const n = slots.find(slot => slot.name === 'n')!;
			assert.equal(t.registerIndex, n.registerIndex);
			assert.ok(t.liveWordRanges.length > 0);
			assert.ok(n.liveWordRanges.length > 0);
			assert.ok(t.liveWordRanges.at(-1)!.end <= n.liveWordRanges[0].start);
		}
		const expected = [valueBool(true), valueInteger(37), valueBool(opt === 3), valueBool(true), valueInteger(74), valueBool(true)];
		const budget = 80_000;
		let remaining = 0;
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			assert.equal(runWithHostCollections(cpu, budget), 2);
			assert.deepEqual(materializeCpuCompletionValues(cpu), expected, `O${opt}, backend ${backend}`);
			if (backend === CpuExecutionBackend.Interpreter) remaining = cpu.instructionBudgetRemaining;
			else assert.equal(cpu.instructionBudgetRemaining, remaining);
		}
		const nativeRunner = process.env.BMSX_CPU32_RUNNER;
		if (nativeRunner) {
			const output = execFileSync(nativeRunner, ['--execute-rom', String(budget), '--collect-at-halt'],
				{ input: image.romBytes, encoding: 'utf8' });
			assert.equal(output, [`budget ${remaining} fault 0`,
				...expected.map(value => `${valueTag(value).toString(16)} ${valuePayload(value).toString(16)}`), ''].join('\n'));
		}
	}
});

test('debug locations for two locals sharing a slot do not overlap', () => {
	const source = `local function scoped(sink)
	do
		local first = 1
		sink(first)
	end
	do
		local second = 2
		sink(second)
	end
end
return scoped`;
	const { metadata } = compileLuaSource(source, 'debug-slots.lua', 0);
	const index = metadata.protoIds.findIndex(id => id.endsWith(':scoped'));
	const slots = metadata.localSlotsByProto[index];
	const first = slots.find(slot => slot.name === 'first')!;
	const second = slots.find(slot => slot.name === 'second')!;
	assert.equal(first.registerIndex, second.registerIndex);
	assert.ok(first.liveWordRanges.length > 0);
	assert.ok(second.liveWordRanges.length > 0);
	assert.ok(first.liveWordRanges.at(-1)!.end <= second.liveWordRanges[0].start);
});

test('unoptimized expression chains use the pending destination for intermediate values', () => {
	const source = `local function calc(t, x) return -t.a.b${' + x'.repeat(80)} end
return calc({ a = { b = 10 } }, 2)`;
	const compiled = compileLuaSource(source, 'chain.lua', 0);
	const index = compiled.metadata.protoIds.findIndex(id => id.endsWith(':calc'));
	assert.equal(compiled.program.protos[index].maxStack, 3);
	const linked = linkTestSystemBlua32(compiled);
	const listing = disassembleTestBlua32Functions(linked, [linked.symbols.functionAddresses[index]]);
	assert.doesNotMatch(listing, /\bMOV\b/);
	assert.deepEqual(runCompiledLua(source, 'chain.lua', 0), [valueInteger(150)]);
});

test('direct operand reads preserve captured values across calls, indexing, comparisons and assignment', () => {
	const source = `
local function calc(x, t)
	local function change()
		x = x + 7
		t = { [1] = 100 }
		return 1
	end
	local a = x + change()
	local b = x < change()
	t = { [1] = 40 }
	local c = t[change()]
	local old = t
	t[1], x = change(), x
	return a, b, c, old[1], x
end
return calc(0, {})
`;
	for (const opt of [0, 1, 2, 3] as const) {
		assert.deepEqual(runCompiledLua(source, 'operand-writes.lua', opt),
			[valueInteger(1), valueBool(false), valueInteger(40), valueInteger(1), valueInteger(28)]);
	}
});
