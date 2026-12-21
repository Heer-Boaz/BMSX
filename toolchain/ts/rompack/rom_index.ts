import { decodeBinary } from 'bmsx-common/serializer/binencoder';
import type { LinkedDataSymbol } from './blua32_linker';

/** A linked program module in the external tooling index. */
export type RomLuaSource = {
	/** Path from its source root: the module path is this path without `.lua`. */
	source_path: string;
	/** Path from the workspace. */
	normalized_source_path: string;
	update_timestamp: number;
	src: string;
};

/** A package a cart depends on, at `path` in the workspace: its Lua modules are named `name/...`. */
export type RomLuaLibrary = { name: string; path: string };

/** `index.bin`, written next to a ROM: what tooling needs besides the ROM. Every build has the
 * linker map; programs carry symbols, and a cartridge's sources and data objects support relinking. */
export type RomBuildIndex = {
	digest: string;
	/** Workspace-relative like source and library paths; empty for the workspace itself. */
	projectRootPath: string;
	libraries: readonly RomLuaLibrary[];
	dataSymbols: LinkedDataSymbol[];
	symbols?: Uint8Array;
	sources: RomLuaSource[];
	/** Encoded `.o` files, in link order. */
	objects: Uint8Array[];
};

/** The index of exactly these ROM bytes: another build's symbols would name the wrong instructions. */
export async function decodeRomBuildIndex(rom: Uint8Array, bytes: Uint8Array): Promise<RomBuildIndex> {
	const index = decodeBinary(bytes) as RomBuildIndex;
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', rom as Uint8Array<ArrayBuffer>));
	if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== index.digest) throw new Error('The build index does not match the ROM.');
	return index;
}
