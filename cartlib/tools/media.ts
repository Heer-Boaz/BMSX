import {
	buildCartridgeToolingLayer, loadRomAssetList,
	buildSystemToolingLayer,
	type RomToolingLayer,
} from './loader';
import {
	parseCartridgePackage,
	parseSystemRomImage,
} from '../../machine/ts/rompack/image';

export type RomToolingMedia = {
	system: RomToolingLayer<'system'>;
	cartridge: RomToolingLayer<'cart'> | null;
};

/** A build's files besides its ROMs: each index, and the cart's `resources.bin` when cartlib's build made it. */
export type RomBuildFiles = { system: Uint8Array; cartridge: Uint8Array | null; resources: Uint8Array | null };

export async function loadRomToolingMedia(
	systemRom: Uint8Array,
	cartridgeRom: Uint8Array | null,
	files: RomBuildFiles,
): Promise<RomToolingMedia> {
	const cart = cartridgeRom === null ? null : parseCartridgePackage(cartridgeRom);
	const [system, cartridge] = await Promise.all([
		loadRomAssetList(systemRom, 'system', files.system, null).then(index =>
			buildSystemToolingLayer(parseSystemRomImage(systemRom), { ...index, cart_manifest: null })),
		cart === null ? null : loadRomAssetList(cart.bytes, 'cart', files.cartridge!, files.resources).then(index =>
			buildCartridgeToolingLayer(cart, { ...index, cart_manifest: cart.manifest })),
	]);
	return { system, cartridge };
}
