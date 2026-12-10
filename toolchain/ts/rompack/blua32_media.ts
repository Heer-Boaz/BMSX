import {
	BLUA32_SYSTEM_IMAGE_BASE,
	decodeBlua32RomImage,
	blua32FunctionIndexAtAddress,
	type Blua32ImageBase,
	type Blua32ImageLayout,
} from './blua32_image';
import {
	BLUA32_SYMBOLS_IMAGE_ID,
	decodeBlua32SymbolsImage,
	blua32SourceRangeAtPc,
	type Blua32SymbolsImage,
} from './blua32_symbols';
import type { ExecutionDomainId } from '../../../machine/ts/spec/blua32/execution_domain';
import type { RomImage } from '../../../machine/ts/rompack/image';
import { decodeRomToc, type RomTocEntry } from '../../../machine/ts/rompack/toc';

export type Blua32ToolingImage = {
	readonly layout: Blua32ImageLayout;
	readonly symbols: Blua32SymbolsImage | null;
};

export type Blua32ToolingMedia = {
	readonly system: Blua32ToolingImage | null;
	readonly cartridge: Blua32ToolingImage | null;
};

/**
 * Omitted entries decode the ROM TOC; supplied entries (including empty) are
 * authoritative. A cart image decodes against the base it was linked against:
 * its BIOS, or the machine of a Hot Resume.
 */
export function loadBlua32ToolingImage(
	rom: RomImage,
	romBaseAddress: number,
	tocEntries: readonly RomTocEntry[] | undefined = undefined,
	base: Blua32ImageBase = BLUA32_SYSTEM_IMAGE_BASE,
): Blua32ToolingImage | null {
	const layout = decodeBlua32RomImage(rom.bytes, romBaseAddress, base);
	if (!layout) {
		return null;
	}
	const entries = tocEntries === undefined ? decodeRomToc(rom.bytes.subarray(
		rom.header.tocOffset,
		rom.header.tocOffset + rom.header.tocLength,
	)).entries : tocEntries;
	let symbols: Blua32SymbolsImage | null = null;
	for (let index = 0; index < entries.length; index += 1) {
		const entry = entries[index];
		if (entry.resid === BLUA32_SYMBOLS_IMAGE_ID) {
			symbols = decodeBlua32SymbolsImage(rom.bytes.subarray(entry.start!, entry.end!));
			break;
		}
	}
	return { layout, symbols };
}

/** The reset thunk carries the selected entry chunk's source range, including in derived builds. */
export function blua32StartupSourcePath(
	image: Blua32ToolingImage | null,
	startupFunctionAddress: number,
): string | undefined {
	if (image === null || image.symbols === null) return undefined;
	const fn = image.layout.functions[blua32FunctionIndexAtAddress(image.layout, startupFunctionAddress)];
	return blua32SourceRangeAtPc(image.symbols, image.layout.header.textAddress, fn.codeAddress)!.path;
}

export function blua32ToolingImageForDomain(
	media: Blua32ToolingMedia,
	executionDomainId: ExecutionDomainId,
): Blua32ToolingImage | null {
	return executionDomainId === -1 ? media.system : media.cartridge;
}
