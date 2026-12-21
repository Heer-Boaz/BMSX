import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeBinary } from 'bmsx-common/serializer/binencoder';
import { encodeBlua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { encodeRom, type LinkedRomImage } from '../../toolchain/ts/rompack/rom_build';
import type { RomBuildIndex, RomLuaLibrary, RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import type { RomPrefixLayout } from '../../toolchain/ts/rompack/rom_prefix_layout';

/** Writes the ROM into `outputDirectory` and returns its build index. */
export async function finalizeRompack(
	romName: string,
	options: {
		projectRootPath: string;
		libraries: readonly RomLuaLibrary[];
		outputDirectory: string;
		sources: RomLuaSource[];
		objects: Uint8Array[];
	} & (
		| { part: LinkedRomImage; prefix?: never }
		/** A cart with nothing to link has no image. */
		| { part: LinkedRomImage | null; prefix: RomPrefixLayout }
	),
) {
	const file = `${romName}.rom`;
	const { bytes } = encodeRom(options.prefix, options.part);
	await mkdir(options.outputDirectory, { recursive: true });
	await writeFile(join(options.outputDirectory, file), bytes);
	const digest = createHash('sha256').update(bytes).digest('hex');
	const { part } = options;
	const index: RomBuildIndex = {
		digest, projectRootPath: options.projectRootPath, libraries: options.libraries,
		dataSymbols: part === null ? [] : part.linked.dataSymbols, sources: options.sources, objects: options.objects,
		symbols: part === null || part.diagnosticSources === null ? undefined : encodeBlua32SymbolsImage(part.linked.symbols),
	};
	return { rom: { file, digest }, index: encodeBinary(index) };
}
