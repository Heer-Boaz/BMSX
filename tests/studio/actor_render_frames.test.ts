import { readActorChoices } from '../../ide/workbench/contrib/actor_lab/projection';
import { ActorLabEditorPane } from '../../ide/workbench/contrib/actor_lab/editor_pane';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveStudioFixture } from '../helpers/live_studio';

for (const pageCount of [1, 2]) test(`moving actors are picked in the completed ${pageCount}-page image through ordinary boot and rendering`, async t => {
	const f = await createLiveStudioFixture(t, {
		edits: {
			'cart.lua': cart => {
				const before = 'framebuffer_count = 1', offset = cart.buffer.getText().indexOf(before);
				assert.ok(offset >= 0);
				cart.pushEditOperations([{ offset, deleteLength: before.length, text: `framebuffer_count = ${pageCount}` }]);
			},
			'scenes/live.lua': model => {
				const before = "initial = 'idle'", offset = model.buffer.getText().indexOf(before);
				assert.ok(offset >= 0);
				model.pushEditOperations([{ offset, deleteLength: before.length, text: "initial = 'moving'" }]);
			},
		},
	});
	const { editor, ide, sources } = f;
	editor.interaction.setActive(false); ide.transport.resumeHere();
	const runner = readActorChoices(sources, ide.guest, 0).find(actor => actor.label === 'runner')!;
	const controller = editor.actorLab, picker = controller.viewportPicker, presenter = controller.viewport.presenter;
	const observed = () => {
		for (let i = 0; i < picker.frame.quads.length; i++) {
			const quad = picker.frame.quads.peek(i);
			if (quad.hashId === runner.hashId) return quad;
		}
	};
	await f.until(() => observed() !== undefined);
	const first = { ...observed()! }, firstSequence = presenter.gameFrameSequence;
	assert.equal(picker.pick(0, firstSequence, first.ox + first.ax / 2, first.oy + first.by / 2)?.hashId, runner.hashId);
	await f.until(() => observed() !== undefined && Math.abs(observed()!.ox - first.ox) > 12 && Math.abs(observed()!.oy - first.oy) > 2);
	ide.transport.pause(); editor.interaction.setActive(true);
	const second = { ...observed()! }, secondSequence = presenter.gameFrameSequence;
	assert.notEqual(secondSequence, firstSequence);
	assert.equal(picker.pick(0, secondSequence, second.ox + second.ax / 2, second.oy + second.by / 2)?.hashId, runner.hashId);
	assert.notEqual(picker.pick(0, secondSequence, first.ox + first.ax / 2, first.oy + first.by / 2)?.hashId, runner.hashId);
	const image = await presenter.captureGameFrame();
	// This is a rendering/picking correspondence assertion, not a frozen UI
	// layout: the selected quad's center lies in the real rectangle's pixels.
	const pixel = ((Math.trunc(second.oy + second.by / 2) * image.width) + Math.trunc(second.ox + second.ax / 2)) * 4;
	assert.notDeepEqual(image.pixels.slice(pixel, pixel + 3), image.pixels.slice(0, 3));

	const part = editor.editorParts.createDocument({ requestedBounds: { left: 0, top: 24, right: 800, bottom: 340 } });
	const input = controller.resolveInput(); input.domain = 0;
	part.activeGroup.openEditor(input); editor.update(0);
	const pane = part.activeGroup.panes.activePane!; assert.ok(pane instanceof ActorLabEditorPane);
	pane.focus(); editor.update(0);
	assert.equal(input.layout.previewVisible, true);
	const bounds = input.previewBounds, frame = picker.frame;
	const x = bounds.left + (second.ox + second.ax / 2) * (bounds.right - bounds.left) / frame.width;
	const y = bounds.top + (second.oy + second.by / 2) * (bounds.bottom - bounds.top) / frame.height;
	f.native.apply([{ type: 'pointer', x, y }, { type: 'button', button: 'secondary', down: true }, { type: 'button', button: 'secondary', down: false }]);
	assert.equal(input.actorHashId, runner.hashId, 'pointer selection opens the actual visual owner');
	assert.equal(input.actorPresent, true);
});


test('ordinary cart initialization renders pickable dynamic text and sprite visuals without source-pattern projection', async t => {
	const f = await createLiveStudioFixture(t, {
		edits: { 'cart.lua': cart => {
			const before = 'local scene<const> = scene_library.instantiate(root_scene.id)';
			const offset = cart.buffer.getText().indexOf(before); assert.ok(offset >= 0);
			cart.pushEditOperations([{ offset, deleteLength: before.length, text: `
	local scene<const> = scene_library.instantiate('studio_test.initialized_text', { caption = { id = 'dynamic-text', content = 'studio' } })
	scene_library.instantiate('studio_test.animated', {
		actor = { id = 'sprite-actor' }, alternate = { id = 'sprite-alternate' }, sequence = { id = 'sprite-sequence' },
	})` }]);
		} },
		ready: ({ editor }) => editor.actorLab.viewportPicker.frame.quads.length >= 6,
	});
	const { editor, ide, sources } = f;
	const choices = readActorChoices(sources, ide.guest, 0), picker = editor.actorLab.viewportPicker;
	for (const label of ['dynamic-text', 'sprite-actor', 'sprite-alternate', 'sprite-sequence']) {
		const actor = choices.find(choice => choice.label === label)!; assert.ok(actor);
		let quad;
		for (let i = 0; i < picker.frame.quads.length; i++) if (picker.frame.quads.peek(i).hashId === actor.hashId) quad = picker.frame.quads.peek(i);
		assert.ok(quad, `${label} was actually drawn`);
		assert.equal(picker.pick(0, picker.frame.sequence, quad.ox + quad.ax / 2 + quad.bx / 2, quad.oy + quad.ay / 2 + quad.by / 2)?.hashId, actor.hashId);
		if (label === 'dynamic-text') {
			assert.equal(quad.ox, 24, 'authored X=16 composes with presentation X=8');
			assert.ok(quad.ax > 0 && quad.by > 0, 'constructor-produced text has actual layout dimensions');
		}
	}
});
