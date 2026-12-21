import { encodeBinary } from 'bmsx-common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { parseBlua32SourceModule } from '../../toolchain/ts/rompack/blua32_image_builder';
import { linkRomImage, type RomLinkOptions } from '../../toolchain/ts/rompack/rom_build';
import type { RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import type { RomPrefixLayout } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { finalizeRompack } from '../../scripts/rompacker/rombuilder';

/** A program source as a build index carries it. */
export function luaSource(sourcePath: string, src: string): RomLuaSource {
	return { source_path: sourcePath, normalized_source_path: sourcePath, update_timestamp: 0, src };
}

/** Lua sources and data objects linked the way BMSX's build links them. */
export function linkLuaRom(sources: readonly RomLuaSource[], options: RomLinkOptions) {
	const program = sources.map(source => ({ path: toLuaModulePath(source.source_path), displayPath: source.source_path, source: source.src }));
	const part = linkRomImage(program.map(parseBlua32SourceModule), options);
	const { linked } = part;
	return { linked, part, objects: options.dataObjects.map((object: ProgramDataObject) => encodeBinary(object)),
		sources: [...sources] };
}

export type LinkedLuaRom = ReturnType<typeof linkLuaRom>;

/** The linked program written as a build writes it: the ROM and its index. */
export async function writeLuaRom(name: string, built: LinkedLuaRom, options: {
	outputDirectory: string; projectRootPath?: string; prefix?: RomPrefixLayout;
}) {
	const index = { projectRootPath: options.projectRootPath === undefined ? name : options.projectRootPath, libraries: [],
		outputDirectory: options.outputDirectory, sources: built.sources,
		objects: built.objects };
	return options.prefix === undefined
		? finalizeRompack(name, { ...index, part: built.part })
		: finalizeRompack(name, { ...index, part: built.part, prefix: options.prefix });
}
