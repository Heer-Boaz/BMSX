import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { collectSourceFiles } from '../lib/file_scan';

const TOOLCHAIN_EXTENSIONS = new Set(['.ts', '.glsl', '.wgsl', '.js', '.jsx', '.tsx', '.html', '.css', '.json', '.xml', '.lua']);
/** The checkout whose code a build runs, wherever the build runs. */
export const TOOLCHAIN_ROOT = resolve(import.meta.dirname, '../..');
/** The code a ROM build runs, below TOOLCHAIN_ROOT: its recipe depends on it. */
export const TOOLCHAIN_ROOTS = ['machine/ts/common', 'machine/ts/spec',
	'scripts/rompacker', 'scripts/lib', 'toolchain/ts',
	'package.json', 'package-lock.json', 'scripts/tsconfig.json', 'tsconfig.base.json', 'tsconfig.json'];

/** The identity of the code under `roots` of the tree at `base`, as a build that runs it depends
 * on it: hashed once without retaining a second code tree. */
export function sourceTreeIdentity(base: string, roots: readonly string[]): string {
	const hash = createHash('sha256');
	hash.update(JSON.stringify([process.version, process.platform, process.arch]));
	for (const path of collectSourceFiles(base, roots, TOOLCHAIN_EXTENSIONS).sort()) {
		const name = relative(base, path).replace(/\\/g, '/');
		const bytes = readFileSync(path);
		const content = createHash('sha256');
		if (name === 'package.json') {
			// npm commands select the invocation. The resolved options enter the
			// ROM recipe directly; module resolution and the lockfile remain inputs.
			const manifest: Record<string, unknown> = JSON.parse(bytes.toString('utf8'));
			delete manifest.scripts;
			content.update(JSON.stringify(manifest));
		} else content.update(bytes);
		hash.update(JSON.stringify(name));
		hash.update(content.digest());
	}
	return hash.digest('hex');
}
