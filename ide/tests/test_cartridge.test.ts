import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildModuleSlotName, toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { buildTestCartridge, UNIT_TEST_ENTRY_MODULE_PATH } from '../testing/test_cartridge';
import { buildScenarioMediaFixture, SCENARIO_FIXTURE_TEST_SOURCE_PATH } from './helpers/scenario_media';

const path = SCENARIO_FIXTURE_TEST_SOURCE_PATH;
const source = `local fixture<const> = require('cartlib/testing/fixture')
return {
	kind = 'unit',
	setup = function(t, fixture) fixture.value = 17 end,
	teardown = function(t, fixture) fixture.value = nil end,
	tests = {
		preserves_fixture = function(t, fixture) assert(fixture.value == 17) end,
		['independent case'] = function() assert(fixture == 'source only') end,
	},
}`;

test('unit and integration images use linked suite modules, not authored globals or entry concatenation', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-test-suite-'));
	try {
		const { systemRom, cartRom, tooling } = await buildScenarioMediaFixture(directory, [{ path, source }]);
		for (const kind of ['unit', 'integration'] as const) {
			const built = await buildTestCartridge({
				systemRom, cartridge: cartRom, systemIndex: tooling.system.index, cartridgeIndex: tooling.cartridge!.index,
				sourceSelection: { kind: 'packaged' },
				test: { sourcePath: path, source: source.replace("kind = 'unit'", `kind = '${kind}'`) },
				ramByteCount: 0x00400000, optLevel: 3,
			});
			assert.equal(built.suite.kind, kind);
			assert.equal(built.suite.tests.length, 2);
			assert.ok(built.linked.layout.globalNames.includes(buildModuleSlotName(toLuaModulePath(path))));
			assert.ok(built.linked.symbols.moduleFunctions.some(module => module.path === toLuaModulePath(path)));
			assert.equal(built.linked.layout.globalNames.some(name => name.startsWith('__bmsx_host_')), false);
			assert.equal([...built.linked.layout.strings.values()].includes('source only'), true);
			assert.equal([...built.linked.layout.strings.values()].includes('unselected source only'), false);
			const paths = built.linked.symbols.metadata.debugRanges.flatMap(range => range === null ? [] : [range.path]);
			assert.equal(paths.includes('entry'), kind === 'integration');
			assert.equal(paths.includes(UNIT_TEST_ENTRY_MODULE_PATH), kind === 'unit');
		}
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});
