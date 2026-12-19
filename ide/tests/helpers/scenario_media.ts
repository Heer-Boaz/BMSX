import { loadRomToolingMedia, type RomToolingMedia } from '../../../cartlib/tools/media';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { CartManifest } from '../../../machine/ts/rompack/manifest';
import { BIOS_PUBLIC_MODULES, BIOS_STRING_INDEX_MODULE } from '../../../toolchain/ts/rompack/system';
import { parseLuaChunk } from '../../../toolchain/ts/lua/analysis/parse';
import { biosModules } from '../../../tests/helpers/required_modules';
import type { RomAsset } from '../../../cartlib/tools/assets';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';
import { scenarioTestAssetId } from '../../../toolchain/ts/rompack/scenario_test';
import { layoutRomPrefix } from '../../../toolchain/ts/rompack/rom_prefix_layout';
import { linkAssetRom, writeAssetRom } from '../../../cartlib/tests/helpers/asset_rom';

const MANIFEST: CartManifest = { hardware: [{ type: 'rom' }] };
const SYSTEM_PROJECT_ROOT = 'test-fixtures/scenario/system';

export const SCENARIO_FIXTURE_TEST_SOURCE_PATH = 'tests/carts/example/example_assert.lua';
export const SCENARIO_FIXTURE_SOURCE_ONLY_MODULE_SOURCE = 'return "source only"';
export const SCENARIO_FIXTURE_UNSELECTED_MODULE_SOURCE = 'return "unselected source only"';
export const SCENARIO_FIXTURE_CART_ENTRY_SOURCE = [
	'module<entry>',
	'local trace_subject<const> = {}',
	"blua32.trace(trace_subject, 'fixture', true)",
	'return true',
].join('\n');

export type ScenarioMediaFixture = {
	readonly systemRom: Uint8Array;
	readonly cartRom: Uint8Array;
	readonly tooling: RomToolingMedia;
};

export type ScenarioMediaTestSource = {
	readonly path: string;
	readonly source: string;
};

function luaEntry(source: string, normalizedSourcePath: string): RomAsset {
	return {
		resid: 'entry',
		type: 'lua',
		buffer: Buffer.from(source),
		program_module: true,
		source_path: 'entry.lua',
		normalized_source_path: normalizedSourcePath,
	};
}

