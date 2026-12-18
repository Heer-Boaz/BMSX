import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { RomInputFile } from '../../scripts/rompacker/build_inputs';
import { resolveReadPath, type FileAccess } from '../../scripts/lib/file_access';
import { PROJECT_EXCLUDED_DIRECTORIES } from '../../toolchain/ts/lua/source_paths';
import { prepareGLTFDocument, type GLTFDocument } from './gltfloader';

/** Files under a resource root that are no assets: Lua is the program's, the manifest the ROM's. */
const NOT_ASSETS = new Set(['.lua', '.rommanifest', '.rom', '.js', '.ts', '.map', '.tsbuildinfo']);

/** A cart's captured resource files. Converters borrow these bytes; they never reopen a path. */
export type AssetInputs = {
	readonly resourceRoot: string;
	readonly resourceFiles: readonly string[];
	readonly files: ReadonlyMap<string, RomInputFile>;
	readonly models: ReadonlyMap<string, GLTFDocument>;
	readonly modelBufferFiles: ReadonlySet<string>;
	/** Changes with any captured file's path or bytes. */
	readonly identity: string;
};

async function collect(access: FileAccess, directory: string, files: string[]): Promise<void> {
	for (const entry of await readdir(resolveReadPath(access, directory), { withFileTypes: true })) {
		if (PROJECT_EXCLUDED_DIRECTORIES.has(entry.name)) continue;
		const path = join(directory, entry.name);
		const isDirectory = entry.isSymbolicLink() ? (await stat(resolveReadPath(access, path))).isDirectory() : entry.isDirectory();
		if (isDirectory) await collect(access, path, files);
		else if (!NOT_ASSETS.has(extname(entry.name).toLowerCase())) files.push(resolve(path));
	}
}

/** Capture owns all disk access, model buffers outside the resource root included. */
export async function captureAssetInputs(resourceRoot: string, access: FileAccess): Promise<AssetInputs> {
	const files = new Map<string, RomInputFile>();
	const capture = (path: string): RomInputFile => {
		path = resolve(path);
		let file = files.get(path);
		if (file === undefined) {
			const descriptor = openSync(resolveReadPath(access, path), 'r');
			try {
				file = new RomInputFile(path, readFileSync(descriptor), fstatSync(descriptor).mtimeMs);
				files.set(path, file);
			} finally { closeSync(descriptor); }
		}
		return file;
	};
	const discovered: string[] = [];
	await collect(access, resourceRoot, discovered);
	const resourceFiles = discovered.sort();
	for (const path of resourceFiles) capture(path);
	const models = new Map<string, GLTFDocument>();
	const modelBufferFiles = new Set<string>();
	for (const path of resourceFiles) {
		const extension = extname(path).toLowerCase();
		if (extension !== '.gltf' && extension !== '.glb') continue;
		const document = prepareGLTFDocument(files.get(path)!.bytes, path, dependency => capture(dependency).bytes);
		models.set(path, document);
		for (const dependency of document.bufferFiles) modelBufferFiles.add(dependency);
	}
	const identity = createHash('sha256');
	for (const path of [...files.keys()].sort()) identity.update(JSON.stringify([relative(process.cwd(), path).replace(/\\/g, '/'), files.get(path)!.digest]));
	return { resourceRoot, resourceFiles, files, models, modelBufferFiles, identity: identity.digest('hex') };
}
