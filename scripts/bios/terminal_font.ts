import type { ImageResource, Resource } from 'cartlib/tools/resource_types';
import { GX_SYSTEM_TEXTURE_X, GX_SYSTEM_TEXTURE_Y } from './system_texture';

export const BIOS_TERMINAL_GLYPHS_ASSET_ID = 'bios_terminal_glyphs';

const GLYPH_WIDTH = 4;
const GLYPH_HEIGHT = 6;
const GLYPH_WORD_COUNT = 256;
// Printable ASCII, and the arrows up, down, right and left where code page 437 has them.
const GLYPH_RANGES = [[0x18, 0x1b], [0x20, 0x7e]] as const;
const GLYPH_RESOURCE_PATTERN = /^tiny_3b_font_code_0x([0-9a-f]{2})$/;

export function buildBiosTerminalGlyphTable(resources: readonly Resource[]): Buffer {
	const images: Array<ImageResource | undefined> = new Array(GLYPH_WORD_COUNT);
	for (let index = 0; index < resources.length; index += 1) {
		const resource = resources[index];
		if (resource.type !== 'image') {
			continue;
		}
		const match = GLYPH_RESOURCE_PATTERN.exec(resource.name);
		if (!match) {
			continue;
		}
		const codepoint = parseInt(match[1], 16);
		if (images[codepoint]) {
			throw new Error(`[RomPacker] BIOS terminal glyph 0x${match[1]} is defined more than once.`);
		}
		images[codepoint] = resource;
	}

	const output = Buffer.alloc(GLYPH_WORD_COUNT * 4);
	for (const [first, last] of GLYPH_RANGES) {
		for (let codepoint = first; codepoint <= last; codepoint += 1) {
			const resource = images[codepoint];
			if (!resource || !resource.img) {
				throw new Error(`[RomPacker] BIOS terminal glyph 0x${codepoint.toString(16)} is missing.`);
			}
			if (resource.img.width !== GLYPH_WIDTH || resource.img.height !== GLYPH_HEIGHT) {
				throw new Error(`[RomPacker] BIOS terminal glyph '${resource.name}' must be ${GLYPH_WIDTH}x${GLYPH_HEIGHT}.`);
			}
			output.writeUInt32LE((GX_SYSTEM_TEXTURE_X + resource.textureU!) | ((GX_SYSTEM_TEXTURE_Y + resource.textureV!) << 16), codepoint << 2);
		}
	}
	return output;
}