/** Writes a production-format BIOS/cart pair with retained scenario sources. */
export async function buildScenarioMediaFixture(
	outputDirectory: string,
	testSources: readonly ScenarioMediaTestSource[],
	options?: {
		systemOptLevel?: 0 | 1 | 2 | 3;
		cartOptLevel?: 0 | 1 | 2 | 3;
		systemSource: string;
		systemModules: readonly { path: string; source: string }[];
		cartSource: string;
		cartModules?: readonly { path: string; source: string }[];
		cartAssets?: readonly RomAsset[];
	},
): Promise<ScenarioMediaFixture> {
	const systemSource = options === undefined ? 'module<entry>\nreturn true' : options.systemSource;
	const systemAssets = [luaEntry(systemSource, `${SYSTEM_PROJECT_ROOT}/entry.lua`)];
	// The BIOS modules the entry requires, with the test's own in place of files of the same path,
	// and doubles of the other public BIOS modules, which a BIOS rebuild publishes; the string
	// index module's double exports a table, as the string index requires. The build writes the
	// system asset symbols from the ROM's own assets.
	const systemModules: { path: string; source: string }[] = biosModules([parseLuaChunk(systemSource, 'entry').chunk], options?.systemModules ?? []);
	for (const path of BIOS_PUBLIC_MODULES) if (!systemModules.some(module => module.path === path)) {
		systemModules.push({ path, source: path === BIOS_STRING_INDEX_MODULE
			? 'module<const>\nreturn {}' : 'module<const>\nreturn function(value) return value end' });
	}
	for (const module of systemModules) {
		systemAssets.push({ resid: module.path, type: 'lua', buffer: Buffer.from(module.source), program_module: true,
			source_path: `${module.path}.lua`, normalized_source_path: `${SYSTEM_PROJECT_ROOT}/${module.path}.lua` });
	}
	const systemBuild = linkAssetRom(systemAssets, {
		generatedLuaModules: [],
		debug: true,
		optLevel: options?.systemOptLevel ?? 0,
		ramByteCount: 0x00400000,
		domain: 'system',
		publicModules: BIOS_PUBLIC_MODULES,
		stringIndexModule: BIOS_STRING_INDEX_MODULE,
	});
	const system = await writeAssetRom('system', systemBuild, { projectRootPath: SYSTEM_PROJECT_ROOT, debug: true, outputDirectory });
	const systemRom = new Uint8Array(await readFile(join(outputDirectory, 'system.debug.rom')));

	const sourceOnlyModule: RomAsset = {
		resid: 'source-only-module',
		type: 'lua',
		buffer: Buffer.from(SCENARIO_FIXTURE_SOURCE_ONLY_MODULE_SOURCE),
		source_path: 'cartlib/testing/fixture.lua',
		normalized_source_path: 'cartlib/testing/fixture.lua',
	};
	const unselectedSourceOnlyModule: RomAsset = {
		resid: 'unselected-source-only-module',
		type: 'lua',
		buffer: Buffer.from(SCENARIO_FIXTURE_UNSELECTED_MODULE_SOURCE),
		source_path: 'cartlib/testing/unselected.lua',
		normalized_source_path: 'cartlib/testing/unselected.lua',
	};
	const frameworkAssets: RomAsset[] = [];
	for (const name of ['context', 'execution']) {
		frameworkAssets.push({ resid: `tests/guest/${name}`, type: 'lua', buffer: await readFile(`tests/guest/${name}.lua`), source_path: `tests/guest/${name}.lua`, normalized_source_path: `tests/guest/${name}.lua` });
	}
	const cartAssets = [
		...frameworkAssets,
		luaEntry(options === undefined ? SCENARIO_FIXTURE_CART_ENTRY_SOURCE : options.cartSource, 'carts/example/entry.lua'),
		sourceOnlyModule,
		unselectedSourceOnlyModule,
	];
	for (let index = 0; index < testSources.length; index += 1) {
		const testSource = testSources[index];
		cartAssets.push({
			resid: scenarioTestAssetId(testSource.path),
			type: 'lua',
			buffer: Buffer.from(testSource.source),
			source_path: testSource.path,
			normalized_source_path: testSource.path,
			update_timestamp: 1234 + index,
		});
	}
	if (options?.cartModules !== undefined) for (const module of options.cartModules) {
		cartAssets.push({ resid: module.path, type: 'lua', buffer: Buffer.from(module.source), program_module: true, source_path: `${module.path}.lua`, normalized_source_path: `${module.path}.lua` });
	}

	if (options?.cartAssets !== undefined) cartAssets.push(...options.cartAssets);
	const cartLayout = layoutRomPrefix(MANIFEST);
	const cartBuild = linkAssetRom(cartAssets, {
		generatedLuaModules: [],
		debug: true,
		optLevel: options?.cartOptLevel ?? 0,
		ramByteCount: 0x00400000,
		domain: 'cart',
		prefix: cartLayout,
		biosImports: readBlua32BiosImports(systemRom),
	});
	const cartridge = await writeAssetRom('cart', cartBuild, { projectRootPath: 'carts/example', debug: true, prefix: cartLayout, outputDirectory });

	const cartRom = new Uint8Array(await readFile(join(outputDirectory, 'cart.debug.rom')));
	const tooling = await loadRomToolingMedia(systemRom, cartRom, {
		system: system.index, cartridge: cartridge.index, resources: cartridge.resources,
	});
	return { systemRom, cartRom, tooling };
}
