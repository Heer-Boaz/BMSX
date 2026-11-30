import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import type { SsaValueTypeObserver } from '../../toolchain/ts/lua/compiler/optimizer/value_types';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';

function compile(optLevel: 0 | 3, observeValueTypes?: SsaValueTypeObserver) {
	const modules = [
		{ path: 'main', source: 'module<entry>\nhalt_until_irq' },
		{ path: 'reset', source: `bss input: word
bss output: word
local value = *input
if value ~= 0 then value = value + 1 end
blua32.svc(value)
*output = value
return value` },
		{ path: 'irq', source: 'halt_until_irq' },
		{ path: 'exception', source: 'halt_until_irq' },
	].map(module => ({ ...module, displayPath: module.path + '.lua', chunk: parseLuaChunk(module.source, module.path).chunk }));
	return buildBlua32Image({ domain: 'system', luaModules: modules, generatedLuaModules: [],
		loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel, observeValueTypes,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception', biosExports: [] });
}

for (const optLevel of [0, 3] as const) test(`value census observes only emitted continuation roots at O${optLevel}`, () => {
	let functions = 0, returns = 0, rootSites = 0;
	const observed = compile(optLevel, {
		values(rows, analysis, frame) {
			++functions;
			assert.ok(analysis.ssa);
			assert.equal(frame.bases.length, frame.widths.length);
			returns += rows.filter(row => row.op === CallOperation.Return).length;
		},
		roots(maps) {
			assert.ok(functions > 0);
			rootSites += maps.size;
			for (const map of maps.values()) assert.ok(Array.isArray(map.roots));
		},
	});
	assert.ok(functions > 0 && returns > 0);
	const reset = observed.linked.symbols.metadata.functionIds.indexOf('module:reset/reset');
	assert.notEqual(reset, -1);
	assert.equal(observed.object.sections.text.protos[reset].stackMaps?.length, 1,
		'the reset body publishes roots at SVC, not at its hardware return');
	assert.ok(rootSites > 0);
	assert.equal(observed.object.sections.text.protos.reduce((count, proto) => count + (proto.stackMaps?.length ?? 0), 0), rootSites);
	const ordinary = compile(optLevel);
	assert.deepEqual(observed.object, ordinary.object, 'observing analysis does not change code, relocations or stack maps');
});
