import { compiledBlua32Sources } from '../../toolchain/ts/rompack/blua32_sources';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { collectProgramSources, collectInstalledProgramSources, programSourceTexts, type ProgramSourceModule, type ProgramSources } from './program_sources';
import { compileCartBlua32Image, compileSystemBlua32Image, type ProgramCheck } from './program_check';
import type { LuaSourceRecord } from './source_registry';
import type { RomToolingLayer } from '../../toolchain/ts/rompack/loader';
import { readWorkspaceLuaSourceText } from '../workspace/files';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from '../../machine/ts/spec/bmsx/io';
import {
	createBlua32SourceImage,
	createBlua32SystemSourceImage,
	installRuntimeRomLayers,
	type Blua32SourceImage,
	type Blua32SourceMedia,
	type RuntimeSourceState,
} from './sources';
import {
	applyBlua32LinkValues,
	type LinkedCartBlua32Image,
	type LinkedBlua32Image,
	type LinkedSystemBlua32Image,
} from '../../toolchain/ts/rompack/blua32_linker';
import {
	buildBlua32Tail,
	layoutBlua32PublicAssets,
	linkedRomAssets,
	type RomAssetEdit,
	type Blua32PublicAssetChanges,
} from '../../toolchain/ts/rompack/blua32_tail';
import { buildLuaSourceAssetChanges } from './source_media';
import type { PackedRomSourceLayer } from '../../toolchain/ts/rompack/source';
import type { ResourceDomain, ResourceIdentity } from '../common/resource';
import type { RuntimeFaultState } from './fault_state';
import {
	buildRelocatableRomAssetSymbolModule,
	buildRomAssetAddressLinkValues,
	type RomAssetSymbolModule,
} from '../../toolchain/ts/rompack/asset_symbols';
import { buildAudioDataObjects } from '../../toolchain/ts/rompack/audio_object';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import type { RomImageDomain } from '../../machine/ts/rompack/image';
import {
	ROM_ASSET_SYMBOL_MODULE_PATH,
	ROM_ASSET_SYMBOL_SOURCE_PATH,
	SYSTEM_ASSET_SYMBOL_MODULE_PATH,
	SYSTEM_ASSET_SYMBOL_SOURCE_PATH,
} from '../../toolchain/ts/rompack/generated_modules';
import { BIOS_PUBLIC_MODULES } from '../../toolchain/ts/rompack/system';
import type {
	Blua32DiagnosticSource,
	Blua32DiagnosticSourceMap,
} from '../../toolchain/ts/rompack/blua32_diagnostics';

/** Explicit source admission, separate from the dependent images the linker must rebuild. */
export type Blua32BuildRequest = {
	readonly system: 'workspace' | 'installed' | null;
	readonly cartridge: 'workspace' | 'installed' | null;
};

export type RebuiltBlua32Image<
	TLinkedImage extends LinkedBlua32Image = LinkedBlua32Image,
> = {
	linked: TLinkedImage;
	sourceSelection: 'workspace' | 'installed';
	sourceRevision: number;
	sources: ReadonlyMap<string, string>;
	diagnosticSources: Blua32DiagnosticSourceMap;
	entrySourcePath: string;
	assetChanges: Blua32PublicAssetChanges;
};

export type RebuiltBlua32Media = {
	system: RebuiltBlua32Image<LinkedSystemBlua32Image> | null;
	cartridge: RebuiltBlua32Image<LinkedCartBlua32Image> | null;
};

export type Blua32MediaInstallation = {
	rebuilt: RebuiltBlua32Media;
	systemLayer: PackedRomSourceLayer<'system'> | null;
	cartridgeLayer: PackedRomSourceLayer<'cart'> | null;
	sourceMedia: Blua32SourceMedia;
};

export type Blua32CartridgeEntry = {
	/** Omit to use the project's module<entry>; otherwise compile this source as the root. */
	readonly sourcePath?: string;
};

export type RuntimeRomAssetEditBatch = readonly [
	system: ReadonlyArray<RomAssetEdit>,
	cartridge: ReadonlyArray<RomAssetEdit>,
];

