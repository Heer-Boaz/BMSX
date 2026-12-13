import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { InputControllerPlayback } from '../../hosts/common/input/controller_playback';
import { createInputControllerSnapshot, INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT, storeInputControllerSnapshotWords } from '../../machine/ts/machine/devices/input/contracts';

// Invoke through npm run test:exec: the executable and all subprocesses
// share the test memory cap. They boot the same real BIOS and cartridge bytes.
const { values } = parseArgs({ options: {
	interpreter: { type: 'string' },
	'system-rom': { type: 'string' }, rom: { type: 'string' }, timeline: { type: 'string' },
	frames: { type: 'string', default: '1000' }, warmup: { type: 'string', default: '200' },
	rounds: { type: 'string', default: '2' }, output: { type: 'string' },
	renderers: { type: 'string', default: 'commands,software,gles2' },
} });
for (const name of ['interpreter', 'system-rom', 'rom', 'timeline', 'output'] as const) assert.ok(values[name], `--${name} is required`);
const frames = Number(values.frames), warmup = Number(values.warmup), rounds = Number(values.rounds);
assert.ok(frames > warmup && warmup >= 0 && rounds > 0);
const directory = resolve(values.output);
mkdirSync(directory, { recursive: true });
const bios = resolve(values['system-rom']), rom = resolve(values.rom);
const renderers = values.renderers.split(',');
const timeline = JSON.parse(readFileSync(values.timeline, 'utf8'));
const playback = new InputControllerPlayback();
const snapshot = createInputControllerSnapshot();
const input = new Uint32Array(frames * INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT);
for (let frame = 0; frame < frames; ++frame) {
	for (const entry of timeline) {
		if (entry.frame !== frame || !entry.event) continue;
		assert.equal(entry.event.type, 'button', 'This workload driver accepts button timelines');
		assert.equal(entry.event.deviceId, 'keyboard:0', 'This workload driver accepts raw keyboard playback');
		playback.setKeyboardKey(entry.event.code, entry.event.down);
	}
	playback.writeInputControllerSnapshot(snapshot);
	storeInputControllerSnapshotWords(snapshot, input, frame * INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT);
}
const inputPath = join(directory, 'input.words');
writeFileSync(inputPath, new Uint8Array(input.buffer));
const provenance = {
	interpreterSha256: createHash('sha256').update(readFileSync(values.interpreter)).digest('hex'),
	biosSha256: createHash('sha256').update(readFileSync(bios)).digest('hex'),
	romSha256: createHash('sha256').update(readFileSync(rom)).digest('hex'),
	inputSha256: createHash('sha256').update(new Uint8Array(input.buffer)).digest('hex'),
	scope: 'Real BIOS/cart guest, devices and scheduler. Commands mode omits host rasterization/scanout and rejects VRAM readback. State excludes rendered VRAM. Trace verification is separate from timing. Offscreen GLES waits for completion per presentation; no window swap, audio sink, CRT, rewind or pacing. Fixed initial PCRTC host delta and zero-based host input steps including BIOS; not the libretro cartridge-start input clock. Counters cover the entire run, timings exclude warmup.',
};
writeFileSync(join(directory, 'provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
let expectedState: string | undefined, expectedCommands: string | undefined;
let expectedCycles: Buffer | undefined;
// First verify all renderers with operation recording. No timings from this
// phase enter the performance sample set. Then run with the observer absent.
for (let pass = -1; pass < rounds; ++pass) {
	const order = pass >= 0 && pass % 2 === 1 ? [...renderers].reverse() : renderers;
	for (const renderer of order) {
		const stem = `${pass < 0 ? 'verify' : `round${pass}`}-${renderer}`;
		const prefix = join(directory, stem), statePath = `${prefix}.state`;
		const executable = resolve(values.interpreter);
		const args = [bios, rom, inputPath, renderer, String(warmup), String(frames), statePath, pass < 0 ? prefix : '-'];
		const child = spawnSync(executable, args, {
			encoding: 'utf8', timeout: 600000,
		});
		writeFileSync(`${prefix}.stdout`, child.stdout ?? '');
		writeFileSync(`${prefix}.stderr`, child.stderr ?? '');
		assert.ifError(child.error);
		assert.equal(child.status, 0, `${stem}: ${child.stderr}`);
		const result = JSON.parse(child.stdout);
		const stateSha256 = createHash('sha256').update(readFileSync(statePath)).digest('hex');
		if (expectedState === undefined) expectedState = stateSha256;
		assert.equal(stateSha256, expectedState, `${stem}: non-rendered runtime state differs`);
		if (pass < 0) {
			const commandHash = createHash('sha256').update(readFileSync(`${prefix}.commands`)).digest('hex');
			const cycles = readFileSync(`${prefix}.cycles`);
			if (expectedCommands === undefined) expectedCommands = commandHash;
			assert.equal(commandHash, expectedCommands, `${stem}: actual emitted GPU words/state differ`);
			if (expectedCycles === undefined) expectedCycles = cycles;
			else assert.deepEqual(cycles, expectedCycles, `${stem}: rendering changes this CPU's command timing`);
			if (renderer !== 'commands') {
				assert.ok(result.capturedWidth > 0 && result.capturedHeight > 0, `${stem}: no displayed image to verify`);
				const pixels = readFileSync(`${prefix}.rgba`);
				result.imageSha256 = createHash('sha256').update(pixels).digest('hex');
				assert.equal(pixels.length, result.capturedWidth * result.capturedHeight * 4);
			}
		}
		const phase = pass < 0 ? 'verification' : 'measurement';
		console.log(JSON.stringify({ phase, pass, stateSha256, ...result }));
		if (pass >= 0) unlinkSync(statePath);
	}
}
