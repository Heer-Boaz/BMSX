import { compiledBlua32Sources } from '../../toolchain/ts/rompack/blua32_sources';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { collectProgramSources, programSourceTexts, type ProgramSourceModule, type ProgramSources } from './program_sources';
import { compileCartBlua32Image, type ProgramCheck } from './program_check';
import type { LuaSourceRecord } from './source_registry';
import type { RomToolingLayer } from '../../toolchain/ts/rompack/loader';
import { readWorkspaceLuaSourceText } from '../workspace/files';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from '../../machine/ts/spec/bmsx/io';
import {
	createBlua32SourceImage,
	installRuntimeRomLayers,
	type Blua32SourceMedia,
	type RuntimeSourceState,
} from './sources';
import {
	type LinkedCartBlua32Image,
	type LinkedBlua32Image,
} from '../../toolchain/ts/rompack/blua32_linker';
import {
	buildBlua32Tail,
	readBlua32PublicAssets,
	type Blua32PublicAssetChanges,
} from '../../toolchain/ts/rompack/blua32_tail';
import { buildLuaSourceAssetChanges } from './source_media';
import type { PackedRomSourceLayer } from '../../toolchain/ts/rompack/source';
import type { ResourceIdentity } from '../common/resource';
import type { RuntimeFaultState } from './fault_state';
import { buildRomAssetSymbolModule } from '../../toolchain/ts/rompack/asset_symbols';
import { buildRomDataObjects } from '../../toolchain/ts/rompack/data_objects';
import {
	ROM_ASSET_SYMBOL_MODULE_PATH,
	ROM_ASSET_SYMBOL_SOURCE_PATH,
} from '../../toolchain/ts/rompack/generated_modules';
import type {
	Blua32DiagnosticSource,
	Blua32DiagnosticSourceMap,
} from '../../toolchain/ts/rompack/blua32_diagnostics';

export type RebuiltBlua32Image<
	TLinkedImage extends LinkedBlua32Image = LinkedBlua32Image,
> = {
	linked: TLinkedImage;
	sourceRevision: number;
	sources: ReadonlyMap<string, string>;
	diagnosticSources: Blua32DiagnosticSourceMap;
	entrySourcePath: string;
	assetChanges: Blua32PublicAssetChanges;
};

/** Studio rebuilds the cartridge only: the BIOS is a firmware image it loads, built by the BMSX toolchain. */
export type Blua32MediaInstallation = {
	rebuilt: RebuiltBlua32Image<LinkedCartBlua32Image>;
	cartridgeLayer: PackedRomSourceLayer<'cart'>;
	sourceMedia: Blua32SourceMedia;
};

export type Blua32CartridgeEntry = {
	/** Omit to use the project's module<entry>; otherwise compile this source as the root. */
	readonly sourcePath?: string;
};

/** Command-boundary comparison against the cartridge's actual compiled members. */
export function blua32MediaRequiresRebuild(sources: RuntimeSourceState): boolean {
	const attachment = sources.cartridge;
	// A cartridge of data alone has no program to rebuild.
	if (attachment === null || attachment.rom.header.blua32StartupFunctionAddress === 0) return false;
	const context = sources.catalog.getContext(attachment.contextId);
	if (sources.cartridgeBlua32MediaDirty || context.programRevision !== attachment.installedSourceRevision) return true;
	for (const [module, text] of attachment.installedBlua32Sources) {
		const record = context.luaSources.module2lua[module];
		if (record === undefined || !record.generated && readWorkspaceLuaSourceText(context.luaSources, record) !== text) return true;
	}
	return false;
}

