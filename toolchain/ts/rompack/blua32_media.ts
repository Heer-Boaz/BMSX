import {
	BLUA32_SYSTEM_IMAGE_BASE,
	decodeBlua32RomImage,
	blua32FunctionIndexAtAddress,
	type Blua32ImageBase,
	type Blua32ImageLayout,
} from './blua32_image';
import {
	blua32SourceRangeAtPc,
	type Blua32SymbolsImage,
} from './blua32_symbols';
import type { ExecutionDomainId } from '../../../machine/ts/spec/blua32/execution_domain';
import type { RomImage } from '../../../machine/ts/rompack/image';
export type Blua32ToolingImage = {
	readonly layout: Blua32ImageLayout;
	readonly symbols: Blua32SymbolsImage | null;
};

export type Blua32ToolingMedia = {
	readonly system: Blua32ToolingImage | null;
	readonly cartridge: Blua32ToolingImage | null;
};

export function loadBlua32ToolingImage(
	rom: RomImage,
	romBaseAddress: number,
	symbols: Blua32SymbolsImage | undefined,
	base: Blua32ImageBase = BLUA32_SYSTEM_IMAGE_BASE,
): Blua32ToolingImage | null {
	const layout = decodeBlua32RomImage(rom.bytes, romBaseAddress, base);
	if (!layout) {
		return null;
	}
	return { layout, symbols: symbols === undefined ? null : symbols };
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
