import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { formatNumberAsHex } from 'bmsx-common/byte_hex_string';
export { formatNumberAsHex, formatByteSize } from 'bmsx-common/byte_hex_string';
import {
	type Blua32ImageBase,
	type Blua32ImageLayout,
} from '../../toolchain/ts/rompack/blua32_image';
import {
	type Blua32SymbolsImage,
} from '../../toolchain/ts/rompack/blua32_symbols';
import {
	describeBlua32InstructionAtPc,
	formatSourceSnippet,
} from '../../toolchain/ts/rompack/disassembler';
import {
	INSTRUCTION_BYTES,
} from 'bmsx-spec/blua32/instruction_format';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import {
	CART_ROM_BASE,
	SYSTEM_ROM_BASE,
} from 'bmsx-spec/bmsx/memory_map';
import {
	type CartRomHeader,
} from 'bmsx-spec/rompack/format';
import type { CartManifest } from 'bmsx-spec/rompack/manifest';
import { cartButtonNames } from '../../toolchain/ts/rompack/cart_manifest';
import type { RomBuildIndex } from '../../toolchain/ts/rompack/rom_index';

/** A ROM with its own build's index, and the BIOS base its image links against. */
export type InspectedRom = {
	readonly rombin: Uint8Array;
	readonly header: CartRomHeader;
	readonly imageBase: Blua32ImageBase;
	/** The build's index beside the ROM; null when the ROM is inspected alone. */
	readonly index: RomBuildIndex | null;
	readonly symbols: Blua32SymbolsImage | undefined;
	readonly manifest: CartManifest | null;
};

/** The manifest, with the project its build names when the index is there. */
export function manifestDescription(rom: InspectedRom): string {
	const manifest = rom.manifest === null ? null : { ...rom.manifest, buttons: cartButtonNames(rom.manifest.buttons) };
	return JSON.stringify(rom.index === null ? { manifest } : { project_root_path: rom.index.projectRootPath, manifest }, null, 2);
}

function luaSourceLookup(index: RomBuildIndex): Map<string, string> {
	const sources = new Map<string, string>();
	for (const source of index.sources) sources.set(toLuaModulePath(source.source_path), source.src);
	return sources;
}

export type InspectedBlua32Image = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage | null;
	sourceTextByPath: ReadonlyMap<string, string> | null;
	missingSourcePaths: string[];
};

export function loadBlua32Image(rom: InspectedRom): InspectedBlua32Image {
	const { rombin, header } = rom;
	if (header.blua32ImageByteCount === 0) throw new Error('ROM has no BLua32 executable image.');
	const romBaseAddress = header.blua32StartupFunctionAddress < CART_ROM_BASE ? SYSTEM_ROM_BASE : CART_ROM_BASE;
	const { layout: image, symbols } = loadBlua32ToolingImage({ bytes: rombin, header }, romBaseAddress, rom.symbols, rom.imageBase)!;
	// Symbols come from the index.
	const sourceMap = symbols ? luaSourceLookup(rom.index!) : null;
	const missingSourcePaths = new Set<string>();
	if (symbols && sourceMap && sourceMap.size > 0) {
		for (const range of symbols.metadata.debugRanges) {
			if (range !== null && !sourceMap.has(range.path)) missingSourcePaths.add(range.path);
		}
	}
	return { image, symbols, sourceTextByPath: sourceMap, missingSourcePaths: Array.from(missingSourcePaths.values()).sort() };
}

export function disassembleBlua32Image(
	image: Blua32ImageLayout,
	symbols: Blua32SymbolsImage | null,
	sourceTextByPath: ReadonlyMap<string, string> | null,
	options: { assembly?: boolean } = {},
): string {
	const assembly = options.assembly === true;
	const lines: string[] = [];
	for (let functionIndex = 0; functionIndex < image.functions.length; functionIndex += 1) {
		const fn = image.functions[functionIndex];
		const id = symbols ? ` id=${symbols.metadata.functionIds[functionIndex]}` : '';
		lines.push(
			`; function=${formatNumberAsHex(fn.address, 8)}${id}` +
			` len=${fn.codeByteCount}` +
			` params=${fn.numParams}` +
			` vararg=${fn.isVararg ? 1 : 0}` +
			` stack=${fn.maxStack}` +
			` upvalues=${fn.upvalues.length}`,
		);
		if (assembly) {
			lines.push(`.ORG ${formatNumberAsHex(fn.address, 8)}`);
		}
		let pc = fn.address;
		let lastRangeKey: string | null = null;
		while (pc < fn.address + fn.codeByteCount) {
			const instruction = describeBlua32InstructionAtPc(image, symbols, pc, {
				pcRadix: 16,
				pcSuffix: 'h',
			});
			const prefix = assembly ? '' : `${instruction.pcText}: `;
			let sourceComment = '';
			if (sourceTextByPath !== null && instruction.sourceRange !== null) {
				const range = instruction.sourceRange;
				const rangeKey = `${range.path}:${range.start.line}`;
				const sourceText = sourceTextByPath.get(range.path);
				if (rangeKey !== lastRangeKey) {
					if (sourceText !== undefined) {
						sourceComment = ` ; ${formatSourceSnippet(range, sourceText)}`;
					}
					lastRangeKey = rangeKey;
				}
			}
			lines.push(`${prefix}${instruction.instructionText}${sourceComment}`);
			pc += INSTRUCTION_BYTES;
		}
		if (functionIndex < image.functions.length - 1) {
			lines.push('');
		}
	}
	return lines.join('\n');
}