/** Command-boundary comparison against each attachment's actual compiled members. */
export function blua32InstallationNeedsRebuild(sources: RuntimeSourceState, domain: ResourceDomain): boolean {
	const attachment = domain === -1 ? null : sources.cartridge;
	if (domain !== -1 && attachment === null) return false;
	// A data-only cartridge has no executable installation to rebuild.
	if (domain !== -1 && attachment!.rom.header.blua32ImageOffset === 0) return false;
	const context = sources.catalog.getContext(domain === -1 ? sources.systemContextId : attachment!.contextId);
	if ((domain === -1 ? sources.systemBlua32MediaDirty : sources.cartridgeBlua32MediaDirty)
		|| context.programRevision !== (domain === -1 ? sources.systemSourceRevision : attachment!.installedSourceRevision)) return true;
	const installed = domain === -1 ? sources.systemInstalledBlua32Sources : attachment!.installedBlua32Sources;
	for (const [module, text] of installed) {
		const record = context.luaSources.module2lua[module];
		if (record === undefined || !record.generated && readWorkspaceLuaSourceText(context.luaSources, record) !== text) return true;
	}
	return false;
}

export function blua32MediaRequiresRebuild(sources: RuntimeSourceState): boolean {
	return blua32InstallationNeedsRebuild(sources, -1) || blua32InstallationNeedsRebuild(sources, 0);
}

/** Publish workspace rebuild selections for these physical installations only. */
export function prepareBlua32SourceBuildRequest(sources: RuntimeSourceState): Blua32BuildRequest {
	return { system: blua32InstallationNeedsRebuild(sources, -1) ? 'workspace' : null,
		cartridge: blua32InstallationNeedsRebuild(sources, 0) ? 'workspace' : null };
}

function prepareBlua32ProgramSources(
	programSources: ProgramSources,
	assetModulePath: string,
	assetSourcePath: string,
	assetModule: RomAssetSymbolModule,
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
		source: assetModule.source, chunk: parseLuaChunk(assetModule.source, assetModulePath).chunk, linkValues: assetModule.linkValues };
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

function applyLinkedAssetModule(
	modules: ProgramSourceModule[],
	sources: Map<string, string>,
	diagnosticSources: Map<string, Blua32DiagnosticSource>,
	linked: LinkedBlua32Image,
	modulePath: string,
	entries: readonly RomAsset[],
	romId: RomImageDomain,
	imageOffset: number,
): void {
	const assetModule = buildRelocatableRomAssetSymbolModule(entries, romId, imageOffset);
	applyBlua32LinkValues(linked, modulePath, buildRomAssetAddressLinkValues(entries, romId));
	sources.set(modulePath, assetModule.source);
	let moduleIndex = 0;
	while (modules[moduleIndex].path !== modulePath) {
		moduleIndex += 1;
	}
	modules[moduleIndex].source = assetModule.source;
	modules[moduleIndex].linkValues = assetModule.linkValues;
	diagnosticSources.set(modules[moduleIndex].chunk.locations.path, {
		displayPath: modules[moduleIndex].sourcePath,
		source: assetModule.source,
	});
}

const checkAssetModules = new WeakMap<RomToolingLayer, { readonly imageByteCount: number; readonly module: RomAssetSymbolModule }>();

/** The asset symbol module a program of this ROM compiles against, its assets laid out after an image of this size. */
function checkAssetModule(rom: RomToolingLayer, imageByteCount: number): RomAssetSymbolModule {
	const cached = checkAssetModules.get(rom);
	if (cached?.imageByteCount === imageByteCount) return cached.module;
	const module = buildRelocatableRomAssetSymbolModule(layoutBlua32PublicAssets(rom, imageByteCount).entries, rom.id, rom.header.blua32ImageOffset);
	checkAssetModules.set(rom, { imageByteCount, module });
	return module;
}

/**
 * The program a context's build compiles, with the given open documents, for the Studio's problems:
 * the installed program's entry and options when the context has one installed, else its entry
 * module. `text` gives a document's current text. Null when the context has no program to check.
 */