function prepareBlua32ProgramSources(
	programSources: ProgramSources,
	assetModulePath: string,
	assetSourcePath: string,
	assetSource: string,
): {
	entry: ProgramSourceModule;
	modules: ProgramSourceModule[];
	sources: Map<string, string>;
	diagnosticSources: Map<string, Blua32DiagnosticSource>;
	entrySourcePath: string;
} {
	// This build's asset directory owns its generated module, independently of
	// whether the preceding executable included an asset-symbol compiler input.
	const generated: ProgramSourceModule = { path: assetModulePath, sourcePath: assetSourcePath,
		source: assetSource, chunk: parseLuaChunk(assetSource, assetModulePath).chunk };
	const generatedIndex = programSources.modules.findIndex(module => module.path === assetModulePath);
	if (generatedIndex === -1) programSources.modules.push(generated);
	else programSources.modules[generatedIndex] = generated;
	const entryPath = programSources.entry.path;
	const entrySource = programSources.entry.source;
	const modules = programSources.modules;
	const compiledSources = new Map<string, string>();
	const diagnosticSources = new Map<string, Blua32DiagnosticSource>();
	compiledSources.set(entryPath, entrySource);
	diagnosticSources.set(programSources.entry.chunk.locations.path, {
		displayPath: programSources.entry.sourcePath,
		source: entrySource,
	});
	for (let index = 0; index < modules.length; index += 1) {
		const module = modules[index];
		compiledSources.set(module.path, module.source);
		diagnosticSources.set(module.chunk.locations.path, {
			displayPath: module.sourcePath,
			source: module.source,
		});
	}
	return {
		entry: programSources.entry,
		modules,
		sources: compiledSources,
		diagnosticSources,
		entrySourcePath: programSources.entry.sourcePath,
	};
}

const checkAssetModules = new WeakMap<RomToolingLayer, string>();

/** The asset symbol module a program of this ROM compiles against. */
function checkAssetModule(rom: RomToolingLayer): string {
	let module = checkAssetModules.get(rom);
	if (module === undefined) {
		module = buildRomAssetSymbolModule(readBlua32PublicAssets(rom));
		checkAssetModules.set(rom, module);
	}
	return module;
}

/**
 * The program a cart context's build compiles, with the given open documents, for the Studio's problems:
 * the installed program's entry and options when the context has one installed, else its entry
 * module. `text` gives a document's current text. Null for the BIOS, which Studio does not build.
 */
export function describeProgramCheck(sources: RuntimeSourceState, contextId: string, ramByteCount: number,
	open: readonly LuaSourceRecord[], text: (record: LuaSourceRecord) => string): ProgramCheck | null {
	if (contextId === sources.systemContextId || sources.currentBlua32Media.system === null) return null;
	const context = sources.catalog.getContext(contextId);
	const registry = context.luaSources;
	const cartridge = sources.cartridge?.contextId === contextId ? sources.cartridge : null;
	const metadata = cartridge === null ? undefined : sources.currentBlua32Media.cartridge?.symbols?.metadata;
	const rom: RomToolingLayer | null = cartridge?.rom ?? context.previewRom;
	const texts = programSourceTexts(registry, text);
	if (rom !== null) {
		texts.set(ROM_ASSET_SYMBOL_MODULE_PATH, { path: ROM_ASSET_SYMBOL_MODULE_PATH, sourcePath: ROM_ASSET_SYMBOL_SOURCE_PATH,
			source: checkAssetModule(rom), role: 'generated' });
	}
	const preloadModules = metadata?.preloadModules ?? [];
	return {
		entry: metadata?.compiledModulePaths[0] ?? registry.path2lua[registry.entrySourcePath]?.module_path,
		roots: preloadModules,
		sources: [...texts.values()],
		open: open.map(record => ({ path: record.module_path, source: text(record) })),
		optLevel: metadata?.optLevel ?? 0,
		traceStatements: metadata?.traceStatements ?? 'erase',
		preloadModules,
		ramByteCount,
		loadAddress: CART_ROM_BASE + (rom === null ? 0 : rom.header.blua32ImageOffset),
	};
}

