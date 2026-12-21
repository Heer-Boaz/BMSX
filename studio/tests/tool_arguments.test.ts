import test from 'node:test';
import assert from 'node:assert/strict';
import { argumentMismatch } from '../workbench/services/assistant/tool_input';
import { StudioMcpApi } from '../node/studio/mcp';
import type { StudioSessions } from '../node/studio/sessions';

// A call with wrong argument names is answered with the names to correct, not with a
// domain error about a value the caller never sent under that name.

test('argumentMismatch names unknown, missing and expected arguments', () => {
	assert.equal(argumentMismatch(['session'], ['session'], ['session']), undefined);
	assert.equal(argumentMismatch(['sessionId'], ['session'], ['session']), 'Unknown argument sessionId; missing session; expected session.');
	assert.equal(argumentMismatch(['a', 'b'], [], []), 'Unknown arguments a, b; this tool takes no arguments.');
	assert.equal(argumentMismatch([], ['target', 'mode'], ['target']), 'Missing target; expected target, mode (optional).');
	assert.equal(argumentMismatch(['extra'], ['target'], [], false), undefined, 'an open schema admits other names');
});

test('Studio MCP admits argument names against the published schema of every tool', async () => {
	const invoked: string[] = [];
	const sessions = { list: () => [], invoke: async (session: string) => { invoked.push(session); return { success: true, data: {} }; } } as unknown as StudioSessions;
	const api = new StudioMcpApi(sessions, [], new Map());
	const call = (name: string, input: Record<string, unknown>) =>
		(api as unknown as { call(client: unknown, name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<any> })
			.call({ contexts: new Map() }, name, input, new AbortController().signal);
	const wrong = await call('studio_open_context', { sessionId: 'a' });
	assert.deepEqual([wrong.isError, wrong.content[0].text], [true, 'Error: Unknown argument sessionId; missing session; expected session.']);
	assert.deepEqual(invoked, [], 'a misnamed call reaches no session');
	assert.match((await call('studio_list_sessions', { workspace: 'x' })).content[0].text, /Unknown argument workspace; this tool takes no arguments/);
	assert.match((await call('studio_no_such_tool', {})).content[0].text, /Unknown Studio tool: studio_no_such_tool/);
	assert.equal((await call('studio_open_context', { session: 'a' })).isError, false);
	assert.deepEqual(invoked, ['a']);
});
