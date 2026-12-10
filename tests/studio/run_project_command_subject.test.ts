import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { editorTextModelService } from '../../ide/editor/model/model_service';
import { setFieldText } from '../../ide/editor/ui/inline/text_field';
import { inputFocus } from '../../ide/input/focus';
import { UnavailableSceneEditorInput } from '../../ide/workbench/contrib/scene_editor/editor_input';
import { selectSceneOutlineRow } from '../../ide/workbench/contrib/scene_editor/outline';
import { createProjectRunFixture } from '../helpers/project_run';
import { TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_ID, TEST_OTHER_CARTRIDGE_CONTEXT_ID } from '../helpers/runtime_sources';
import { SCENE_VIEWPORT_SOURCE } from '../fixtures/studio/scene_viewport';
import { afterTest } from '../helpers/test_cleanup';

for (const kind of ['system', 'nonbootable', 'uninstalled'] as const)
	test(`Run Project has no inserted image for the actual ${kind} Source subject despite another bootable project`, t => {
		const f = createProjectRunFixture(t, kind !== 'nonbootable', kind === 'uninstalled' ? 1 : 0);
		const source = f.open(kind === 'system' ? TEST_SYSTEM_CONTEXT_ID : TEST_CARTRIDGE_CONTEXT_ID);
		const cycles = f.host.runtime.machine.scheduler.nowCycles;
		assert.equal(f.editor.commands.isEnabled('runProject', source.target), false);
		f.editor.commands.execute('runProject', source.target);
		assert.equal(f.part.quickInput.visible, false); assert.equal(f.editor.actionPrompt.visible, false);
		assert.equal(f.requests.length, 0); assert.equal(f.host.runtime.machine.scheduler.nowCycles, cycles);
	});

for (const route of ['application', 'native'] as const)
	test(`Main ${route} Run Project owns its canonical source namespace, not the focused document or Scene entry`, async t => {
		const f = createProjectRunFixture(t), background = f.open(TEST_OTHER_CARTRIDGE_CONTEXT_ID);
		const { model, primary } = await f.openMain();
		model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- admitted Main project source\n' }]);
		assert.equal(background.target.focus(), true);
		assert.equal(f.editor.commands.isEnabled('runProject', primary.commandTarget), true);
		assert.equal(f.editor.commands.isEnabled('runCurrentFile', primary.commandTarget), false);
		if (route === 'native') inputFocus.executeCommand('runProject', primary.commandTarget);
		else f.editor.commands.execute('runProject', primary.commandTarget);
		assert.equal(f.editor.editorParts.main.quickInput.visible, false); assert.equal(f.part.quickInput.visible, false);
		assert.equal(f.editor.actionPrompt.visible, true); f.editor.actionPrompt.close('secondary'); await setImmediate();
		assert.equal(f.requests.length, 1); const request = f.requests[0]; assert.ok(request.action === 'run');
		assert.ok(request.expectedImage === f.sources.currentBlua32Media.cartridge); assert.deepEqual(request.entry, {});
		assert.ok(f.group.model.activeTab === background.input && f.editor.mainWorkspace.primary === primary);
	});

for (const retirement of ['scope', 'model'] as const)
	test(`Main Run Project cannot reacquire a ${retirement} retired while accepting its actual pending field`, async t => {
		const f = createProjectRunFixture(t); f.open(TEST_OTHER_CARTRIDGE_CONTEXT_ID); const { model, primary } = await f.openMain();
		assert.equal(selectSceneOutlineRow(primary.view.hierarchy, 1), true); f.update();
		f.editor.mainWorkspace.focusPrimary('details'); const option = primary.details.control.options.controls[0];
		assert.ok(option.kind === 'value'); const field = option.control;
		assert.equal(field.field.focusTarget.focus(), true); setFieldText(field.field, '123', true);
		let retired = false;
		const release = model.onDidChangeContent(() => {
			release(); retired = true;
			if (retirement === 'scope') primary.scope.retireContext();
			else { editorTextModelService.clear(); editorTextModelService.retain(model.resource, 'lua', SCENE_VIEWPORT_SOURCE); }
		}); afterTest(t, release);
		assert.equal(f.editor.commands.isEnabled('runProject', primary.commandTarget), true);
		f.editor.commands.execute('runProject', primary.commandTarget); await setImmediate();
		assert.equal(retired, true); assert.equal(field.pending, false);
		assert.equal(model.buffer.getText(), SCENE_VIEWPORT_SOURCE.replace('color = 0xffabcdef', 'color = 0x0000007b'));
		assert.equal(f.editor.editorParts.main.quickInput.visible, false); assert.equal(f.part.quickInput.visible, false);
		assert.equal(f.editor.actionPrompt.visible, false); assert.equal(f.requests.length, 0);
	});

for (const missing of [false, true]) test(`Unavailable Scene Run Project uses its actual project context (missing file: ${missing})`, async t => {
	const source = createProjectRunFixture(t); source.open(TEST_OTHER_CARTRIDGE_CONTEXT_ID);
	const { model, primary } = await source.openMain();
	const snapshot = source.editor.editorInputSerializers.scene_editor.serialize(primary.input);
	const f = missing ? createProjectRunFixture(t, true, 0, false) : source;
	let target = primary.commandTarget;
	if (missing) {
		f.open(TEST_OTHER_CARTRIDGE_CONTEXT_ID);
		const serializer = f.editor.editorInputSerializers.scene_editor;
		const unavailable = await serializer.deserialize(snapshot); assert.ok(unavailable instanceof UnavailableSceneEditorInput);
		const group = f.editor.editorParts.main.activeGroup;
		assert.ok(group.openEditor(unavailable)); f.update(); assert.equal(group.model.activeTab, unavailable);
		target = group.panes.activePane!.commandTarget;
		assert.equal(f.editor.commands.isEnabled('runCurrentFile', target), false);
	} else {
		model.pushEditOperations([{ offset: 0, deleteLength: model.buffer.length, text: '-- Scene occurrence unavailable\nreturn {}\n' }]);
		f.update(); assert.equal(primary.authoring.availability, 'unavailable');
	}
	assert.equal(f.editor.commands.isEnabled('runProject', target), true);
	f.editor.commands.execute('runProject', target);
	assert.equal(f.editor.editorParts.main.quickInput.visible, false); assert.equal(f.part.quickInput.visible, false);
	if (!missing) { assert.equal(f.editor.actionPrompt.visible, true); f.editor.actionPrompt.close('secondary'); }
	await setImmediate();
	assert.equal(f.requests.length, 1); const request = f.requests[0]; assert.ok(request.action === 'run');
	assert.ok(request.expectedImage === f.sources.currentBlua32Media.cartridge); assert.deepEqual(request.entry, {});
});
