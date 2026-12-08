/** Project Lua source membership shared by ROM packing and workspace discovery. */
export const CART_LIBRARY_ROOT = 'cartlib';

export function isCartLibrarySource(path: string): boolean {
	return path.startsWith(`${CART_LIBRARY_ROOT}/`);
}

/** The guest test library: ordinary cart library modules. Debug media also carry them as source. */
export const TEST_LIBRARY_ROOT = `${CART_LIBRARY_ROOT}/testing`;

/**
 * Folders that are never part of a project, at any depth below its root: neither Lua sources nor resources.
 * `dev` holds what makes the project but does not ship in its ROM (tools, source art, references).
 */
export const PROJECT_EXCLUDED_DIRECTORIES: ReadonlySet<string> = new Set([
	'.bmsx', '.git', 'dev', 'node_modules', 'test',
]);

/** Canonical project-relative file or directory membership, shared by source discovery and creation. */
export function isProjectSourcePath(path: string): boolean {
	let start = 0;
	for (;;) {
		const end = path.indexOf('/', start);
		if (PROJECT_EXCLUDED_DIRECTORIES.has(end === -1 ? path.slice(start) : path.slice(start, end))) return false;
		if (end === -1) return true;
		start = end + 1;
	}
}

export function isRuntimeLuaSourcePath(path: string): boolean {
	const normalized = path.replace(/\\/g, '/');
	return normalized.endsWith('.lua') && isProjectSourcePath(normalized);
}
