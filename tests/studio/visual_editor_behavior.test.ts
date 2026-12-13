import test from 'node:test';
import assert from 'node:assert/strict';
import { startStudio } from '../helpers/studio_flow';

// Contract 12, Behavior Lens: it draws the state machine and the behaviour tree a source
// registers, and each edit rewrites only its own part of that source. Both belong to
// actors of the running scene, so the saved result is read back after a reboot.

const TASK_ROOT = `	trees.register('studio_test.roam', { root = { type = 'task', task = {
		tick = function(owner) move(owner); return result.running end,
	} } })
`;
const WAIT = "\t\t{ type = 'wait', duration_ms = 100 },\n";
const TASK = "\t\t{ type = 'task', task = { tick = function(owner) move(owner); return result.running end } },\n";
const sequence = (...children: string[]) => `	trees.register('studio_test.roam', { root = { type = 'sequence', children = {\n${children.join('')}	} } })\n`;
const INITIAL = "fsm.register('studio_test.motion', { initial = 'idle', states = {";

test('the Behavior Lens shows the machine and the tree of the source and writes each edit back', async t => {
	const f = await startStudio(t);
	const { tool } = f;
	await f.waitForTestFrame();
	const group = () => f.ide.editor.editorParts.activeGroup.model;
	const type = async (typed: string) => { await f.clipboard.writeText(typed); await f.press('ControlLeft', 'KeyV'); };
	f.harness.openLuaSource('scenes/live.lua'); await f.frame();
	await f.clickTab(group().activeTab.id);
	const model = f.harness.getActiveEditorDocument().model;
	// The cart's tree is one task; the flow gives it two children to order.
	model.pushEditOperations([{ offset: model.buffer.getText().indexOf(TASK_ROOT), deleteLength: TASK_ROOT.length, text: sequence(WAIT, TASK) }]);
	const original = model.buffer.getText();

	/** Open one registration of the source in the lens and wait for its drawing. */
	const openLens = async (command: string, registration: string) => {
		await f.runPaletteCommand(command); await f.frame();
		await type(registration); await f.press('Enter');
		await f.until(() => group().activeTab.kind === 'behavior_lens' && cards().length > 0, `${registration} is drawn`);
	};
	const flatten = (nodes: any[]): any[] => nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);
	const viewport = () => (group().activeTab as any).view.presentation.viewport;
	/** The drawn cards, each once, in the order of the source. */
	const cards = () => [...new Set(flatten(viewport().model.nodes))].filter(node => node.appearance === 'card');
	const titles = () => cards().map(node => node.lines[0].text ?? node.lines[0]);
	const select = async (index: number) => {
		const { bounds } = cards()[index], x = viewport().graphToViewportX((bounds.left + bounds.right) / 2), y = viewport().graphToViewportY(bounds.top + 4);
		await f.click({ left: x - 1, right: x + 1, top: y - 1, bottom: y + 1 });
	};

	await t.test('Set Selected State as Initial rewrites the initial state only', async () => {
		await openLens('Behavior Lens: Open State Machine (FSM)', 'studio_test.motion');
		assert.deepEqual(titles(), ['FSM studio_test.motion', 'idle', 'moving', 'blocked'], 'the states of the source');
		await select(2);
		await f.runPaletteCommand('State Machine: Set Selected State as Initial'); await f.frame();
		assert.equal(model.buffer.getText(), original.replace(INITIAL, INITIAL.replace("'idle'", "'moving'")));
		model.undo(); await f.frame();
		assert.equal(model.buffer.getText(), original, 'one Undo step');
		model.redo(); await f.frame();
	});

	const withInitial = original.replace(INITIAL, INITIAL.replace("'idle'", "'moving'"));
	const tree = (...children: string[]) => withInitial.replace(sequence(WAIT, TASK), sequence(...children));
	await t.test('Move, Duplicate and Remove BT Child rewrite whole children', async () => {
		await openLens('Behavior Lens: Open Behavior Tree (BT)', 'studio_test.roam');
		assert.deepEqual(titles(), ['BT studio_test.roam', 'SEQUENCE', 'WAIT', 'TASK'], 'the nodes of the source');
		await select(3);
		await f.runPaletteCommand('Behavior Lens: Move BT Child Earlier');
		await f.until(() => titles().join() === 'BT studio_test.roam,SEQUENCE,TASK,WAIT', 'the drawing follows the source');
		assert.equal(model.buffer.getText(), tree(TASK, WAIT));
		await select(3);
		await f.runPaletteCommand('Behavior Lens: Duplicate BT Child');
		await f.until(() => titles().length === 5, 'the copy is drawn');
		assert.equal(model.buffer.getText(), tree(TASK, WAIT, WAIT));
		await select(4);
		await f.runPaletteCommand('Behavior Lens: Remove BT Child');
		await f.until(() => titles().length === 4, 'the removed child is gone');
		assert.equal(model.buffer.getText(), tree(TASK, WAIT), 'no empty line is left behind');
	});

	await t.test('the saved machine and tree are what the rebooted cart runs', async () => {
		await f.runPaletteCommand('File: Save All');
		await f.until(() => !model.dirty, 'Save All finishes');
		await f.runPaletteCommand('Run: Reboot');
		await f.until(() => f.ide.boots.latestOperation?.result !== undefined, 'the reboot finishes');
		await f.waitForTestFrame();
		const { target } = await tool('studio_pause_runtime', { target: (await tool('studio_runtime_status')).target });
		const { actors } = await tool('studio_list_actors', { inspection: (await tool('studio_inspect_runtime', { target })).inspection, start: 0, count: 50 });
		const nodes = async (id: string): Promise<any[]> => (await tool('studio_read_actor_tree', { actor: actors.find((actor: any) => actor.id.display === id).reference, start: 0, count: 50 })).nodes;
		assert.deepEqual((await nodes('runner')).filter(node => node.kind === 'state' && node.activity.value).map(node => node.label), ['moving'], 'the runner starts in the new initial state');
		assert.equal((await nodes('bystander')).find(node => node.kind === 'tree').label, 'BT studio_test.roam');
	});
});
