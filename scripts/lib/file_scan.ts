import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';

export function resolveInputPath(candidate: string): string {
	return isAbsolute(candidate) ? candidate : resolve(process.cwd(), candidate);
}

const FILESYSTEM_SOURCE_SCAN_EXCLUDED_DIRECTORIES = new Set([
	'.bmsx',
	'.git',
	'_ignore',
	'node_modules',
]);

function collectExternalSourceFiles(
	root: string,
	extensions: ReadonlySet<string>,
	files: string[],
): void {
	const pendingDirectories = [root];
	while (pendingDirectories.length !== 0) {
		const directory = pendingDirectories.pop()!;
		const entries = readdirSync(directory, { withFileTypes: true });
		for (let index = 0; index < entries.length; index += 1) {
			const entry = entries[index];
			const path = join(directory, entry.name);
			if (entry.isDirectory()) {
				if (!FILESYSTEM_SOURCE_SCAN_EXCLUDED_DIRECTORIES.has(entry.name)) {
					pendingDirectories.push(path);
				}
			} else if (entry.isFile() && extensions.has(extname(entry.name))) {
				files.push(path);
			}
		}
	}
}

export function collectSourceFiles(roots: readonly string[], extensions: ReadonlySet<string>): string[] {
	// Give Git the selection up front. Its index/pathspec walker prunes by
	// common prefix; offline reference trees must not travel over this pipe
	// to discover a handful of sources for a completely different cart.
	const files: string[] = [];
	const specs = new Set<string>();
	for (const root of roots) {
		const absolute = resolveInputPath(root);
		const key = relative(process.cwd(), absolute).replace(/\\/g, '/');
		if (key === '..' || key.startsWith('../') || isAbsolute(key)) {
			collectExternalSourceFiles(absolute, extensions, files);
			continue;
		}
		if (extensions.has(extname(key))) specs.add(`:(literal)${key}`);
		const prefix = key ? key.replace(/[[*?\\]/g, '\\$&') + '/' : '';
		for (const extension of extensions) specs.add(`:(glob)${prefix}**/*${extension}`);
	}
	if (specs.size !== 0) {
		const git = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate', '--', ...specs],
			{ encoding: 'utf8', maxBuffer: Infinity });
		if (git.error) throw git.error;
		if (git.status !== 0) throw new Error(`git ls-files: ${git.stderr.trim()}`);
		let start = 0;
		for (let end = git.stdout.indexOf('\0'); end >= 0; end = git.stdout.indexOf('\0', start)) {
			const path = git.stdout.slice(start, end);
			if (extensions.has(extname(path)) && existsSync(path)) files.push(resolve(path));
			start = end + 1;
		}
	}
	return files;
}
