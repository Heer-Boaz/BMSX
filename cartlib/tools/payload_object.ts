import type { ProgramDataObject, ProgramStorageSymbol } from 'bmsx-sdk/toolchain/ts/lua/compiler/program_object';
import { assetIsRawPayload, romAssetSymbolName, romModelImagesSymbolName } from './asset_symbols';
import type { RomAsset } from './assets';

/** One rodata object holding a ROM's raw payloads (bins, raw data, collision shapes, models), each under its asset's name,
 * as `objcopy -I binary` would; a model's source images follow under their own name. None without payloads. */
export function buildPayloadDataObjects(assets: readonly RomAsset[]): ProgramDataObject[] {
	const symbols: ProgramStorageSymbol[] = [];
	const payloads: Uint8Array[] = [];
	let byteCount = 0;
	const add = (name: string, buffer: Uint8Array): void => {
		byteCount = (byteCount + 3) & ~3;
		symbols.push({ name, offset: byteCount, byteCount: buffer.byteLength, alignment: 4 });
		payloads.push(buffer);
		byteCount += buffer.byteLength;
	};
	for (const asset of assets) {
		if (!assetIsRawPayload(asset)) continue;
		add(romAssetSymbolName(asset.type, asset.resid), asset.buffer!);
		if (asset.model_texture_buffer !== undefined) add(romModelImagesSymbolName(asset.resid), asset.model_texture_buffer);
	}
	if (symbols.length === 0) return [];
	const bytes = new Uint8Array((byteCount + 3) & ~3);
	for (let index = 0; index < symbols.length; index += 1) bytes.set(payloads[index], symbols[index].offset);
	return [{ rodata: { bytes, symbols }, data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: [] }];
}
