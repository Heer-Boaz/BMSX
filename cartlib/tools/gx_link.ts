import { writeLE32 } from '../../machine/ts/common/endian';
import { GX_GPU_TEXTURE_MODE_DIRECT16, GX_GPU_TEXTURE_MODE_PALETTE8 } from '../../machine/ts/spec/gx/gp0';
import type { ProgramDataObject, ProgramObjectDataSection, ProgramStorageReloc } from '../../toolchain/ts/lua/compiler/program_object';
import { romAssetSymbolName } from './asset_symbols';
import type { RomAsset } from './assets';
import { gxImageBlitCommand, gxImagePage, gxImageUv } from './gp0_encode';

// The records cartlib reads: gx_image (cartlib/gx/gp0.lua), gx_texture and
// gx_page_placement (cartlib/gx/atlas.lua). An image's symbol names its
// gx_image record, a texture's its gx_texture record.
type Section = { bytes: number; symbols: ProgramObjectDataSection['symbols']; words: [offset: number, value: number][]; blobs: [offset: number, bytes: Uint8Array][] };
type Ref = { section: Section; symbol: number };
type Word = number | Ref;
type Page = { x: number; y: number; row: number; ref: Ref | null };
type Texture = { asset: RomAsset; pages: Map<number, Page>; payload: Ref | null; desc: Ref | null };

function reserve(section: Section, name: string, byteCount: number): Ref {
	const offset = (section.bytes + 3) & ~3;
	section.bytes = offset + byteCount;
	section.symbols.push({ name, offset, byteCount, alignment: 4 });
	return { section, symbol: section.symbols.length - 1 };
}

/** One object holding every GX image and texture of a ROM: payloads and records in rodata, texture pages in data
 * (a page records the VRAM slot its texture occupies). None without images. A page belongs to its texture, not to
 * the physical VRAM slot it currently occupies. */
