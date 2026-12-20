import { blua32ToolingImageForDomain } from 'bmsx-sdk/toolchain/ts/rompack/blua32_media';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { CartEditor } from '../cart_editor';
import type { RuntimeSourceState } from '../runtime/sources';
import type { OverlayRenderer } from '../runtime/overlay_renderer';

export function toggleEditor(
	editor: CartEditor,
	sources: RuntimeSourceState,
	overlayRenderer: OverlayRenderer,
	runtime: Runtime,
): void {
	if (editor.isActive) {
		deactivateEditor(editor, overlayRenderer);
		return;
	}
	activateEditor(editor, sources, runtime);
}

export function activateEditor(
	editor: CartEditor,
	sources: RuntimeSourceState,
	runtime: Runtime,
): void {
	if (!blua32ToolingImageForDomain(
		sources.currentBlua32Media,
		runtime.machine.cpu.activeExecutionDomain(),
	)?.symbols) {
		return;
	}
	if (!editor.isActive) {
		editor.activate();
	}
}

export function deactivateEditor(
	editor: CartEditor,
	overlayRenderer: OverlayRenderer,
): void {
	if (editor.isActive) {
		editor.deactivate();
	}
	overlayRenderer.abandonFrame();
}
