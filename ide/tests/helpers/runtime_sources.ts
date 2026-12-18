import {
	createBlua32SourceImage,
	createBlua32SystemImage,
	createRuntimeSourceState,
	createLoadedProjectSourceCatalog,
	type RuntimeSourceState,
} from '../../runtime/sources';
import { captureInstalledLuaSources, type LuaSourceRecord, type LuaSourceRegistry } from '../../runtime/source_registry';
import type { TestBlua32ImagePair } from '../../../tests/helpers/blua32';
import { cartridgeCard } from '../../../tests/helpers/cartridge';
import { WorkspaceSourceCatalog } from '../../workspace/source_catalog';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import type { InputControllerInputSource } from '../../../machine/ts/machine/devices/input/contracts';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { CART_ROM_HEADER_SIZE } from '../../../machine/ts/spec/bmsx/rom_package';
import {
	parseCartHeader,
	type CartRomHeader,
} from '../../../machine/ts/rompack/format';
import type {
	PackedCartridgeIndex,
	RomAsset,
	RomToolingPackage,
} from '../../../cartlib/tools/assets';
import type { RomImageDomain } from '../../../machine/ts/rompack/image';
import type { RomToolingLayer } from '../../../cartlib/tools/loader';
import { writeCartRomHeader } from '../../../toolchain/ts/rompack/header_encode';
import { toLuaModulePath } from '../../../toolchain/ts/lua/module_path';

class TestInputSource implements InputControllerInputSource {
	public sampleInputControllerSnapshot(): void {
	}

	public supervisorRequestLineHigh(): boolean {
		return false;
	}

	public applyInputControllerVibrationEffect(): void {
	}
}

export function createTestRuntime(systemRom: Uint8Array, cartRom: Uint8Array | null = null): Runtime {
	return new Runtime({
		systemRomBytes: systemRom,
		cartridge: cartRom === null ? null : cartridgeCard(cartRom),
		machineModel: {
			...PSX_MACHINE_SPEC,
			cpuFreqHz: 5_000_000,
		},
	}, new TestInputSource());
}

export function createTestToolingPackage(projectRootPath: string): RomToolingPackage {
	return {
		img: {},
		audio: {},
		model: {},
		data: {},
		bin: {},
		collision_shape: {},
		project_root_path: projectRootPath,
		cart_manifest: null,
	};
}

/** Ordinary authored data, without the asset identity that admits a Scenario test suite. */
export function createTestSourceOnlyLuaRecord(path: string, source: string, normalizedSourcePath: string, generated = false): LuaSourceRecord {
	return { resid: path, type: 'lua', src: source, base_src: source, source_path: path, normalized_source_path: normalizedSourcePath,
		module_path: toLuaModulePath(path), update_timestamp: 1, base_update_timestamp: 1, generated,
		sourceKind: 'source-only', program_module: false };
}

function cartridgeIndex(projectRootPath: string): PackedCartridgeIndex {
	return {
		entries: [],
		resources: [],
		objects: [],
		projectRootPath,
		cart_manifest: null,
	};
}

function emptyRomHeader(): CartRomHeader {
	return {
		headerSize: CART_ROM_HEADER_SIZE,
		manifestOffset: CART_ROM_HEADER_SIZE,
		manifestLength: 0,
		dataOffset: CART_ROM_HEADER_SIZE,
		dataLength: 0,
		blua32ImageOffset: 0,
		blua32ImageByteCount: 0,
		blua32StartupFunctionAddress: 0,
		blua32IrqFunctionAddress: 0,
		blua32ExceptionFunctionAddress: 0,
		blua32DiagnosticDirectoryOffset: 0,
	};
}

export function createTestRomToolingLayer<TDomain extends RomImageDomain>(
	id: TDomain,
	projectRootPath: string,
	payload: Uint8Array,
): RomToolingLayer<TDomain> {
	const header = parseCartHeader(payload);
	const index = cartridgeIndex(projectRootPath);
	return {
		id,
		header,
		index,
		bytes: payload,
		package: createTestToolingPackage(projectRootPath),
	};
}

export function createTestRuntimeRomPayload(): Uint8Array {
	const payload = new Uint8Array(CART_ROM_HEADER_SIZE);
	writeCartRomHeader(payload, emptyRomHeader());
	return payload;
}

function installedSources(registry: LuaSourceRegistry): ReadonlyMap<string, string> {
	const sources = new Map<string, string>();
	for (let index = 0; index < registry.records.length; index += 1) {
		const record = registry.records[index];
		if (record.program_module) sources.set(record.module_path, record.src);
	}
	return sources;
}

/** Explicit fixture admission data, not a runtime domain-to-context resolver. */
export const TEST_CARTRIDGE_CONTEXT_ID = 'fixture-cartridge-source';
/** A second authored cartridge project: admitted to the workspace, never inserted. */
export const TEST_OTHER_CARTRIDGE_CONTEXT_ID = 'fixture-cartridge-source-other';