export function describeProgramCheck(sources: RuntimeSourceState, contextId: string, ramByteCount: number,
	open: readonly LuaSourceRecord[], text: (record: LuaSourceRecord) => string): ProgramCheck | null {
	const context = sources.catalog.getContext(contextId);
	const registry = context.luaSources;
	const system = contextId === sources.systemContextId;
	const cartridge = !system && sources.cartridge?.contextId === contextId ? sources.cartridge : null;
	if (!system && sources.currentBlua32Media.system === null) return null;
	const installed = system ? sources.currentBlua32Media.system : cartridge === null ? null : sources.currentBlua32Media.cartridge;
	const metadata = installed?.symbols?.metadata;
	const rom: RomToolingLayer | null = system ? sources.systemRom : cartridge?.rom ?? context.previewRom;
	const texts = programSourceTexts(registry, text);
	if (rom !== null) {
		const module = checkAssetModule(rom, installed?.layout.bytes.byteLength ?? 0);
		const path = system ? SYSTEM_ASSET_SYMBOL_MODULE_PATH : ROM_ASSET_SYMBOL_MODULE_PATH;
		texts.set(path, { path, sourcePath: system ? SYSTEM_ASSET_SYMBOL_SOURCE_PATH : ROM_ASSET_SYMBOL_SOURCE_PATH,
			source: module.source, role: 'generated', linkValues: module.linkValues });
	}
	const preloadModules = metadata?.preloadModules ?? [];
	return {
		domain: system ? 'system' : 'cart',
		entry: metadata?.compiledModulePaths[0] ?? registry.path2lua[registry.entrySourcePath]?.module_path,
		roots: system ? [...preloadModules, ...BIOS_PUBLIC_MODULES] : preloadModules,
		sources: [...texts.values()],
		open: open.map(record => ({ path: record.module_path, source: text(record) })),
		optLevel: metadata?.optLevel ?? 0,
		traceStatements: metadata?.traceStatements ?? 'erase',
		preloadModules,
		ramByteCount,
		loadAddress: CART_ROM_BASE + (rom === null ? 0 : rom.header.blua32ImageOffset),
	};
}

/**
 * Compile and link the requested images. The BIOS links against nothing and
 * the cart against the BIOS: the rebuilt one, or else the installed one.
 */
