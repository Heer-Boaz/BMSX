import { parseCartHeader } from '../../machine/ts/rompack/format';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import type { StudioSourceContext } from '../common/studio_projects';
import type { RomToolingPackage } from '../../toolchain/ts/rompack/assets';
import type { RomToolingLayer } from '../../toolchain/ts/rompack/loader';
import { RomSourceStack, type PackedRomSourceLayer } from '../../toolchain/ts/rompack/source';
import {
	buildLuaSources, captureInstalledLuaSources,
	type LuaSourceRoot,
} from './source_registry';
import { WorkspaceSourceCatalog } from '../workspace/source_catalog';
import { readWorkspaceLuaSourceText } from '../workspace/files';
import libraryRoots from '../../lua-libraries.json' with { type: 'json' };
import {
	loadBlua32ToolingImage, type Blua32ToolingImage,
} from '../../toolchain/ts/rompack/blua32_media';
import { BLUA32_SYSTEM_IMAGE_BASE, type Blua32ImageLayout } from '../../toolchain/ts/rompack/blua32_image';
import { readBlua32BiosImports, type Blua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import type { Blua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { readBlua32CompiledSource, type Blua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';

export const enum Blua32GlobalRegisterFile { Global = 1, System = 2 }

export type Blua32InstalledImage = Blua32ToolingImage & {
	readonly globalRegisterFileByName: ReadonlyMap<string, Blua32GlobalRegisterFile>;
};
export type Blua32SourceImage = Blua32InstalledImage & {
	readonly sourceContextId: string;
	/** Canonical module keys; records retain their admitted logical resource paths. */
	readonly sources: ReadonlyMap<string, Blua32CompiledSource>;
};
/** The firmware's code as its ROM describes it: Studio has no BIOS sources. */
export type Blua32SystemImage = Blua32InstalledImage & { readonly biosImports: Blua32BiosImports };
/** Either installed image; only a cart image has sources. */
export type Blua32Image = Blua32SourceImage | Blua32SystemImage;

/** Physical code and exact installed source provenance, without mutable authoring registries. */
export type Blua32InstalledMedia = {
	readonly system: Blua32SystemImage | null;
	readonly cartridge: Blua32SourceImage | null;
};
export type RuntimeInstalledSourceState = { readonly currentBlua32Media: Blua32InstalledMedia };
export type RuntimeSourceBindings = {
	readonly catalog: WorkspaceSourceCatalog;
	readonly cartridgeContextId: string | null;
};
export type RuntimeCartridgeSourceState = {
	contextId: string;
	rom: RomToolingLayer<'cart'>;
	package: RomToolingPackage;
	installedBlua32Sources: ReadonlyMap<string, string>;
	installedSourceRevision: number;
};

/** Execution attachments reference the independently retained workspace catalog. */
export type RuntimeSourceState = {
	catalog: WorkspaceSourceCatalog;
	systemRom: RomToolingLayer<'system'>;
	cartridge: RuntimeCartridgeSourceState | null;
	cartridgeBlua32MediaDirty: boolean;
	currentBlua32Media: Blua32InstalledMedia;
};

const NO_INSTALLED_SOURCE_TEXT: ReadonlyMap<string, Blua32CompiledSource> = new Map();

function indexInstalledBlua32Sources(compiled: ReadonlyMap<string, Blua32CompiledSource>): Map<string, string> {
	const sources = new Map<string, string>();
	for (const [path, record] of compiled) sources.set(path, readBlua32CompiledSource(record));
	return sources;
}

export function indexBlua32GlobalRegisterFiles(symbols: Blua32SymbolsImage | null): ReadonlyMap<string, Blua32GlobalRegisterFile> {
	const registers = new Map<string, Blua32GlobalRegisterFile>();
	if (symbols !== null) {
		for (const name of symbols.metadata.globalNames) registers.set(name, Blua32GlobalRegisterFile.Global);
		for (const name of symbols.metadata.systemGlobalNames) registers.set(name, Blua32GlobalRegisterFile.System);
	}
	return registers;
}

export function createBlua32SourceImage(layout: Blua32ImageLayout, symbols: Blua32SymbolsImage | null,
	sources: ReadonlyMap<string, Blua32CompiledSource>, sourceContextId: string): Blua32SourceImage {
	return { layout, symbols, sources, sourceContextId, globalRegisterFileByName: indexBlua32GlobalRegisterFiles(symbols) };
}

export function createBlua32SystemImage(layout: Blua32ImageLayout, symbols: Blua32SymbolsImage | null, biosImports: Blua32BiosImports): Blua32SystemImage {
	return { layout, symbols, biosImports, globalRegisterFileByName: indexBlua32GlobalRegisterFiles(symbols) };
}

/** Cart projects only: the BIOS is firmware, not a source namespace. */
export function createLoadedProjectSourceCatalog(systemLayer: RomToolingLayer<'system'>,
	cartridges: readonly { readonly admission: StudioSourceContext; readonly layer: RomToolingLayer<'cart'> }[],
): WorkspaceSourceCatalog {
	const catalog = new WorkspaceSourceCatalog();
	for (const { admission, layer } of cartridges) {
		const source = new RomSourceStack([{ id: layer.id, index: layer.index, bytes: layer.bytes }]);
		// A cart decodes against the BIOS it was built with.
		const image = loadBlua32ToolingImage(layer, CART_ROM_BASE, layer.index.symbols, readBlua32BiosImports(systemLayer.bytes).base);
		const sourceRoots: LuaSourceRoot[] = [{ path: admission.projectRoot, resourcePathPrefix: '', modulePathPrefix: '', structured: true, sourceKind: 'project' }];
		for (const path of libraryRoots) {
			if (layer.index.entries.some(entry => entry.type === 'lua' && entry.normalized_source_path!.startsWith(path + '/'))) {
				sourceRoots.push({ path, resourcePathPrefix: path, modulePathPrefix: path, structured: false, sourceKind: 'library' });
			}
		}
		const registry = buildLuaSources(source, source, layer.index,
			image === null || image.symbols === null ? undefined : image.symbols.metadata.compiledModulePaths[0], sourceRoots);
		const previewPackage = { ...layer.package, img: { ...layer.package.img }, audio: { ...layer.package.audio },
			model: { ...layer.package.model }, data: { ...layer.package.data }, bin: { ...layer.package.bin },
			collision_shape: { ...layer.package.collision_shape } };
		catalog.admitContext({ admission, luaSources: registry, sourceRoots, previewPackage,
			previewRom: { ...layer, package: previewPackage }, assetSources: source.list() });
	}
	return catalog;
}

/** Installs exact image provenance against existing retained source authority. */
export function createRuntimeSourceState(systemLayer: RomToolingLayer<'system'>,
	cartridgeLayer: RomToolingLayer<'cart'> | null,
	bindings: RuntimeSourceBindings): RuntimeSourceState {
	const { catalog } = bindings;
	const systemImage = loadBlua32ToolingImage(systemLayer, SYSTEM_ROM_BASE, systemLayer.index.symbols);
	const biosImports = systemImage === null ? null : readBlua32BiosImports(systemLayer.bytes);
	let cartridge: RuntimeCartridgeSourceState | null = null;
	let cartridgeImage: Blua32SourceImage | null = null;
	if (cartridgeLayer !== null) {
		const contextId = bindings.cartridgeContextId!;
		const source = new RomSourceStack([{ id: cartridgeLayer.id, index: cartridgeLayer.index, bytes: cartridgeLayer.bytes }]);
		// A BIOS without an image gives its cart nothing to link against.
		const image = loadBlua32ToolingImage(cartridgeLayer, CART_ROM_BASE, cartridgeLayer.index.symbols,
			biosImports === null ? BLUA32_SYSTEM_IMAGE_BASE : biosImports.base);
		const registry = buildLuaSources(source, source, cartridgeLayer.index,
			image === null || image.symbols === null ? undefined : image.symbols.metadata.compiledModulePaths[0], catalog.getContext(contextId).sourceRoots);
		const compiledSources = image === null || image.symbols === null ? NO_INSTALLED_SOURCE_TEXT
			: captureInstalledLuaSources(registry, image.symbols.metadata.compiledModulePaths);
		const installedBlua32Sources = indexInstalledBlua32Sources(compiledSources);
		cartridge = { contextId, rom: cartridgeLayer, package: cartridgeLayer.package,
			installedBlua32Sources, installedSourceRevision: sourceRevisionForInstallation(catalog, contextId, image, installedBlua32Sources) };
		cartridgeImage = image === null ? null : createBlua32SourceImage(image.layout, image.symbols, compiledSources, contextId);
	}
	return {
		catalog, systemRom: systemLayer, cartridge, cartridgeBlua32MediaDirty: false,
		currentBlua32Media: { system: systemImage === null ? null : createBlua32SystemImage(systemImage.layout, systemImage.symbols, biosImports!),
			cartridge: cartridgeImage },
	};
}

function sourceRevisionForInstallation(catalog: WorkspaceSourceCatalog, contextId: string,
	image: Blua32ToolingImage | null, installed: ReadonlyMap<string, string>): number {
	if (image === null || image.symbols === null) return -1;
	const context = catalog.getContext(contextId);
	for (const path of image.symbols.metadata.compiledModulePaths) {
		const record = context.luaSources.module2lua[path], text = installed.get(path);
		if (record === undefined || text === undefined || !record.generated && text !== readWorkspaceLuaSourceText(context.luaSources, record)) return -1;
	}
	return context.programRevision;
}

export function runtimeSourcesSupportIde(state: RuntimeSourceState): boolean {
	return state.cartridge !== null && state.catalog.getContext(state.cartridge.contextId).luaSources.can_boot_from_source;
}

export function installRuntimeRomLayers(state: RuntimeSourceState, cartridgeLayer: PackedRomSourceLayer<'cart'>): void {
	const cartridge = state.cartridge!;
	cartridge.rom.index = cartridgeLayer.index;
	cartridge.rom.bytes = cartridgeLayer.bytes;
	cartridge.rom.header = parseCartHeader(cartridgeLayer.bytes);
}

/** Build-owned source copies retain admission identities and exact attachment provenance. */
export function forkRuntimeSourceState(source: RuntimeSourceState): RuntimeSourceState {
	return {
		...source, catalog: source.catalog.fork(), systemRom: { ...source.systemRom },
		cartridge: source.cartridge === null ? null : { ...source.cartridge, rom: { ...source.cartridge.rom } },
	};
}
