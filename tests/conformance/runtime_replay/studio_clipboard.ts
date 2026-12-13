import { SceneEditorInput } from '../../../ide/workbench/contrib/scene_editor/editor_input';
import { editorFeedbackState } from '../../../ide/common/feedback_state';

import { TextField } from '../../../ide/editor/ui/inline/text_field_model';
import { inputFocus } from '../../../ide/input/focus';


import { createStudioFixture } from './studio_fixture';
import { sourcePane } from '../../helpers/studio_driver';
import { createStudioRenderer } from './studio_renderer';
import { openSceneFixture, selectMember } from './studio_scene_source';

/** Setup and observations only: the test drives editing with actual browser gestures. */
export async function startClipboardTest(canvas: HTMLCanvasElement, capture: (name: string) => Promise<void>) {
	const renderer = await createStudioRenderer('software', canvas, capture);
	const test = await createStudioFixture(canvas, renderer.backend, renderer.capture, true);
	await test.waitForTestFrame();
	test.harness.openLuaSource('cart.lua'); await test.frame();
	const source = sourcePane(test).code.model;
	// Prepare a selection without granting browser user activation, to exercise denial first.
	await test.press('ControlLeft', 'Home'); await test.press('ShiftLeft', 'End');
	return {
		frame: test.frame,
		menu() {
			const menu = test.ide.editor.contextMenu.model;
			return { active: test.ide.editor.menubar.activeMenu, selected: menu.rows[menu.selectedIndex]?.command,
				enabled: menu.rows.filter(row => row.enabled).map(row => row.command) };
		},
		async capture(name: string) { await test.frame(); await renderer.capture!(name); },
		async command(command: 'copy' | 'cut' | 'paste' | 'findLocal' | 'lineJump' | 'commandPalette' | 'rename' | 'assistant') {
			test.ide.editor.commands.execute(command); await test.frame();
		},
		async source() {
			test.ide.editor.quickInput.hide(); sourcePane(test).find.closeSearch(false); sourcePane(test).rename.cancel();
			test.harness.openLuaSource('cart.lua'); await test.frame();
		},
		snapshot() {
			const target = inputFocus.target?.clipboard;
			const field = target instanceof TextField ? target : undefined;
			const tab = test.ide.editor.editorParts.activeGroup.model.activeTab;
			return {
				text: field?.text, canUndo: field?.canUndo, canRedo: field?.canRedo,
				canPaste: test.ide.editor.commands.isEnabled('paste'),
				images: tab.kind === 'assistant' ? tab.attachments.urls : [],
				imagesReady: tab.kind === 'assistant' && tab.attachments.ready,
				selection: target?.copy?.(), source: source.buffer.getText(), version: source.version,
				query: sourcePane(test).find.state.query, line: sourcePane(test).lineJump.state.value,
				rename: sourcePane(test).rename.getField().text, feedback: editorFeedbackState.message,
				propertySource: tab instanceof SceneEditorInput ? tab.workingCopy.buffer.getText() : undefined,
			};
		},
		async readOnly(value: boolean) { (inputFocus.target!.clipboard as TextField).readOnly = value; await test.frame(); },
		async write(text: string) {
			try { await test.ide.editor.clipboard.writeText(text); return true; }
			catch { return false; }
		},
		async property() {
			const { scene } = await openSceneFixture(test, 'clipboard');
			await selectMember(test, scene, 2);
			await test.click(scene.view.details.properties[0].bounds);
		},
		async transcript() {
			test.ide.editor.commands.execute('assistant'); await test.frame();
			const view = test.ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant expected');
			const text = 'Clipboard: **literal** output';
			view.conversation.notice(text); await test.frame();
			const index = view.conversation.entries.length - 1;
			const row = view.transcript.rows.findIndex(row => row.entry === view.conversation.entries[index] && !row.heading);
			const top = view.viewport.offsetTop + (view.transcript.firstRow + row) * view.layout.rowHeight;
			await test.click({ left: view.viewport.bounds.left + 4, right: view.viewport.bounds.left + 16, top, bottom: top + view.layout.rowHeight });
			return text;
		},
	};
}
