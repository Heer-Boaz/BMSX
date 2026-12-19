import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import type { LinkedBlua32Image, LinkedDataSymbol } from '../../toolchain/ts/rompack/blua32_linker';
import { encodeBlua32SymbolsImage, type Blua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { encodeRom, type RomImagePart } from '../../toolchain/ts/rompack/rom_build';
import type { RomBuildIndex, RomLuaLibrary, RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import type { RomPrefixLayout } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { publishFileBytes } from '../lib/file_publish';

export type LinkedImageObserver = (image: LinkedBlua32Image) => void;

/** Writes the ROM to its atomically published file and returns its build index. */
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
		| { part: RomImagePart; prefix?: never }
		/** A cart with nothing to link has no image. */
		| { part: RomImagePart | null; prefix: RomPrefixLayout }
	),
) {
	const file = `${romName}${options.debug ? '.debug' : ''}.rom`;
	const { bytes } = encodeRom(options.prefix, options.part);
	await publishFileBytes(join(options.outputDirectory, file), Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
	const digest = createHash('sha256').update(bytes).digest('hex');
	const index: RomBuildIndex = { digest, projectRootPath: options.projectRootPath, libraries: options.libraries, dataSymbols: options.dataSymbols, sources: options.sources, objects: options.objects,
		symbols: options.symbols === undefined ? undefined : encodeBlua32SymbolsImage(options.symbols) };
	return { rom: { file, digest }, index: encodeBinary(index) };
}
