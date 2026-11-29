import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveStudioFixture } from '../helpers/live_studio';
import { afterTest } from '../helpers/test_cleanup';
import { STUDIO_ACTOR_TOOLS } from '../../ide/workbench/services/assistant/actor_tool_protocol';
import { decodeRuntimeToolRequest } from '../../ide/workbench/services/assistant/runtime_tool_protocol';

test('Actor inspection discovers installed methods without running or exposing an inferior call', async t => {
	const { ide, runtime } = await createLiveStudioFixture(t, { edits: { 'cart.lua': cart => {
		const offset = cart.buffer.getText().indexOf('world:start()');
		assert.notEqual(offset, -1);
		cart.pushEditOperations([{ offset, deleteLength: 0, text: 'function studio_test_actor:typed_probe() error("inspection ran guest code") end\n' }]);
	} } });
	const cpu = runtime.machine.cpu, pc = cpu.pc, cycles = runtime.machine.scheduler.currentNowCycles();
	const lifetime = new AbortController(), tools = ide.tools.open(lifetime.signal);
	afterTest(t, () => lifetime.abort());
	const target = ide.inspection.target;
	const inspected = await tools.execute('studio_inspect_runtime', { target });
	assert.ok('inspection' in inspected.data);
	const listed = await tools.execute('studio_list_actors', { inspection: inspected.data.inspection, start: 0, count: 20 });
	assert.ok('actors' in listed.data, JSON.stringify(listed.data));
	const actor = listed.data.actors.find(item => item.id.display === 'studio_test.first')!;
	assert.ok(actor);
	const tree = await tools.execute('studio_read_actor_tree', { actor: actor.reference, start: 0, count: 100 });
	assert.ok('nodes' in tree.data);
	const node = tree.data.nodes.find(item => item.kind === 'actor')!;
	const operations = await tools.execute('studio_list_actor_operations', { node: node.reference });
	assert.ok('methods' in operations.data && operations.data.methods.some(method => method.name === 'typed_probe'));
	for (const name of ['studio_actor_action', 'studio_call_actor_method', 'studio_control_actor', 'studio_actor_execution_status']) {
		assert.ok(!STUDIO_ACTOR_TOOLS.some(tool => tool.name === name));
		assert.throws(() => decodeRuntimeToolRequest(name, { node: node.reference, method: 'typed_probe', arguments: '' }));
	}
	assert.equal(cpu.pc, pc);
	assert.equal(runtime.machine.scheduler.currentNowCycles(), cycles);
});