/** Compile and link the cartridge's workspace program against the installed BIOS. */
export function buildBlua32Media(
	sources: RuntimeSourceState,
	ramByteCount: number,
	entry?: Blua32CartridgeEntry,
): RebuiltBlua32Image<LinkedCartBlua32Image> {
	const cartridge = sources.cartridge!;
	const imageOffset = cartridge.rom.header.blua32ImageOffset;
	const installed = sources.currentBlua32Media.cartridge!;
	const context = sources.catalog.getContext(cartridge.contextId);
	const metadata = installed.symbols!.metadata;
	// Reboot keeps the installed program's root. Only an explicit boot entry selection changes it.
	const registry = context.luaSources;
	const entryModule = entry !== undefined
		? entry.sourcePath === undefined ? undefined : registry.path2lua[entry.sourcePath].module_path
		: metadata.compiledModulePaths[0];
	const selected = collectProgramSources(programSourceTexts(registry), entryModule, metadata.preloadModules);
	const assetChanges = buildLuaSourceAssetChanges(cartridge.rom, context.luaSources, cartridge.installedBlua32Sources, selected.parsed);
	const publicAssets = readBlua32PublicAssets(cartridge.rom, assetChanges);
	const programSources = prepareBlua32ProgramSources(
		selected,
		ROM_ASSET_SYMBOL_MODULE_PATH,
		ROM_ASSET_SYMBOL_SOURCE_PATH,
		buildRomAssetSymbolModule(publicAssets),
	);
	const { linked } = compileCartBlua32Image(programSources.entry, programSources.modules, {
		optLevel: metadata.optLevel, traceStatements: metadata.traceStatements, preloadModules: metadata.preloadModules, ramByteCount,
	}, sources.currentBlua32Media.system!.biosImports, CART_ROM_BASE + imageOffset, buildRomDataObjects(publicAssets));
	return {
		linked,
		sourceRevision: context.programRevision,
		sources: programSources.sources,
		diagnosticSources: programSources.diagnosticSources,
		entrySourcePath: programSources.entrySourcePath,
		assetChanges,
	};
}

export function layoutBlua32MediaInstallation(
	sources: RuntimeSourceState,
	rebuilt: RebuiltBlua32Image<LinkedCartBlua32Image>,
): Blua32MediaInstallation {
	const cartridgeLayer = buildBlua32Tail(
		sources.cartridge!.rom,
		rebuilt.linked,
		rebuilt.diagnosticSources,
		rebuilt.assetChanges,
	);
	return {
		rebuilt,
		cartridgeLayer,
		sourceMedia: {
			system: sources.currentBlua32Media.system,
			cartridge: createBlua32SourceImage(
				rebuilt.linked.layout,
				rebuilt.linked.symbols,
				compiledBlua32Sources(rebuilt.diagnosticSources), sources.cartridge!.contextId,
			),
		},
	};
}

export function installBlua32Media(
	sources: RuntimeSourceState,
	runtime: Runtime,
	installation: Blua32MediaInstallation,
): void {
	runtime.history.stop();
	const { rebuilt, cartridgeLayer } = installation;
	installRuntimeRomLayers(sources, cartridgeLayer);
	const cartridge = sources.cartridge!;
	runtime.machine.cartridgeController.installRom(cartridgeLayer.bytes);
	cartridge.installedSourceRevision = rebuilt.sourceRevision;
	cartridge.installedBlua32Sources = rebuilt.sources;
	sources.cartridgeBlua32MediaDirty = false;
	sources.currentBlua32Media = installation.sourceMedia;
}

/** Compile and lay out candidate media without changing the installed machine. */
export function prepareBlua32MediaBoot(
	sources: RuntimeSourceState,
	runtime: Runtime,
	rebuildBlua32Media: boolean,
	entry?: Blua32CartridgeEntry,
): Blua32MediaInstallation | null {
	if (!rebuildBlua32Media && entry === undefined) return null;
	return layoutBlua32MediaInstallation(sources, buildBlua32Media(sources, runtime.machine.memory.ramByteCount(), entry));
}

/** Starts the one Runtime against the media and source map installed by its owner. */
export function bootInstalledBlua32Media(
	fault: RuntimeFaultState,
	runtime: Runtime,
): void {
	runtime.resetForSystemBoot();
	fault.supervisorFaultSequence = runtime.machine.memory.readMappedU32LE(
		IO_SYS_SUPERVISOR_FAULT_SEQUENCE,
	);
	runtime.boot();
}

export function resourceSourceForChunk(sources: RuntimeSourceState, identity: ResourceIdentity): string {
	const luaSource = sources.catalog.resolveLuaSource(identity);
	if (!luaSource) {
		throw new Error(`Missing Lua source for '${identity.path}'.`);
	}
	return readWorkspaceLuaSourceText(luaSource.registry, luaSource.record);
}
