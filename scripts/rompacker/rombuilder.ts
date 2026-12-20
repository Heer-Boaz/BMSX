import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeBinary } from 'bmsx-common/serializer/binencoder';
import type { LinkedDataSymbol } from '../../toolchain/ts/rompack/blua32_linker';
import { encodeBlua32SymbolsImage, type Blua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { encodeRom, type LinkedRomImage } from '../../toolchain/ts/rompack/rom_build';
import type { RomBuildIndex, RomLuaLibrary, RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import type { RomPrefixLayout } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { romFileName } from '../../toolchain/ts/rompack/build_manifest';

/** Writes the ROM into `outputDirectory` and returns its build index. */
export async function finalizeRompack(
	romName: string,
	options: {
		projectRootPath: string;
		libraries: readonly RomLuaLibrary[];
		debug: boolean;
		outputDirectory: string;
		dataSymbols: LinkedDataSymbol[];
		symbols: Blua32SymbolsImage | undefined;
		sources: RomLuaSource[];
		objects: Uint8Array[];
	} & (
		| { part: LinkedRomImage; prefix?: never }
		/** A cart with nothing to link has no image. */
		| { part: LinkedRomImage | null; prefix: RomPrefixLayout }
	),
) {
	const file = romFileName(romName, options.debug);
	const { bytes } = encodeRom(options.prefix, options.part);
	await mkdir(options.outputDirectory, { recursive: true });
	await writeFile(join(options.outputDirectory, file), bytes);
	const digest = createHash('sha256').update(bytes).digest('hex');
	const index: RomBuildIndex = { digest, projectRootPath: options.projectRootPath, libraries: options.libraries, dataSymbols: options.dataSymbols, sources: options.sources, objects: options.objects,
		symbols: options.symbols === undefined ? undefined : encodeBlua32SymbolsImage(options.symbols) };
	return { rom: { file, digest }, index: encodeBinary(index) };
}
