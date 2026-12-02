import { createHostFrameFixture } from '../helpers/host_frame';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HostExecutionIntent, HostPauseReason } from '../../hosts/common/execution_control';
import { HostFrameAction, prepareHostUpdate } from '../../hosts/common/host_frame';
import { executeHostLogicalTick, executeHostUpdate } from '../../hosts/common/machine_step';
import { HostMenuInput } from '../../hosts/common/host_overlay_menu';
import { RuntimeTransport } from '../../ide/runtime/transport';
import { HistoryMode } from '../../machine/ts/machine/runtime/history/history';

test('frame advance bypasses inspection pause but keeps initialization blockers and audio muted', t => {
	const { execution, sink } = createHostFrameFixture();
	const suspend = t.mock.method(sink, 'suspend');
	const resume = t.mock.method(sink, 'resume');
	execution.setPauseReason(HostPauseReason.Workbench, true);
	execution.requestFrameStep();
	assert.equal(execution.executionBlocked(), false);
	assert.equal(execution.userPaused, true);
	assert.equal(suspend.mock.callCount(), 1);
	assert.equal(resume.mock.callCount(), 0);
	for (const reason of [HostPauseReason.AwaitingLaunch, HostPauseReason.Fullscreen, HostPauseReason.VibrationInitialization, HostPauseReason.HostSuspended]) {
		execution.setPauseReason(reason, true);
		assert.equal(execution.executionBlocked(), true);
		execution.setPauseReason(reason, false);
	}
	execution.finishFrameStep();
	assert.equal(execution.executionBlocked(), true);
	execution.setPauseReason(HostPauseReason.Workbench, false);
	assert.equal(execution.executionBlocked(), true, 'closing Studio must retain requested pause');
	assert.equal(suspend.mock.callCount(), 1);
	assert.equal(resume.mock.callCount(), 0);
});

test('target-owned workbench execution bypasses only authoring and requested holds without clearing them', () => {
	const { execution, session, runtime } = createHostFrameFixture();
	execution.setPauseReason(HostPauseReason.Workbench, true);
	execution.setPauseReason(HostPauseReason.Requested, true);
	const revision = execution.revision;
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive, HostExecutionIntent.None), HostFrameAction.PresentPaused);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive, HostExecutionIntent.Game), HostFrameAction.PresentPaused);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive, HostExecutionIntent.Workbench), HostFrameAction.Execute);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Active, HostExecutionIntent.Workbench), HostFrameAction.PresentPending);
	for (const reason of [HostPauseReason.AwaitingLaunch, HostPauseReason.Fullscreen, HostPauseReason.VibrationInitialization, HostPauseReason.HostSuspended]) {
		execution.setPauseReason(reason, true);
		assert.equal(execution.executionBlocked(HostExecutionIntent.Workbench), true);
		execution.setPauseReason(reason, false);
	}
	assert.equal(execution.userPaused, true);
	assert.equal(execution.paused, true);
	assert.equal(execution.revision, revision);
	assert.equal(execution.executionBlocked(), true);
	execution.setPauseReason(HostPauseReason.Workbench, false);
	assert.equal(execution.executionBlocked(HostExecutionIntent.Game), false);
	assert.equal(execution.executionBlocked(), true);
});

test('a requested pause finishes the active video tick before publishing the stopped frame', () => {
	const { runtime, execution, session, presenter, audio, screen } = createHostFrameFixture();
	runtime.frameScheduler.runCyclesToNextLogicalTick(1);
	assert.equal(runtime.frameLoop.frameActive, true);
	assert.equal(runtime.admitVideoBoundaryMutation(), false);
	const sequence = runtime.frameScheduler.lastTickSequence;
	execution.setPauseReason(HostPauseReason.Requested, true);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.Execute);
	executeHostUpdate(session, runtime, presenter, audio, screen, 30_000);
	assert.equal(runtime.frameScheduler.lastTickSequence, sequence + 1);
	assert.equal(runtime.frameLoop.frameActive, false);
	assert.equal(runtime.admitVideoBoundaryMutation(), true);
	assert.ok(runtime.frameScheduler.remainingCycleBudget() > 0, 'pausing must not drain the guest budget');
	assert.equal(execution.userPaused, true);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.PresentPaused);
});

