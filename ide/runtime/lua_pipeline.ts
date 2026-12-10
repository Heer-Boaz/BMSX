import { LuaCaptureLayout } from '../../toolchain/ts/lua/compiler/capture_layout';
import { compiledBlua32Sources } from '../../toolchain/ts/rompack/blua32_sources';
import { LuaSourceCorrespondence } from '../../toolchain/ts/lua/semantic/source_correspondence';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { collectProgramSources, collectInstalledProgramSources, type ProgramSourceModule, type ProgramSources } from './program_sources';
import { readWorkspaceLuaSourceText } from '../workspace/files';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { extendBlua32ImageBase, type Blua32ImageBase, type Blua32ImageLayout } from '../../toolchain/ts/rompack/blua32_image';
import type { ProgramMetadata } from '../../toolchain/ts/lua/compiler/program';
import type { ProgramCartObjectImage, ProgramSystemObjectImage } from '../../toolchain/ts/lua/compiler/program_object';
import type { Blua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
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
	linkCartBlua32Image,
	linkSystemBlua32Image,
	type LinkedCartBlua32Image,
	type LinkedBlua32Image,
	type LinkedSystemBlua32Image,
} from '../../toolchain/ts/rompack/blua32_linker';
import {
	buildBlua32Tail,
	layoutBlua32PublicAssets,
	type RomAssetEdit,
	type Blua32PublicAssetChanges,
} from '../../toolchain/ts/rompack/blua32_tail';
import { buildLuaSourceAssetChanges } from './source_media';
import type { PackedRomSourceLayer } from '../../toolchain/ts/rompack/source';
import type { ResourceDomain, ResourceIdentity } from '../common/resource';
import type { RuntimeFaultState } from './fault_state';
import {
	buildRelocatableRomAssetSymbolModule,
	type RomAssetSymbolModule,
} from '../../toolchain/ts/rompack/asset_symbols';
import {
	ROM_ASSET_SYMBOL_MODULE_PATH,
	ROM_ASSET_SYMBOL_SOURCE_PATH,
	SYSTEM_ASSET_SYMBOL_MODULE_PATH,
	SYSTEM_ASSET_SYMBOL_SOURCE_PATH,
} from '../../toolchain/ts/rompack/generated_modules';
import { BIOS_FUNCTION_EXPORTS } from '../../toolchain/ts/rompack/system';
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
	previousImage: Blua32ImageLayout;
	previousSymbols: Blua32SymbolsImage;
	sources: ReadonlyMap<string, string>;
	sourceCorrespondence: LuaSourceCorrespondence;
	diagnosticSources: Blua32DiagnosticSourceMap;
	entrySourcePath: string;
	assetChanges: Blua32PublicAssetChanges;
};

