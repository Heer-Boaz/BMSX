import type { HostExecutionControl } from '../../hosts/common/execution_control';
import { LogLevel, type LogOutput } from '../../hosts/common/log';
import type { BootService, BootOperation } from '../workbench/services/execution/boot';
import { deactivateEditor } from '../workbench/overlay_modes';
import type { EditorActionPresentation, EditorActionRequest } from './action_request';
import { persistWorkspaceSessionLocally } from '../workbench/workspace/storage';
import type { CartEditor } from '../cart_editor';
import type { OverlayRenderer } from '../runtime/overlay_renderer';
import { showEditorMessage } from '../common/feedback_state';
import type { RunTargetSelection } from '../workbench/services/execution/run_target';
import { inputFocus, type InputFocusTarget } from '../input/focus';
import { findEditorGroup } from '../workbench/services/editor/editor_group';

/** Runtime completion may present only the actual invoking attachment, including Main's named views. */
export function captureEditorActionPresentation(target: InputFocusTarget | null): EditorActionPresentation | undefined {
	if (target === null) return;
	const scope = target.commandContext.scope, generation = scope.contextGeneration;
	const group = findEditorGroup(target), opening = group?.panes.openGeneration;
	return { isCurrent: () => scope.contextGeneration === generation && group !== null
		&& (group === undefined || group.panes.openGeneration === opening)
		&& inputFocus.target !== null && scope.contains(inputFocus.target.scope) };
}

export function performEditorAction(
	editor: CartEditor,
	boots: BootService,
	execution: HostExecutionControl,
	overlayRenderer: OverlayRenderer,
	logOutput: LogOutput,
	request: EditorActionRequest,
	runTargets: RunTargetSelection,
): boolean {
	switch (request.action) {
		case 'reboot':
		case 'run':
			if (!boots.acceptingRequests || request.action === 'run' && runTargets.primary === undefined) return false;
			performReboot(boots, editor, execution, overlayRenderer, logOutput, runTargets, request);
			return true;
		case 'close':
			deactivateEditor(editor, overlayRenderer);
			return true;
		case 'theme-toggle':
			editor.preferences.theme = editor.preferences.theme === 'light' ? 'dark' : 'light';
			return true;
		default:
			return false;
	}
}

export function performReboot(
	boots: BootService,
	editor: CartEditor,
	execution: HostExecutionControl,
	overlayRenderer: OverlayRenderer,
	logOutput: LogOutput,
	runTargets: RunTargetSelection,
	request: Extract<EditorActionRequest, { action: 'run' | 'reboot' }>,
): BootOperation {
	persistWorkspaceSessionLocally();
	const selectionRevision = runTargets.revision;
	const operation = boots.reboot(request.action === 'run' ? request.entry : undefined);
	showEditorMessage('Reboot: pending', 'info', 2.0);
	void operation.completion.then(result => {
		if (boots.latestOperation !== operation) return;
		switch (result.status) {
			case 'reset': {
				const primary = runTargets.primary;
				const admitted = request.action === 'run'
					? primary !== undefined && runTargets.complete(request.selectionRequest, primary)
					: selectionRevision === runTargets.revision;
				const presentation = request.presentation;
				if (admitted && presentation?.isCurrent() !== false) {
					execution.requestExecution(true);
					if (presentation !== undefined) deactivateEditor(editor, overlayRenderer);
				}
				showEditorMessage('Reboot: reset complete', 'info', 2.0);
				return;
			}
			case 'rejected':
			case 'failed':
				logOutput.log(LogLevel.Error, result.error instanceof Error ? result.error.message : String(result.error));
				editor.handleRuntimeTaskError(result.error, 'Failed to reboot game');
				return;
			case 'cancelled':
				return;
		}
	});
	return operation;
}
