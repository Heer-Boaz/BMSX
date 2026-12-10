import { valueInteger, valueBool } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { selectLuaProgramModules } from '../../toolchain/ts/lua/compiler/module_graph';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { materializeCpuCompletionValues, parseLuaChunk, runGuestToHalt } from '../helpers/cpu_test_harness';

const sources = [
	{ path: 'common', source: 'return { order = 0 }' },
	{ path: 'first', source: `local common<const> = require('common')
common.order = common.order * 10 + 1
return common` },
	{ path: 'second', source: `local common<const> = require('common')
common.order = common.order * 10 + 2
return common` },
	{ path: 'game', source: `local common<const> = require('common')
common.order = common.order * 10 + 3
return common` },
	{ path: 'constants', source: 'module<const>\nreturn { value = 7 }' },
];
const modules = sources.map(module => ({ ...module, chunk: parseLuaChunk(module.source, module.path) }));
const entrySource = `local game<const> = require('game')
local first<const> = require('first')
return game.order, first == game`;

test('program roots retain dependency closure and preloads, not unrelated workspace programs', () => {
	const entry = parseLuaChunk('return 1', 'experiment');
	const selected = selectLuaProgramModules(entry, modules, ['second', 'second']);
	assert.deepEqual(selected.map(module => module.path), ['common', 'second']);
	assert.throws(() => selectLuaProgramModules(entry, modules, ['missing']), /root 'missing'.*not available/);
	assert.throws(() => selectLuaProgramModules(entry, modules, ['experiment']), /root 'experiment'.*not available/);
});

for (const optLevel of [3] as const) test(`preloads use the existing dependency/startup owners (O${optLevel})`, () => {
	const compiled = compileLuaChunkToProgram(parseLuaChunk(entrySource, 'entry'), modules, {
		entrySource, programDomain: 'system', optLevel,
		preloadModules: ['second', 'constants', 'first', 'second'],
	});
	assert.deepEqual(compiled.staticModulePaths, ['common', 'second', 'first', 'game']);
	const { cpu } = createTestSystemCpu(linkTestSystemBlua32(compiled));
	runGuestToHalt(cpu, 100_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(213), valueBool(true)]);
});

test('default and explicit empty preloads preserve executable bytes; cycles use require diagnostics', () => {
	const source = 'local game<const> = require("game") return game';
	const options = { entrySource: source, programDomain: 'system' as const, optLevel: 3 as const };
	const baseline = compileLuaChunkToProgram(parseLuaChunk(source, 'entry'), modules, options);
	const explicit = compileLuaChunkToProgram(parseLuaChunk(source, 'entry'), modules, { ...options, preloadModules: [], traceStatements: [] });
	assert.deepEqual(explicit.program, baseline.program);
	const cycle = [
		{ path: 'a', source: 'require("b") return {}' },
		{ path: 'b', source: 'require("a") return {}' },
	].map(module => ({ ...module, chunk: parseLuaChunk(module.source, module.path) }));
	assert.throws(() => compileLuaChunkToProgram(parseLuaChunk('return 0', 'entry'), cycle,
		{ entrySource: 'return 0', preloadModules: ['a'] }), /require cycle/);
});

for (const optLevel of [3] as const) test(`preload observes the first real module-scope BT compilation (O${optLevel})`, () => {
	const { cpu, cart } = createCartlibProgramHarness(`local actor<const> = require('fixture/game')
local observation<const> = require('fixture/observation')
local compiled<const> = observation.completed_bindings[actor]
local capture<const> = observation.programs[compiled]
return capture.node_count, capture.nodes.type[1] == 'sequence', capture.nodes.type[2] == 'task'
`, {
		optLevel,
		preloadModules: ['fixture/observation'],
		traceStatements: ['bt.compile.begin', 'bt.compile.node', 'bt.compile.end', 'bt.bind.complete'],
		modules: [
			{ path: 'cartlib/testing/behaviour_tree/compile_recorder', source: readFileSync('cartlib/testing/behaviour_tree/compile_recorder.lua', 'utf8') },
			{ path: 'fixture/observation', source: `local recorder<const> = require('cartlib/testing/behaviour_tree/compile_recorder')
return recorder.new()` },
			{ path: 'fixture/game', source: `local library<const> = require('cartlib/behaviour_tree/library')
local component<const> = require('cartlib/behaviour_tree/bt_component')
library.register('early', { root = { type = 'sequence', children = {
	{ type = 'task', task = { execute = function() return 1 end } },
} } })
return component.new({}, 'early')` },
		],
	});
	assert.ok(cart.staticModulePaths.indexOf('fixture/observation') < cart.staticModulePaths.indexOf('fixture/game'));
	runGuestToHalt(cpu, 10_000_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(2), valueBool(true), valueBool(true)]);
});
