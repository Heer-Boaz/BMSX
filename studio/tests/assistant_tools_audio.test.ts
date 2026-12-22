import test from 'node:test';
import assert from 'node:assert/strict';
import { startStudio } from './helpers/studio_flow';

// Contract 16, audio tool: studio_inspect_audio reads the voices the APU plays and names
// the ROM asset each one reads. The cart starts a looping stereo sample only when this
// test asks: its two voices read one payload at the offsets of its two planes.

test('studio_inspect_audio names the asset each playing voice reads', async t => {
	const f = await startStudio(t);
	const { tool, cycles } = f;
	await f.waitForTestFrame();
	const { target } = await tool('studio_pause_runtime', { target: (await tool('studio_runtime_status')).target });

	assert.deepEqual((await tool('studio_inspect_audio', { target })).voices, [], 'the cart plays nothing of its own');
	assert.equal((await tool('studio_evaluate_lua', { target, context: 'cart', source: 'studio_test_play_stereo()' })).status, 'completed');
	await tool('studio_step_frames', { target, direction: 'forward', count: 2 });

	const at = cycles();
	const audio = await tool('studio_inspect_audio', { target });
	assert.equal(cycles(), at, 'inspecting runs no guest cycles');
	assert.deepEqual(audio.voices.map((voice: any) => [voice.source.kind, voice.source.memory, voice.source.format, voice.source.inRange, voice.source.asset.rom,
		voice.source.asset.type, voice.source.asset.id, voice.loop.kind, voice.paused]), [
		['sample', 'rom', 'badp', true, 'cartridge', 'audio', 'stereo_loop', 'forward', false],
		['sample', 'rom', 'badp', true, 'cartridge', 'audio', 'stereo_loop', 'forward', false],
	], 'both voices of the stereo sound read the same asset');
	const [left, right] = audio.voices;
	assert.deepEqual([left.panQ14, right.panQ14], [{ left: 16384, right: 0 }, { left: 0, right: 16384 }], 'one voice per side');
	// The build's own record of the sound, not the APU: its right plane follows the left one.
	const { planeBytes } = f.harness.getSourceState().cartridge!.rom.index.entries.find(entry => entry.type === 'audio' && entry.resid === 'stereo_loop')!.audiometa!;
	assert.deepEqual([left.source.asset.offset, right.source.asset.offset], [0, planeBytes], 'each voice reads its plane from the start of the payload');
});
