import { GX_GPU_TEXTURE_MODE_DIRECT16, GX_GPU_TEXTURE_MODE_PALETTE8 } from '../../machine/ts/spec/gx/gp0';
import type { RomAsset } from './assets';
import { GX_GPU_CPU_TO_VRAM_HEADER_BYTES } from './gp0_encode';
import { decodeGxTextureImage, decodeGxRegionInto, type GxDecodedImage } from './gx_texture_codec';
import { decodeImgDecStream } from './imgdec_codec';
import { GX_SYSTEM_TEXTURE_ASSET_ID } from '../../scripts/bios/system_texture';

/** Decoded atlas payloads owned by a reader of one immutable ROM image. */
export type RomTextureDecodeCache = Map<string, Uint8Array>;

/** Decode an image region or an entire texture from its physical ROM asset representation. */
export function decodeRomAssetImage(
	rom: Uint8Array,
	assets: readonly RomAsset[],
	asset: RomAsset,
	cache: RomTextureDecodeCache,
	view: 'asset' | 'atlas' = 'asset',
): GxDecodedImage {
	const image = asset.type === 'image' ? asset.imgmeta : undefined;
	const region = image === undefined || view === 'atlas' ? undefined : {
		width: image.width,
		height: image.height,
		textureU: image.texture_u,
		textureV: image.texture_v,
		clutRow: image.gx_clut_row,
	};
	if (image !== undefined && image.gx_atlas_id === undefined) {
		const systemTexture = assets.find(entry => entry.resid === GX_SYSTEM_TEXTURE_ASSET_ID)!;
		const uploadStart = systemTexture.start;
		const uploadSize = new DataView(rom.buffer, rom.byteOffset + uploadStart + 8, 4).getUint32(0, true);
		return decodeGxTextureImage(
			rom.subarray(uploadStart + GX_GPU_CPU_TO_VRAM_HEADER_BYTES, systemTexture.end),
			{ mode: GX_GPU_TEXTURE_MODE_DIRECT16, wordWidth: uploadSize & 0xffff, height: uploadSize >>> 16 },
			region,
		);
	}
	const texture = image === undefined ? asset : assets.find(entry => entry.resid === image.gx_atlas_id)!;
	let payload = cache.get(texture.resid);
	if (payload === undefined) {
		payload = decodeImgDecStream(rom, texture.texturemeta.texture_word_count + texture.texturemeta.clut_word_count, texture.start, texture.end - texture.start);
		cache.set(texture.resid, payload);
	}
	const metadata = texture.texturemeta;
	const shape = {
		mode: metadata.mode,
		wordWidth: metadata.word_width,
		height: metadata.height,
	};
	if (region !== undefined || shape.mode !== GX_GPU_TEXTURE_MODE_PALETTE8) {
		return decodeGxTextureImage(payload, shape, region);
	}
	// A shared preview is one bitmap, but the palette is selected by
	// each image, not by the first request that populated the cache.
	const width = shape.wordWidth * 2;
	const output = { width, height: shape.height, rgba: new Uint8Array(width * shape.height * 4) };
	for (const entry of assets) {
		const img = entry.imgmeta;
		if (img?.gx_atlas_id !== texture.resid) continue;
		decodeGxRegionInto(payload, shape, { width: img.width, height: img.height,
			textureU: img.texture_u, textureV: img.texture_v, clutRow: img.gx_clut_row },
			output, img.texture_u, img.texture_v);
	}
	return output;
}
