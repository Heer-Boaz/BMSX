import test from 'node:test';
import assert from 'node:assert/strict';
import { startStudio } from '../helpers/studio_flow';

// Contract 16, actor tools: they read the living actors of a paused cart and call their
// actions and methods. The cart's live scene has a runner with a state machine and a
// bystander with a behaviour tree.

test('actor tools read living actors and run their actions and methods', async t => {
	const f = await startStudio(t);
	const { tool } = f;
	await f.waitForTestFrame();
	const { target } = await tool('studio_pause_runtime', { target: (await tool('studio_runtime_status')).target });
	const actors = async (start = 0, count = 50) => tool('studio_list_actors', { inspection: (await tool('studio_inspect_runtime', { target })).inspection, start, count });
	/** The tree of one actor in a new inspection; a call ends the inspection before it. */
	const tree = async (id: string): Promise<any[]> => {
		const actor = (await actors()).actors.find((item: any) => item.id.display === id);
		return (await tool('studio_read_actor_tree', { actor: actor.reference, start: 0, count: 50 })).nodes;
	};
	const node = (nodes: any[], kind: string, label?: string) => nodes.find(item => item.kind === kind && (label === undefined || item.label === label));
	const selected = (nodes: any[]) => nodes.filter(item => item.kind === 'state' && item.activity.value).map(item => item.label);

	await t.test('studio_list_actors, studio_read_actor_tree and studio_read_actor_node', async () => {
		const list = await actors();
		assert.equal(list.total, 5);
		assert.deepEqual(list.actors.slice(3).map((item: any) => [item.id.display, item.definitionId.display, item.active]),
			[['runner', 'studio_test.runner', true], ['bystander', 'studio_test.bystander', true]]);
		const page = await actors(3, 1);
		assert.deepEqual([page.total, page.actors.map((item: any) => item.id.display)], [5, ['runner']], 'a page is part of the same list');

		const runner = await tree('runner');
		assert.deepEqual(runner.filter(item => item.kind !== 'component').map(item => [item.kind, item.label]),
			[['actor', 'runner'], ['timeline', 'pulse'], ['machine', 'studio_test.motion'], ['state', 'blocked'], ['state', 'idle'], ['state', 'moving']]);
		assert.deepEqual(selected(runner), ['idle'], 'the machine is in its initial state');
		assert.equal(node(await tree('bystander'), 'tree').label, 'BT studio_test.roam');

		const details = await tool('studio_read_actor_node', { node: node(await tree('runner'), 'actor').reference });
		const shown = Object.fromEntries(details.properties.map((property: any) => [property.label, property.value]));
		assert.deepEqual([shown.ID, shown.Definition, shown.oy], ['runner', 'studio_test.runner', '24'], 'the properties are the stored fields of this actor');
	});

	await t.test('studio_list_actor_operations, studio_actor_action and studio_call_actor_method', async () => {
		let runner = await tree('runner');
		const operations = await tool('studio_list_actor_operations', { node: node(runner, 'actor').reference });
		assert.deepEqual(operations.actions.map((action: any) => action.name), ['add_tag', 'remove_tag', 'mark_for_disposal']);
		assert.ok(operations.methods.some((method: any) => method.name === 'has_tag'));
		assert.deepEqual((await tool('studio_list_actor_operations', { node: node(runner, 'timeline').reference })).actions.map((action: any) => action.name),
			['play', 'stop', 'scrub_time', 'seek_time']);

		const hasTag = async (id: string) => (await tool('studio_call_actor_method', { node: node(await tree(id), 'actor').reference, method: 'has_tag', arguments: "'chosen'" })).values;
		const tagged = await tool('studio_actor_action', { node: node(runner, 'actor').reference, method: 'add_tag', arguments: "'chosen'" });
		assert.deepEqual([tagged.status, tagged.invoked], ['completed', true]);
		await assert.rejects(tool('studio_read_actor_node', { node: node(runner, 'actor').reference }), /expired/, 'a call ends the inspection it was made from');
		assert.deepEqual([await hasTag('runner'), await hasTag('bystander')], [['true'], ['false']], 'only the chosen actor has the tag');

		runner = await tree('runner');
		await tool('studio_actor_action', { node: node(runner, 'state', 'moving').reference, method: 'transition_to', arguments: '' });
		runner = await tree('runner');
		assert.deepEqual(selected(runner), ['moving']);
		assert.equal(node(runner, 'timeline', 'pulse').activity.value, true, 'entering the state ran its callback');
		await tool('studio_actor_action', { node: node(runner, 'state', 'blocked').reference, method: 'transition_to', arguments: '' });
		assert.deepEqual(selected(await tree('runner')), ['moving'], 'a completed call is not a transition: the guard refused');
		const at = f.cycles(); for (let index = 0; index < 4; index++) await f.frame();
		assert.equal(f.cycles(), at, 'the cart is still paused after the calls');
	});

	await t.test('studio_actor_execution_status and studio_control_actor follow a call that stops at a breakpoint', async () => {
		const idle = await tool('studio_actor_execution_status', { target });
		assert.deepEqual([idle.canExecute, idle.canControl, idle.lastResult.status], [true, false, 'completed']);

		const file = (await tool('studio_list_debug_sources', { target })).find((item: any) => item.path === 'cartlib/world/world_object.lua').source;
		const lines: string[] = (await tool('studio_read_debug_source', { source: file })).text.split('\n');
		await tool('studio_set_breakpoints', { source: file, lines: [lines.findIndex(line => line.includes('function world_object:has_tag(')) + 2] });
		const call = await tool('studio_call_actor_method', { node: node(await tree('runner'), 'actor').reference, method: 'has_tag', arguments: "'chosen'" });
		assert.deepEqual([call.status, call.invoked, call.values], ['paused', true, []]);
		const stopped = await tool('studio_actor_execution_status', { target });
		assert.deepEqual([stopped.canExecute, stopped.canControl, stopped.active.id], [false, true, call.id]);
		assert.equal((await tool('studio_runtime_status')).stop.reason, 'breakpoint');

		await tool('studio_set_breakpoints', { source: file, lines: [] });
		const finished = await tool('studio_control_actor', { target, operation: call.id, action: 'continue' });
		assert.deepEqual([finished.id, finished.status, finished.values], [call.id, 'completed', ['true']]);
		const after = await tool('studio_actor_execution_status', { target });
		assert.deepEqual([after.canExecute, after.canControl, after.lastResult.id], [true, false, call.id]);
	});
});
