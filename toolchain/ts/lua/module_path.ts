export function stripLuaExtension(candidate: string): string {
	const lower = candidate.toLowerCase();
	if (lower.endsWith('.lua')) {
		return candidate.slice(0, candidate.length - 4);
	}
	return candidate;
}

/** A file path relative to its source root, as a module path. Source roots belong to the build. */
export function toLuaModulePath(sourcePath: string): string {
	return stripLuaExtension(sourcePath.includes('\\') ? sourcePath.replace(/\\/g, '/') : sourcePath);
}

/** The module a `require` argument names: the module of that exact path, else the module of the
 * argument read as a file path. */
export function resolveLuaRequirePath(modulePaths: Pick<ReadonlySet<string>, 'has'>, name: string): string | undefined {
	if (modulePaths.has(name)) return name;
	const path = toLuaModulePath(name);
	return modulePaths.has(path) ? path : undefined;
}

export const buildModuleExportPathKey = (path: ReadonlyArray<string>): string =>
	path.join('.');

/** Loader state is independent of a module's exported value (including nil/false). */
export const buildModuleInitializedSlotName = (modulePath: string): string => `@module-initialized:${modulePath}`;

const sanitizeModuleSlotSegment = (value: string): string =>
	value.replace(/[^A-Za-z0-9_]/g, '_');

/** The global slot that holds the export of a module whose body runs. */
export const buildModuleSlotName = (modulePath: string): string =>
	modulePath.split('/').map(sanitizeModuleSlotSegment).join('__');
