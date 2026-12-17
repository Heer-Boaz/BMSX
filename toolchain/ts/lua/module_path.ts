export function stripLuaExtension(candidate: string): string {
	const lower = candidate.toLowerCase();
	if (lower.endsWith('.lua')) {
		return candidate.slice(0, candidate.length - 4);
	}
	return candidate;
}

const CART_SOURCE_PREFIX = 'carts/';
const BIOS_RESOURCE_SOURCE_PREFIX = 'machine/bios/res/';
const BIOS_SOURCE_PREFIX = 'machine/bios/';
const RESOURCE_SOURCE_PREFIX = 'res/';
const MODULE_PATH_SOURCE_PREFIXES = [
	BIOS_RESOURCE_SOURCE_PREFIX,
	BIOS_SOURCE_PREFIX,
	RESOURCE_SOURCE_PREFIX,
];

export function toLuaModulePath(sourcePath: string): string {
	const path = stripLuaExtension(sourcePath.includes('\\') ? sourcePath.replace(/\\/g, '/') : sourcePath);
	if (path.startsWith(CART_SOURCE_PREFIX)) {
		const cartRelative = path.substring(CART_SOURCE_PREFIX.length);
		const cartNameEnd = cartRelative.indexOf('/');
		return cartNameEnd >= 0 ? cartRelative.substring(cartNameEnd + 1) : cartRelative;
	}
	for (let index = 0; index < MODULE_PATH_SOURCE_PREFIXES.length; index += 1) {
		const prefix = MODULE_PATH_SOURCE_PREFIXES[index];
		if (path.startsWith(prefix)) {
			return path.substring(prefix.length);
		}
	}
	return path;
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
