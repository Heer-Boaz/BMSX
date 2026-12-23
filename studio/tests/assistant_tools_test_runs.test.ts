import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asInteger } from 'bmsx-machine/machine/cpu/values/value';
import { startStudio } from './helpers/studio_flow';

// Contract 16, test tools: they run, inspect and debug the cases of a Scenario Lab suite
// on a test machine of their own, beside the game that runs in the Studio.

const SUITE = `local function descend(level)
	local doubled<const> = level * 2
	if level < 2 then
		local deeper<const> = descend(level + 1)
		return deeper + doubled
	end
	error('probe failed at ' .. doubled)
end

return { kind = 'integration', tests = {
	passes = function(t)
		t:wait_ticks(2)
		t:log('body ran')
		assert(edit_restart_init_count == 1)
	end,
	fails = function(t)
		-- The cart starts during the first tick.
		t:wait_ticks(1)
		descend(edit_restart_init_count)
	end,
	waits = function(t)
		t:wait_ticks(2900)
	end,
	machine_fault = function(t)
		local unaligned<const>: *word = 0x00000001
		*unaligned = 1
	end,
	game_fails = function(t)
		-- The cart has not started: its init calls this.
		require('value').get = nil
		t:wait_ticks(2)
	end,
} }
`;
const lineOf = (text: string) => SUITE.split('\n').findIndex(line => line.includes(text)) + 1;
const DOUBLE = lineOf('local doubled'), TEST = lineOf('if level <'), DEEPER = lineOf('local deeper'), ERROR = lineOf("error('probe failed"),
	CALL = lineOf('descend(edit_restart_init_count)'), NO_STATEMENT = lineOf('return { kind') - 1;
const GAME = readFileSync('carts/edit_restart_test/entry.lua', 'utf8').split('\n');
const GAME_CALL = GAME.findIndex(line => line.includes('probe_value.get()')) + 1, GAME_INIT = GAME.indexOf('init()') + 1;