test('transport publishes explicit stops immediately and ordinary requested pauses at the video boundary', () => {
	const { runtime, execution, rewind, session, presenter, audio, screen } = createHostFrameFixture();
	let stopped = false;
	const transport = new RuntimeTransport(runtime, execution, rewind, null!, () => true, () => stopped);
	runtime.frameScheduler.runCyclesToNextLogicalTick(1);
	stopped = true;
	assert.equal(transport.state, 'PAUSED');
	stopped = false;
	transport.pause();
	assert.equal(transport.state, 'LIVE');
	stopped = true;
	runtime.machine.scheduler.acceptedCpuCycles = 7;
	assert.equal(transport.state, 'PAUSED', 'a published fault remains visible while devices owe time');
	stopped = false;
	runtime.machine.scheduler.acceptedCpuCycles = 0;
	executeHostUpdate(session, runtime, presenter, audio, screen, 30_000);
	assert.equal(transport.state, 'PAUSED');
});

test('a pending host mutation waits outside the runtime queue and stops at one video boundary', async () => {
	const { runtime, session, presenter, audio, screen, tasks } = createHostFrameFixture();
	runtime.frameScheduler.runCyclesToNextLogicalTick(1);
	const sequence = runtime.frameScheduler.lastTickSequence;
	let completed = false;
	const wait = runtime.waitForVideoBoundary(new AbortController().signal, () => false).then(result => { completed = true; return result; });
	assert.equal(tasks.ready, true);
	assert.equal(completed, false);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.Execute);
	executeHostUpdate(session, runtime, presenter, audio, screen, 30_000);
	assert.equal(runtime.frameScheduler.lastTickSequence, sequence + 1);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.PresentPending);
	assert.equal(await wait, 'ready');
	assert.equal(completed, true);
	assert.equal(runtime.videoBoundaryPending, false);
	assert.equal(runtime.admitVideoBoundaryMutation(), true);
});

test('cancelling a video-boundary waiter releases its hold without advancing the machine', async () => {
	const { runtime } = createHostFrameFixture();
	runtime.frameScheduler.runCyclesToNextLogicalTick(1);
	const clock = runtime.machine.scheduler.currentNowCycles(), budget = runtime.frameScheduler.remainingCycleBudget();
	const request = new AbortController();
	const wait = runtime.waitForVideoBoundary(request.signal, () => false);
	request.abort();
	await assert.rejects(wait, { name: 'AbortError' });
	assert.equal(runtime.videoBoundaryPending, false);
	assert.equal(runtime.machine.scheduler.currentNowCycles(), clock);
	assert.equal(runtime.frameScheduler.remainingCycleBudget(), budget);
});

test('requested pause settles debt after a completed tick without accepting fresh host time', () => {
	const { runtime, execution, session, presenter, audio, screen } = createHostFrameFixture();
	assert.equal(executeHostLogicalTick(session, runtime, presenter, audio, screen), true);
	const sequence = runtime.frameScheduler.lastTickSequence, pc = runtime.machine.cpu.readFramePc(0);
	assert.equal(runtime.frameLoop.frameActive, false);
	runtime.machine.scheduler.acceptedCpuCycles = runtime.timing.cycleBudgetPerFrame + 17;
	execution.setPauseReason(HostPauseReason.Requested, true);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.Execute);
	executeHostUpdate(session, runtime, presenter, audio, screen, 30_000);
	assert.equal(runtime.machine.scheduler.acceptedCpuCycles, 0);
	assert.equal(runtime.frameScheduler.lastTickSequence, sequence + 1);
	assert.equal(runtime.machine.cpu.readFramePc(0), pc);
	assert.equal(runtime.admitVideoBoundaryMutation(), true);
	assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.PresentPaused);
});

