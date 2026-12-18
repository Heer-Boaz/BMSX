import { toLuaModulePath } from '../../../toolchain/ts/lua/module_path';
import type { LuaProjectModuleBindings } from '../../../toolchain/ts/lua/semantic/module_resolution';
import { buildLuaFileSemanticData, type FileSemanticData, type LuaSemanticWorkspaceSnapshotInput } from '../../../toolchain/ts/lua/semantic/model';
import type { ParsedLuaChunk } from '../../../toolchain/ts/lua/analysis/parse';
import { resourceIdentityKey, type ResourceIdentity } from '../../common/resource';

/** The namespace the API anchor modules live in. */
const API_CONTEXT_ID = 'fixture-api-modules';

export type ResourceLuaSemanticFixtureFile = FileSemanticData & { readonly resource: ResourceIdentity };

/** Authored fixture facts are bound at their canonical resource address. */
export function buildResourceLuaSemanticFixtureFile(
	source: string, resource: ResourceIdentity, parsed?: ParsedLuaChunk,
): ResourceLuaSemanticFixtureFile {
	return Object.assign(buildLuaFileSemanticData(source, resourceIdentityKey(resource), parsed), { resource });
}

/** SDK anchors are explicit system-namespace fixture files; cartridge scopes prefer their own files. */
export function createResourceModuleProjectFixture(
	files: readonly ResourceLuaSemanticFixtureFile[], apiModules: readonly string[],
): [readonly LuaSemanticWorkspaceSnapshotInput[], LuaProjectModuleBindings] {
	const admitted = files.slice();
	for (const module of apiModules) {
		const resource = { contextId: API_CONTEXT_ID, path: `${module}.lua` };
		if (!admitted.some(file => resourceIdentityKey(file.resource) === resourceIdentityKey(resource))) {
			admitted.push(buildResourceLuaSemanticFixtureFile('', resource));
		}
	}
	const scopes = new Map<string, Map<string, string>>();
	for (const file of admitted) {
		if (scopes.has(file.resource.contextId)) continue;
		const modules = new Map<string, string>();
		for (const candidate of admitted) {
			if (candidate.resource.contextId === file.resource.contextId) modules.set(toLuaModulePath(candidate.resource.path), candidate.file);
		}
		if (file.resource.contextId !== API_CONTEXT_ID) {
			for (const candidate of admitted) {
				const module = toLuaModulePath(candidate.resource.path);
				if (candidate.resource.contextId === API_CONTEXT_ID && !modules.has(module)) modules.set(module, candidate.file);
			}
		}
		scopes.set(file.resource.contextId, modules);
	}
	return [admitted.map(file => ({ path: file.file, source: file.source, analysis: file })),
		new Map(admitted.map(file => [file.file, scopes.get(file.resource.contextId)!]))];
}
