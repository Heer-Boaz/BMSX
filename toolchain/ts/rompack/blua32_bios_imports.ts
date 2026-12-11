import { BIOS_FUNCTION_MODULE_PATHS } from '../../../machine/ts/spec/bmsx/bios';
import { SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { BLUA32_FUNCTION_RECORD_SIZE } from '../../../machine/ts/spec/blua32/image_format';
import { blua32ImageBase, decodeBlua32RomImage, type Blua32ConstGlobal, type Blua32ImageBase } from './blua32_image';
import type { ProgramFunctionValueConstant, ProgramRuntimeSymbols } from '../lua/compiler/program';

export type Blua32BiosFunctionExport = {
	readonly path: string;
	readonly exportPathKey: string;
};

export type Blua32BiosFunctionImport = {
	readonly path: string;
	readonly exportPathKey: string;
	readonly functionAddress: number;
};

export type Blua32BiosImports = {
	readonly cartridgeStaticRamBase: number;
	readonly functions: ReadonlyArray<Blua32BiosFunctionImport>;
	/** The BIOS `global<const>` names, with the function value each holds when a cart starts. */
	readonly constGlobals: ProgramRuntimeSymbols['constGlobals'];
	/** The BIOS Strings and bank names a cart links against. */
	readonly base: Blua32ImageBase;
};

/** Resolve the public BIOS slots, Strings, names and RAM footprint from the mapped ROM bytes. */
export function readBlua32BiosImports(rom: Uint8Array): Blua32BiosImports {
	const image = decodeBlua32RomImage(rom, SYSTEM_ROM_BASE)!;
	return {
		cartridgeStaticRamBase: image.header.bssAddress + image.header.bssByteCount,
		functions: BIOS_FUNCTION_MODULE_PATHS.map((path, slot) => ({
			path,
			exportPathKey: '',
			functionAddress: image.header.functionTableAddress + slot * BLUA32_FUNCTION_RECORD_SIZE,
		})),
		constGlobals: readConstGlobals(image.constGlobals),
		base: blua32ImageBase(image),
	};
}

// The system link writes a linked value only for a function value.
export function readConstGlobals(globals: ReadonlyArray<Blua32ConstGlobal>): ProgramRuntimeSymbols['constGlobals'] {
	const constGlobals: ProgramRuntimeSymbols['constGlobals'] = {};
	for (const { name, linked, value } of globals) {
		if (!linked) constGlobals[name] = null;
		else {
			const constant = value as ProgramFunctionValueConstant;
			constGlobals[name] = constant.kind === 'builtin' ? constant : { kind: 'system_function', address: constant.address };
		}
	}
	return constGlobals;
}
