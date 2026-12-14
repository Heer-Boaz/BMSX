import { readWorkspaceLuaSourceText } from '../../../workspace/files';
import { releaseWorkspaceSourceOverrides } from '../../../workspace/cache';
import { createRuntimeSourceState, type RuntimeSourceState } from '../../../runtime/sources';
import { blua32MediaRequiresRebuild, prepareBlua32SourceBuildRequest, buildBlua32Media, layoutBlua32MediaInstallation } from '../../../runtime/lua_pipeline';
import { applyAllWorkspaceSourceOverrides, applyLuaTextModelSources } from '../../../workspace/workspace';
import type { LuaTextModelSourceSnapshot } from '../working_copy/lua_sources';
import type { WorkspaceRecord } from '../../../workspace/records';
import { buildFixtureProgram, type BuiltFixtureProgram, type FixtureMedia } from '../../../testing/fixture_media';
import type { ScenarioTestSource } from '../../../../toolchain/ts/rompack/scenario_test';
import type { MachineModelSpec } from '../../../../machine/ts/spec/bmsx/model';
import type { TestCartridgeSourceInput } from '../../../../toolchain/ts/rompack/test_cartridge';
import { loadBlua32ToolingImage } from '../../../../toolchain/ts/rompack/blua32_media';
import { CART_ROM_BASE } from '../../../../machine/ts/spec/bmsx/memory_map';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';

export type ExecutionMedia = RuntimeInstalledSourceState & {
	readonly systemRom: Uint8Array;
	readonly cartridgeRom: Uint8Array | null;
	readonly machineModel: MachineModelSpec;
	readonly fixture?: BuiltFixtureProgram;
};

/** Build current Lua against the admitted packaged assets, not a private asset build. */
export async function buildExecutionMedia(authoring: RuntimeSourceState, dirtyRecords: ReadonlyMap<string, WorkspaceRecord>,
	programSources: readonly LuaTextModelSourceSnapshot[], contextId: string, machineModel: MachineModelSpec,
	fixture?: ScenarioTestSource): Promise<ExecutionMedia> {
	if (fixture !== undefined) {
		const media = await buildFixtureMedia(authoring, dirtyRecords, programSources, contextId, machineModel);
		const program = await buildFixtureProgram(media, fixture);
		return { systemRom: media.systemRom, cartridgeRom: program.layer.bytes,
			currentBlua32Media: program.sourceMedia, machineModel, fixture: program };
	}
	const snapshot = await ExecutionSourceSnapshot.capture(authoring, dirtyRecords, programSources, contextId, true);
	try {
		const sources = snapshot.sources;
		const installation = blua32MediaRequiresRebuild(sources) ? layoutBlua32MediaInstallation(sources,
			buildBlua32Media(sources, machineModel.ramBytes, prepareBlua32SourceBuildRequest(sources))) : undefined;
		return { systemRom: installation?.systemLayer?.bytes ?? sources.systemRom.bytes,
			cartridgeRom: installation?.cartridgeLayer?.bytes ?? sources.cartridge!.rom.bytes,
			currentBlua32Media: installation === undefined ? sources.currentBlua32Media : installation.sourceMedia, machineModel };
	} finally { snapshot.dispose(); }
}

/** One immutable source admission shared by fixture builds and ordinary execution. */
class ExecutionSourceSnapshot {
	private constructor(public readonly sources: RuntimeSourceState) {}
	public static async capture(authoring: RuntimeSourceState, dirtyRecords: ReadonlyMap<string, WorkspaceRecord>,
		programSources: readonly LuaTextModelSourceSnapshot[], contextId: string, includePrimary: boolean): Promise<ExecutionSourceSnapshot> {
		const context = authoring.catalog.getContext(contextId);
		if (context.previewRom === null) throw new Error(`Source context '${contextId}' has no admitted cartridge build inputs.`);
		if (context.systemContextId === null) throw new Error(`Source context '${contextId}' has no BIOS build binding.`);
		const system = authoring.catalog.getContext(context.systemContextId);
		if (system.previewRom === null) throw new Error(`BIOS context '${system.id}' has no admitted build inputs.`);
		const snapshot = new ExecutionSourceSnapshot(createRuntimeSourceState({ ...system.previewRom, id: 'system' },
			includePrimary ? { ...context.previewRom, id: 'cart' } : null,
			{ catalog: authoring.catalog.fork(), systemContextId: system.id, cartridgeContextId: includePrimary ? contextId : null }));
		try {
			await applyAllWorkspaceSourceOverrides(snapshot.sources.catalog, new Map(dirtyRecords));
			applyLuaTextModelSources(snapshot.sources.catalog, programSources);
			return snapshot;
		} catch (error) { snapshot.dispose(); throw error; }
	}
	public dispose(): void {
		for (const context of this.sources.catalog.contexts.values()) releaseWorkspaceSourceOverrides(context.luaSources);
		this.sources.catalog.dispose();
	}
}

/** Capture an authored compiler namespace separately from its packaged asset bytes. */
export async function buildFixtureMedia(
	authoring: RuntimeSourceState,
	dirtyRecords: ReadonlyMap<string, WorkspaceRecord>,
	programSources: readonly LuaTextModelSourceSnapshot[],
	contextId: string,
	machineModel: MachineModelSpec,
): Promise<FixtureMedia> {
	// The cartridge image is compiled once, below, with the selected fixture.
	// Only the BIOS participates in dependency builds.
	const snapshot = await ExecutionSourceSnapshot.capture(authoring, dirtyRecords, programSources, contextId, false);
	const sources = snapshot.sources, context = sources.catalog.getContext(contextId);
	try {
		const primaryRom = context.previewRom!.bytes;
		const primaryImage = loadBlua32ToolingImage(context.previewRom!, CART_ROM_BASE, context.previewRom!.index.symbols,
			sources.currentBlua32Media.system!.biosImports.base)!;
		let system: Pick<typeof sources.systemRom, 'bytes' | 'index'> = sources.systemRom;
		if (blua32MediaRequiresRebuild(sources)) {
			const media = layoutBlua32MediaInstallation(sources, buildBlua32Media(sources,
				machineModel.ramBytes, prepareBlua32SourceBuildRequest(sources)));
			if (media.systemLayer !== null) system = media.systemLayer;
		}
		const registry = sources.catalog.getContext(contextId).luaSources;
		const modules = new Map<string, TestCartridgeSourceInput>();
		for (const record of registry.records) if (!record.generated) modules.set(record.module_path, {
			assetId: record.resid, sourceFilePath: record.normalized_source_path, updateTimestamp: record.update_timestamp,
			displayPath: record.source_path, content: { kind: 'text', text: readWorkspaceLuaSourceText(registry, record) },
		});
		const entry = registry.path2lua[registry.entrySourcePath];
		return { systemRom: system.bytes, systemIndex: system.index, cartridgeIndex: context.previewRom!.index, cartridgeRom: primaryRom, sourceContexts: [sources.systemContextId, contextId],
			sourceSelection: { kind: 'authored', entryModulePath: entry?.module_path, modules },
			machineModel, optLevel: primaryImage.symbols!.metadata.optLevel };
	} finally { snapshot.dispose(); }
}
