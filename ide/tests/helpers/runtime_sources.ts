import {
	SYSTEM_RESOURCE_DOMAIN,
	type ResourceDomain,
} from '../../common/resource';
import {
	createRuntimeSourceState,
	createLoadedProjectSourceCatalog,
	enterCartridgeSources,
	enterSystemSources,
	type RuntimeSourceState,
} from '../../runtime/sources';
import { createLuaSourceRegistry, type LuaSourceRecord, type LuaSourceRegistry, type LuaSourceRoot } from '../../runtime/source_registry';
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
} from '../../../toolchain/ts/rompack/assets';
import type { RomImageDomain } from '../../../machine/ts/rompack/image';
import type { RomToolingLayer } from '../../../toolchain/ts/rompack/loader';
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

export function createTestRuntime(systemRom: Uint8Array): Runtime {
	return new Runtime({
		systemRomBytes: systemRom,
		cartridge: null,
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
export const TEST_SYSTEM_CONTEXT_ID = 'fixture-system-source';
export const TEST_CARTRIDGE_CONTEXT_ID = 'fixture-cartridge-source';
/** A second authored cartridge project: admitted to the workspace, never inserted. */
export const TEST_OTHER_CARTRIDGE_CONTEXT_ID = 'fixture-cartridge-source-other';

function fixtureSourceRoots(root: string): LuaSourceRoot[] {
	return [{ path: root, resourcePathPrefix: '', modulePathPrefix: '', structured: true, sourceKind: 'project' }];
}

function admitCartridgeContext(catalog: WorkspaceSourceCatalog, contextId: string, registry: LuaSourceRegistry,
	layer: RomToolingLayer<'cart'>, assets: readonly RomAsset[]): void {
	catalog.admitContext({ admission: { id: contextId, projectRoot: registry.projectRootPath },
		programDomain: 'cart', systemContextId: TEST_SYSTEM_CONTEXT_ID, luaSources: registry, sourceRoots: [
			...fixtureSourceRoots(registry.projectRootPath),
			{ path: 'cartlib', resourcePathPrefix: 'cartlib', modulePathPrefix: 'cartlib', structured: false, sourceKind: 'library' },
		], dependencyContextIds: [TEST_SYSTEM_CONTEXT_ID], previewPackage: layer.package,
		previewRom: { ...layer }, assetSources: assets });
}

/** Admit another cartridge project to an existing fixture catalog without inserting it. */
export function admitTestCartridgeContext(catalog: WorkspaceSourceCatalog, contextId: string, registry: LuaSourceRegistry,
	assets: readonly RomAsset[] = []): void {
	admitCartridgeContext(catalog, contextId, registry,
		createTestRomToolingLayer('cart', registry.projectRootPath, createTestRuntimeRomPayload()), assets);
}

function admitFixtureContexts(system: RomToolingLayer<'system'>,
	cartridge: RomToolingLayer<'cart'> | null,
	systemRegistry: LuaSourceRegistry,
	cartridgeRegistry: LuaSourceRegistry | null,
	authoredAssets: TestAuthoredAssets,
): WorkspaceSourceCatalog {
	const catalog = new WorkspaceSourceCatalog();
	catalog.admitContext({ admission: { id: TEST_SYSTEM_CONTEXT_ID, projectRoot: systemRegistry.projectRootPath },
		programDomain: 'system', systemContextId: null, luaSources: systemRegistry, sourceRoots: fixtureSourceRoots(systemRegistry.projectRootPath),
		dependencyContextIds: [], previewPackage: system.package, previewRom: { ...system }, assetSources: authoredAssets.system });
	if (cartridgeRegistry !== null) admitCartridgeContext(catalog, TEST_CARTRIDGE_CONTEXT_ID, cartridgeRegistry, cartridge!, authoredAssets.cartridge);
	return catalog;
}

export type TestAuthoredAssets = {
	readonly system: readonly RomAsset[];
	readonly cartridge: readonly RomAsset[];
};

export function createTestRuntimeSourceState(
	systemLuaSources: LuaSourceRegistry,
	cartridgeLuaSources: LuaSourceRegistry | null,
	activeDomain: ResourceDomain,
	authoredAssets: TestAuthoredAssets = { system: [], cartridge: [] },
	otherCartridgeLuaSources: LuaSourceRegistry | null = null,
): RuntimeSourceState {
	const system = createTestRomToolingLayer('system', systemLuaSources.projectRootPath, createTestRuntimeRomPayload());
	const cartridge = cartridgeLuaSources === null ? null
		: createTestRomToolingLayer('cart', cartridgeLuaSources.projectRootPath, createTestRuntimeRomPayload());
	const catalog = admitFixtureContexts(system, cartridge, systemLuaSources, cartridgeLuaSources, authoredAssets);
	if (otherCartridgeLuaSources !== null) admitTestCartridgeContext(catalog, TEST_OTHER_CARTRIDGE_CONTEXT_ID, otherCartridgeLuaSources);
	const sources = createRuntimeSourceState(system, cartridge, { catalog, systemContextId: TEST_SYSTEM_CONTEXT_ID,
		cartridgeContextId: cartridgeLuaSources === null ? null : TEST_CARTRIDGE_CONTEXT_ID });
	// These fixtures explicitly install the supplied source generations; they do
	// not make the mutable authoring registry an installed-media owner.
	sources.systemInstalledBlua32Sources = installedSources(systemLuaSources);
	sources.systemSourceRevision = 0;
	if (cartridgeLuaSources !== null) {
		sources.cartridge!.installedBlua32Sources = installedSources(cartridgeLuaSources);
		sources.cartridge!.installedSourceRevision = 0;
	}
	if (activeDomain === SYSTEM_RESOURCE_DOMAIN) enterSystemSources(sources); else enterCartridgeSources(sources);
	return sources;
}

export function createTestSystemImageRuntimeSourceState(systemRom: Uint8Array, systemLuaSources: LuaSourceRegistry): RuntimeSourceState {
	const layer = createTestRomToolingLayer('system', systemLuaSources.projectRootPath, systemRom);
	const catalog = admitFixtureContexts(layer, null, systemLuaSources, null, { system: layer.index.entries, cartridge: [] });
	const sources = createRuntimeSourceState(layer, null, { catalog, systemContextId: TEST_SYSTEM_CONTEXT_ID, cartridgeContextId: null });
	sources.systemInstalledBlua32Sources = installedSources(systemLuaSources);
	sources.systemSourceRevision = 0;
	return sources;
}

/** A Studio on a BIOS image: the system context holds no sources; carts are admitted with admitTestCartridgeContext. */
export function createTestBiosRuntimeSourceState(systemRom: Uint8Array): RuntimeSourceState {
	const layer = createTestRomToolingLayer('system', '', systemRom);
	const catalog = admitFixtureContexts(layer, null, createLuaSourceRegistry('', ''), null, { system: [], cartridge: [] });
	return createRuntimeSourceState(layer, null, { catalog, systemContextId: TEST_SYSTEM_CONTEXT_ID, cartridgeContextId: null });
}

/** Real ROM fixture admission: seed authored contexts once, then attach their exact images. */
export function createLoadedTestRuntimeSourceState(system: RomToolingLayer<'system'>,
	cartridge: RomToolingLayer<'cart'> | null): RuntimeSourceState {
	const catalog = createLoadedProjectSourceCatalog(
		{ admission: { id: TEST_SYSTEM_CONTEXT_ID, projectRoot: system.index.projectRootPath }, layer: system },
		cartridge === null ? [] : [{ admission: { id: TEST_CARTRIDGE_CONTEXT_ID, projectRoot: cartridge.index.projectRootPath }, layer: cartridge }],
	);
	return createRuntimeSourceState(system, cartridge, { catalog, systemContextId: TEST_SYSTEM_CONTEXT_ID,
		cartridgeContextId: cartridge === null ? null : TEST_CARTRIDGE_CONTEXT_ID });
}
