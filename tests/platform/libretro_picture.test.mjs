import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { PNG } from 'pngjs';

// Timeline captures deliberately stop at the core raster. The interactive
// capture includes the bars the frontend actually put around that raster.
for (const [backend, driver] of [['software', 'dummy'], ['gles2', 'offscreen']]) {
	test(`libretro ${backend} fits the CRT picture to the whole 4:3 window`, { timeout: 30000 }, async t => {
		const host = spawn('build-libretro-host-wsl/bmsx_libretro_host', [
			'--core', 'dist/libretro_bmsx.so', 'dist/host_smoke.rom', '--system-dir', 'dist/system',
			'--video', 'sdl', '--hidden-window', '--backend', backend, '--control', '0',
			'--no-audio', '--crt-postprocessing', 'on', '--crt-noise', 'off',
		], { env: { ...process.env, SDL_VIDEODRIVER: driver }, stdio: ['ignore', 'pipe', 'inherit'] });
		const closed = once(host, 'close');
		t.after(() => host.kill());
		const lines = createInterface({ input: host.stdout });
		const { value } = await lines[Symbol.asyncIterator]().next();
		const { port, captureDirectory } = JSON.parse(value).hostControl;
		t.after(() => rm(captureDirectory, { recursive: true }));
		const commands = [{ execute: 'wait', frames: 120 }, { execute: 'capture' }, { execute: 'quit' }];
		const output = execFileSync(process.execPath, ['scripts/host_control.mjs', String(port)],
			{ input: JSON.stringify(commands) + '\n', encoding: 'utf8', timeout: 20000 });
		const { path } = JSON.parse(output.split('\n')[1]).result;
		assert.equal((await closed)[0], 0);
		const { width, height, data } = PNG.sync.read(await readFile(path));
		assert.deepEqual([width, height], [960, 720]);
		// 512x384 does not fit an integer number of times. Check all four edges.
		for (const [x, y] of [[0, 360], [959, 360], [480, 0], [480, 719]]) {
			const offset = (y * width + x) * 4;
			assert.ok(data[offset + 2] > data[offset] + 32, `missing blue at ${x},${y}`);
		}
	});
}
