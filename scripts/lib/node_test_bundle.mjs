import { resolve, sep } from 'node:path';

// Workspace packages are sources and get bundled; what resolves into
// node_modules is installed and stays external.
export const installedExternal = {
	name: 'installed-external',
	setup(bundle) {
		bundle.onResolve({ filter: /^[^./]/ }, async ({ path, kind, resolveDir, pluginData }) => {
			if (pluginData === installedExternal) return undefined;
			const resolved = await bundle.resolve(path, { kind, resolveDir, pluginData: installedExternal });
			return resolved.path.includes(`${sep}node_modules${sep}`) ? { path, external: true } : resolved;
		});
	},
};

export const NODE_TEST_BUNDLE_OPTIONS = {
	absWorkingDir: resolve(import.meta.dirname, '../..'),
	bundle: true,
	platform: 'node',
	target: 'node22',
	plugins: [installedExternal],
	conditions: ['bmsx-bundle'],
	loader: { '.rgba': 'binary', '.glsl': 'text', '.wgsl': 'text' },
	tsconfig: 'tsconfig.base.json',
	sourcemap: 'linked',
	sourcesContent: false,
};
