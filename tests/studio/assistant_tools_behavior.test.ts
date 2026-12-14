import test from 'node:test';
import assert from 'node:assert/strict';
import { startStudio } from '../helpers/studio_flow';

// Contract 16, behaviour tools: they read the registrations a source writes and propose
// edits to it. Each proposal is applied the way the review pane's Apply does, and the
// result is read back as source text.

const source = (initial: string) => `local trees<const> = require('cartlib/behaviour_tree/library')
local effects<const> = require('cartlib/actioneffects')
local fsm<const> = require('cartlib/fsm/library')

fsm.register('probe.door', { initial = '${initial}', states = {
	closed = { on = { toggle = '../open' }, listen = { toggle = '../closed' } },
	open = {},
} })
trees.register('probe.patrol', { root = { type = 'sequence', children = {
	{ type = 'wait', duration_ms = 100 },
	{ type = 'wait', duration_ms = 200 },
} } })
effects.register_effect('probe.dash', { cooldown_ms = 10, required_tags = { 'grounded' } })
`;

test('behaviour tools read authored registrations and propose edits to their source', async t => {
	const f = await startStudio(t);
	const { tool, toolResult } = f;
	await f.waitForTestFrame();
	const listed = async () => (await tool('studio_list_sources')).find((item: any) => item.path === 'probe.lua');
	const text = async () => (await tool('studio_read_source', { resource: (await listed()).resource })).source;
	/** Ask for a proposal and apply it; both end the turn that read the source. */
	const apply = async (name: string, input: unknown) => {
		const result = await toolResult(name, input);
		if (result.kind !== 'proposal') throw new Error(`${name} answers with a proposal`);
		f.endToolTurn();
		await result.proposal.apply(); f.endToolTurn();
	};
	/** The nodes of one registration of probe.lua, as the current working copy writes it. */
	const nodes = async (semanticId: string) => {
		const entry = (await tool('studio_list_behaviors')).find((item: any) => item.semanticId === semanticId && item.resource.path === 'probe.lua');
		return (await tool('studio_read_behavior', { behavior: entry.behavior })).nodes;
	};
	const { contextId } = (await tool('studio_list_sources')).find((item: any) => item.path === 'cart.lua');
	await apply('studio_propose_source', { title: 'Behaviours', contextId, path: 'probe.lua', source: source('closed') });

	await t.test('studio_list_behaviors and studio_read_behavior', async () => {
		const behaviors = await tool('studio_list_behaviors');
		const found = (path: string) => behaviors.filter((item: any) => item.resource.path === path).map((item: any) => [item.behaviorKind, item.semanticId]);
		assert.deepEqual(found('probe.lua'), [['state_machine', 'probe.door'], ['behavior_tree', 'probe.patrol'], ['action_effect', 'probe.dash']], 'an unsaved working copy is listed');
		assert.deepEqual(found('scenes/live.lua'), [['state_machine', 'studio_test.motion'], ['behavior_tree', 'studio_test.roam']]);

		const door = await tool('studio_read_behavior', { behavior: behaviors.find((item: any) => item.semanticId === 'probe.door').behavior });
		const routes = door.nodes.filter((node: any) => node.kind === 'event');
		assert.equal(routes.length, 2);
		assert.notDeepEqual(routes[0].node, routes[1].node);
		const states = door.nodes.filter((node: any) => node.kind === 'state');
		assert.deepEqual(states.map((node: any) => [node.label, node.detail, node.actions]), [['closed', 'initial', []], ['open', '', ['fsm.set_initial']]]);
		assert.deepEqual(door.entries.map((entry: any) => [entry.kind, entry.target.node]), [['initial', states[0].node]], 'the machine enters its initial state');
		const waits = (await nodes('probe.patrol')).filter((node: any) => node.label === 'wait');
		assert.deepEqual(waits.map((node: any) => node.actions), [['bt.remove', 'bt.duplicate', 'bt.move_down'], ['bt.remove', 'bt.duplicate', 'bt.move_up']], 'a child can only move where there is room');
	});

	await t.test('studio_propose_fsm_initial rewrites the initial state', async () => {
		const state = (label: string, list: any[]) => list.find(node => node.kind === 'state' && node.label === label);
		await assert.rejects(tool('studio_propose_fsm_initial', { state: state('closed', await nodes('probe.door')).node }), 'the initial state cannot be made initial again');
		await apply('studio_propose_fsm_initial', { state: state('open', await nodes('probe.door')).node });
		assert.equal(await text(), source('open'), 'nothing else in the source changed');
		assert.equal(state('open', await nodes('probe.door')).detail, 'initial');
	});

	await t.test('studio_propose_bt_child_edit moves, duplicates and removes a child', async () => {
		const edit = async (index: number, operation: string) => {
			const waits = (await nodes('probe.patrol')).filter((node: any) => node.label === 'wait');
			await apply('studio_propose_bt_child_edit', { child: waits[index].node, operation });
			const written = await text();
			return [...written.matchAll(/duration_ms = (\d+)/g)].map(match => Number(match[1]));
		};
		assert.deepEqual(await edit(0, 'move_down'), [200, 100]);
		assert.deepEqual(await edit(1, 'move_up'), [100, 200]);
		assert.deepEqual(await edit(0, 'duplicate'), [100, 100, 200]);
		assert.deepEqual(await edit(0, 'remove'), [100, 200]);
		assert.equal(await text(), source('open'), 'a removed child leaves no empty line behind');
	});

	await t.test('studio_propose_effect_value replaces a written value', async () => {
		const cooldown = (await nodes('probe.dash')).find((node: any) => node.label === 'cooldown_ms = 10');
		assert.deepEqual([cooldown.actions, cooldown.write.expression], [['effect.set_value'], '10']);
		await apply('studio_propose_effect_value', { property: cooldown.node, expression: 'base_cooldown * 2' });
		assert.ok((await text()).endsWith("effects.register_effect('probe.dash', { cooldown_ms = base_cooldown * 2, required_tags = { 'grounded' } })\n"));
		await assert.rejects(tool('studio_propose_effect_value', { property: (await nodes('probe.dash'))[1].node, expression: 'local = =' }), 'text that is not an expression is refused');
	});
});
