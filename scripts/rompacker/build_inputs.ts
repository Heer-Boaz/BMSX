import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import { indexLuaLibraries, type LuaLibraryFiles } from './lua_inputs';
import type { RomLuaLibrary } from '../../toolchain/ts/rompack/rom_index';
import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { requireObject } from 'bmsx-common/serializer/binencoder';
import type { CartManifest } from 'bmsx-spec/rompack/manifest';
import { parseCartManifest } from '../../toolchain/ts/rompack/cart_manifest';
import { resolveReadPath, type FileAccess } from '../lib/file_access';
import { PROJECT_EXCLUDED_DIRECTORIES } from '../../toolchain/ts/lua/source_paths';

export const biosSourcePath = 'machine/bios';

/** What a link root contributes: Lua sources and object files. */
const LINK_INPUTS = new Set(['.lua', '.o']);

/** One captured file. Consumers borrow these bytes; they never reopen its path. */
export class RomInputFile {
	private decodedText: string | undefined;
	public constructor(public readonly path: string, public readonly bytes: Buffer, public readonly modifiedMs: number) {}
	public get text(): string { return this.decodedText ??= this.bytes.toString('utf8'); }
}

export type RomBuildInputs = {
	readonly libraries?: LuaLibraryFiles;
	/** The Lua sources and object files under the link roots, sorted. */
	readonly linkFiles: readonly string[];
	readonly manifest?: RomManifest;
	readonly files: ReadonlyMap<string, RomInputFile>;
};

/** A ROM manifest: the cartridge's short name, which names its builds, and the manifest its ROM carries. */
export type RomManifest = { shortname: string; cart: CartManifest };

export function parseRomManifest(text: string, label: string): RomManifest {
	const { shortname, ...cart } = requireObject(parseYaml(text), label);
	if (typeof shortname !== 'string' || !/^[a-z0-9_-]+$/.test(shortname)) {
		throw new Error(`${label}.shortname must name the cartridge in lowercase letters, digits, underscores or hyphens.`);
	}
	return { shortname, cart: parseCartManifest(cart, label) };
}

async function collectLinkFiles(directory: string, files: string[], access: FileAccess): Promise<void> {
	const entries = await readdir(resolveReadPath(access, directory), { withFileTypes: true });
	for (const entry of entries) {
		if (PROJECT_EXCLUDED_DIRECTORIES.has(entry.name)) continue;
		const path = join(directory, entry.name);
		const directoryEntry = entry.isSymbolicLink()
			? (await stat(resolveReadPath(access, path))).isDirectory()
			: entry.isDirectory();
		if (directoryEntry) await collectLinkFiles(path, files, access);
		else if (LINK_INPUTS.has(extname(entry.name).toLowerCase()) && !entry.name.endsWith(SCENARIO_TEST_SOURCE_SUFFIX)) files.push(resolve(path));
	}
}

/** Preparation owns all disk access: the link roots' files, the sources, every Lua file of the
 * libraries and the manifest. */
export async function prepareRomInputs(linkRoots: readonly string[], sourceFiles: readonly string[], access: FileAccess,
	luaLibraries?: readonly RomLuaLibrary[], manifest?: string): Promise<RomBuildInputs> {
	const files = new Map<string, RomInputFile>();
	const capture = (path: string): RomInputFile => {
		path = resolve(path);
		let file = files.get(path);
		if (file === undefined) {
			const descriptor = openSync(resolveReadPath(access, path), 'r');
			try {
				const metadata = fstatSync(descriptor);
				file = new RomInputFile(path, readFileSync(descriptor), metadata.mtimeMs);
				files.set(path, file);
			} finally { closeSync(descriptor); }
		}
		return file;
	};
	const discovered: string[] = [];
	for (const root of linkRoots) await collectLinkFiles(root, discovered, access);
	const linkFiles = [...new Set(discovered)].sort();
	for (const path of linkFiles) capture(path);
	for (const path of sourceFiles) capture(path);
	const romManifest = manifest === undefined ? undefined : parseRomManifest(capture(manifest).text, `ROM manifest "${manifest}"`);
	const libraries = luaLibraries && indexLuaLibraries(luaLibraries);
	if (libraries !== undefined) for (const path of libraries.modules.values()) capture(path);
	return { libraries, linkFiles, manifest: romManifest, files };
}