export function buildBlua32Media(
	sources: RuntimeSourceState,
	ramByteCount: number,
	request: Blua32BuildRequest,
	assetEdits?: RuntimeRomAssetEditBatch,
	entry?: Blua32CartridgeEntry,
): RebuiltBlua32Media {
	const systemContext = sources.catalog.getContext(sources.systemContextId);
	const systemRegistry = systemContext.luaSources;
	const installedSystem = sources.currentBlua32Media.system!;
	let biosImports = installedSystem.biosImports;
	let rebuiltSystem: RebuiltBlua32Image<LinkedSystemBlua32Image> | null = null;
	if (request.system !== null) {
		const imageOffset = sources.systemRom.header.blua32ImageOffset;
		const metadata = installedSystem.symbols!.metadata;
		const selected = request.system === 'workspace'
			? collectProgramSources(programSourceTexts(systemRegistry), metadata.compiledModulePaths[0],
				[...metadata.preloadModules, ...BIOS_PUBLIC_MODULES])
			: collectInstalledProgramSources(installedSystem.sources, metadata.compiledModulePaths);
		const assetChanges: Blua32PublicAssetChanges = request.system === 'workspace'
			? buildLuaSourceAssetChanges(sources.systemRom, systemRegistry, sources.systemInstalledBlua32Sources, selected.parsed, assetEdits?.[0])
			: { assetEdits: assetEdits?.[0] };
		const publicAssets = layoutBlua32PublicAssets(
			sources.systemRom,
			installedSystem.layout.bytes.byteLength,
			assetChanges,
		);
		const programSources = prepareBlua32ProgramSources(
			selected,
			SYSTEM_ASSET_SYMBOL_MODULE_PATH,
			SYSTEM_ASSET_SYMBOL_SOURCE_PATH,
			buildRelocatableRomAssetSymbolModule(
				publicAssets.entries,
				sources.systemRom.id,
				imageOffset,
			),
		);
		const { linked } = compileSystemBlua32Image(programSources.entry, programSources.modules, {
			optLevel: metadata.optLevel, traceStatements: metadata.traceStatements, preloadModules: metadata.preloadModules, ramByteCount,
		});
		const finalAssets = layoutBlua32PublicAssets(sources.systemRom, linked.bytes.byteLength, assetChanges);
		applyLinkedAssetModule(
			programSources.modules,
			programSources.sources,
			programSources.diagnosticSources,
			linked,
			SYSTEM_ASSET_SYMBOL_MODULE_PATH,
			finalAssets.entries,
			'system',
			imageOffset,
		);
		biosImports = linked.biosImports;
		rebuiltSystem = {
			linked,
			sourceSelection: request.system,
			sourceRevision: request.system === 'workspace' ? systemContext.programRevision : sources.systemSourceRevision,
			sources: programSources.sources,
			diagnosticSources: programSources.diagnosticSources,
			entrySourcePath: programSources.entrySourcePath,
			assetChanges,
		};
	}

	let rebuiltCartridge: RebuiltBlua32Image<LinkedCartBlua32Image> | null = null;
	const cartridge = sources.cartridge;
	const imageOffset = cartridge === null ? 0 : cartridge.rom.header.blua32ImageOffset;
	if (cartridge !== null && imageOffset !== 0 && (request.system !== null || request.cartridge !== null)) {
		const installed = sources.currentBlua32Media.cartridge!;
		// A BIOS relink must not admit pending cart edits merely because its imports changed.
		const sourceSelection = request.cartridge ?? 'installed';
		const context = sources.catalog.getContext(cartridge.contextId);
		const metadata = installed.symbols!.metadata;
		let selected: ProgramSources;
		if (sourceSelection === 'workspace') {
			// Reboot keeps the installed program's root. Only an explicit boot
			// entry selection changes it.
			const registry = context.luaSources;
			const entryModule = entry !== undefined
				? entry.sourcePath === undefined ? undefined : registry.path2lua[entry.sourcePath].module_path
				: metadata.compiledModulePaths[0];
			selected = collectProgramSources(programSourceTexts(registry), entryModule, metadata.preloadModules);
		} else selected = collectInstalledProgramSources(installed.sources, metadata.compiledModulePaths);
		const assetChanges: Blua32PublicAssetChanges = sourceSelection === 'workspace'
			? buildLuaSourceAssetChanges(cartridge.rom, context.luaSources, cartridge.installedBlua32Sources, selected.parsed, assetEdits?.[1])
			: { assetEdits: assetEdits?.[1] };
		const compileAssets = layoutBlua32PublicAssets(
			cartridge.rom,
			installed.layout.bytes.byteLength,
			assetChanges,
		);
		const programSources = prepareBlua32ProgramSources(
			selected,
			ROM_ASSET_SYMBOL_MODULE_PATH,
			ROM_ASSET_SYMBOL_SOURCE_PATH,
			buildRelocatableRomAssetSymbolModule(
				compileAssets.entries,
				cartridge.rom.id,
				imageOffset,
			),
		);
		const { linked } = compileCartBlua32Image(programSources.entry, programSources.modules, {
			optLevel: metadata.optLevel, traceStatements: metadata.traceStatements, preloadModules: metadata.preloadModules, ramByteCount,
		}, biosImports, CART_ROM_BASE + imageOffset, buildAudioDataObjects(linkedRomAssets(cartridge.rom)),
		buildRomAssetAddressLinkValues(compileAssets.entries, 'cart'));
		const publicAssets = layoutBlua32PublicAssets(
			cartridge.rom,
			linked.bytes.byteLength,
			assetChanges,
		);
		applyLinkedAssetModule(
			programSources.modules,
			programSources.sources,
			programSources.diagnosticSources,
			linked,
			ROM_ASSET_SYMBOL_MODULE_PATH,
			publicAssets.entries,
			cartridge.rom.id,
			imageOffset,
		);
		rebuiltCartridge = {
			linked,
			sourceSelection,
			sourceRevision: sourceSelection === 'workspace' ? context.programRevision : cartridge.installedSourceRevision,
			sources: programSources.sources,
			diagnosticSources: programSources.diagnosticSources,
			entrySourcePath: programSources.entrySourcePath,
			assetChanges,
		};
	}
	return { system: rebuiltSystem, cartridge: rebuiltCartridge };
}