test('continue and source-step replace pending frame advance instead of leaking a later step', () => {
	const { execution } = createHostFrameFixture();
	for (const resume of [false, true]) {
		execution.requestFrameStep();
		execution.requestExecution(resume);
		assert.equal(execution.frameStepPending, false);
		assert.equal(execution.userPaused, !resume);
		assert.equal(execution.consumeElapsedTime(10_000), 0);
	}
	execution.requestFrameStep();
	execution.setPauseReason(HostPauseReason.Requested, false);
	assert.equal(execution.frameStepPending, false);
});


test('host frame advance reaches exactly one physical video boundary, independent of wall time', () => {
	const { runtime, audio, presenter, screen, execution, session } = createHostFrameFixture();
	execution.setPauseReason(HostPauseReason.Workbench, true);
	for (let step = 1; step <= 3; step += 1) {
		execution.requestFrameStep();
		assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.Execute);
		executeHostUpdate(session, runtime, presenter, audio, screen, 20_000);
		assert.equal(runtime.frameScheduler.lastTickSequence, step);
		assert.equal(execution.frameStepPending, false);
		assert.equal(execution.userPaused, true);
		const heldCycles = runtime.machine.scheduler.currentNowCycles();
		for (let idle = 0; idle < 5; idle += 1) {
			assert.equal(prepareHostUpdate(session, runtime, true, HostMenuInput.Inactive), HostFrameAction.PresentPaused);
		}
		assert.equal(runtime.machine.scheduler.currentNowCycles(), heldCycles);
	}
});

test('previous and next frame replay retained history without discarding the future or restoring each forward step', async () => {
	const { runtime, audio, presenter, screen, tasks, errors, rewind, execution, session } = createHostFrameFixture();
	let restores = 0;
	runtime.onStateRestored = () => { restores += 1; };
	const settle = async () => {
		for (let tries = 0; tries < 1000; tries += 1) {
			rewind.service(true);
			await new Promise<void>(resolve => setImmediate(resolve));
			if (tasks.ready && !rewind.seeking) break;
		}
		assert.deepEqual(errors, []);
		assert.equal(tasks.ready, true);
		assert.equal(rewind.seeking, false);
	};
	await settle();
	const boundaries = [runtime.machine.scheduler.currentNowCycles()];
	for (let frame = 1; frame <= 12; frame += 1) {
		assert.equal(executeHostLogicalTick(session, runtime, presenter, audio, screen), true);
		boundaries.push(runtime.machine.scheduler.currentNowCycles());
	}
	const history = runtime.history;
	const recordedEnd = history.latestCycles;
	for (let frame = 11; frame >= 9; frame -= 1) {
		rewind.stepFrame(-1);
		await settle();
		assert.equal(runtime.frameScheduler.lastTickSequence, frame);
		assert.equal(runtime.machine.scheduler.currentNowCycles(), boundaries[frame]);
		assert.equal(history.latestCycles, recordedEnd);
	}
	const backwardsRestores = restores;
	for (let frame = 10; frame <= 12; frame += 1) {
		rewind.stepFrame(1);
		await settle();
		assert.equal(runtime.frameScheduler.lastTickSequence, frame);
		assert.equal(runtime.machine.scheduler.currentNowCycles(), boundaries[frame]);
		assert.equal(history.mode, HistoryMode.Reviewing);
		assert.equal(history.latestCycles, recordedEnd);
		assert.equal(restores, backwardsRestores, 'forward review must not reconstruct already inspected frames');
		for (let idle = 0; idle < 10; idle += 1) rewind.service(true);
		assert.equal(runtime.frameScheduler.lastTickSequence, frame, 'frame review remains paused');
	}
	rewind.resumeHere();
	await settle();
	assert.equal(history.mode, HistoryMode.Recording);
	assert.equal(rewind.active, false);
	execution.requestFrameStep();
	executeHostUpdate(session, runtime, presenter, audio, screen, 30_000);
	assert.equal(runtime.frameScheduler.lastTickSequence, 13);
	assert.equal(execution.userPaused, true);
});
