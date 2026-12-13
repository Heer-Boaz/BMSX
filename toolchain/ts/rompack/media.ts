import {
	buildCartridgeToolingLayer,
	buildSystemToolingLayer,
	type RomToolingLayer,
} from './loader';
import {
	parseCartridgePackage,
	parseSystemRomImage,
} from '../../../machine/ts/rompack/image';

export type RomToolingMedia = {
	system: RomToolingLayer<'system'>;
	cartridge: RomToolingLayer<'cart'> | null;
};

export async function loadRomToolingMedia(
	systemRom: Uint8Array,
	cartridgeRom: Uint8Array | null,
): Promise<RomToolingMedia> {
	const [system, cartridge] = await Promise.all([
		buildSystemToolingLayer(parseSystemRomImage(systemRom)),
		cartridgeRom ? buildCartridgeToolingLayer(parseCartridgePackage(cartridgeRom)) : null,
	]);
	return { system, cartridge };
}