function admitCartridgeContext(catalog: WorkspaceSourceCatalog, contextId: string, registry: LuaSourceRegistry,
	layer: RomToolingLayer<'cart'>, assets: readonly RomAsset[]): void {
	catalog.admitContext({ admission: { id: contextId, projectRoot: registry.projectRootPath },
		luaSources: registry, sourceRoots: [
			{ path: registry.projectRootPath, resourcePathPrefix: '', modulePathPrefix: '', structured: true, sourceKind: 'project' },
			{ path: 'cartlib', resourcePathPrefix: 'cartlib', modulePathPrefix: 'cartlib', structured: false, sourceKind: 'library' },
		], previewPackage: layer.package, previewRom: { ...layer }, assetSources: assets });
}

/** Admit another cartridge project to an existing fixture catalog without inserting it. */
export function admitTestCartridgeContext(catalog: WorkspaceSourceCatalog, contextId: string, registry: LuaSourceRegistry,
	assets: readonly RomAsset[] = []): void {
	admitCartridgeContext(catalog, contextId, registry,
		createTestRomToolingLayer('cart', registry.projectRootPath, createTestRuntimeRomPayload()), assets);
}

/** A cart project on an empty BIOS: the cart's sources are installed as given. */
export function createTestRuntimeSourceState(
	cartridgeLuaSources: LuaSourceRegistry,
	authoredAssets: readonly RomAsset[] = [],
	otherCartridgeLuaSources: LuaSourceRegistry | null = null,
): RuntimeSourceState {
	const system = createTestRomToolingLayer('system', '', createTestRuntimeRomPayload());
	const cartridge = createTestRomToolingLayer('cart', cartridgeLuaSources.projectRootPath, createTestRuntimeRomPayload());
	const catalog = new WorkspaceSourceCatalog();
	admitCartridgeContext(catalog, TEST_CARTRIDGE_CONTEXT_ID, cartridgeLuaSources, cartridge, authoredAssets);
	if (otherCartridgeLuaSources !== null) admitTestCartridgeContext(catalog, TEST_OTHER_CARTRIDGE_CONTEXT_ID, otherCartridgeLuaSources);
	const sources = createRuntimeSourceState(system, cartridge, { catalog, cartridgeContextId: TEST_CARTRIDGE_CONTEXT_ID });
	// These fixtures explicitly install the supplied source generation; they do
	// not make the mutable authoring registry an installed-media owner.
	sources.cartridge!.installedBlua32Sources = installedSources(cartridgeLuaSources);
	sources.cartridge!.installedSourceRevision = 0;
	return sources;
}

/** A linked BIOS and cart, with the cart's sources in `registry` installed as its image. */
export function createTestCartImageRuntimeSourceState(images: TestBlua32ImagePair, registry: LuaSourceRegistry): RuntimeSourceState {
	const system = createTestRomToolingLayer('system', '', images.systemRomBytes);
	const cartridge = createTestRomToolingLayer('cart', registry.projectRootPath, images.cartRomBytes);
	const catalog = new WorkspaceSourceCatalog();
	admitCartridgeContext(catalog, TEST_CARTRIDGE_CONTEXT_ID, registry, cartridge, []);
	const sources = createRuntimeSourceState(system, cartridge, { catalog, cartridgeContextId: TEST_CARTRIDGE_CONTEXT_ID });
	sources.cartridge!.installedBlua32Sources = installedSources(registry);
	sources.cartridge!.installedSourceRevision = 0;
	sources.currentBlua32Media = {
		system: createBlua32SystemImage(images.systemImage, images.systemSymbols, images.systemBiosImports),
		cartridge: createBlua32SourceImage(images.cartImage, images.cartSymbols,
			captureInstalledLuaSources(registry, images.cartSymbols.metadata.compiledModulePaths), TEST_CARTRIDGE_CONTEXT_ID),
	};
	return sources;
}

/** A Studio on a BIOS image with no cart; carts are admitted with admitTestCartridgeContext. */
export function createTestBiosRuntimeSourceState(systemRom: Uint8Array): RuntimeSourceState {
	return createRuntimeSourceState(createTestRomToolingLayer('system', '', systemRom), null,
		{ catalog: new WorkspaceSourceCatalog(), cartridgeContextId: null });
}

/** Real ROM fixture admission: seed authored contexts once, then attach their exact images. */
export function createLoadedTestRuntimeSourceState(system: RomToolingLayer<'system'>,
	cartridge: RomToolingLayer<'cart'> | null): RuntimeSourceState {
	const catalog = createLoadedProjectSourceCatalog(system,
		cartridge === null ? [] : [{ admission: { id: TEST_CARTRIDGE_CONTEXT_ID, projectRoot: cartridge.index.projectRootPath }, layer: cartridge }]);
	return createRuntimeSourceState(system, cartridge, { catalog,
		cartridgeContextId: cartridge === null ? null : TEST_CARTRIDGE_CONTEXT_ID });
}
