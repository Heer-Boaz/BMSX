import { GX_GPU_TEXTURE_MODE_DIRECT16, GX_GPU_TEXTURE_MODE_PALETTE8 } from '../../../machine/ts/spec/gx/gp0';
import type { RomAssetSymbol } from './asset_symbols';
import { gxImageBlitCommand, gxImagePage, gxImageUv } from './gp0_encode';

type Page = { name: string; x: number; y: number; row: number };
type Texture = { symbol: RomAssetSymbol; pages: Map<number, Page> };

/** Emit typed storage declarations for GX image records. No directory is installed in guest RAM.
 * A page belongs to its texture, not to the physical VRAM slot it currently occupies.
 */
export function emitGxRecords(symbols: readonly RomAssetSymbol[], lines: string[]): void {
	const textures = new Map<string, Texture>();
	const fixed = new Map<number, Page>();
	for (const symbol of symbols) {
		if (symbol.texture) textures.set(symbol.assetId, { symbol, pages: new Map() });
	}
	const records: string[] = [];
	for (const symbol of symbols) {
		const meta = symbol.image;
		if (!meta) continue;
		const texture = meta.gx_atlas_id === undefined ? undefined : textures.get(meta.gx_atlas_id);
		if (meta.gx_atlas_id !== undefined && !texture) {
			throw new Error(`Image '${symbol.assetId}' requires texture '${meta.gx_atlas_id}'.`);
		}
		const pages = texture ? texture.pages : fixed;
		const owner = texture ? texture.symbol.name : 'fixed';
		const pageAt = (x: number, y: number): string => {
			const row = texture?.symbol.texture!.mode === GX_GPU_TEXTURE_MODE_PALETTE8 ? meta.gx_clut_row! : 0;
			const key = (x >> 8) | ((y >> 8) << 8) | (row << 16);
			let page = pages.get(key);
			if (!page) {
				page = { name: `page_${owner}_${pages.size}`, x: x & ~255, y: y & ~255, row };
				pages.set(key, page);
			}
			return page.name;
		};
		const name = symbol.imageName!;
		const ref = texture ? `desc_${owner}` : '0';
		// gx_image: texture, live page, blit command, extent, collision,
		// split list, four UV halves. A split child appends its local XY.
		const rect = (u: number, v: number, w: number, h: number, collision: string): string => {
			const right = u + w - 1, bottom = v + h - 1;
			const topUv = gxImageUv(u, v) | (gxImageUv(right, v) << 16);
			const bottomUv = gxImageUv(u, bottom) | (gxImageUv(right, bottom) << 16);
			return `${ref}, ${pageAt(u, v)}, ${gxImageBlitCommand(w, h)}, ${w | (h << 16)}, ${collision}, 0, 0x${(topUv >>> 0).toString(16)}, 0x${(bottomUv >>> 0).toString(16)}`;
		};
		const collision = `assets.${symbol.name}_addr`;
		const tiles = meta.gx_page_tiles;
		if (tiles) {
			records.push(`rodata tiles_${name}: word[] = { ${tiles.length},`);
			for (const tile of tiles) {
				records.push(`\t${rect(tile.u, tile.v, tile.w, tile.h, '0')}, ${tile.x | (tile.y << 16)},`);
			}
			records.push('}', `rodata ${name}: word[] = { ${ref}, 0, 0, ${meta.width | (meta.height << 16)}, ${collision}, tiles_${name}, 0, 0 }`);
		} else {
			const x = texture ? meta.texture_u : meta.gx_source_x!;
			const y = texture ? meta.texture_v : meta.gx_source_y!;
			records.push(`rodata ${name}: word[] = { ${rect(x, y, meta.width, meta.height, collision)} }`);
		}
		records.push(`assets.${name}_addr = ${name}`);
	}
	for (const page of fixed.values()) {
		lines.push(`rodata ${page.name}: word[] = { ${gxImagePage(GX_GPU_TEXTURE_MODE_DIRECT16, page.x, page.y)}, 0 }`);
	}
	for (const { symbol, pages } of textures.values()) {
		const name = symbol.name, meta = symbol.texture!;
		for (const page of pages.values()) {
			lines.push(`data ${page.name}: word[2] = { ${gxImagePage(meta.mode, page.x, page.y)}, 0 }`);
		}
		lines.push(`rodata desc_${name}: word[] = {`,
			`\tassets.${name}_addr, ${symbol.byteLength >>> 2}, ${meta.mode}, ${meta.word_width}, ${meta.height},`,
			`\t${meta.texture_word_count}, ${meta.clut_word_count}, ${pages.size},`);
		for (const page of pages.values()) lines.push(`\t${page.name}, ${page.x}, ${page.y},`);
		// Keep the placement list (page, x, y) identical for every mode.
		// Only indexed 8-bit textures carry per-image palette rows.
		if (meta.mode === GX_GPU_TEXTURE_MODE_PALETTE8) {
			for (const page of pages.values()) lines.push(`\t${page.row},`);
		}
		lines.push('}', `assets.${name} = desc_${name}`);
	}
	for (const line of records) lines.push(line);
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
