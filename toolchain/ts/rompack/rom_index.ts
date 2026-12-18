import type { LinkedDataSymbol } from './blua32_linker';

/** A Lua source a build index carries for tooling: the program's modules, and in a debug build also
 * the source-only files (test scenarios and the libraries only they reach). */
export type RomLuaSource = {
	/** Path from its source root: the module path is this path without `.lua`. */
	source_path: string;
	/** Path from the workspace. */
	normalized_source_path: string;
	update_timestamp: number;
	program_module: boolean;
	src: string;
};

/** `index.bin`, written next to a ROM: what tooling needs besides the ROM. Every build has the
 * linker map; only a debug build has symbols, sources and the data objects it linked, which with the
 * sources are what a relink takes. */
export type RomBuildIndex = {
	digest: string;
	projectRootPath: string;
	dataSymbols: LinkedDataSymbol[];
	symbols?: Uint8Array;
	sources: RomLuaSource[];
	/** Encoded `.o` files, in link order. */
	objects: Uint8Array[];
};
