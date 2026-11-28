import { readLE32 } from '../../../machine/ts/common/endian';
import type { ProgramFunctionSymbol } from '../lua/compiler/program';
import { BIOS_FUNCTION_EXPORTS } from './system';
import { BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET } from '../../../machine/ts/spec/bmsx/rom_header';
import {
	BLUA32_FUNCTION_RECORD_SIZE,
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_IMAGE_BSS_ADDRESS_OFFSET,
	BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET,
} from '../../../machine/ts/spec/blua32/image_format';

export type Blua32BiosFunctionExport = Readonly<ProgramFunctionSymbol>;

export type Blua32BiosFunctionImport = Readonly<ProgramFunctionSymbol> & {
	readonly functionAddress: number;
	readonly codeAddress?: number;
};

export type Blua32BiosImports = {
	readonly cartridgeStaticRamBase: number;
	readonly functions: ReadonlyArray<Blua32BiosFunctionImport>;
};

/** Resolve the public BIOS slots and RAM footprint from the mapped ROM bytes. */
export function readBlua32BiosImports(rom: Uint8Array): Blua32BiosImports {
	const imageOffset = readLE32(rom, BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET);
	const functionTableAddress = readLE32(rom, imageOffset + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET);
	const bssAddress = readLE32(rom, imageOffset + BLUA32_IMAGE_BSS_ADDRESS_OFFSET);
	const bssByteCount = readLE32(rom, imageOffset + BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET);
	return {
		cartridgeStaticRamBase: bssAddress + bssByteCount,
		functions: BIOS_FUNCTION_EXPORTS.map((symbol, slot) => {
			const functionAddress = functionTableAddress + slot * BLUA32_FUNCTION_RECORD_SIZE;
			if (symbol.softwareResults === undefined) return { ...symbol, functionAddress };
			return {
				...symbol,
				functionAddress,
				codeAddress: readLE32(rom, functionAddress + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET),
				softwareWidth: readLE32(rom, functionAddress + BLUA32_FUNCTION_MAX_STACK_OFFSET),
			};
		}),
	};
}
