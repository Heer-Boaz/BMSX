import test from 'node:test';
import assert from 'node:assert/strict';
import { asInteger } from 'bmsx-machine/machine/cpu/values/value';
import { startStudio, type StudioFlow } from './helpers/studio_flow';

// Contract 14: breakpoint, step, stack and locals. get() ends in a tail call, so its frame is not on the stack. The flow installs this module through
// Save and Reboot, lets the cart's main loop call get() every frame, and drives the
// debugger through the assistant's debugger tools.
const SUBJECT = `local depth_limit<const> = 3
local calls = 0

local function descend(level, label)
	calls = calls + 1
	local doubled<const> = level * 2
	if level < depth_limit then
		local deeper<const> = descend(level + 1, label)
		return deeper + doubled
	end
	return doubled
end

local get<const> = function()
	return descend(1, 'probe')
end

return {
	get = get,
}
`;
const lineOf = (text: string) => SUBJECT.split('\n').findIndex(line => line.includes(text)) + 1;
const ENTER = lineOf('calls = calls + 1'), DOUBLE = lineOf('local doubled'), TEST = lineOf('if level <'), DEEPER = lineOf('local deeper'),
	SUM = lineOf('return deeper + doubled'), RETURN = lineOf('return doubled');

async function installSubject(f: StudioFlow, subject = SUBJECT) {
	await f.until(() => f.tasks.ready && asInteger(f.guest.global('edit_restart_new_game_count')) === 1, 'the cart reaches its main loop');
	f.harness.openLuaSource('value.lua'); await f.frame();
	const value = f.harness.getActiveEditorDocument().model;
	value.pushEditOperations([{ offset: 0, deleteLength: value.buffer.getText().length, text: subject }]);
	f.harness.openLuaSource('entry.lua'); await f.frame();
	const entry = f.harness.getActiveEditorDocument().model, loop = '\t-- edit-restart-edit-point\n';
	entry.pushEditOperations([{ offset: entry.buffer.getText().indexOf(loop), deleteLength: loop.length, text: '\tedit_restart_loop_probe = probe_value.get()\n' }]);
	await f.runPaletteCommand('File: Save All');
	await f.until(() => !value.dirty && !entry.dirty, 'Save All finishes');
	await f.runPaletteCommand('Run: Reboot');
	await f.until(() => f.ide.boots.latestOperation?.result !== undefined && f.guest.global('edit_restart_loop_probe') !== f.guest.global('edit_restart_no_such_global'), 'the rebooted loop calls get()');
}

