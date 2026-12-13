import type { EditorTextModel } from '../editor/model/text_model';
import { editorTextModelService } from '../editor/model/model_service';
import type { ResourceIdentity } from '../common/resource';
import type { CartEditor } from '../cart_editor';
import type { RuntimeSourceState, Blua32SourceImage } from '../runtime/sources';
import type { RuntimeTaskQueue } from '../../hosts/common/runtime_task_queue';
import type { BootService } from '../workbench/services/execution/boot';
import type { RunTargetSelection } from '../workbench/services/execution/run_target';
import type { FocusCommand, InputFocusTarget } from '../input/focus';
import type { EditorActionPresentation } from './action_request';
import { captureEditorActionPresentation } from './actions';

type SourceRunMode = 'project' | 'file';
export type SourceRunSubject =
	| { readonly kind: 'project'; readonly contextId: string | undefined }
	| { readonly kind: 'file'; readonly resource: ResourceIdentity };

/** The installed cartridge image, not another project's boot flag. */
function sourceRunImage(sources: RuntimeSourceState, contextId: string | undefined, mode: SourceRunMode): Blua32SourceImage | undefined {
	const image = sources.currentBlua32Media.cartridge;
	if (image === null || contextId !== undefined && image.sourceContextId !== contextId) return;
	if (mode === 'project' && !sources.catalog.getContext(image.sourceContextId).luaSources.can_boot_from_source) return;
	return image;
}

export function canRunSource(sources: RuntimeSourceState, boots: BootService, tasks: RuntimeTaskQueue,
	mode: SourceRunMode, contextId: string | undefined): boolean {
	return boots.acceptingRequests && tasks.ready && sourceRunImage(sources, contextId, mode) !== undefined;
}

/** Accepted execution belongs to the normal action/Boot owners and retains the exact installed image. */
export function runSource(editor: CartEditor, sources: RuntimeSourceState, boots: BootService, tasks: RuntimeTaskQueue,
	runTargets: RunTargetSelection, subject: SourceRunSubject, presentation: EditorActionPresentation | undefined): void {
	const contextId = subject.kind === 'file' ? subject.resource.contextId : subject.contextId;
	if (!boots.acceptingRequests || !tasks.ready) return;
	const image = sourceRunImage(sources, contextId, subject.kind);
	if (image === undefined) return;
	editor.commands.requestAction({ action: 'run', expectedImage: image, selectionRequest: runTargets.request(),
		entry: subject.kind === 'file' ? { sourcePath: subject.resource.path } : {}, presentation });
}

/** A native authored client grants project launch through its real model and scope, not Scene availability. */
export function createProjectRunCommand(editor: CartEditor, sources: RuntimeSourceState, boots: BootService, tasks: RuntimeTaskQueue,
	runTargets: RunTargetSelection, model: EditorTextModel, target: InputFocusTarget, isRetained: () => boolean): FocusCommand {
	const scope = target.commandContext.scope, contextId = model.identity.contextId;
	const current = () => isRetained() && editorTextModelService.get(model.identity) === model;
	const enabled = () => current() && canRunSource(sources, boots, tasks, 'project', contextId);
	const open = (isCurrent: () => boolean, presentation: EditorActionPresentation | undefined) => {
		if (isCurrent()) runSource(editor, sources, boots, tasks, runTargets, { kind: 'project', contextId }, presentation);
	};
	return { contextual: true, isEnabled: enabled, run: () => open(current, captureEditorActionPresentation(target)), capture: () => {
		if (!enabled()) return;
		const generation = scope.contextGeneration, presentation = captureEditorActionPresentation(target);
		const captured = () => scope.contextGeneration === generation && current();
		return { editScope: scope, isEnabled: () => captured() && canRunSource(sources, boots, tasks, 'project', contextId),
			run: () => open(captured, presentation) };
	} };
}
