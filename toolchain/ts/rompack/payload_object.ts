import type { ProgramDataObject, ProgramStorageSymbol } from '../lua/compiler/program_object';
import { assetIsRawPayload, romAssetSymbolName } from './asset_symbols';
import type { RomAsset } from './assets';

/** One rodata object holding a ROM's raw payloads (bins, raw data, collision shapes), each under its asset's name,
 * as `objcopy -I binary` would. None without payloads. */
export function buildPayloadDataObjects(assets: readonly RomAsset[]): ProgramDataObject[] {
	const symbols: ProgramStorageSymbol[] = [];
	const payloads: Uint8Array[] = [];
	let byteCount = 0;
	for (const asset of assets) {
		if (!assetIsRawPayload(asset)) continue;
		const buffer = asset.buffer!;
		byteCount = (byteCount + 3) & ~3;
		symbols.push({ name: romAssetSymbolName(asset.type, asset.resid), offset: byteCount, byteCount: buffer.byteLength, alignment: 4 });
		payloads.push(buffer);
		byteCount += buffer.byteLength;
	}
	if (symbols.length === 0) return [];
	const bytes = new Uint8Array((byteCount + 3) & ~3);
	for (let index = 0; index < symbols.length; index += 1) bytes.set(payloads[index], symbols[index].offset);
	return [{ rodata: { bytes, symbols }, data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: [] }];
}
