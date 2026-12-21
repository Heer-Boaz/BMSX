import type { ResourceIdentity } from '../../../common/resource';
import type { EditorTextModelService } from '../../../editor/model/model_service';
import { getTextSnapshot } from '../../../editor/text/source_text';
import type { WorkspaceSourceCatalog } from '../../../workspace/source_catalog';
import { workspaceCanonicalSourceCache } from '../../../workspace/cache';
import { readWorkspaceLuaSourceText } from '../../../workspace/files';

export type LuaTextModelSourceSnapshot = ResourceIdentity & { readonly source: string; readonly version: number };

export type CurrentLuaSourceSnapshot = {
	readonly source: string;
	readonly revision: number;
};

/** Reads the retained document, including source-only tests, or its workspace record. */
export function captureCurrentLuaSource(models: EditorTextModelService, catalog: WorkspaceSourceCatalog, resource: ResourceIdentity): CurrentLuaSourceSnapshot {
	const model = models.get(resource);
	if (model !== undefined) {
		return { source: getTextSnapshot(model.buffer), revision: model.version };
	}
	const match = catalog.resolveLuaSource(resource)!;
	return {
		source: readWorkspaceLuaSourceText(match.registry, match.record),
		revision: match.record.update_timestamp,
	};
}

// Reuse the workspace read done by reboot. Refresh the editor as well as the compiler.
export function reloadLuaTextModels(models: EditorTextModelService): void {
	for (const model of models.models) {
		if (model.mode !== 'lua' || model.readOnly) continue;
		const file = workspaceCanonicalSourceCache.get(model.resource.sourceFilePath!);
		if (file) model.reload(file.contents);
	}
}

/** Reboot pins unsaved program edits; isolated runs capture the whole editor snapshot. */
export function captureLuaTextModelSources(models: EditorTextModelService, catalog: WorkspaceSourceCatalog, scope: 'program-drafts' | 'all'): LuaTextModelSourceSnapshot[] {
	const snapshots: LuaTextModelSourceSnapshot[] = [];
	for (const model of models.models) {
		if (model.mode !== 'lua' || model.readOnly) {
			continue;
		}
		if (scope === 'program-drafts' && (!model.dirty || catalog.resolveLuaSource(model.resource)!.record.sourceKind === 'source-only')) continue;
		snapshots.push({ contextId: model.resource.contextId, path: model.resource.path,
			source: getTextSnapshot(model.buffer), version: model.version });
	}
	return snapshots;
}
