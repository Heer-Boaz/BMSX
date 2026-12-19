import type { InputControllerInputSource } from 'bmsx-machine/machine/devices/input/contracts';
import { InputControllerPlayback } from './controller_playback';

const idle = new InputControllerPlayback();

/** A machine with no host input or output devices attached. */
export const DISCONNECTED_INPUT: InputControllerInputSource = {
	sampleInputControllerSnapshot: idle.writeInputControllerSnapshot.bind(idle),
	supervisorRequestLineHigh(): boolean { return false; },
	applyInputControllerVibrationEffect(): void {},
};