export type RebuiltBlua32Media = {
	system: RebuiltBlua32Image<LinkedSystemBlua32Image> | null;
	cartridge: RebuiltBlua32Image<LinkedCartBlua32Image> | null;
	/** Linked against the running machine: valid for this session only. */
	liveLinked: boolean;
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

// A Hot Resume image links against the running machine, so reset would refuse
// it: a boot links its installed sources again.
function blua32BootRequest(sources: RuntimeSourceState): Blua32BuildRequest {
	const request = prepareBlua32SourceBuildRequest(sources);
	return {
		system: request.system ?? (sources.systemBlua32MediaLiveLinked ? 'installed' : null),
		cartridge: request.cartridge ?? (sources.cartridgeBlua32MediaLiveLinked ? 'installed' : null),
	};
}

/** Whether a boot must build or link media before reset. */
export function blua32MediaRequiresBootLink(sources: RuntimeSourceState): boolean {
	return blua32MediaRequiresRebuild(sources) || sources.systemBlua32MediaLiveLinked || sources.cartridgeBlua32MediaLiveLinked;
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
	assetModule: RomAssetSymbolModule,
): void {
	applyBlua32LinkValues(
		linked,
		modulePath,
		assetModule.linkValues,
	);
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

type PreparedBlua32ProgramSources = ReturnType<typeof prepareBlua32ProgramSources>;

/** One image compiled for a link: a boot links it against its BIOS, a Hot Resume against the machine. */
type CompiledBlua32Image<TObject> = {
	readonly object: TObject;
	readonly metadata: ProgramMetadata;
	readonly programSources: PreparedBlua32ProgramSources;
	readonly sourceCorrespondence: LuaSourceCorrespondence;
	readonly sourceSelection: 'workspace' | 'installed';
	readonly sourceRevision: number;
	readonly previousImage: Blua32ImageLayout;
	readonly previousSymbols: Blua32SymbolsImage;
	readonly assetChanges: Blua32PublicAssetChanges;
	readonly imageOffset: number;
};

export type CompiledBlua32Media = {
	readonly mode: 'live' | 'boot';
	readonly system: CompiledBlua32Image<ProgramSystemObjectImage> | null;
	readonly cartridge: CompiledBlua32Image<ProgramCartObjectImage> | null;
};

export function compileBlua32Media(
	sources: RuntimeSourceState,
	request: Blua32BuildRequest,
	mode: 'live' | 'boot',
	assetEdits?: RuntimeRomAssetEditBatch,
	entry?: Blua32CartridgeEntry,
): CompiledBlua32Media {
	const systemContext = sources.catalog.getContext(sources.systemContextId);
	const systemRegistry = systemContext.luaSources;
	const installedSystem = sources.currentBlua32Media.system!;
	let system: CompiledBlua32Media['system'] = null;
	if (request.system !== null) {
		const imageOffset = sources.systemRom.header.blua32ImageOffset;
		const metadata = installedSystem.symbols!.metadata;
		const selected = request.system === 'workspace'
			? collectProgramSources(systemRegistry, metadata.compiledModulePaths[0],
				[...metadata.preloadModules, ...BIOS_FUNCTION_EXPORTS.map(exported => exported.path)])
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
		const sourceCorrespondence = new LuaSourceCorrespondence(sources.systemInstalledBlua32Sources, programSources.sources);
		const compiledSystem = compileLuaChunkToProgram(
			programSources.entry.chunk,
			programSources.modules,
			{
				optLevel: metadata.optLevel,
				entrySource: programSources.entry.source,
				programDomain: 'system',
				traceStatements: metadata.traceStatements,
				preloadModules: metadata.preloadModules,
				captureLayout: mode === 'live' ? new LuaCaptureLayout(metadata, sourceCorrespondence) : undefined,
			},
		);
		system = {
			object: encodeCompiledProgramObject(compiledSystem),
			metadata: compiledSystem.metadata,
			programSources,
			sourceCorrespondence,
			sourceSelection: request.system,
			sourceRevision: request.system === 'workspace' ? systemContext.programRevision : sources.systemSourceRevision,
			previousImage: installedSystem.layout,
			previousSymbols: installedSystem.symbols!,
			assetChanges,
			imageOffset,
		};
	}

	let cartridgeImage: CompiledBlua32Media['cartridge'] = null;
	const cartridge = sources.cartridge;
	const cartridgeImageOffset = cartridge === null ? 0 : cartridge.rom.header.blua32ImageOffset;
	if (cartridge !== null && cartridgeImageOffset !== 0 && (request.system !== null || request.cartridge !== null)) {
		const installed = sources.currentBlua32Media.cartridge!;
		// A BIOS relink must not admit pending cart edits merely because its imports changed.
		const sourceSelection = request.cartridge ?? 'installed';
		const context = sources.catalog.getContext(cartridge.contextId);
		const metadata = installed.symbols!.metadata;
		let selected: ProgramSources;
		if (sourceSelection === 'workspace') {
			// Reboot and Hot Resume keep the installed program's root. Only an
			// explicit boot entry selection changes it.
			const registry = context.luaSources;
			const entryModule = mode === 'boot' && entry !== undefined
				? entry.sourcePath === undefined ? undefined : registry.path2lua[entry.sourcePath].module_path
				: metadata.compiledModulePaths[0];
			selected = collectProgramSources(registry, entryModule, metadata.preloadModules);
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
				cartridgeImageOffset,
			),
		);
		const sourceCorrespondence = new LuaSourceCorrespondence(cartridge.installedBlua32Sources, programSources.sources);
		// The BIOS export slots are fixed: the installed BIOS names them for a rebuilt one too.
		const compiled = compileLuaChunkToProgram(
			programSources.entry.chunk,
			programSources.modules,
			{
				optLevel: metadata.optLevel,
				entrySource: programSources.entry.source,
				biosFunctions: installedSystem.biosImports.functions,
				programDomain: 'cart',
				traceStatements: metadata.traceStatements,
				preloadModules: metadata.preloadModules,
				captureLayout: mode === 'live' ? new LuaCaptureLayout(metadata, sourceCorrespondence) : undefined,
			},
		);
		cartridgeImage = {
			object: encodeCompiledProgramObject(compiled),
			metadata: compiled.metadata,
			programSources,
			sourceCorrespondence,
			sourceSelection,
			sourceRevision: sourceSelection === 'workspace' ? context.programRevision : cartridge.installedSourceRevision,
			previousImage: installed.layout,
			previousSymbols: installed.symbols!,
			assetChanges,
			imageOffset: cartridgeImageOffset,
		};
	}
	return { mode, system, cartridge: cartridgeImage };
}

/** The running machine as each image of a Hot Resume links against it. */
export type LiveBlua32LinkBase = {
	readonly system: Blua32ImageBase;
	readonly cartridge: Blua32ImageBase;
};

/**
 * Link compiled media. A Hot Resume links the BIOS against the running
 * machine, and the cart against the machine extended by a relinked BIOS. A
 * boot links the BIOS against nothing and the cart against the BIOS.
 */
export function linkBlua32Media(
	sources: RuntimeSourceState,
	ramByteCount: number,
	compiled: CompiledBlua32Media,
	live: LiveBlua32LinkBase | null,
): RebuiltBlua32Media {
	let biosImports = sources.currentBlua32Media.system!.biosImports;
	let cartBase = live === null ? undefined : live.cartridge;
	let rebuiltSystem: RebuiltBlua32Image<LinkedSystemBlua32Image> | null = null;
	const system = compiled.system;
	if (system !== null) {
		const { programSources, sourceCorrespondence } = system;
		const linked = linkSystemBlua32Image(
			system.object,
			system.metadata,
			ramByteCount,
			BIOS_FUNCTION_EXPORTS,
			compiled.mode === 'live'
				? { image: system.previousImage, symbols: system.previousSymbols, captureSources: sourceCorrespondence }
				: undefined,
			live === null ? undefined : live.system,
		);
		const finalAssets = layoutBlua32PublicAssets(sources.systemRom, linked.bytes.byteLength, system.assetChanges);
		applyLinkedAssetModule(
			programSources.modules,
			programSources.sources,
			programSources.diagnosticSources,
			linked,
			SYSTEM_ASSET_SYMBOL_MODULE_PATH,
			buildRelocatableRomAssetSymbolModule(finalAssets.entries, 'system', system.imageOffset),
		);
		sourceCorrespondence.invalidate(SYSTEM_ASSET_SYMBOL_MODULE_PATH);
		biosImports = linked.biosImports;
		if (live !== null) cartBase = extendBlua32ImageBase(live.cartridge, linked.layout);
		rebuiltSystem = {
			linked,
			sourceSelection: system.sourceSelection,
			sourceRevision: system.sourceRevision,
			previousImage: system.previousImage,
			previousSymbols: system.previousSymbols,
			sources: programSources.sources,
			sourceCorrespondence,
			diagnosticSources: programSources.diagnosticSources,
			entrySourcePath: programSources.entrySourcePath,
			assetChanges: system.assetChanges,
		};
	}

	let rebuiltCartridge: RebuiltBlua32Image<LinkedCartBlua32Image> | null = null;
	const cartridge = compiled.cartridge;
	if (cartridge !== null) {
		const rom = sources.cartridge!.rom;
		const { programSources, sourceCorrespondence } = cartridge;
		const linked = linkCartBlua32Image(
			biosImports,
			cartridge.object,
			cartridge.metadata,
			CART_ROM_BASE + cartridge.imageOffset,
			ramByteCount,
			{ image: cartridge.previousImage, symbols: cartridge.previousSymbols, captureSources: sourceCorrespondence },
			cartBase,
		);
		const publicAssets = layoutBlua32PublicAssets(
			rom,
			linked.bytes.byteLength,
			cartridge.assetChanges,
		);
		applyLinkedAssetModule(
			programSources.modules,
			programSources.sources,
			programSources.diagnosticSources,
			linked,
			ROM_ASSET_SYMBOL_MODULE_PATH,
			buildRelocatableRomAssetSymbolModule(
				publicAssets.entries,
				rom.id,
				cartridge.imageOffset,
			),
		);
		sourceCorrespondence.invalidate(ROM_ASSET_SYMBOL_MODULE_PATH);
		rebuiltCartridge = {
			linked,
			sourceSelection: cartridge.sourceSelection,
			sourceRevision: cartridge.sourceRevision,
			previousImage: cartridge.previousImage,
			previousSymbols: cartridge.previousSymbols,
			sources: programSources.sources,
			sourceCorrespondence,
			diagnosticSources: programSources.diagnosticSources,
			entrySourcePath: programSources.entrySourcePath,
			assetChanges: cartridge.assetChanges,
		};
	}
	return {
		system: rebuiltSystem,
		cartridge: rebuiltCartridge,
		liveLinked: live !== null,
	};
}

/** Compile and link media for a boot, or for tooling that has no running machine. */
export function buildBlua32Media(
	sources: RuntimeSourceState,
	ramByteCount: number,
	request: Blua32BuildRequest,
	mode: 'live' | 'boot',
	assetEdits?: RuntimeRomAssetEditBatch,
	entry?: Blua32CartridgeEntry,
): RebuiltBlua32Media {
	return linkBlua32Media(sources, ramByteCount, compileBlua32Media(sources, request, mode, assetEdits, entry), null);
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
		sources.systemBlua32MediaLiveLinked = rebuilt.liveLinked;
	}
	if (cartridgeLayer !== null) {
		const cartridge = sources.cartridge!;
		runtime.machine.cartridgeController.installRom(cartridgeLayer.bytes);
		cartridge.installedSourceRevision = rebuilt.cartridge.sourceRevision;
		cartridge.installedBlua32Sources = rebuilt.cartridge.sources;
		if (rebuilt.cartridge.sourceSelection === 'workspace') sources.cartridgeBlua32MediaDirty = false;
		sources.cartridgeBlua32MediaLiveLinked = rebuilt.liveLinked;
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
		const request = blua32BootRequest(sources);
		const rebuilt = buildBlua32Media(
			sources,
			runtime.machine.memory.ramByteCount(),
			entry === undefined ? request : { ...request, cartridge: 'workspace' },
			'boot',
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
