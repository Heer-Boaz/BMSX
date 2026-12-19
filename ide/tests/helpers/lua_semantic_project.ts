import { toLuaModulePath } from '../../../toolchain/ts/lua/module_path';
import type { LuaProjectModuleBindings } from '../../../toolchain/ts/lua/semantic/module_resolution';
import type { LuaSemanticWorkspaceSnapshotInput } from '../../../toolchain/ts/lua/semantic/model';

/** Conventional fixture files share one path-derived import namespace. */
export function createPathModuleBindingsFixture(paths: readonly string[]): LuaProjectModuleBindings {
	const modules = new Map<string, string>();
	for (const path of paths) modules.set(toLuaModulePath(path), path);
	return new Map(paths.map(path => [path, modules]));
}

/** Emits complete source/project input with path-derived module bindings. */
export function createPathModuleProjectFixture<T extends LuaSemanticWorkspaceSnapshotInput>(
	sources: readonly T[],
): [readonly T[], LuaProjectModuleBindings] {
	return [sources, createPathModuleBindingsFixture(sources.map(source => source.path))];
}
