import test from 'node:test';
import assert from 'node:assert/strict';
import { asInteger } from '../../machine/ts/machine/cpu/values/value';
import { startStudio } from '../helpers/studio_flow';

// Contract 16, source tools: each tool is called directly on one Studio. A proposal is
// applied the way the review pane's Apply does.

const VALUE = 'carts/edit_restart_test/value.lua';

test('source tools read, propose, save and undo working copies', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	const { tool, toolResult, until } = f;
	await until(() => f.tasks.ready && asInteger(f.guest.global('edit_restart_new_game_count')) === 1, 'the cart reaches its main loop');
	const original = f.files.records.get(VALUE)!.contents;
	// Handles and receipts belong to one turn: every read lists the sources again.
	const listed = async (path: string) => (await tool('studio_list_sources')).find((item: any) => item.path === path);
	const read = async () => tool('studio_read_source', { resource: (await listed('value.lua')).resource });
	/** A proposal ends its turn; the user then applies it in the review pane, and a changed source ends the turn that read it. */
	const propose = async (name: string, input: unknown) => {
		const result = await toolResult(name, input);
		if (result.kind !== 'proposal') throw new Error(`${name} answers with a proposal`);
		f.endToolTurn();
		return result.proposal;
	};

	await t.test('studio_list_sources, studio_read_source, studio_read_source_status and studio_read_diagnostics', async () => {
		const value = await listed('value.lua'), entry = await listed('entry.lua');
		assert.deepEqual([value.mode, value.readOnly, entry.contextId], ['lua', false, value.contextId]);
		const source = await read();
		assert.equal(source.source, original);
		const status = await tool('studio_read_source_status', { receipt: source.receipt });
		assert.deepEqual([status.dirty, status.runtime], [false, 'applied'], 'unchanged source is what the cart runs');
		assert.deepEqual((await tool('studio_read_diagnostics', { receipt: source.receipt })).diagnostics, []);
	});

	await t.test('studio_propose_edits changes nothing until it is applied', async () => {
		const source = await read(), offset = source.source.indexOf('return 0');
		const proposal = await propose('studio_propose_edits', { title: 'Return seven',
			files: [{ receipt: source.receipt, edits: [{ offset, deleteLength: 8, expectedText: 'return 0', text: 'return 7' }] }] });
		assert.equal((await read()).source, original, 'a proposal is not an edit');
		await proposal.apply(); f.endToolTurn();
		const applied = await read();
		assert.equal(applied.source, original.replace('return 0', 'return 7'));
		const status = await tool('studio_read_source_status', { receipt: applied.receipt });
		assert.deepEqual([status.dirty, status.runtime], [true, 'pending'], 'applied text is unsaved and not yet what the cart runs');
		assert.equal(f.files.records.get(VALUE)!.contents, original, 'applying does not save');
		await assert.rejects(tool('studio_read_source_status', { receipt: source.receipt }), 'a receipt of an earlier turn is refused');
	});

	await t.test('studio_save_source writes the text it read; studio_edit_history undoes and redoes', async () => {
		const edited = await read();
		const saved = await tool('studio_save_source', { receipt: edited.receipt });
		assert.equal(saved.status, 'saved');
		assert.equal(f.files.records.get(VALUE)!.contents, edited.source);
		assert.equal((await tool('studio_read_source_status', { receipt: edited.receipt })).dirty, false);

		const undo = await tool('studio_edit_history', { receipt: edited.receipt, direction: 'undo' });
		assert.deepEqual([undo.changed, undo.dirty], [true, true], 'the undone text differs from the saved file');
		f.endToolTurn();
		const undone = await read();
		assert.equal(undone.source, original);
		await tool('studio_edit_history', { receipt: undone.receipt, direction: 'redo' });
		f.endToolTurn();
		assert.equal((await read()).source, edited.source);
		assert.equal(f.files.records.get(VALUE)!.contents, edited.source, 'Undo and Redo do not write');
	});

	await t.test('studio_read_diagnostics reports a syntax error at its line', async () => {
		const source = await read();
		const proposal = await propose('studio_propose_edits', { title: 'Break it', files: [{ receipt: source.receipt, edits: [{ offset: 0, deleteLength: 0, expectedText: '', text: '-- fine\nlocal = = 1\n' }] }] });
		await proposal.apply(); f.endToolTurn();
		const broken = await read();
		let diagnostics: any;
		await until(() => { void tool('studio_read_diagnostics', { receipt: broken.receipt }).then(value => diagnostics = value); return diagnostics?.status === 'ready'; }, 'diagnostics are ready');
		assert.deepEqual(diagnostics.diagnostics.map((item: any) => [item.row, item.severity]), [[1, 'error']], 'one error, on the second line');
		await tool('studio_edit_history', { receipt: broken.receipt, direction: 'undo' }); f.endToolTurn();
	});

	await t.test('studio_propose_source adds a new source file once it is applied', async () => {
		const { contextId } = await listed('value.lua');
		const proposal = await propose('studio_propose_source', { title: 'New module', contextId, path: 'extra.lua', source: 'return { answer = 42 }\n' });
		assert.equal(await listed('extra.lua'), undefined);
		await proposal.apply(); f.endToolTurn();
		const extra = await listed('extra.lua');
		const created = await tool('studio_read_source', { resource: extra.resource });
		assert.equal(created.source, 'return { answer = 42 }\n');
		assert.equal((await tool('studio_read_source_status', { receipt: created.receipt })).runtime, 'pending', 'the running cart does not have the new file');
		assert.equal(f.files.records.get('carts/edit_restart_test/extra.lua')!.contents, 'return { answer = 42 }\n', 'the new file is in the workspace');
	});
});