test('a breakpoint stops the cart; stack, locals and stepping show the program as written', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	await installSubject(f);
	const { tool } = f, { target } = await tool('studio_runtime_status');
	const source = (await tool('studio_list_debug_sources', { target })).find((item: any) => item.domain === 0 && item.path === 'value.lua').source;
	assert.equal((await tool('studio_read_debug_source', { source })).text, SUBJECT, 'the debugger shows the installed source');

	/** The stack of the stopped cart as [function, line], innermost first, with a reader for one frame's variables. */
	const stopped = async () => {
		const { inspection } = await tool('studio_inspect_runtime', { target });
		const { frames } = await tool('studio_read_runtime_stack', { inspection, start: 0, count: 20 });
		const variables = async (frame: number, kind: 'locals' | 'upvalues') => {
			const scope = (await tool('studio_read_frame_scopes', { frame: frames[frame].reference })).scopes.find((item: any) => item.kind === kind);
			const { entries } = await tool('studio_read_runtime_values', { reference: scope.reference, start: 0, count: 50 });
			return Object.fromEntries(entries.map((entry: any) => [entry.key.display, entry.value.display]));
		};
		return { innermost: frames[0].reference, stack: frames.filter((frame: any) => frame.resource?.path === 'value.lua').map((frame: any) => [frame.functionName, frame.line]), variables };
	};
	const resume = (mode: 'into' | 'over' | 'out' | 'continue') => tool('studio_resume_debugger', { target, mode });

	// A line without a statement takes no breakpoint; the others bind.
	const set = await tool('studio_set_breakpoints', { source, lines: [RETURN, lineOf('get = get') + 1] });
	assert.deepEqual(set.breakpoints.map((point: any) => [point.line, point.status]), [[RETURN, 'bound'], [lineOf('get = get') + 1, 'no-statement']]);
	await f.until(() => f.ide.debugger.source.stop !== undefined, 'the cart reaches the breakpoint');
	const status = await tool('studio_runtime_status');
	assert.equal(status.debuggerStopped, true); assert.equal(status.stop.reason, 'breakpoint');
	const cycles = f.cycles(); for (let index = 0; index < 4; index++) await f.frame();
	assert.equal(f.cycles(), cycles, 'a stopped cart does not run');

	// The innermost of three recursive calls, each with its own locals.
	let at = await stopped();
	assert.deepEqual(at.stack, [['descend', RETURN], ['descend', DEEPER], ['descend', DEEPER]]);
	assert.equal((await at.variables(0, 'locals')).doubled, '6');
	assert.equal((await at.variables(1, 'locals')).doubled, '4', 'the caller keeps its own value of the same local');
	const calls = Number((await at.variables(0, 'upvalues')).calls);
	assert.ok(calls > 0 && calls % 3 === 0, `the shared upvalue counts three calls per frame: ${calls}`);

	// Step Out returns to the caller, which has the callee's result.
	assert.equal((await resume('out')).reason, 'step');
	at = await stopped();
	assert.deepEqual(at.stack, [['descend', SUM], ['descend', DEEPER]]);
	assert.deepEqual(await at.variables(0, 'locals').then(locals => [locals.deeper, locals.doubled]), ['6', '4']);

	// Step Over stays in the function, Step Into enters the call.
	await tool('studio_set_breakpoints', { source, lines: [DOUBLE] });
	assert.equal((await resume('continue')).reason, 'breakpoint');
	at = await stopped();
	assert.deepEqual(at.stack, [['descend', DOUBLE]]);
	let locals = await at.variables(0, 'locals');
	assert.deepEqual([locals.level, locals.label, 'doubled' in locals], ['1', 'probe', false], 'a local is not in scope before its declaration');
	const liveCalls = (await at.variables(0, 'upvalues')).calls;
	const evaluation = await tool('studio_evaluate_frame', { target, frame: at.innermost,
		source: 'local previous = label; label = "live"; return level + 10, previous, label, calls' });
	assert.deepEqual(evaluation.values, ['11', 'probe', 'live', liveCalls]);
	await resume('over'); at = await stopped(); assert.deepEqual(at.stack[0], ['descend', TEST]);
	locals = await at.variables(0, 'locals');
	assert.deepEqual([locals.level, locals.doubled, locals.label], ['1', '2', 'live']);
	await resume('over'); assert.deepEqual((await stopped()).stack[0], ['descend', DEEPER]);
	await resume('into');
	assert.deepEqual((await stopped()).stack, [['descend', ENTER], ['descend', DEEPER]]);

	// Without breakpoints the cart runs on.
	assert.deepEqual((await tool('studio_set_breakpoints', { source, lines: [] })).breakpoints, []);
	const before = f.cycles();
	void tool('studio_resume_debugger', { target, mode: 'continue' }).catch(() => {});
	await f.until(() => f.cycles() > before + f.runtime.timing.cpuHz / 10, 'the cart runs again');
	assert.equal(f.ide.debugger.source.stop, undefined);
});

test('frame evaluation shares typed RAM and a folded const-module pointer with the stopped cart', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	// Keep the getter as a physical frame even at O3.
	const subject = `module<const>
bss ram: u16[0x8000]
local m<const> = { ram = ram }
local round<const>: *u16 = m.ram + 0xf55c
local function get(...)
	return *round
end
return { get = get }`;
	await installSubject(f, subject);
	const { tool } = f, { target } = await tool('studio_runtime_status');
	const source = (await tool('studio_list_debug_sources', { target })).find((item: any) => item.path === 'value.lua').source;
	assert.equal((await tool('studio_read_debug_source', { source })).text, subject);
	assert.equal((await tool('studio_set_breakpoints', { source, lines: [6] })).breakpoints[0].status, 'bound');
	await f.until(() => f.ide.debugger.source.stop !== undefined, 'the getter stops');
	const evaluate = async (source: string) => {
		const { inspection } = await tool('studio_inspect_runtime', { target });
		const { frames } = await tool('studio_read_runtime_stack', { inspection, start: 0, count: 1 });
		return (await tool('studio_evaluate_frame', { target, frame: frames[0].reference, source })).values;
	};
	assert.deepEqual(await evaluate('return *round, ram[0xf55c>>1], round - ram'), ['0', '0', String(0xf55c)]);
	assert.deepEqual(await evaluate('*round = 2; return ram[0xf55c>>1]'), ['2']);
	assert.deepEqual(await evaluate('ram[0xf55c>>1] = 3; return *round'), ['3']);
	await tool('studio_set_breakpoints', { source, lines: [] });
	void tool('studio_resume_debugger', { target, mode: 'continue' }).catch(() => {});
	await f.until(() => asInteger(f.guest.global('edit_restart_loop_probe')) === 3, 'the cart reads the new round');
});
