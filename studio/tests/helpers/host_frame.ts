import type { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { HostAudioDevice } from '../../../hosts/common/audio_device';
import { HostAudioOutput } from '../../../hosts/common/audio_output';
import { HostExecutionControl } from '../../../hosts/common/execution_control';
import { HostFrameSession } from '../../../hosts/common/frame_session';
import { Input } from '../../../hosts/common/input/manager';
import { RenderPresentationState } from '../../../hosts/common/presentation_state';
import { HostRewind } from '../../../hosts/common/rewind';
import { RuntimeTaskQueue } from '../../../hosts/common/runtime_task_queue';
import { DiscardingAudioSink } from '../../../hosts/node/common/discarding_audio';
import { VirtualHeadlessClock } from '../../../hosts/node/headless/clock';
import { HeadlessInputHub } from '../../../hosts/node/headless/input';
import { createHostOverlayFixture } from './host_overlay';

/** Production host owners with an offscreen presenter and a device-free audio sink. */
export function createHostFrameFixture(runtime: Runtime) {
	const clock = new VirtualHeadlessClock();
	const inputHub = new HeadlessInputHub();
	const input = new Input(clock, inputHub, -1);
	const sink = new DiscardingAudioSink();
	const audio = new HostAudioOutput(new HostAudioDevice(sink), runtime.machine.audioController, runtime.timing.ufpsScaled);
	audio.device.select(audio);
	const { presenter, backend } = createHostOverlayFixture(256, 212);
	const screen = new RenderPresentationState();
	const tasks = new RuntimeTaskQueue(audio, presenter);
	const errors: string[] = [];
	const rewind = new HostRewind(runtime, presenter, screen, tasks, audio, { log(_level, text) { errors.push(text); } });
	const execution = new HostExecutionControl(audio);
	const session = new HostFrameSession(runtime.timing.ufpsScaled, 0, rewind, execution);
	return { runtime, clock, input, inputHub, sink, audio, presenter, backend, screen, tasks, errors, rewind, execution, session };
}
