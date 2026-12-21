import { releaseWorkspaceSourceOverrides } from '../../../workspace/cache';
import { createRuntimeSourceState, type RuntimeSourceState } from '../../../runtime/sources';
import { blua32MediaRequiresRebuild, buildBlua32Media, layoutBlua32MediaInstallation } from '../../../runtime/lua_pipeline';
import { applyAllWorkspaceSourceOverrides, applyLuaTextModelSources } from '../../../workspace/workspace';
import type { LuaTextModelSourceSnapshot } from '../working_copy/lua_sources';
import type { WorkspaceRecord } from '../../../workspace/records';
import { buildFixtureProgram, captureFixtureMedia, type BuiltFixtureProgram, type FixtureMedia } from '../../../testing/fixture_media';
import type { ScenarioTestSource } from 'bmsx-sdk/toolchain/ts/rompack/scenario_test';
import type { MachineModelSpec } from 'bmsx-spec/bmsx/model';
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
			buildBlua32Media(sources, machineModel.ramBytes)) : undefined;
		return { systemRom: sources.systemRom.bytes,
			cartridgeRom: installation?.cartridgeLayer.bytes ?? sources.cartridge!.rom.bytes,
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
		const snapshot = new ExecutionSourceSnapshot(createRuntimeSourceState(authoring.systemRom,
			includePrimary ? { ...context.previewRom, id: 'cart' } : null,
			{ catalog: authoring.catalog.fork(), cartridgeContextId: includePrimary ? contextId : null }));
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
	const snapshot = await ExecutionSourceSnapshot.capture(authoring, dirtyRecords, programSources, contextId, false);
	try {
		return captureFixtureMedia(snapshot.sources.systemRom, snapshot.sources.catalog.getContext(contextId), machineModel);
	} finally { snapshot.dispose(); }
}
