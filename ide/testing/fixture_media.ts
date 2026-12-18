import type { CartridgeIndex } from '../../toolchain/ts/rompack/assets';
import type { MachineModelSpec } from '../../machine/ts/spec/bmsx/model';
import type { ScenarioTestSource } from '../../toolchain/ts/rompack/scenario_test';
import { buildTestCartridge, type BuiltTestCartridge, type TestCartridgeSourceSelection } from '../../toolchain/ts/rompack/test_cartridge';
import { createBlua32SourceImage, createBlua32SystemImage, type Blua32InstalledMedia } from '../runtime/sources';

export type FixtureMedia = {
	readonly sourceSelection: TestCartridgeSourceSelection;
	readonly systemRom: Uint8Array;
	readonly systemIndex: CartridgeIndex;
	readonly cartridgeIndex: CartridgeIndex;
	readonly cartridgeRom: Uint8Array;
	/** Source admission of the derived cartridge image. */
	readonly sourceContextId: string;
	readonly machineModel: MachineModelSpec;
	readonly optLevel: 0 | 1 | 2 | 3;
};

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
