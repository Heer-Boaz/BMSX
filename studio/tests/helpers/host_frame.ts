import type { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { HostAudioDevice } from '../../../hosts/common/audio_device';
import { createHostServices } from '../../../hosts/common/host_machine';
import { Input } from '../../../hosts/common/input/manager';
import { RenderPresentationState } from '../../../hosts/common/presentation_state';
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
	const { presenter, backend } = createHostOverlayFixture(256, 212);
	const screen = new RenderPresentationState();
	const errors: string[] = [];
	const { audioOutput: audio, runtimeTasks: tasks, rewind, execution, frameSession: session } = createHostServices({ runtime, presenter, presentation: screen },
		new HostAudioDevice(sink), 0, { log(_level, text) { errors.push(text); } });
	audio.device.select(audio);
	return { runtime, clock, input, inputHub, sink, audio, presenter, backend, screen, tasks, errors, rewind, execution, session };
}
