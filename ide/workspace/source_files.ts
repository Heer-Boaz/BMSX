import { isAemPath } from '../language/aem/document';
import { PROJECT_EXCLUDED_DIRECTORIES, isProjectSourcePath, isRuntimeLuaSourcePath } from '../../toolchain/ts/lua/source_paths';
import type { WorkspaceRecordProvider } from './record_provider';
import { joinWorkspacePaths, stripProjectRootPrefix } from './path';
import { structuredTextAssetFromPath, type StructuredTextAsset } from '../../toolchain/ts/rompack/assets';

export type WorkspaceSourceFileKind = 'lua' | 'aem';

/** Whether a directory can contain any admitted child of this source kind. */
export function workspaceSourceDirectoryAccepts(directory: string, kind: WorkspaceSourceFileKind): boolean {
	if (!isProjectSourcePath(directory)) return false;
	switch (kind) {
		case 'lua': return true;
		case 'aem': return directory.length === 0 || directory === 'res' || directory.startsWith('res/');
	}
}

/** Editable asset admission is identical for new files and workspace reopening. */
export function workspaceTextAssetFromPath(path: string): Extract<StructuredTextAsset, { type: 'data' }> | undefined {
	if (!path.startsWith('res/') || !isProjectSourcePath(path)) return;
	const asset = structuredTextAssetFromPath(path);
	if (asset?.type === 'data' && (asset.format === 'yaml' || isAemPath(path))) return asset;
}

/** Filesystem admission runs at workspace opening, never from frame/query paths. */
export async function discoverWorkspaceSourceFiles(provider: WorkspaceRecordProvider, root: string, structured: boolean): Promise<string[]> {
	const pending = [root];
	const files: string[] = [];
	while (pending.length !== 0) {
		const directory = pending.pop()!;
		const entries = await provider.readDirectory(directory);
		if (entries === null) continue; // This project folder does not exist on this host.
		for (const entry of entries) {
			const path = joinWorkspacePaths(directory, entry.name);
			if (entry.type === 'directory') {
				if (!PROJECT_EXCLUDED_DIRECTORIES.has(entry.name)) pending.push(path);
			} else if (entry.type === 'file') {
				if (isRuntimeLuaSourcePath(path)) files.push(path);
				else if (structured && workspaceTextAssetFromPath(stripProjectRootPrefix(path, root)) !== undefined) files.push(path);
			}
		}
	}
	return files.sort();
}
