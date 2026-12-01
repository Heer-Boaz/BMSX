import { readLE32 } from '../../../machine/ts/common/endian';
import { SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { decodeBlua32RomImage } from './blua32_image';
import { bindBlua32ImageContracts, type Blua32RecordTypeImport, type Blua32SignatureImport } from './blua32_type_metadata';
import { blua32ContractClosure } from './blua32_signature_contracts';
import type { ProgramSignature } from '../lua/compiler/signature';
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
	readonly signatureAddress: number;
	readonly signature: ProgramSignature;
	readonly codeAddress?: number;
};

export type Blua32BiosImports = {
	readonly cartridgeStaticRamBase: number;
	readonly functions: ReadonlyArray<Blua32BiosFunctionImport>;
	readonly recordTypes: readonly Blua32RecordTypeImport[];
	readonly signatures: readonly Blua32SignatureImport[];
};

/** Resolve the public BIOS slots and RAM footprint from the mapped ROM bytes. */
export function readBlua32BiosImports(rom: Uint8Array): Blua32BiosImports {
	const image = decodeBlua32RomImage(rom, SYSTEM_ROM_BASE, -1);
	if (image === null) throw new Error('BIOS imports require a current BLua32 image.');
	const bound = bindBlua32ImageContracts(image, []), records = bound.types;
	const signaturesByAddress = new Map(bound.signatures.map(entry => [entry.address, entry]));
	const signaturesByName = new Map(bound.signatures.map(entry => [entry.signature.name, entry]));
	const byName = new Map(records.map(entry => [entry.type.name, entry]));
	const closure = blua32ContractClosure(records.map(entry => entry.type), bound.signatures.map(entry => entry.signature),
		[...records.filter(entry => entry.type.exported).map(entry => entry.type.name), ...BIOS_FUNCTION_EXPORTS.map((_symbol, slot) => signaturesByAddress.get(image.functions[slot].signatureAddress)!.signature.name)]);
	const imageOffset = readLE32(rom, BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET);
	const functionTableAddress = readLE32(rom, imageOffset + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET);
	const bssAddress = readLE32(rom, imageOffset + BLUA32_IMAGE_BSS_ADDRESS_OFFSET);
	const bssByteCount = readLE32(rom, imageOffset + BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET);
	return {
		cartridgeStaticRamBase: bssAddress + bssByteCount,
		recordTypes: closure.types.map(type => byName.get(type.name)!),
		signatures: closure.signatures.map(signature => signaturesByName.get(signature.name)!),
		functions: BIOS_FUNCTION_EXPORTS.map((symbol, slot) => {
			const functionAddress = functionTableAddress + slot * BLUA32_FUNCTION_RECORD_SIZE;
			const signatureAddress = image.functions[slot].signatureAddress, signature = signaturesByAddress.get(signatureAddress)!.signature;
			if (symbol.softwareResults === undefined) return { ...symbol, functionAddress, signatureAddress, signature };
			return {
				...symbol,
				functionAddress, signatureAddress, signature,
				codeAddress: readLE32(rom, functionAddress + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET),
				softwareWidth: readLE32(rom, functionAddress + BLUA32_FUNCTION_MAX_STACK_OFFSET),
			};
		}),
	};
}
