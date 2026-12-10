import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { AssistantConfiguration, AssistantModels, AssistantSourceReference, AssistantThread } from '../../hosts/common/assistant_protocol';
import { TextStyle } from '../../ide/common/markdown/model';
import { editorFeedbackState } from '../../ide/common/feedback_state';
import { measureTextRange } from '../../ide/editor/common/text/layout';
import { getCursorOffset } from '../../ide/editor/ui/inline/text_field';
import { PieceTreeBuffer } from '../../ide/editor/text/piece_tree_buffer';
import { pointerCapture } from '../../ide/input/pointer/capture';
import type { AssistantInput } from '../../ide/workbench/contrib/assistant/editor_input';
import { createNodeStudioFixture, type NodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

const markdown = '# Mijter steering\n\nUse **bold** for changes, *italic* for explanation, and `velocity_x_q8` for cart values. Ordinary words stay together when the window becomes narrower.\n\n- Read the current velocity.\n- Step **one frame**, then compare.\n\n```lua\nlocal previous = mijter_foe_velocity_x_q8\nreturn previous\n```\n\n| Property | Before | After | Observation |\n| :--- | ---: | ---: | :--- |\n| mijter_foe_velocity_x_q8 | `-768` | `-1024` | Faster steering |\n| tick | 195 | 199 | Four frames |\n\nThe runtime remains *paused*. This is **not** a source edit.';
const catalog: AssistantModels = { models: [{ id: 'scripted-model', name: 'Scripted model', description: 'Offline test model', isDefault: true,
	efforts: [{ id: 'low', description: 'Fast replies' }, { id: 'medium', description: 'Balanced' }, { id: 'high', description: 'Thorough' }], defaultEffort: 'medium',
	serviceTiers: [{ id: 'priority', name: 'Fast', description: 'Priority processing' }] }] };

/** Synthetic historical data, ordinary visible keyboard/pointer/resize afterwards.
 * This is a viewport stress fixture, not 5,000 model calls or a user's real history. */
async function exerciseLongAssistantHistory(f: NodeStudioFixture, view: AssistantInput) {
	const { conversation, transcript, viewport } = view;
	conversation.entries.length = 0;
	for (let index = 0; index < 5000; index++) conversation.entries.push({ index, kind: index % 2 ? 'assistant' : 'user', resetRevision: 0,
		text: new PieceTreeBuffer(`### History message ${index}\n\n` + 'Read **source**, compare `velocity_x_q8`, then step one frame. '.repeat(12)) });
	transcript.reset();
	conversation.notice('Synthetic 5,000-message viewport exercise. No model requests.');
	await f.frame();
	await f.click(viewport.bounds); await f.press('End');
	check(transcript.rows.at(-1)!.entry === conversation.entries.at(-1), 'stress: keyboard End reaches the newest entry');
	await f.press('Home');
	check(transcript.rowAt(0)!.entry === conversation.entries[0], 'stress: keyboard Home reaches the oldest entry');
	f.movePointer(viewport.scrollbar.getThumb()!); await f.frame();
	f.setPointerButton('pointer_primary', true); await f.frame();
	const track = viewport.scrollbar.getTrack();
	for (const fraction of [0.2, 0.4, 0.6]) {
		const top = track.top + (track.bottom - track.top) * fraction;
		f.movePointer({ left: track.left, right: track.right, top, bottom: top + 1 }); await f.frame();
		check(pointerCapture.active, 'stress: refining unseen message heights does not break a thumb drag');
	}
	f.setPointerButton('pointer_primary', false); await f.frame();
	check(!pointerCapture.active, 'stress: releasing the thumb ends capture');
	await f.press('Home');
	for (let index = 0; index < 7; index++) await f.press('PageDown');
	const anchor = transcript.rowAt(Math.trunc(viewport.scrollTop / view.layout.rowHeight))!.entry;
	f.presenter.setFixedRenderTargetSize(640, 480, 640, 480);
	f.ide.editor.updateViewport({ width: f.presenter.viewportSize.x, height: f.presenter.viewportSize.y }); await f.frame();
	check(transcript.rowAt(Math.trunc(viewport.scrollTop / view.layout.rowHeight))!.entry === anchor,
		'stress: resizing preserves the message being read');
	await f.click(view.composerBounds);
	await f.clipboard.writeText('**Still editable** with @cart');
	await f.press('ControlLeft', 'KeyV');
	// Click the bottom visible suggestion, leaving text focus in the composer.
	await f.click({ left: view.composerBounds.left + 8, right: view.composerBounds.left + 24,
		top: view.composerBounds.top - 10, bottom: view.composerBounds.top - 6 });
	check(view.draft.annotations.length === 1 && view.draft.focusTarget.hasFocus, 'stress: pointer accepts a source suggestion without moving text focus');
}

test('Studio assistant: styled Markdown, model settings, responsive footer, live work indicator and restored references', async t => {
	let configuration: AssistantConfiguration = { agent: 'Scripted', model: null, provider: null, effort: null, serviceTier: null };
	let thread: AssistantThread | undefined, received: { references?: readonly AssistantSourceReference[]; prompt: string } | undefined, read: any;
	const assistant = new ScriptedAssistant([async turn => {
		received = turn.input;
		// This provider names a new thread after its first prompt.
		thread = { id: 'thread-1', title: Array.from(turn.input.prompt.trim()).slice(0, 80).join(''), updatedAt: 1 };
		assistant.emit({ type: 'thread', thread });
		const selected = turn.input.references![0].source;
		const sources = await turn.value('studio_list_sources', {});
		read = await turn.value('studio_read_source', { resource: sources.find((resource: any) => resource.contextId === selected.contextId && resource.path === selected.path).resource });
		turn.say(markdown);
	}, turn => turn.hold()], {
		onConnect: assistant => assistant.emit({ type: 'configuration', configuration }),
		handle: {
			models: () => catalog,
			configure: ({ selection }, assistant) => {
				configuration = { ...configuration, model: selection.model, effort: selection.effort ?? configuration.effort,
					serviceTier: selection.serviceTier === undefined ? configuration.serviceTier : selection.serviceTier };
				assistant.emit({ type: 'configuration', configuration });
				return undefined;
			},
			// This provider ends the running turn when asked to stop.
			interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
			history: () => ({ threads: [thread!], nextCursor: null }),
			open: ({ id }) => {
				assert.equal(id, thread!.id);
				return { thread: thread!, configuration, nextCursor: null, entries: [
					{ kind: 'user', text: received!.prompt, references: received!.references }, { kind: 'assistant', text: markdown }] };
			},
		},
	});
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, cycles, until, harness, press, frame, presenter } = f;
	await f.waitForTestFrame();
	harness.openLuaSource('cart.lua'); await frame();
	await press('ControlLeft', 'Home'); await f.clipboard.writeText('-- REFERENCED WORKING COPY\n'); await press('ControlLeft', 'KeyV');
	await f.runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant expected');
	const conversation = ide.editor.assistant, paused = cycles();
	const picker = ide.editor.editorParts.activePart.quickInput;
	const emptyComposerHeight = view.composerBounds.bottom - view.composerBounds.top;
	await submitAssistantText(f, '/model');
	await until(() => picker.visible, 'presentation: native model catalog picker');
	await frame(); await press('Enter');
	const initialEffort = picker.model.list.rows[picker.model.list.selectionIndex].item.label;
	await press('Enter');
	await until(() => conversation.state === 'ready' && conversation.configuration?.effort === initialEffort, 'presentation: session defaults accepted without a thread');
	const selectedModel = conversation.configuration!.model!;
	check(conversation.thread === undefined && conversation.entries.length === 0, 'presentation: settings create neither transcript noise nor phantom history');
	await submitAssistantText(f, '/effort'); await until(() => picker.visible, 'presentation: effort picker');
	await press('ArrowDown');
	const selectedEffort = picker.model.list.rows[picker.model.list.selectionIndex].item.label;
	await press('Enter');
	await until(() => conversation.state === 'ready' && conversation.configuration?.effort === selectedEffort, 'presentation: effort changed through keyboard');
	await submitAssistantText(f, '/fast'); await until(() => picker.visible, 'presentation: speed picker');
	await press('ArrowDown'); await press('Enter');
	await until(() => conversation.state === 'ready' && conversation.configuration?.serviceTier === 'priority', 'presentation: speed selection configures the session');
	await submitAssistantText(f, '/model'); await until(() => picker.visible, 'presentation: cancel picker'); await press('Escape');
	check(conversation.configuration!.model === selectedModel && conversation.thread === undefined, 'presentation: cancel keeps existing settings');
	await f.click(view.composerBounds);
	await f.clipboard.writeText('One two three\n'.repeat(10)); await press('ControlLeft', 'KeyV'); await frame();
	check(view.composerBounds.bottom - view.composerBounds.top > emptyComposerHeight, 'presentation: long draft grows the composer');
	check(view.composer.firstRow > 0, 'presentation: long draft scrolls to the caret');
	await press('ControlLeft', 'Home'); check(view.composer.firstRow === 0, 'presentation: Home reveals the beginning');
	await press('ControlLeft', 'KeyA'); await press('Backspace'); await frame();
	check(view.composerBounds.bottom - view.composerBounds.top === emptyComposerHeight, 'presentation: deleting the draft returns transcript space');
	const draftMarkdown = '**Bold** *italic* `velocity_x_q8` ~~previous~~\n- [x] Keep markers\n```lua\n\treturn 7\n```\n[Guide](https://example.com)';
	await f.clipboard.writeText(draftMarkdown); await press('ControlLeft', 'KeyV');
	ide.editor.preferences.fontVariant = 'msx'; await frame();
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	const cursor = draftMarkdown.indexOf('italic') + 2;
	const cursorX = view.composerBounds.left + 3 + view.composer.rows[0].advances[cursor];
	await f.click({ left: cursorX - 1, right: cursorX + 1, top: view.composerBounds.top + 2, bottom: view.composerBounds.top + 2 + view.layout.rowHeight });
	check(getCursorOffset(view.draft) === cursor, 'presentation: styled source pointer positions the raw-text caret');
	for (let index = 0; index < 5; index++) await press('ShiftLeft', 'ArrowRight');
	await press('ControlLeft', 'KeyC');
	check((await f.clipboard.readText()) === draftMarkdown.slice(cursor, cursor + 5), 'presentation: selection Copy includes source Markdown delimiters');
	await press('ControlLeft', 'KeyX');
	const editedDraft = view.draft.text;
	check(editedDraft === draftMarkdown.slice(0, cursor) + draftMarkdown.slice(cursor + 5), 'presentation: Cut edits source, not the styled projection');
	await press('ControlLeft', 'KeyZ'); check(view.draft.text === draftMarkdown, 'presentation: styled draft Undo restores original source');
	await press('ControlLeft', 'KeyY'); check(view.draft.text === editedDraft, 'presentation: styled draft Redo restores the edit');
	await press('ControlLeft', 'KeyZ');
	await press('ControlLeft', 'KeyA'); await press('Backspace');
	ide.editor.preferences.fontVariant = 'tiny'; await frame();
	await f.click(view.composerBounds);
	await f.clipboard.writeText('Inspect the mijter enemy, then explain the change. @cart'); await press('ControlLeft', 'KeyV');
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	// Returning to the composer restores suggestions without creating another prompt.
	await press('ArrowLeft'); await press('ArrowRight');
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	await press('ArrowLeft'); await press('ArrowRight'); await press('Enter');
	check(view.draft.annotations.length === 1, 'presentation: Enter accepts a source reference without sending a turn');
	const references = view.draft.annotations.map(span => ({ from: span.from, to: span.to, source: span.data }));
	const referencePrompt = view.draft.text;
	await press('ControlLeft', 'KeyZ'); check(view.draft.annotations.length === 0, 'presentation: Undo removes the reference insertion');
	await press('ControlLeft', 'KeyY'); check(view.draft.annotations.length === 1, 'presentation: Redo restores its source identity');
	await press('ControlLeft', 'Enter');
	await until(() => conversation.entries.some(entry => entry.kind === 'assistant') && conversation.state === 'ready', 'presentation: actual Markdown reply');
	await until(() => conversation.thread?.title === Array.from(referencePrompt.trim()).slice(0, 80).join(''), 'presentation: persisted conversation title');
	await frame();
	const styles = view.transcript.rows.flatMap(row => row.runs.map(run => run.style));
	for (const style of [TextStyle.Bold, TextStyle.Italic, TextStyle.Code]) check(styles.some(value => (value & style) !== 0), 'presentation: parsed Markdown style ' + style);
	check(cycles() === paused, 'presentation: host UI does not run the game');
	const rows = view.transcript.rows.slice();
	for (let index = 0; index < 20; index++) await frame();
	check(rows.every((row, index) => row === view.transcript.rows[index]), 'presentation: idle frames retain layout');
	ide.editor.preferences.fontVariant = 'msx'; await frame();
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	const reply = conversation.entries.find(entry => entry.kind === 'assistant')!;
	const codeRow = view.transcript.rows.findIndex((row, index) => row.entry === reply && row.code
		&& view.viewport.offsetTop + (index + view.transcript.firstRow) * view.layout.rowHeight >= view.viewport.bounds.top
		&& view.viewport.offsetTop + (index + view.transcript.firstRow + 1) * view.layout.rowHeight <= view.viewport.bounds.bottom);
	check(codeRow >= 0, 'presentation: a formatted code row is visible for pointer selection');
	const codeTop = view.viewport.offsetTop + (codeRow + view.transcript.firstRow) * view.layout.rowHeight;
	const codeBounds = { left: 12, right: 24, top: codeTop, bottom: codeTop + view.layout.rowHeight };
	await f.click(codeBounds);
	await press('ControlLeft', 'KeyC');
	check(view.selection.entry === reply && view.selection.imageIndex === undefined && (await f.clipboard.readText()) === reply.text.getText(), 'presentation: click and Copy preserve the complete original Markdown');
	await until(() => !editorFeedbackState.message.visible, 'presentation: shared clipboard confirmation expires without running the guest');
	await f.click({ ...codeBounds, left: view.viewport.bounds.right - 2, right: view.viewport.bounds.right - 1 });
	check(view.selection.entry === undefined, 'presentation: whitespace beside text clears the message selection');
	check(!ide.editor.commands.isEnabled('assistant.copy'), 'presentation: Copy is unavailable without a selected message');
	await f.click(codeBounds);
	const gap = view.transcript.rows.findIndex(row => row.runs.length === 0);
	const gapTop = view.viewport.offsetTop + (gap + view.transcript.firstRow) * view.layout.rowHeight;
	await f.click({ left: 12, right: 24, top: gapTop, bottom: gapTop + view.layout.rowHeight });
	check(view.selection.entry === undefined, 'presentation: an empty separator does not select its neighbouring message');
	await f.click(codeBounds);
	await f.click({ left: 12, right: 24, top: view.viewport.bounds.bottom - 2, bottom: view.viewport.bounds.bottom - 1 });
	check(view.selection.entry === undefined, 'presentation: empty transcript space clears the message selection');
	await f.click(codeBounds);
	await f.click(view.composerBounds);
	check(view.selection.entry === reply && view.selection.imageIndex === undefined && view.draft.focusTarget.hasFocus,
		'presentation: composer focus retains the exact transcript target without borrowing its clipboard selection');
	await f.click(codeBounds);
	await press('Escape');
	check(view.selection.entry === undefined, 'presentation: Escape clears transcript selection');
	await f.click(codeBounds);
	await press('ArrowUp'); await press('End');
	// Exercise a phone-width logical surface, not CSS scaling of a wide screenshot.
	presenter.setFixedRenderTargetSize(320, 384, 320, 384);
	ide.editor.updateViewport({ width: presenter.viewportSize.x, height: presenter.viewportSize.y });
	await frame();
	check(view.footerTop + (view.footer.lines.length - 1) * view.layout.rowHeight + 2 <= view.layout.bottom, 'presentation: footer text is above the global status clip');
	check(view.footer.lines.length > 1 && view.footer.lines.every(line => measureTextRange(line, 0, line.length) <= view.layout.right - 8), 'presentation: narrow footer keeps all settings in bounded rows');
	for (const row of view.transcript.rows) for (const run of row.runs) check(run.x + run.width <= view.layout.right - 16, 'presentation: styles wrap within the narrow transcript');
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	await submitAssistantText(f, '/model'); await until(() => picker.visible, 'presentation: narrow model picker');
	await frame(); await press('Escape');
	ide.editor.preferences.fontVariant = 'tiny'; await frame();
	await f.click(view.composerBounds); await f.clipboard.writeText(draftMarkdown); await press('ControlLeft', 'KeyV');
	await press('ControlLeft', 'Home');
	ide.editor.preferences.fontVariant = 'msx'; await frame();
	await press('ControlLeft', 'End');
	await press('ControlLeft', 'KeyA'); await press('Backspace');
	ide.editor.preferences.fontVariant = 'tiny'; await frame();
	await f.click(view.composerBounds);
	await f.clipboard.writeText('Keep investigating while I review the result. @cart'); await press('ControlLeft', 'KeyV');
	await press('Tab');
	check(view.draft.annotations.length === 1 && view.draft.focusTarget.hasFocus, 'presentation: Tab accepts a reference without moving focus');
	await press('ControlLeft', 'Enter');
	await until(() => assistant.turns.length === 2 && conversation.state === 'running', 'presentation: second turn is working'); await frame();
	check(conversation.state === 'running' && view.busySince !== undefined && view.activityText.length > 0, 'presentation: work indicator is visible before any response text');
	// The elapsed clock is wall time: the conversation measures work, not the paused game.
	await setTimeout(1100); await frame();
	check(view.activitySecond >= 1, 'presentation: elapsed clock runs while the game is paused');
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	await until(() => conversation.state === 'ready', 'presentation: Stop settles'); await frame();
	check(view.busySince === undefined && view.activityText === '', 'presentation: activity disappears after Stop');
	await submitAssistantText(f, '/history'); await until(() => picker.visible, 'presentation: browse native history'); await press('Enter');
	await until(() => conversation.state === 'ready' && conversation.entries.some(entry => entry.references?.length === 1), 'presentation: native history restores source references');
	check(conversation.entries.some(entry => entry.text.getText() === referencePrompt && JSON.stringify(entry.references) === JSON.stringify(references)),
		'presentation: history retains the original prompt and exact reference ranges');
	await exerciseLongAssistantHistory(f, view);
	check(cycles() === paused, 'presentation: host UI never runs the game');

	assistant.verify();
	assert.equal(assistant.connects, 1);
	assert.deepEqual(received!.references, references, 'the provider receives the exact selected source, not just the filename');
	const saved = await readFile('carts/studio_test/cart.lua', 'utf8');
	assert.equal(read.source, '-- REFERENCED WORKING COPY\n' + saved);
	assert.equal(await readFile(join(f.root, 'carts/studio_test/cart.lua'), 'utf8'), saved, 'reference reads neither require nor perform Save');
	assert.deepEqual(assistant.commands.filter(command => command.type === 'configure').map(command => command.selection), [
		{ model: 'scripted-model', effort: 'medium', serviceTier: 'default' }, { model: 'scripted-model', effort: selectedEffort },
		{ model: 'scripted-model', serviceTier: 'priority' }], 'the pickers configure the chosen model, effort and speed');
	assert.equal(selectedModel, 'scripted-model');
});