export function buildGxDataObjects(assets: readonly RomAsset[]): ProgramDataObject[] {
	const rodata: Section = { bytes: 0, symbols: [], words: [], blobs: [] };
	const data: Section = { bytes: 0, symbols: [], words: [], blobs: [] };
	const relocs: ProgramStorageReloc[] = [];
	const textures = new Map<string, Texture>();
	const fixed = new Map<number, Page>();
	const images: { asset: RomAsset; texture: Texture | undefined; rects: { page: Page; words: number[]; xy: number }[] }[] = [];
	for (const asset of assets) if (asset.type === 'texture') textures.set(asset.resid, { asset, pages: new Map(), payload: null, desc: null });
	for (const asset of assets) {
		if (asset.type !== 'image') continue;
		const meta = asset.imgmeta!;
		const texture = meta.gx_atlas_id === undefined ? undefined : textures.get(meta.gx_atlas_id);
		if (meta.gx_atlas_id !== undefined && !texture) throw new Error(`Image '${asset.resid}' requires texture '${meta.gx_atlas_id}'.`);
		const pages = texture ? texture.pages : fixed;
		const row = texture?.asset.texturemeta!.mode === GX_GPU_TEXTURE_MODE_PALETTE8 ? meta.gx_clut_row! : 0;
		// blit command, extent and four UV halves of one rectangle.
		const rect = (u: number, v: number, w: number, h: number, xy: number) => {
			const key = (u >> 8) | ((v >> 8) << 8) | (row << 16);
			let page = pages.get(key);
			if (!page) pages.set(key, page = { x: u & ~255, y: v & ~255, row, ref: null });
			const right = u + w - 1, bottom = v + h - 1;
			return { page, xy, words: [gxImageBlitCommand(w, h), w | (h << 16),
				gxImageUv(u, v) | (gxImageUv(right, v) << 16), gxImageUv(u, bottom) | (gxImageUv(right, bottom) << 16)] };
		};
		const tiles = meta.gx_page_tiles;
		images.push({ asset, texture, rects: tiles
			? tiles.map(tile => rect(tile.u, tile.v, tile.w, tile.h, tile.x | (tile.y << 16)))
			: [rect(texture ? meta.texture_u : meta.gx_source_x!, texture ? meta.texture_v : meta.gx_source_y!, meta.width, meta.height, 0)] });
	}
	if (images.length === 0 && textures.size === 0) return [];
	let fixedCount = 0;
	for (const page of fixed.values()) page.ref = reserve(rodata, `gx.page${fixedCount++}`, 8);
	for (const texture of textures.values()) {
		const name = romAssetSymbolName('texture', texture.asset.resid), meta = texture.asset.texturemeta!;
		texture.payload = reserve(rodata, name + '.payload', texture.asset.buffer!.byteLength);
		let index = 0;
		for (const page of texture.pages.values()) page.ref = reserve(data, `${name}.page${index++}`, 8);
		texture.desc = reserve(rodata, name, (8 + texture.pages.size * (meta.mode === GX_GPU_TEXTURE_MODE_PALETTE8 ? 4 : 3)) * 4);
	}
	const write = (at: Ref, values: readonly Word[]) => {
		const section = at.section, base = section.symbols[at.symbol].offset;
		for (let index = 0; index < values.length; index += 1) {
			const value = values[index], byteOffset = base + index * 4;
			if (typeof value === 'number') { section.words.push([byteOffset, value]); continue; }
			relocs.push({ kind: value.section === data ? 'data_addr' : 'rodata_addr', section: section === data ? '.data' : '.rodata',
				byteOffset, symbolIndex: value.symbol, addend: 0 });
		}
	};
	for (const page of fixed.values()) write(page.ref!, [gxImagePage(GX_GPU_TEXTURE_MODE_DIRECT16, page.x, page.y), 0]);
	for (const texture of textures.values()) {
		const meta = texture.asset.texturemeta!, buffer = texture.asset.buffer!;
		rodata.blobs.push([rodata.symbols[texture.payload!.symbol].offset, buffer]);
		const desc: Word[] = [texture.payload!, buffer.byteLength >>> 2, meta.mode, meta.word_width, meta.height,
			meta.texture_word_count, meta.clut_word_count, texture.pages.size];
		for (const page of texture.pages.values()) {
			write(page.ref!, [gxImagePage(meta.mode, page.x, page.y), 0]);
			desc.push(page.ref!, page.x, page.y);
		}
		// Keep the placement list (page, x, y) identical for every mode.
		// Only indexed 8-bit textures carry per-image palette rows.
		if (meta.mode === GX_GPU_TEXTURE_MODE_PALETTE8) for (const page of texture.pages.values()) desc.push(page.row);
		write(texture.desc!, desc);
	}
	for (const { asset, texture, rects } of images) {
		const name = romAssetSymbolName('image', asset.resid), meta = asset.imgmeta!;
		const ref: Word = texture ? texture.desc! : 0;
		let collision: Word = 0;
		if (asset.collision_bin_buffer) {
			const at = reserve(rodata, name + '.collision', asset.collision_bin_buffer.byteLength);
			rodata.blobs.push([rodata.symbols[at.symbol].offset, asset.collision_bin_buffer]);
			collision = at;
		}
		// gx_image: texture, live page, blit command, extent, collision, split list, two UV words.
		// A split child appends its local XY.
		const image = (rect: typeof rects[number], withCollision: Word): Word[] => [ref, rect.page.ref!, rect.words[0], rect.words[1], withCollision, 0, rect.words[2], rect.words[3]];
		if (meta.gx_page_tiles) {
			const tiles = reserve(rodata, name + '.tiles', 4 + rects.length * (GX_IMAGE_BYTES + 4));
			const words: Word[] = [rects.length];
			for (const rect of rects) words.push(...image(rect, 0), rect.xy);
			write(tiles, words);
			write(reserve(rodata, name, GX_IMAGE_BYTES), [ref, 0, 0, meta.width | (meta.height << 16), collision, tiles, 0, 0]);
		} else write(reserve(rodata, name, GX_IMAGE_BYTES), image(rects[0], collision));
	}
	const bytes = (section: Section): ProgramObjectDataSection => {
		const out = new Uint8Array((section.bytes + 3) & ~3);
		for (const [offset, value] of section.words) writeLE32(out, offset, value);
		for (const [offset, blob] of section.blobs) out.set(blob, offset);
		return { bytes: out, symbols: section.symbols };
	};
	return [{ rodata: bytes(rodata), data: bytes(data), storageRelocs: relocs }];
}

export const GX_IMAGE_SIZE_OFFSET = 12;
export const GX_IMAGE_TILES_OFFSET = 20;
export const GX_IMAGE_BYTES = 32;

/** Studio observes installed records, not the current workspace atlas or a
 * later VRAM placement. The placement list maps a page back to atlas space. */
export function readGxImage(memory: { readU32(address: number): number }, image: number) {
	const texture = memory.readU32(image), page = memory.readU32(image + 4);
	const size = memory.readU32(image + GX_IMAGE_SIZE_OFFSET), uv = memory.readU32(image + 24);
	let x = uv & 255, y = (uv >> 8) & 255;
	if (texture === 0) {
		const mode = memory.readU32(page);
		x += (mode & 15) << 6;
		y += ((mode & 16) << 4) | ((mode & 2048) >> 2);
	} else {
		const end = texture + 32 + memory.readU32(texture + 28) * 12;
		for (let entry = texture + 32; entry < end; entry += 12) {
			if (memory.readU32(entry) !== page) continue;
			x += memory.readU32(entry + 4);
			y += memory.readU32(entry + 8);
			break;
		}
	}
	return {
		x, y, width: size & 0xffff, height: size >>> 16,
		texture: texture === 0
			? { address: null, bytes: 0, decodedWords: 0, mode: GX_GPU_TEXTURE_MODE_DIRECT16, wordWidth: 0, height: 0 }
			: { address: memory.readU32(texture), bytes: memory.readU32(texture + 4) * 4,
				mode: memory.readU32(texture + 8), wordWidth: memory.readU32(texture + 12), height: memory.readU32(texture + 16),
				decodedWords: memory.readU32(texture + 20) + memory.readU32(texture + 24) },
	};
}
