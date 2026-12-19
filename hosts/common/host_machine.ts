import type { InputControllerInputSource } from 'bmsx-machine/machine/devices/input/contracts';
import type { MachineModelSpec } from 'bmsx-spec/bmsx/model';
import type { VideoOutput } from 'bmsx-machine/render/video_output';
import type { GPUBackend } from 'bmsx-machine/render/backend/backend';
import type { HostAudioDevice } from './audio_device';
import { HostAudioOutput } from './audio_output';
import { HostExecutionControl } from './execution_control';
import { HostFrameSession } from './frame_session';
import type { LogOutput } from './log';
import { initializeMachineRuntime, initializeMachineVideoPresenter } from './machine_runtime';
import { RenderPresentationState } from './presentation_state';
import { HostRewind } from './rewind';
import { RuntimeTaskQueue } from './runtime_task_queue';
import { SystemOutputLog } from './system_output_log';

/** The machine with its video presentation: what every host and every offscreen machine runs. */
export function createPresentedMachine(systemRom: Uint8Array, cartridgeRom: Uint8Array | null, machineModel: MachineModelSpec,
	input: InputControllerInputSource, videoOutput: VideoOutput, videoBackend: GPUBackend) {
	const runtime = initializeMachineRuntime(systemRom, cartridgeRom, machineModel, input);
	return { runtime, presenter: initializeMachineVideoPresenter(runtime, videoOutput, videoBackend), presentation: new RenderPresentationState() };
}

export type PresentedMachine = ReturnType<typeof createPresentedMachine>;

/** The services a host runs a machine with: audio and system output, execution control, rewind and
 * the frame session. Hosts add their own input and overlay. */
export function createHostServices(machine: PresentedMachine, audioDevice: HostAudioDevice, startTime: number, logOutput: LogOutput) {
	const { runtime, presenter, presentation } = machine;
	const audioOutput = new HostAudioOutput(audioDevice, runtime.machine.audioController, runtime.timing.ufpsScaled);
	const runtimeTasks = new RuntimeTaskQueue(audioOutput, presenter);
	const execution = new HostExecutionControl(audioOutput);
	const rewind = new HostRewind(runtime, presenter, presentation, runtimeTasks, audioOutput, logOutput);
	const frameSession = new HostFrameSession(runtime.timing.ufpsScaled, startTime, rewind, execution);
	return { audioOutput, systemOutput: new SystemOutputLog(), runtimeTasks, execution, rewind, frameSession };
}
