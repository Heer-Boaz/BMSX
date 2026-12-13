
export const SYSTEM_ROM_NAME = 'bmsx-bios';

/** Build-time program budget, not a file offset at which assets must begin. */
export const SYSTEM_BLUA32_IMAGE_LIMIT = 0x00400000;

/** The const modules a cart may require from the BIOS, published by path in the
 * system image's module table. Being const, in ROM and public are independent:
 * any other BIOS module stays private to BIOS code. */
export const BIOS_PUBLIC_MODULES: readonly string[] = [
	'compiler/api',
	'coroutine',
	'gpu/system_vram_region',
	'gpu/system_glyphs',
	'math',
	'math/sin',
	'os',
	'string',
	'string/float/decode',
	'table',
	'utf8',
];

/** The const module whose table holds the methods of every string value
 * (lstrlib.c createmetatable: the string metatable's __index). */
export const BIOS_STRING_INDEX_MODULE = 'string';

export function assertSystemBlua32ImageFits(imageEndOffset: number): void {
	if (imageEndOffset > SYSTEM_BLUA32_IMAGE_LIMIT) {
		throw new Error(
			`System BLua32 image ends at ROM offset 0x${imageEndOffset.toString(16)}, `
			+ `beyond the program budget at 0x${SYSTEM_BLUA32_IMAGE_LIMIT.toString(16)}.`,
		);
	}
}
