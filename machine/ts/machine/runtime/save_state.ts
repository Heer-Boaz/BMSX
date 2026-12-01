import type { CpuRuntimeState } from '../cpu/cpu';
import type { RuntimeSaveMachineState } from './save_machine_state';
import type { Runtime } from './runtime';
import { applyRuntimeSaveMachineState, captureRuntimeSaveMachineState } from './save_machine_state';

export type RuntimeCheckpointState = {
	media: RuntimeMediaBinding;
	machineState: RuntimeSaveMachineState;
	cpuState: CpuRuntimeState;
};

/** Mounted image bytes are immutable; physical sockets are separate domains. */
export type RuntimeMediaBinding = {
	readonly systemRom: Uint8Array;
	readonly cartridgeRoms: readonly [Uint8Array | null, Uint8Array | null];
};

export type RuntimeSaveState = RuntimeCheckpointState & { ram: Uint8Array };

export const enum RuntimeRestoreOrigin { ExternalLoad, HistorySeek }

/** Storage, when supplied, is consumed from an exclusive capture of this runtime/media. */
export function captureRuntimeSaveState(runtime: Runtime, storage?: RuntimeSaveState): RuntimeSaveState {
	const state = captureRuntimeCheckpointState(runtime, storage);
	const ram = storage === undefined ? new Uint8Array(runtime.machine.memory.ramByteCount()) : storage.ram;
	ram.set(runtime.machine.memory.ramData());
	return { ...state, ram };
}

export function captureRuntimeCheckpointState(runtime: Runtime, storage?: RuntimeCheckpointState): RuntimeCheckpointState {
	const memory = runtime.machine.memory;
	const systemRom = memory.systemRomStorage().bytes;
	const slot0 = memory.cartridgeController.romStorage(0);
	const slot1 = memory.cartridgeController.romStorage(1);
	const cart0 = slot0 === null ? null : slot0.bytes;
	const cart1 = slot1 === null ? null : slot1.bytes;
	const prior = storage?.media;
	const media = prior !== undefined && prior.systemRom === systemRom
		&& prior.cartridgeRoms[0] === cart0 && prior.cartridgeRoms[1] === cart1
		? prior : { systemRom, cartridgeRoms: [cart0, cart1] as const };
	return {
		media,
		machineState: captureRuntimeSaveMachineState(runtime, storage?.machineState),
		cpuState: runtime.machine.cpu.captureRuntimeState(),
	};
}

function sameImage(saved: Uint8Array | null, installed: Uint8Array | null): boolean {
	if (saved === installed) return true;
	if (saved === null || installed === null || saved.byteLength !== installed.byteLength) return false;
	for (let index = 0; index < saved.byteLength; index++) if (saved[index] !== installed[index]) return false;
	return true;
}

/** This preflight must precede RAM installation, device restore and history mutation. */
export function validateRuntimeCheckpointMedia(runtime: Runtime, state: RuntimeCheckpointState): void {
	const memory = runtime.machine.memory;
	if (!sameImage(state.media.systemRom, memory.systemRomStorage().bytes))
		throw new Error('Save-state System image does not match the mounted image.');
	for (let slot = 0; slot < 2; slot++) {
		const installed = memory.cartridgeController.romStorage(slot);
		if (!sameImage(state.media.cartridgeRoms[slot], installed === null ? null : installed.bytes))
			throw new Error(`Save-state cartridge image does not match physical socket ${slot}.`);
	}
}

export function applyRuntimeSaveState(runtime: Runtime, state: RuntimeSaveState): void {
	validateRuntimeCheckpointMedia(runtime, state);
	runtime.history.stop();
	runtime.machine.memory.ramData().set(state.ram);
	restoreRuntimeCheckpointState(runtime, state, RuntimeRestoreOrigin.ExternalLoad);
}

/** The caller has installed main RAM and owns any retained history. */
export function applyRuntimeCheckpointState(runtime: Runtime, state: RuntimeCheckpointState, origin: RuntimeRestoreOrigin): void {
	validateRuntimeCheckpointMedia(runtime, state);
	restoreRuntimeCheckpointState(runtime, state, origin);
}

function restoreRuntimeCheckpointState(runtime: Runtime, state: RuntimeCheckpointState, origin: RuntimeRestoreOrigin): void {
	applyRuntimeSaveMachineState(runtime, state.machineState);
	runtime.machine.cpu.restoreRuntimeState(state.cpuState);
	// The CPU's restored GP0 write wait is observable only after CPU restore.
	runtime.machine.gxGpu.dependencyStateChanged();
	runtime.onStateRestored?.(origin);
}
