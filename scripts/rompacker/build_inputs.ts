import { captureLuaLibraries, type LuaLibrarySelection, type LuaLibrarySources } from './lua_inputs';
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { requireObject } from 'bmsx-common/serializer/binencoder';
import { parseCartManifest, type CartManifest } from 'bmsx-spec/rompack/manifest';
import { resolveReadPath, type FileAccess } from '../lib/file_access';
import { PROJECT_EXCLUDED_DIRECTORIES } from '../../toolchain/ts/lua/source_paths';

export const biosSourcePath = './machine/bios';

/** What a link root contributes: Lua sources and object files. */
const LINK_INPUTS = new Set(['.lua', '.o']);

/** One captured file. Consumers borrow these bytes; they never reopen its path. */
export class RomInputFile {
	private decodedText: string | undefined;
	public readonly digest: string;
	public constructor(public readonly path: string, public readonly bytes: Buffer, public readonly modifiedMs: number) {
		this.digest = createHash('sha256').update(bytes).digest('hex');
	}
	public get text(): string { return this.decodedText ??= this.bytes.toString('utf8'); }
}

export type RomBuildInputs = {
	readonly libraries?: LuaLibrarySources;
	/** The Lua sources and object files under the link roots, sorted. */
	readonly linkFiles: readonly string[];
	readonly manifest?: string;
	readonly files: ReadonlyMap<string, RomInputFile>;
	readonly identity: string;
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

export function getRomManifest(inputs: RomBuildInputs): RomManifest {
	return parseRomManifest(inputs.files.get(inputs.manifest!)!.text, `ROM manifest "${inputs.manifest}"`);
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
		else if (LINK_INPUTS.has(extname(entry.name).toLowerCase())) files.push(resolve(path));
	}
}

/** Preparation owns all disk access. */
export async function prepareRomInputs(linkRoots: readonly string[], sourceFiles: readonly string[], access: FileAccess,
	selection?: LuaLibrarySelection, manifest?: string): Promise<RomBuildInputs> {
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
	if (manifest !== undefined) manifest = capture(manifest).path;
	const libraries = selection && captureLuaLibraries([...sourceFiles, ...linkFiles.filter(path => path.endsWith('.lua'))], selection, capture);
	const identity = createHash('sha256');
	identity.update(JSON.stringify(linkRoots.map(path => relative(process.cwd(), resolve(path)).replace(/\\/g, '/'))));
	// A library's name names its modules.
	if (selection !== undefined) identity.update(JSON.stringify(selection.libraries));
	for (const path of [...files.keys()].sort()) {
		const file = files.get(path)!;
		// Lua timestamps are emitted into source records and affect workspace reconciliation.
		identity.update(JSON.stringify([relative(process.cwd(), path).replace(/\\/g, '/'), file.digest,
			extname(path).toLowerCase() === '.lua' ? file.modifiedMs : undefined]));
	}
	return { libraries, linkFiles, manifest, files, identity: identity.digest('hex') };
}
