import { advanceLuaSourceRevision, type LuaSourceRecord, type LuaSourceRegistry } from '../runtime/source_registry';
import type { HostClock } from 'bmsx-hosts/common/clock';
import {
	deleteWorkspaceLuaSourceOverride,
	getWorkspaceLuaSourceOverride,
	setWorkspaceLuaSourceOverride,
	workspaceCanonicalSourceCache,
} from './cache';
import {
	WORKSPACE_DIRTY_DIR,
	WORKSPACE_METADATA_DIR,
	createWorkspaceRecord,
	workspaceRecords,
	type WorkspaceRecord,
	type WorkspaceRecordPersistence,
} from './records';
import { joinWorkspacePaths, stripProjectRootPrefix } from './path';

export { joinWorkspacePaths } from './path';

export type WorkspaceSourceSaveResult = {
	readonly record: WorkspaceRecord;
	readonly persistence: WorkspaceRecordPersistence;
};

export function buildWorkspaceDirtyEntryPath(
	projectRootPath: string,
	contextId: string,
	resourcePath: string,
): string {
	const normalizedPath = stripProjectRootPrefix(resourcePath, projectRootPath);
	const segments = normalizedPath.split('/');
	const baseName = segments[segments.length - 1];
	segments.length -= 1;
	const tempName = baseName.startsWith('~') ? baseName : `~${baseName}`;
	segments.unshift(contextId);
	segments.push(tempName);
	return joinWorkspacePaths(projectRootPath, WORKSPACE_METADATA_DIR, WORKSPACE_DIRTY_DIR, ...segments);
}

export function buildWorkspaceDirtyRecordPath(
	dirtyEntryPath: string,
	updatedAt: number,
): string {
	return `${dirtyEntryPath}.${updatedAt}`;
}

export function readWorkspaceLuaSourceText(registry: LuaSourceRegistry, record: LuaSourceRecord): string {
	if (!record.generated) {
		const source = getWorkspaceLuaSourceOverride(registry, record.source_path);
		if (source !== undefined) {
			return source;
		}
	}
	return record.src;
}

export async function persistWorkspaceSourceFile(
	clock: HostClock,
	workspacePath: string,
	source: string,
	expectedSource?: string | null,
): Promise<WorkspaceSourceSaveResult> {
	const record = createWorkspaceRecord(clock, source);
	const persistence = await workspaceRecords.write(workspacePath, record, true, expectedSource);
	workspaceCanonicalSourceCache.set(workspacePath, record);
	return { record, persistence };
}

export async function loadWorkspaceSourceFile(
	workspacePath: string,
): Promise<WorkspaceRecord | null> {
	const cached = workspaceCanonicalSourceCache.get(workspacePath);
	if (cached !== undefined) {
		return cached;
	}
	const record = await workspaceRecords.read(workspacePath);
	if (record !== null) workspaceCanonicalSourceCache.set(workspacePath, record);
	return record;
}

export async function applyWorkspaceSourceOverrides(params: {
	// On a live reload, use the actual files regardless of mtime; the editor supplies drafts.
	dirtyRecords?: ReadonlyMap<string, WorkspaceRecord>;
	contextId: string;
	registry: LuaSourceRegistry;
	projectRootPath: string;
	/** Bytes already read during this workspace-open operation, not a persistent file cache. */
	observedSources?: ReadonlyMap<string, WorkspaceRecord>;
}): Promise<{ rejectedDirtyPaths: Set<string>; programChanged: boolean }> {
	const rejectedDirtyPaths = new Set<string>();
	const registry = params.registry;
	const root = params.projectRootPath;
	const records = registry.records;
	const canonicalRecords = new Array<WorkspaceRecord | null>(records.length);
	const reads: Promise<void>[] = [];
	let changed = false;
	let programChanged = false;

	for (let index = 0; index < records.length; index += 1) {
		const asset = records[index];
		if (asset.generated) {
			continue;
		}
		const canonicalPath = asset.normalized_source_path;
		const observed = params.observedSources?.get(canonicalPath);
		if (observed !== undefined) {
			canonicalRecords[index] = observed;
			continue;
		}
		reads.push(workspaceRecords.read(canonicalPath).then(canonicalRecord => {
			canonicalRecords[index] = canonicalRecord;
		}));
	}
	await Promise.all(reads);

	for (let index = 0; index < records.length; index += 1) {
		const asset = records[index];
		if (asset.generated) {
			continue;
		}
		const filePath = asset.source_path;
		const canonicalPath = asset.normalized_source_path;
		const canonicalRecord = canonicalRecords[index];
		if (canonicalRecord !== null) workspaceCanonicalSourceCache.set(canonicalPath, canonicalRecord);
		else workspaceCanonicalSourceCache.delete(canonicalPath);

		if (canonicalRecord && (!params.dirtyRecords || canonicalRecord.updatedAt > asset.base_update_timestamp)) {
			asset.base_src = canonicalRecord.contents;
			asset.base_update_timestamp = canonicalRecord.updatedAt;
		}
		let winnerSource = asset.base_src;
		let winnerUpdatedAt = asset.base_update_timestamp;
		let dirty = false;
		if (params.dirtyRecords?.size) {
			const dirtyPath = buildWorkspaceDirtyEntryPath(root, params.contextId, filePath);
			const record = params.dirtyRecords.get(dirtyPath);
			if (record && record.updatedAt >= winnerUpdatedAt) {
				dirty = true;
				winnerSource = record.contents;
				winnerUpdatedAt = record.updatedAt;
			} else if (record) rejectedDirtyPaths.add(dirtyPath);
		}
		if (asset.src !== winnerSource) {
			changed = true;
			if (asset.sourceKind === 'project' || asset.program_module) {
				programChanged = true;
			}
		}
		asset.src = winnerSource;
		asset.update_timestamp = winnerUpdatedAt;

		if (dirty) {
			setWorkspaceLuaSourceOverride(registry, filePath, winnerSource);
			continue;
		}

		deleteWorkspaceLuaSourceOverride(registry, filePath);
	}

	if (changed) advanceLuaSourceRevision(registry);
	return { rejectedDirtyPaths, programChanged };
}
