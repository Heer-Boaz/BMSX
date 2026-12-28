import { captureMachineSaveState, restoreMachineSaveState, type MachineSaveState } from '../save_state';
import type { FrameSchedulerStateSnapshot } from '../scheduler/frame';
import type { FrameLoopStateSnapshot } from './frame/loop';
import type { Runtime } from './runtime';

export type RuntimeSaveMachineState = {
	machine: MachineSaveState;
	frameScheduler: FrameSchedulerStateSnapshot;
	frameLoop: FrameLoopStateSnapshot;
	schedulerNowCycles: number;
	acceptedCpuCycles: number;
};

export function captureRuntimeSaveMachineState(runtime: Runtime, samples?: Uint8Array, cartridgeRam?: Uint8Array | null): RuntimeSaveMachineState {
	return {
		machine: captureMachineSaveState(runtime.machine, samples, cartridgeRam),
		frameScheduler: runtime.frameScheduler.captureState(),
		frameLoop: runtime.frameLoop.captureState(),
		schedulerNowCycles: runtime.machine.scheduler.currentNowCycles(),
		acceptedCpuCycles: runtime.machine.scheduler.acceptedCpuCycles,
	};
}

export function applyRuntimeSaveMachineState(runtime: Runtime, state: RuntimeSaveMachineState): void {
	runtime.frameScheduler.reset();
	runtime.frameLoop.reset();
	runtime.machine.scheduler.reset();
	runtime.machine.scheduler.setNowCycles(state.schedulerNowCycles);
	runtime.machine.scheduler.acceptedCpuCycles = state.acceptedCpuCycles;
	runtime.vblank.prepareRestore();
	restoreMachineSaveState(runtime.machine, state.machine);
	runtime.applyPublishedGxGpuPcrtcTiming(runtime.machine.gxGpu.readDeviceOutput().pcrtcTiming);
	runtime.frameScheduler.restoreState(state.frameScheduler);
	runtime.frameLoop.restoreState(state.frameLoop);
}
