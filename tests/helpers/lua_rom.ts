import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { parseBlua32SourceModules } from '../../toolchain/ts/rompack/blua32_image_builder';
import { linkRomImage, type RomImagePart, type RomLinkOptions } from '../../toolchain/ts/rompack/rom_build';
import type { RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import type { RomPrefixLayout } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { finalizeRompack } from '../../scripts/rompacker/rombuilder';

export type LuaRomOptions = RomLinkOptions & { debug: boolean };

/** A program source as a build index carries it. */
export function luaSource(sourcePath: string, src: string, programModule = true): RomLuaSource {
	return { source_path: sourcePath, normalized_source_path: sourcePath, update_timestamp: 0, program_module: programModule, src };
}

/** Lua sources and data objects linked the way BMSX's build links them. */
export function linkLuaRom(sources: readonly RomLuaSource[], options: LuaRomOptions) {
	const program = sources.filter(source => source.program_module)
		.map(source => ({ path: toLuaModulePath(source.source_path), displayPath: source.source_path, source: source.src }));
	const { linked, boot, diagnosticSources } = linkRomImage(parseBlua32SourceModules(program), options);
	const debug = options.debug && diagnosticSources !== null;
	const part: RomImagePart = { image: linked.bytes, boot, diagnostics: debug ? { image: linked.layout, symbols: linked.symbols, sources: diagnosticSources } : null };
	return { linked, part, objects: options.dataObjects.map((object: ProgramDataObject) => encodeBinary(object)),
		sources: options.debug ? [...sources] : [], symbols: debug ? linked.symbols : undefined };
}

export type LinkedLuaRom = ReturnType<typeof linkLuaRom>;

/** The linked program written as a build writes it: the ROM and its index. */
export async function writeLuaRom(name: string, built: LinkedLuaRom, options: {
	outputDirectory: string; projectRootPath?: string; debug: boolean; prefix?: RomPrefixLayout;
}) {
	const index = { projectRootPath: options.projectRootPath === undefined ? name : options.projectRootPath, libraries: [], debug: options.debug,
		outputDirectory: options.outputDirectory, dataSymbols: built.linked.dataSymbols, symbols: built.symbols, sources: built.sources,
		objects: options.debug ? built.objects : [] };
	return options.prefix === undefined
		? finalizeRompack(name, { ...index, part: built.part })
		: finalizeRompack(name, { ...index, part: built.part, prefix: options.prefix });
}
