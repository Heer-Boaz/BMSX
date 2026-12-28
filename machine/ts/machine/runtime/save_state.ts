import type { CpuRuntimeState } from '../cpu/cpu';
import type { RuntimeSaveMachineState } from './save_machine_state';
import type { Runtime } from './runtime';
import { applyRuntimeSaveMachineState, captureRuntimeSaveMachineState } from './save_machine_state';

export type RuntimeCheckpointState = {
	machineState: RuntimeSaveMachineState;
	cpuState: CpuRuntimeState;
	pendingEntryCall: boolean;
};

/** A checkpoint plus the two bulk memories its owner keeps apart: main RAM and VRAM. */
export type RuntimeSaveState = RuntimeCheckpointState & { ram: Uint8Array; vram: Uint8Array };

export const enum RuntimeRestoreOrigin { ExternalLoad, HistorySeek }

/** Host snapshots and RAM replacement require a fully published CPU, even during a video tick. */
export function requirePublishedRuntimeState(runtime: Runtime): void {
	runtime.machine.cpu.requirePublishedState();
	if (runtime.machine.scheduler.isCpuSliceActive()) throw new Error('Runtime state requires a published CPU slice boundary.');
}

/** Storage, when supplied, is consumed from an exclusive capture of this runtime/media. */
export function captureRuntimeSaveState(runtime: Runtime, storage?: RuntimeSaveState): RuntimeSaveState {
	requirePublishedRuntimeState(runtime);
	const machine = storage?.machineState.machine;
	const state = captureRuntimeCheckpointState(runtime, storage?.cpuState.completionValues,
		machine?.audio.sampleRam, machine?.cartridge.card?.ram);
	const ram = storage === undefined ? new Uint8Array(runtime.machine.memory.ramByteCount()) : storage.ram;
	ram.set(runtime.machine.memory.ramData());
	const source = runtime.machine.gxGpu.readVramSnapshotBytes();
	const vram = storage === undefined ? new Uint8Array(source.byteLength) : storage.vram;
	vram.set(source);
	return { ...state, ram, vram };
}

export function captureRuntimeCheckpointState(
	runtime: Runtime, completionValues?: CpuRuntimeState['completionValues'], samples?: Uint8Array, cartridgeRam?: Uint8Array | null,
): RuntimeCheckpointState {
	return {
		machineState: captureRuntimeSaveMachineState(runtime, samples, cartridgeRam),
		cpuState: runtime.machine.cpu.captureRuntimeState(completionValues),
		pendingEntryCall: runtime.pendingCall === 'entry',
	};
}

export function applyRuntimeSaveState(runtime: Runtime, state: RuntimeSaveState): void {
	requirePublishedRuntimeState(runtime);
	runtime.history.stop();
	runtime.machine.memory.ramData().set(state.ram);
	applyRuntimeCheckpointState(runtime, state, RuntimeRestoreOrigin.ExternalLoad);
	runtime.machine.gxGpu.replaceVramSnapshotBytes(state.vram);
}

/** The caller installs main RAM and VRAM and owns any retained history. */
export function applyRuntimeCheckpointState(runtime: Runtime, state: RuntimeCheckpointState, origin: RuntimeRestoreOrigin): void {
	applyRuntimeSaveMachineState(runtime, state.machineState);
	runtime.machine.cpu.restoreRuntimeState(state.cpuState);
	// The CPU's restored GP0 write wait is observable only after CPU restore.
	runtime.machine.gxGpu.synchronizeDmaRequest();
	runtime.readCompletionValues();
	runtime.pendingCall = state.pendingEntryCall ? 'entry' : null;
	runtime.onStateRestored?.(origin);
}
