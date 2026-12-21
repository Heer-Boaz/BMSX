import type { RomToolingLayer } from 'cartlib/tools/loader';
import { ROM_GENERATED_MODULE_PATHS } from 'bmsx-sdk/toolchain/ts/rompack/generated_modules';
import type { WorkspaceSourceContext } from '../workspace/source_catalog';
import { readWorkspaceLuaSourceText } from '../workspace/files';
import type { CartridgeIndex } from 'cartlib/tools/assets';
import type { MachineModelSpec } from 'bmsx-spec/bmsx/model';
import type { ScenarioTestSource } from 'bmsx-sdk/toolchain/ts/rompack/scenario_test';
import { buildTestCartridge, type BuiltTestCartridge, type TestCartridgeSourceInput, type TestCartridgeSources } from './test_cartridge';
import { createBlua32SourceImage, createBlua32SystemImage, type Blua32InstalledMedia } from '../runtime/sources';

export type FixtureMedia = TestCartridgeSources & {
	readonly systemRom: Uint8Array;
	readonly systemIndex: CartridgeIndex;
	readonly cartridgeIndex: CartridgeIndex;
	readonly cartridgeRom: Uint8Array;
	/** Source admission of the derived cartridge image. */
	readonly sourceContextId: string;
	readonly machineModel: MachineModelSpec;
	readonly optLevel: 0 | 1 | 2 | 3;
};

/** Both the CLI and Studio link tests from a workspace snapshot, never the game index alone. */
export function captureFixtureMedia(system: RomToolingLayer<'system'>, context: WorkspaceSourceContext, machineModel: MachineModelSpec): FixtureMedia {
	const cart = context.previewRom!, registry = context.luaSources;
	const modules = new Map<string, TestCartridgeSourceInput>();
	for (const record of registry.records) if (!ROM_GENERATED_MODULE_PATHS.includes(record.module_path)) modules.set(record.module_path, {
		assetId: record.resid, sourceFilePath: record.normalized_source_path, updateTimestamp: record.update_timestamp,
		displayPath: record.source_path, source: readWorkspaceLuaSourceText(registry, record),
	});
	return { systemRom: system.bytes, systemIndex: system.index, cartridgeIndex: cart.index, cartridgeRom: cart.bytes,
		sourceContextId: context.id, entryModulePath: registry.path2lua[registry.entrySourcePath]?.module_path, modules,
		machineModel, optLevel: cart.index.symbols!.metadata.optLevel };
}

/** A derived program retains its own source provenance, never authoring-slot aliases. */
export type BuiltFixtureProgram = BuiltTestCartridge & { readonly sourceMedia: Blua32InstalledMedia };

export async function buildFixtureProgram(media: FixtureMedia, test: ScenarioTestSource): Promise<BuiltFixtureProgram> {
	const program = await buildTestCartridge({ ...media, cartridge: media.cartridgeRom,
		ramByteCount: media.machineModel.ramBytes, test });
	const [system, cartridge] = program.debugImages;
	return { ...program, sourceMedia: {
		system: createBlua32SystemImage(system.image.layout, system.image.symbols, system.biosImports),
		cartridge: createBlua32SourceImage(cartridge.image.layout, cartridge.image.symbols, cartridge.sources, media.sourceContextId),
	} };
}