test('test tools run, inspect and debug the cases of a suite', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	const { tool, toolResult } = f;
	await f.until(() => f.tasks.ready && asInteger(f.guest.global('edit_restart_new_game_count')) === 1, 'the cart reaches its main loop');
	const { contextId } = (await tool('studio_list_sources')).find((item: any) => item.path === 'value.lua');
	const created = await toolResult('studio_propose_source', { title: 'Suite', contextId, path: 'probe_assert.lua', source: SUITE });
	if (created.kind !== 'proposal') throw new Error('a new source is a proposal');
	f.endToolTurn(); await created.proposal.apply(); f.endToolTurn();
	const cases = (await tool('studio_list_tests')).roots.flatMap((root: any) => root.modules).flatMap((module: any) => module.cases);
	const scope = (name: string) => cases.find((item: any) => item.name === name).scope;
	/** The variables of one stack frame as shown, by name. */
	const variables = async (frame: any, kind: string) => {
		const found = (await tool('studio_read_test_frame_scopes', { frame: frame.reference })).scopes.find((item: any) => item.kind === kind);
		const { entries } = await tool('studio_read_test_values', { reference: found.reference, start: 0, count: 50 });
		return Object.fromEntries(entries.map((entry: any) => [entry.key.display, entry.value.display]));
	};
	const position = (frames: any[]) => frames.map(frame => [frame.functionName, frame.line]);
	let failedCase: string, passed: any, failed: any;

	await t.test('studio_list_tests, studio_start_test_run, studio_wait_test_run and studio_read_test_result', async () => {
		assert.deepEqual(cases.map((item: any) => item.name), ['passes', 'fails', 'waits', 'machine_fault', 'game_fails']);
		const started = await tool('studio_start_test_run', { scope: scope('passes') });
		assert.deepEqual([started.state, started.testCount, started.completedCount], ['running', 1, 0], 'a start is not a result');
		passed = await tool('studio_wait_test_run', { run: started.run });
		assert.deepEqual([passed.state, passed.passedCount, passed.cases[0].state], ['passed', 1, 'passed']);
		const result = await tool('studio_read_test_result', { result: passed.cases[0].result });
		assert.deepEqual([result.state, result.source, result.failures, result.logs.entries.map((entry: any) => entry.text)], ['passed', SUITE, [], ['body ran']]);

		failed = await tool('studio_wait_test_run', { run: (await tool('studio_start_test_run', { scope: scope('fails') })).run });
		assert.deepEqual([failed.state, failed.failedCount], ['failed', 1]);
		failedCase = failed.cases[0].result;
		const failure = (await tool('studio_read_test_result', { result: failedCase })).failures;
		assert.deepEqual(failure.map((item: any) => [item.phase, item.message, item.location.resource.path, item.location.line]), [['body', `probe_assert.lua:${ERROR}: probe failed at 4`, 'probe_assert.lua', ERROR]]);

		assert.deepEqual([asInteger(f.guest.global('edit_restart_init_count')), asInteger(f.guest.global('edit_restart_new_game_count'))], [1, 1], 'the game in the Studio did not restart');
	});

	await t.test('studio_inspect_test_target, studio_read_test_stack, studio_read_test_frame_source and studio_read_test_values read the failed case', async () => {
		const inspection = await tool('studio_inspect_test_target', { result: failedCase });
		assert.deepEqual([inspection.mode, inspection.canResume, inspection.failures.map((item: any) => item.message)], ['post-mortem', false, [`probe_assert.lua:${ERROR}: probe failed at 4`]]);
		const { frames } = await tool('studio_read_test_stack', { stack: inspection.failures[0].reference, start: 0, count: 10 });
		// The builtin that raises and the BIOS function error are frames on top, as in Lua's traceback.
		assert.deepEqual([position(frames)[0][0], position(frames)[1][0], ...position(frames).slice(2)],
			['__bmsx_error', 'error', ['descend', ERROR], ['descend', DEEPER], ['fails', CALL]]);
		const source = await tool('studio_read_test_frame_source', { frame: frames[2].reference });
		assert.deepEqual([source.path, source.text], ['probe_assert.lua', SUITE], 'the frame shows the suite as it ran');
		const globals = inspection.globals.find((item: any) => item.domain === 0);
		const { entries } = await tool('studio_read_test_values', { reference: globals.reference, start: 0, count: globals.count });
		assert.equal(entries.find((entry: any) => entry.key.display === 'edit_restart_init_count').value.display, '1', 'the test machine ran the cart');
	});

	await t.test('studio_list_test_runs, studio_read_test_run, studio_cancel_test_run and studio_reveal_test_run', async () => {
		const waiting = await tool('studio_start_test_run', { scope: scope('waits') });
		const cancelled = await tool('studio_cancel_test_run', { run: waiting.run });
		assert.deepEqual([cancelled.state, cancelled.cancelledCount], ['cancelled', 1]);
		assert.deepEqual((await tool('studio_list_test_runs')).runs.map((run: any) => [run.run, run.state]),
			[[waiting.run, 'cancelled'], [failed.run, 'failed'], [passed.run, 'passed']], 'newest first');
		assert.deepEqual((await tool('studio_read_test_run', { run: passed.run })).cases.map((item: any) => [item.test.caseName, item.state]), [['passes', 'passed']]);
		assert.equal((await tool('studio_reveal_test_run', { run: failed.run })).run, failed.run);
		assert.equal(f.ide.editor.editorParts.activeGroup.model.activeTab.kind, 'scenario_lab', 'Scenario Lab is opened on the run');
	});

	await t.test('the test debugger tools stop a case at a breakpoint and step through it', async () => {
		const { run } = await tool('studio_debug_test', { scope: scope('fails') });
		let stop = await tool('studio_wait_test_debugger', { run });
		assert.deepEqual([stop.status, stop.reason, stop.canContinue, stop.canStep], ['stopped', 'entry', true, false], 'a debug run stops before the case starts');
		const suite = (await tool('studio_list_test_debug_sources', { run })).sources.find((item: any) => item.path === 'probe_assert.lua').source;
		assert.equal((await tool('studio_read_test_debug_source', { run, source: suite })).text, SUITE);
		const set = await tool('studio_set_test_breakpoints', { run, source: suite, lines: [DOUBLE, NO_STATEMENT] });
		assert.deepEqual(set.breakpoints.map((point: any) => [point.line, point.status]), [[DOUBLE, 'bound'], [NO_STATEMENT, 'no-statement']]);

		const resume = async (mode: string) => stop = await tool('studio_resume_test_debugger', { run, revision: stop.revision, mode });
		/** The stack of the stopped case, with the locals of its innermost frame. */
		const stopped = async () => {
			const inspection = await tool('studio_inspect_test_stop', { run, revision: stop.revision });
			const { frames } = await tool('studio_read_test_stack', { stack: inspection.stack.reference, start: 0, count: 10 });
			return { stack: position(frames), locals: await variables(frames[0], 'locals') };
		};
		const entry = stop.revision;
		assert.equal((await resume('continue')).reason, 'breakpoint');
		await assert.rejects(tool('studio_resume_test_debugger', { run, revision: entry, mode: 'continue' }), 'an earlier stop cannot be resumed again');
		let at = await stopped();
		assert.deepEqual([at.stack, at.locals.level, 'doubled' in at.locals], [[['descend', DOUBLE], ['fails', CALL]], '1', false]);
		await resume('over');
		at = await stopped();
		assert.deepEqual([at.stack[0], at.locals.doubled], [['descend', TEST], '2']);
		await resume('over'); await resume('into');
		at = await stopped();
		assert.deepEqual([at.stack, at.locals.level], [[['descend', DOUBLE], ['descend', DEEPER], ['fails', CALL]], '2'], 'Step Into enters the call');

		await tool('studio_set_test_breakpoints', { run, source: suite, lines: [] });
		assert.equal((await resume('continue')).status, 'finished');
		assert.equal((await tool('studio_wait_test_debugger', { run })).state, 'failed', 'the case ends with its own outcome');
	});

	await t.test('studio_pause_test_debugger stops a running case', async () => {
		const { run } = await tool('studio_debug_test', { scope: scope('waits') });
		const entry = await tool('studio_wait_test_debugger', { run });
		const running = tool('studio_resume_test_debugger', { run, revision: entry.revision, mode: 'continue' });
		for (let index = 0; index < 4; index++) await f.frame();
		const paused = await tool('studio_pause_test_debugger', { run });
		assert.deepEqual([paused.status, paused.reason, paused.phase], ['stopped', 'pause', 'body']);
		assert.equal((await running).revision, paused.revision, 'the resume answers with the same stop');
		assert.equal((await tool('studio_cancel_test_run', { run })).state, 'cancelled');
	});

	await t.test('a Lua error in the game fails the case with its message, file, line and Lua stack', async () => {
		const run = await tool('studio_wait_test_run', { run: (await tool('studio_start_test_run', { scope: scope('game_fails') })).run });
		const [failure] = (await tool('studio_read_test_result', { result: run.cases[0].result })).failures;
		assert.deepEqual([failure.message, failure.location.resource.path, failure.location.line, failure.stackTrace.split('\n').map((frame: string) => frame.replace(/:\d+ /, ' '))],
			['Attempted to call a non-function value.', 'entry.lua', GAME_CALL, [`entry.lua:${GAME_CALL} (init)`, `entry.lua:${GAME_INIT} (entry)`]]);
		const inspection = await tool('studio_inspect_test_target', { result: run.cases[0].result });
		const { frames } = await tool('studio_read_test_stack', { stack: inspection.failures[0].reference, start: 0, count: 10 });
		assert.deepEqual(position(frames), [['init', GAME_CALL], ['entry', GAME_INIT]], 'the retained stack is the game thread, not the monitor that reported the error');

		const faulted = await tool('studio_wait_test_run', { run: (await tool('studio_start_test_run', { scope: scope('machine_fault') })).run });
		const [fault] = (await tool('studio_read_test_result', { result: faulted.cases[0].result })).failures;
		assert.match(fault.message, /^Machine fault: domain 0, cause 00000014h, PC [0-9A-F]{8}h, address 00000001h\.$/, 'a fault that is not a Lua error keeps the machine report');
	});
});
