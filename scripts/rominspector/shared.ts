import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { formatNumberAsHex } from '../../machine/ts/common/byte_hex_string';
export { formatNumberAsHex, formatByteSize } from '../../machine/ts/common/byte_hex_string';
import {
	BLUA32_IMAGE_ID,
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
} from '../../machine/ts/spec/blua32/instruction_format';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import {
	CART_ROM_BASE,
	SYSTEM_ROM_BASE,
} from '../../machine/ts/spec/bmsx/memory_map';
import {
	parseCartHeader,
	type CartRomHeader,
} from '../../machine/ts/rompack/format';
import type { CartridgeIndex, RomAsset } from '../../toolchain/ts/rompack/assets';

export const ROM_MANIFEST_ASSET_ID = '__rom_manifest__';
export const ROM_MANIFEST_SOURCE_PATH = 'manifest.rommanifest';

const ASSET_ID_COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function buildManifestAsset(header: CartRomHeader): RomAsset {
	const start = header.manifestOffset;
	const end = header.manifestOffset + header.manifestLength;
	return {
		resid: ROM_MANIFEST_ASSET_ID,
		type: 'data',
		source_path: ROM_MANIFEST_SOURCE_PATH,
		normalized_source_path: ROM_MANIFEST_SOURCE_PATH,
		start,
		end,
	};
}

export function sortAssetsById(assets: RomAsset[]): RomAsset[] {
	return [...assets].sort((left, right) => ASSET_ID_COLLATOR.compare(left.resid, right.resid));
}

export function buildLuaSourceLookup(assets: readonly RomAsset[]): Map<string, string> {
	const sources = new Map<string, string>();
	for (const asset of assets) {
		if (asset.type !== 'lua') {
			continue;
		}
		if (!asset.source_path) {
			throw new Error(`Lua asset '${asset.resid}' is missing its source path.`);
		}
		const path = toLuaModulePath(asset.source_path);
		if (sources.has(path)) {
			throw new Error(`Duplicate Lua source path '${path}'.`);
		}
		sources.set(path, Buffer.from(asset.buffer!).toString('utf8'));
	}
	return sources;
}

export type InspectedBlua32Image = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage | null;
	sourceTextByPath: ReadonlyMap<string, string> | null;
	missingSourcePaths: string[];
};

/** `imageBase` is what the image links against: nothing for a BIOS, the BIOS for a cart. */
export function loadBlua32ImageFromAssets(rombin: Uint8Array, index: CartridgeIndex, imageBase: Blua32ImageBase): InspectedBlua32Image {
	const header = parseCartHeader(rombin);
	if (header.blua32ImageByteCount === 0) {
		throw new Error('ROM has no BLua32 executable image.');
	}
	const romBaseAddress = header.blua32StartupFunctionAddress < CART_ROM_BASE
		? SYSTEM_ROM_BASE
		: CART_ROM_BASE;
	const { layout: image, symbols } = loadBlua32ToolingImage({ bytes: rombin, header }, romBaseAddress, index.symbols, imageBase)!;
	const sourceMap = symbols ? buildLuaSourceLookup(index.entries) : null;
	const missingSourcePaths = new Set<string>();
	if (symbols && sourceMap && sourceMap.size > 0) {
		for (const range of symbols.metadata.debugRanges) {
			if (range !== null && !sourceMap.has(range.path)) {
				missingSourcePaths.add(range.path);
			}
		}
	}
	return {
		image,
		symbols,
		sourceTextByPath: sourceMap,
		missingSourcePaths: Array.from(missingSourcePaths.values()).sort(),
	};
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
			` entry=${formatNumberAsHex(fn.codeAddress, 8)}` +
			` len=${fn.codeByteCount}` +
			` params=${fn.numParams}` +
			` vararg=${fn.isVararg ? 1 : 0}` +
			` stack=${fn.maxStack}` +
			` upvalues=${fn.upvalues.length}`,
		);
		if (assembly) {
			lines.push(`.ORG ${formatNumberAsHex(fn.codeAddress, 8)}`);
		}
		let pc = fn.codeAddress;
		let lastRangeKey: string | null = null;
		while (pc < fn.codeAddress + fn.codeByteCount) {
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

export { BLUA32_IMAGE_ID };
