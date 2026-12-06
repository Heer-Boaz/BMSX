/** Sparse cartridge-frame input for the census. Use the same HID and snapshot owners as the hosts. */
import { closeSync, openSync, readFileSync, writeSync } from 'node:fs';
import { InputControllerPlayback } from '../../../hosts/common/input/controller_playback';
import { createInputControllerSnapshot, INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT, storeInputControllerSnapshotWords } from '../../../machine/ts/machine/devices/input/contracts';

type Key = { type: string; deviceId: string; code: string; down: boolean };
type Entry = { frame?: number; repeat?: number; repeatEveryFrames?: number; event?: Key };
const [source, output] = process.argv.slice(2);
const entries: Entry[] = JSON.parse(readFileSync(source, 'utf8'));
const events: { frame: number; key: Key }[] = [];
for (const { frame, repeat = 0, repeatEveryFrames = 0, event } of entries) {
	if (!event) continue; // Presentation/capture requests do not change guest input.
	if (frame === undefined || event.type !== 'button' || event.deviceId !== 'keyboard:0') {
		throw new Error('The guest-tick census takes frame-indexed keyboard button events.');
	}
	for (let n = 0; n <= repeat; ++n) events.push({ frame: frame + n * repeatEveryFrames, key: event });
}
events.sort((a, b) => a.frame - b.frame);
const playback = new InputControllerPlayback(), snapshot = createInputControllerSnapshot();
const words = new Uint32Array(1 + INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT);
const fd = openSync(output, 'w');
let i = 0, frame = 0;
do {
	while (i < events.length && events[i].frame === frame) {
		const {key} = events[i++];
		playback.setKeyboardKey(key.code, key.down);
	}
	playback.writeInputControllerSnapshot(snapshot);
	words[0] = frame;
	storeInputControllerSnapshotWords(snapshot, words, 1);
	writeSync(fd, words);
	if (i < events.length) frame = events[i].frame;
} while (i < events.length);
closeSync(fd);
