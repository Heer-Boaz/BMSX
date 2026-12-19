import { parseSystemRomImage, parseCartridgePackage } from '../../machine/ts/rompack/image';
import { loadBlua32ToolingImage, type Blua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { collectLuaModuleDependencyClosure } from '../../toolchain/ts/lua/compiler/module_graph';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { RomAsset } from '../../cartlib/tools/assets';
import { readBlua32BiosImports, type Blua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { BLUA32_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_image';
import {
	buildBlua32Image,
	type Blua32SourceModule,
} from '../../toolchain/ts/rompack/blua32_image_builder';
import { buildBlua32Tail, type RomLuaSourceChanges } from '../../cartlib/tools/blua32_tail';
import type { Blua32DiagnosticSourceMap } from '../../toolchain/ts/rompack/blua32_diagnostics';
import {
	GX_DISPLAY_PRESET_MODULE_PATH,
	GX_REGISTER_MODULE_PATH,
	ROM_GENERATED_MODULE_PATHS,
} from '../../toolchain/ts/rompack/generated_modules';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';
import type { CartridgeIndex } from '../../cartlib/tools/assets';
import type { LinkedCartBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { discoverGuestTestSuite, type GuestTestSuite } from './scenario/test_suite';
import type { ScenarioTestSource } from '../../toolchain/ts/rompack/scenario_test';
import type { RomSourceLayer } from '../../cartlib/tools/source';
import { compiledBlua32Sources, readBlua32CompiledSource, type Blua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';

/** The guest half of the test runner: it runs each phase of a suite in its own thread and yields
 * the integration operations (`t`) to the fixture. Every test cartridge links it. */
export const TEST_EXECUTION_MODULE_PATH = 'studio/test_execution';
const TEST_EXECUTION_SOURCE = `local context<const> = {}
context.__index = context

function context.new(kind)
	return setmetatable({ kind = kind }, context)
end

function context:log(message)
	coroutine.yield('log', message)
end

function context:wait_ticks(ticks)
	assert(self.kind == 'integration', 'wait_ticks requires an integration test')
	if ticks == 0 then return end
	coroutine.yield('ticks', ticks)
end

function context:wait_until(label, predicate, max_ticks)
	local elapsed = 0
	while not predicate() do
		assert(elapsed < max_ticks, 'Timed out: ' .. label)
		self:wait_ticks(1)
		elapsed = elapsed + 1
	end
end

function context:at_boundary(receipt, max_ticks)
	assert(self.kind == 'integration', 'at_boundary requires an integration test')
	if receipt.reached then return end
	assert(coroutine.yield('boundary', receipt, max_ticks), 'Mutation boundary timed out')
end

function context:press(code, samples, gamepad)
	assert(self.kind == 'integration', 'press requires an integration test')
	coroutine.yield('press', code, samples, gamepad)
end

function context:down(code, gamepad)
	assert(self.kind == 'integration', 'down requires an integration test')
	coroutine.yield('key', code, true, gamepad)
end

function context:up(code, gamepad)
	assert(self.kind == 'integration', 'up requires an integration test')
	coroutine.yield('key', code, false, gamepad)
end

function context:capture(label)
	assert(self.kind == 'integration', 'capture requires an integration test')
	return coroutine.yield('capture', label)
end

function context:observe_fsm_transitions(recorder)
	self.fsm_recorder = recorder
	coroutine.yield('fsm', recorder)
end

function context:observe_actioneffects(recorder)
	self.actioneffect_recorder = recorder
	coroutine.yield('actioneffects', recorder)
end


local execution<const> = {}
local suite, name, fixture, t
local threads<const> = {}

function execution.bind(definition, case_name)
	suite = definition
	name = case_name
	fixture = {}
	t = context.new(suite.kind)
	execution.context = t
end

local response<const> = function(thread, ok, ...)
	if not ok then return 'failed', thread, (...) end
	if coroutine.status(thread) == 'dead' then return 'returned' end
	return 'yielded', ...
end

-- The module, not the adapter's borrowed values, retains every phase thread.
-- In particular, teardown does not unwind or replace a failed body stack.
function execution.resume(phase, ...)
	local thread = threads[phase]
	if thread == nil then
		local fn
		if phase == 'body' then fn = suite.tests[name] else fn = suite[phase] end
		thread = coroutine.create(fn)
		threads[phase] = thread
		return response(thread, coroutine.resume(thread, t, fixture))
	end
	return response(thread, coroutine.resume(thread, ...))
end

function execution.cancel(phase)
	local thread<const> = threads[phase]
	if thread ~= nil then coroutine.close(thread) end
	return 'returned'
end

return execution`;

const UNIT_TEST_ENTRY_MODULE_PATH = 'studio/unit_entry';
const UNIT_TEST_ENTRY_SOURCE = 'module<entry>\nreturn';

/** One captured source namespace, independent of the original build index. */
export type TestCartridgeSourceInput = Blua32CompiledSource & {
	readonly assetId: string;
	readonly sourceFilePath: string;
	readonly updateTimestamp: number | undefined;
};
export type TestCartridgeSourceSelection =
	| { readonly kind: 'packaged' }
	| { readonly kind: 'authored'; readonly entryModulePath: string | undefined;
		readonly modules: ReadonlyMap<string, TestCartridgeSourceInput> };

export type TestCartridgeBuildOptions = {
	readonly sourceSelection: TestCartridgeSourceSelection;
	systemRom: Uint8Array;
	systemIndex: CartridgeIndex;
	cartridgeIndex: CartridgeIndex;
	cartridge: Uint8Array;
	test: ScenarioTestSource;
	ramByteCount: number;
	optLevel: 0 | 1 | 2 | 3;
};

export type TestDebugImage = {
	readonly image: Blua32ToolingImage;
	readonly sources: ReadonlyMap<string, Blua32CompiledSource>;
};
/** The firmware as its ROM describes it; its sources are no test input. */
export type TestSystemImage = { readonly image: Blua32ToolingImage; readonly biosImports: Blua32BiosImports };

export type BuiltTestCartridge = {
	layer: RomSourceLayer<'cart'>;
	debugImages: readonly [system: TestSystemImage, cartridge: TestDebugImage];
	linked: LinkedCartBlua32Image;
	diagnosticSources: Blua32DiagnosticSourceMap;
	suite: GuestTestSuite;
	entryCodeAddress: number;
};

const utf8Encoder = new TextEncoder();

export async function buildTestCartridge(
	options: TestCartridgeBuildOptions,
): Promise<BuiltTestCartridge> {
	const { systemIndex, cartridgeIndex } = options;
	const imageEntry = cartridgeIndex.entries.find(entry => entry.resid === BLUA32_IMAGE_ID)!;
	const biosImports = readBlua32BiosImports(options.systemRom);
	const layer: RomSourceLayer<'cart'> = {
		id: 'cart',
		index: cartridgeIndex,
		bytes: options.cartridge,
	};
	const packedSources = new Map<string, RomAsset>();
	for (const asset of cartridgeIndex.entries) if (asset.type === 'lua') packedSources.set(toLuaModulePath(asset.source_path!), asset);
	let availableSources: ReadonlyMap<string, TestCartridgeSourceInput>;
	let entryModulePath: string | undefined;
	if (options.sourceSelection.kind === 'authored') {
		availableSources = options.sourceSelection.modules;
		entryModulePath = options.sourceSelection.entryModulePath;
	} else {
		const packaged = new Map<string, TestCartridgeSourceInput>();
		for (const [path, asset] of packedSources) if (!ROM_GENERATED_MODULE_PATHS.includes(path)) packaged.set(path, {
			assetId: asset.resid, sourceFilePath: asset.normalized_source_path!, updateTimestamp: asset.update_timestamp,
			displayPath: asset.source_path!, content: { kind: 'utf8', bytes: asset.buffer! },
		});
		availableSources = packaged;
		const image = loadBlua32ToolingImage(parseCartridgePackage(options.cartridge), CART_ROM_BASE, cartridgeIndex.symbols, biosImports.base)!;
		entryModulePath = image.symbols!.metadata.compiledModulePaths[0];
	}
	const testModulePath = toLuaModulePath(options.test.sourcePath);
	const admittedTest = availableSources.get(testModulePath);
	if (admittedTest === undefined) throw new Error(`Test source '${options.test.sourcePath}' is not admitted by this source selection.`);
	const testChunk = parseLuaChunk(options.test.source, testModulePath).chunk;
	const suite = discoverGuestTestSuite(testChunk, options.test.sourcePath);
	const sourceModuleByPath = new Map<string, Blua32SourceModule>([[testModulePath, {
		path: testModulePath, displayPath: options.test.sourcePath, chunk: testChunk, source: options.test.source,
	}]]);
	const loadSourceModule = (modulePath: string): Blua32SourceModule => {
		let module = sourceModuleByPath.get(modulePath);
		if (module !== undefined) return module;
		const input = availableSources.get(modulePath);
		if (input === undefined) throw new Error(`Fixture source module '${modulePath}' is not admitted.`);
		const source = readBlua32CompiledSource(input);
		module = { path: modulePath, displayPath: input.displayPath, source, chunk: parseLuaChunk(source, modulePath).chunk };
		sourceModuleByPath.set(modulePath, module);
		return module;
	};
	let entry: Blua32SourceModule;
	if (suite.kind === 'unit') entry = { path: UNIT_TEST_ENTRY_MODULE_PATH, displayPath: `${UNIT_TEST_ENTRY_MODULE_PATH}.lua`,
		source: UNIT_TEST_ENTRY_SOURCE, chunk: parseLuaChunk(UNIT_TEST_ENTRY_SOURCE, UNIT_TEST_ENTRY_MODULE_PATH).chunk };
	else {
		if (entryModulePath === undefined) throw new Error('An integration fixture requires an admitted gameplay entry.');
		entry = loadSourceModule(entryModulePath);
	}
	const modulePaths = new Set(availableSources.keys());
	const dependencyPaths = new Set([testModulePath, ...collectLuaModuleDependencyClosure(
		[entry.chunk, testChunk], modulePaths, path => loadSourceModule(path).chunk,
	)]);
	dependencyPaths.delete(entry.path);
	const derivedProgramModules = [entry, { path: TEST_EXECUTION_MODULE_PATH, displayPath: `${TEST_EXECUTION_MODULE_PATH}.lua`,
		source: TEST_EXECUTION_SOURCE, chunk: parseLuaChunk(TEST_EXECUTION_SOURCE, TEST_EXECUTION_MODULE_PATH).chunk }];
	for (const path of dependencyPaths) derivedProgramModules.push(loadSourceModule(path));
	const replacements = new Map<string, RomAsset>();
	const additions: RomAsset[] = [];
	for (const [path, module] of sourceModuleByPath) {
		const input = availableSources.get(path)!;
		const packed = packedSources.get(path);
		const asset: RomAsset = {
			resid: input.assetId, type: 'lua', source_path: input.displayPath, normalized_source_path: input.sourceFilePath,
			update_timestamp: input.updateTimestamp, program_module: packed === undefined ? false : packed.program_module,
			buffer: utf8Encoder.encode(module.source),
		};
		if (packed === undefined) additions.push(asset);
		else replacements.set(packed.resid, asset);
	}
	const changes: RomLuaSourceChanges = { replacements, additions };
	const built = buildBlua32Image({
		luaModules: derivedProgramModules,
		preloadModules: [testModulePath, TEST_EXECUTION_MODULE_PATH],
		generatedLuaModules: [
			{ path: GX_DISPLAY_PRESET_MODULE_PATH, source: GX_DISPLAY_PRESET_MODULE_SOURCE },
			{ path: GX_REGISTER_MODULE_PATH, source: GX_REGISTER_MODULE_SOURCE },
		],
		dataObjects: cartridgeIndex.objects,
		loadAddress: CART_ROM_BASE + imageEntry.start!,
		ramByteCount: options.ramByteCount,
		optLevel: options.optLevel,
		traceStatements: 'emit',
		domain: 'cart',
		biosImports,
	});
	const diagnosticSources = built.diagnosticSources;
	const systemImage = loadBlua32ToolingImage(parseSystemRomImage(options.systemRom), SYSTEM_ROM_BASE, systemIndex.symbols)!;
	return {
		suite,
		debugImages: [
			{ image: systemImage, biosImports },
			{ image: built.linked,
				sources: compiledBlua32Sources(diagnosticSources) },
		],
		entryCodeAddress: built.entryCodeAddress,
		layer: buildBlua32Tail(layer, built.linked, diagnosticSources, changes),
		linked: built.linked,
		diagnosticSources,
	};
}