export function layoutBlua32MediaInstallation(
	sources: RuntimeSourceState,
	rebuilt: RebuiltBlua32Media,
): Blua32MediaInstallation {
	let systemLayer: PackedRomSourceLayer<'system'> | null = null;
	let cartridgeLayer: PackedRomSourceLayer<'cart'> | null = null;
	if (rebuilt.system !== null) {
		systemLayer = buildBlua32Tail(
			sources.systemRom,
			rebuilt.system.linked,
			rebuilt.system.diagnosticSources,
			rebuilt.system.assetChanges,
		);
	}
	if (rebuilt.cartridge !== null) {
		cartridgeLayer = buildBlua32Tail(
			sources.cartridge!.rom,
			rebuilt.cartridge.linked,
			rebuilt.cartridge.diagnosticSources,
			rebuilt.cartridge.assetChanges,
		);
	}
	const currentMedia = sources.currentBlua32Media;
	let systemImage = currentMedia.system;
	let cartridgeImage: Blua32SourceImage | null = currentMedia.cartridge;
	if (systemLayer !== null) {
		systemImage = createBlua32SystemSourceImage(
			rebuilt.system!.linked.layout,
			rebuilt.system!.linked.symbols,
			rebuilt.system!.linked.biosImports,
			compiledBlua32Sources(rebuilt.system!.diagnosticSources), sources.systemContextId,
		);
	}
	if (rebuilt.cartridge !== null) {
		cartridgeImage = createBlua32SourceImage(
			rebuilt.cartridge.linked.layout,
			rebuilt.cartridge.linked.symbols,
			compiledBlua32Sources(rebuilt.cartridge.diagnosticSources), sources.cartridge!.contextId,
		);
	}
	return {
		rebuilt,
		systemLayer,
		cartridgeLayer,
		sourceMedia: {
			system: systemImage,
			cartridge: cartridgeImage,
		},
	};
}

export function installBlua32Media(
	sources: RuntimeSourceState,
	runtime: Runtime,
	installation: Blua32MediaInstallation,
): void {
	runtime.history.stop();
	const rebuilt = installation.rebuilt;
	const systemLayer = installation.systemLayer;
	const cartridgeLayer = installation.cartridgeLayer;
	installRuntimeRomLayers(sources, systemLayer, cartridgeLayer);
	if (systemLayer !== null) {
		runtime.machine.memory.installSystemRom(systemLayer.bytes);
		sources.systemSourceRevision = rebuilt.system!.sourceRevision;
		sources.systemInstalledBlua32Sources = rebuilt.system!.sources;
		if (rebuilt.system!.sourceSelection === 'workspace') sources.systemBlua32MediaDirty = false;
	}
	if (cartridgeLayer !== null) {
		const cartridge = sources.cartridge!;
		runtime.machine.cartridgeController.installRom(cartridgeLayer.bytes);
		cartridge.installedSourceRevision = rebuilt.cartridge.sourceRevision;
		cartridge.installedBlua32Sources = rebuilt.cartridge.sources;
		if (rebuilt.cartridge.sourceSelection === 'workspace') sources.cartridgeBlua32MediaDirty = false;
	}
	sources.currentBlua32Media = installation.sourceMedia;
}

/** Compile and lay out candidate media without changing the installed machine. */
export function prepareBlua32MediaBoot(
	sources: RuntimeSourceState,
	runtime: Runtime,
	rebuildBlua32Media: boolean,
	entry?: Blua32CartridgeEntry,
): Blua32MediaInstallation | null {
	let installation: Blua32MediaInstallation | null = null;
	if (rebuildBlua32Media || entry !== undefined) {
		const request = prepareBlua32SourceBuildRequest(sources);
		const rebuilt = buildBlua32Media(
			sources,
			runtime.machine.memory.ramByteCount(),
			entry === undefined ? request : { ...request, cartridge: 'workspace' },
			undefined,
			entry,
		);
		installation = layoutBlua32MediaInstallation(sources, rebuilt);
	}
	return installation;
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
