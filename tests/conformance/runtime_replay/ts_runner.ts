import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { FRAME_IMPLICIT_RESULT } from 'bmsx-machine/machine/cpu/frames/call_state';
import { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { parseSystemRomImage, parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { cartridgeMediaFromPackage } from 'bmsx-hosts/common/cartridge_media';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { CART_RAM_BASE } from 'bmsx-spec/bmsx/memory_map';
import { IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from 'bmsx-spec/bmsx/io';
import { captureRuntimeSaveState, applyRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state';
import { encodeRuntimeSaveState, decodeRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state/codec';
import { HistoryMode, HistorySeekResult } from 'bmsx-machine/machine/runtime/history/history';
import { observeReplay } from './observation';
import { type InputControllerSnapshot as Snapshot } from 'bmsx-machine/machine/devices/input/contracts';

async function main(): Promise<void> {
	const [systemPath, cartPath, outputPrefix] = process.argv.slice(2);
	let inputTick = 0;
	let rejectLiveInput = false;
	let branched = false;
	const input = {
		sampleInputControllerSnapshot(snapshot: Snapshot): void {
			assert.equal(rejectLiveInput, false, 'replay must not sample live input');
			snapshot.pads[0].buttons = branched ? 2 : inputTick % 6 < 3 ? 1 : 1 << 14;
		},
		supervisorRequestLineHigh(): boolean {
			assert.equal(rejectLiveInput, false, 'replay must not read the live supervisor line');
			return false;
		},
		applyInputControllerVibrationEffect(): void { assert.equal(rejectLiveInput, false, 'replay must not repeat host vibration'); },
	};
	const runtime = new Runtime({
		systemRomBytes: parseSystemRomImage(readFileSync(systemPath)).bytes,
		cartridge: cartridgeMediaFromPackage(parseCartridgePackage(readFileSync(cartPath))),
		machineModel: PSX_MACHINE_SPEC,
	}, input);
	const gpu = runtime.machine.gxGpu;
	const backend = new HeadlessGPUBackend(PSX_MACHINE_SPEC.gxGpuVramBytes);
	const history = runtime.history;
	const checkpoint = () => {
		backend.captureGxGpuVramCheckpoint(gpu, history.beginCapture());
		history.captureCpu();
		history.finishCapture();
	};
	const hostDeltas = [1.25, 8.5, 16.75];
	const tick = (paced = false): void => {
		inputTick = runtime.frameScheduler.lastTickSequence;
		let completed = false;
		for (let attempt = 0; (!completed || gpu.backendServicePending()) && attempt < 32; attempt += 1) {
			if (gpu.backendServicePending()) {
				if (gpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gpu);
				else backend.executeGxGpuReadback(gpu);
			}
			if (!completed) {
				completed = paced
					? runtime.frameScheduler.runScheduledToNextLogicalTick(hostDeltas[attempt % hostDeltas.length])
					: runtime.frameScheduler.runToNextLogicalTick();
			}
		}
		assert.equal(completed, true, 'machine must reach its next PCRTC tick');
		backend.executeGxGpuCommandDrain(gpu);
		gpu.retirePresentedCommands();
		runtime.machine.audioController.synchronizeOutput().clear();
		assert.equal(runtime.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 0, 'guest fault');
		if (runtime.history.checkpointPending) checkpoint();
	};
	const capture = () => {
		backend.captureGxGpuVramSnapshot(gpu);
		return captureRuntimeSaveState(runtime);
	};
	const observe = () => observeReplay(runtime);
	runtime.boot();
	for (let frame = 0; frame < 125 && observe().voices !== 1 << 4; frame += 1) tick();
	const booted = observe();
	assert.equal(booted.domain, 0);
	assert.equal(booted.voices, 1 << 4, 'fixture has started the APU voice');
	let pendingLookup = false;
	runtime.machine.cpu.forEachThreadFrame(runtime.machine.cpu.rootThread.address,
		(_index, frame) => { pendingLookup ||= (frame.flags & FRAME_IMPLICIT_RESULT) !== 0; });
	assert.ok(pendingLookup, 'the checkpoint includes a suspended implicit table read');
	const anchor = capture();
	const bytes = encodeRuntimeSaveState(anchor);
	for (let frame = 0; frame < 6; frame += 1) tick();
	const forward = observe();
	assert.notEqual(forward.background, booted.background, 'the guest produced a different scanout');
	assert.ok(forward.sampleSequence > booted.sampleSequence);
	applyRuntimeSaveState(runtime, anchor);
	for (let frame = 0; frame < 6; frame += 1) tick();
	assert.deepEqual(observe(), forward, 'in-memory restore repeats the visible machine behavior');
	applyRuntimeSaveState(runtime, decodeRuntimeSaveState(bytes, PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
	for (let frame = 0; frame < 6; frame += 1) tick();
	assert.deepEqual(observe(), forward, 'the serialized restore repeats the same behavior');

	history.start({ checkpointCapacity: 3, inputCapacity: 12, checkpointIntervalCycles: runtime.timing.cycleBudgetPerFrame * 4, bankBudget: 80 << 20, residentVideo: false, background: false });
	checkpoint();
	const initialCycles = history.earliestCycles;
	const references = new Map<number, ReturnType<typeof observe>>();
	for (let index = 1; index <= 22; index += 1) {
		tick(true);
		if (index === 16 || index === 19 || index === 22) references.set(index, observe());
	}
	assert.equal(history.checkpointCount, 3);
	assert.ok(history.earliestCycles > initialCycles, 'checkpoint ring wraps');
	assert.ok(history.inputJournal.endSequence > history.inputJournal.capacity, 'input ring wraps');
	const retainedEnd = history.latestCycles;
	rejectLiveInput = true;
	const replay = [];
	for (const [index, playback] of [[22, false], [16, false], [22, true], [19, false]] as const) {
		const expected = references.get(index)!;
		if (playback) history.beginPlayback();
		else backend.restoreGxGpuVramCheckpoint(history.beginSeek(expected.cycles));
		for (let step = 0; history.mode === HistoryMode.Replaying && step < 1000; step += 1) {
			if (playback) history.advancePlayback(1000 / 60);
			else assert.notEqual(history.advanceSeek(16384), HistorySeekResult.Stopped, 'recorded replay must progress');
			while (gpu.backendServicePending()) {
				if (gpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gpu);
				else backend.executeGxGpuReadback(gpu);
			}
			backend.executeGxGpuCommandDrain(gpu);
			gpu.retirePresentedCommands();
			runtime.machine.audioController.synchronizeOutput().clear();
		}
		assert.equal(history.mode, HistoryMode.Reviewing);
		assert.equal(history.latestCycles, retainedEnd, 'seek retains the recorded future');
		const actual = observe();
		assert.deepEqual(actual, expected, `recorded input and output at boundary ${index}`);
		replay.push(actual);
	}
	const reviewCycles = runtime.machine.scheduler.nowCycles;
	runtime.frameScheduler.run(80);
	assert.equal(runtime.machine.scheduler.nowCycles, reviewCycles, 'review does not advance on host time');
	history.input.applyInputControllerVibrationEffect(0, 10, 1);
	history.resumeRecording();
	assert.equal(history.inputJournal.endSequence, 19);
	assert.equal(history.latestCycles, reviewCycles);
	checkpoint();
	rejectLiveInput = false;
	branched = true;
	for (let index = 0; index < 3; index += 1) tick();
	assert.equal(history.inputJournal.endSequence, 22);
	const branch = observe();
	assert.equal(branch.buttons, 2, 'live branch samples new input instead of retaining the recording');
	assert.notEqual(branch.background, references.get(22)!.background);
	writeFileSync(outputPrefix, JSON.stringify({ booted, forward, replay, branch }));
	applyRuntimeSaveState(runtime, capture());
	assert.equal(history.mode, HistoryMode.Disabled, 'external load ends history');
	const recording = { checkpointCapacity: 32, inputCapacity: 128, checkpointIntervalCycles: runtime.timing.cpuHz * 4,
		bankBudget: 80 << 20, residentVideo: false, background: false };
	history.start(recording);
	checkpoint();
	const retained = new Map<number, ReturnType<typeof capture>>();
	for (let index = 1; index <= 69; ++index) {
		tick();
		runtime.machine.memory.writeU8(CART_RAM_BASE + runtime.machine.cartridgeController.ramByteCount() - 1, index);
		checkpoint();
		if ([38, 48, 55, 64, 69].includes(index)) retained.set(index, capture());
	}
	assert.equal(history.checkpointCount, 32);
	assert.equal(history.earliestCycles, retained.get(38)!.machineState.schedulerNowCycles, 'input and archive wrap together');
	const abandoned = history.recordingCheckpoint;
	const verify = (expected: ReturnType<typeof capture>) => {
		backend.restoreGxGpuVramCheckpoint(history.beginSeek(expected.machineState.schedulerNowCycles));
		const actual = capture();
		assert.equal(actual.machineState.schedulerNowCycles, expected.machineState.schedulerNowCycles);
		assert.equal(Buffer.compare(actual.ram, expected.ram), 0, 'main RAM matches the archived checkpoint');
		assert.equal(Buffer.compare(actual.vram, expected.vram), 0, 'VRAM belongs to the same checkpoint');
		assert.equal(Buffer.compare(actual.machineState.machine.audio.sampleRam, expected.machineState.machine.audio.sampleRam), 0,
			'sample RAM belongs to the same checkpoint');
		assert.equal(Buffer.compare(actual.machineState.machine.cartridge.card.ram, expected.machineState.machine.cartridge.card.ram), 0,
			'cartridge RAM includes the final partial page');
	};
	for (const index of [38, 69, 48, 64, 55]) verify(retained.get(index)!);
	history.resumeRecording();
	checkpoint();
	assert.equal(history.canSeekFrom(abandoned, retained.get(69)!.machineState.schedulerNowCycles), false);
	for (let index = 0; index < 17; ++index) { tick(); checkpoint(); }
	const newEnd = capture();
	verify(retained.get(48)!);
	verify(newEnd);

	history.stop();
	history.start({ ...recording, bankBudget: 54 << 20 });
	checkpoint();
	retained.clear();
	let random = 17;
	const noise = (bank: Uint8Array) => {
		for (let i = 0; i < bank.length; i++) {
			random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
			bank[i] = random >>> 24;
		}
	};
	for (let index = 0; index < 15; index++) {
		tick();
		const expected = capture();
		noise(expected.vram);
		const audio = expected.machineState.machine.audio;
		noise(audio.sampleRam);
		gpu.replaceVramSnapshotBytes(expected.vram);
		runtime.machine.audioController.restoreState(audio, runtime.machine.scheduler.currentNowCycles());
		retained.set(index, expected);
		checkpoint();
	}
	assert.ok(history.checkpointCount >= 2 && history.checkpointCount < 16, 'byte pressure expires old checkpoints');
	for (let i = 15 - history.checkpointCount; i < 15; ++i) verify(retained.get(i)!);
	history.stop();
	console.log('RUNTIME-REPLAY:PASS');
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
