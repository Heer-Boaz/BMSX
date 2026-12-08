import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { openBrowserTestPage } from '../helpers/browser_test_pages';
import { PNG } from 'pngjs';
import { afterTest } from '../helpers/test_cleanup';

const run = promisify(execFile);
const directionIds = ['d-pad-u', 'd-pad-d', 'd-pad-l', 'd-pad-r'] as const;

test('transparent digital D-pad stays passive and preserves every raw direction bit in browser products', async t => {
	const repository = process.cwd();
	const tsxLoader = createRequire(join(repository, 'package.json')).resolve('tsx');
	const fixture = await mkdtemp(join(tmpdir(), 'bmsx-dpad-artwork-'));
	afterTest(t, () => rm(fixture, { recursive: true, force: true }));
	await mkdir(join(fixture, 'hosts/browser/res'), { recursive: true });
	// Packaging must not need any of the retired opaque D-pad PNGs.
	for (const path of ['hosts/browser/gamebase.html', 'hosts/browser/gamebase.css', 'hosts/browser/res/bmsx.png', 'hosts/browser/res/manifest.json']) {
		await copyFile(join(repository, path), join(fixture, path));
	}
	const buildModule = pathToFileURL(join(repository, 'scripts/products/browser_build.ts')).href;
	const packageScript = `import { buildBrowserPlayerPackage } from ${JSON.stringify(buildModule)};
await buildBrowserPlayerPackage({ debug: false, romName: 'artwork_test', title: 'Artwork Test', shortName: 'Artwork' });`;
	// Run the real page producer in an isolated cwd; do not race release dist files.
	await run(process.execPath, ['--import', tsxLoader, '--input-type=module', '--eval', packageScript], { cwd: fixture });
	const html = await readFile(join(fixture, 'dist', 'player.template.html'), 'utf8');

	const bundle = await build({
		stdin: { contents: `export { BrowserOnscreenGamepad } from './hosts/browser/onscreen_gamepad';
export { BrowserOnscreenGamepadView } from './hosts/browser/onscreen_gamepad_view';
export { BrowserHostClock } from './hosts/browser/timing';
export { Input } from './hosts/common/input/manager';
export { createInputControllerSnapshot } from './machine/ts/machine/devices/input/contracts';`, resolveDir: repository },
		bundle: true, platform: 'browser', format: 'iife', globalName: 'artworkFixture', write: false, tsconfig: 'tsconfig.base.json',
	});
	const page = await openBrowserTestPage(t, { viewport: { width: 852, height: 393 } }, 'unpaced');
	const errors: string[] = [];
	page.on('pageerror', error => errors.push(error.message));
	const controls = html.slice(html.indexOf('<div id="controller-viewport"'), html.indexOf('<div id="gameContainer">'));
	const artworkPage = `<!doctype html><style>${await readFile('hosts/browser/gamebase.css', 'utf8')} body { background: rgb(31, 127, 211); }</style>${controls}`;
	await page.setContent(artworkPage);
	await page.addScriptTag({ content: bundle.outputFiles[0].text });
	const initializeArtwork = () => {
		const api = (globalThis as any).artworkFixture;
		const clock = new api.BrowserHostClock();
		const model = new api.BrowserOnscreenGamepad(clock);
		const input = new api.Input(clock, { devices() { return [model]; }, subscribe(sink: any) { return model.subscribe(sink); } }, model.gamepadIndex);
		const snapshot = api.createInputControllerSnapshot();
		const view = new api.BrowserOnscreenGamepadView(document, window, model);
		view.layout(0, 0, 852, 393);
		const pad = document.getElementById('d-pad-svg')!.getBoundingClientRect();
		const x = pad.left + pad.width / 2;
		const y = pad.top + pad.height / 2;
		const travel = pad.width * 0.35;
		const geometry = [{ x, y: y - travel }, { x, y: y + travel }, { x: x - travel, y }, { x: x + travel, y }];
		const artwork = [...document.querySelectorAll<SVGPathElement>('.d-pad-direction')];
		let dirty = false;
		const observer = new MutationObserver(() => { dirty = true; });
		observer.observe(document.getElementById('d-pad-controls')!, { attributes: true, subtree: true });
		(globalThis as any).artworkProbe = {
			model, view, input, geometry, observer,
			resetDirty() { dirty = false; },
			pose(mode: 'dpad' | 'stick', direction: number) {
				model.cancelContacts();
				model.setDirectionalMode(mode);
				const bank = document.getElementById('d-pad-svg')!.getBoundingClientRect();
				const x = bank.left + bank.width / 2, y = bank.top + bank.height / 2, radius = bank.width / 2;
				if (mode === 'dpad') {
					for (let index = 0; index < 4; index += 1) {
						const angle = index * Math.PI / 2;
						model.beginContact(index + 1, x + radius * 0.7 * Math.cos(angle), y + radius * 0.7 * Math.sin(angle), 0, 0, true);
					}
				} else {
					model.beginContact(1, x, y, 0, 0, true);
					if (direction >= 0) model.moveContact(1, x + radius * 2 * Math.cos(direction * Math.PI / 4),
						y + radius * 2 * Math.sin(direction * Math.PI / 4), 0, 0, true);
				}
				return { x, y, radius };
			},
			setDirections(nibble: number) {
				model.cancelContacts();
				for (let index = 0; index < geometry.length; index += 1) {
					if ((nibble & (1 << index)) !== 0) model.beginContact(index + 1, geometry[index].x, geometry[index].y, 0, 0, true);
				}
				return model.buttons;
			},
			measure() {
				input.pollInput();
				input.sampleInputControllerSnapshot(snapshot, 0);
				return {
					buttons: model.buttons,
					sampledButtons: snapshot.pads[0].buttons,
					dirty,
					active: artwork.filter(direction => direction.getAttribute('data-touched') === 'true').map(direction => direction.id),
					fills: [...document.querySelectorAll<SVGGeometryElement>('#d-pad-svg path, #d-pad-svg circle')].map(shape => getComputedStyle(shape).fill),
					bounds: artwork.map(image => {
						const rect = image.getBoundingClientRect();
						return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
					}),
					geometry: document.getElementById('d-pad-svg')!.getBoundingClientRect().toJSON(),
					modeVisibility: ['d-pad-artwork', 'left-stick-artwork'].map(id => getComputedStyle(document.getElementById(id)!).visibility),
				};
			},
		};
	};
	await page.evaluate(initializeArtwork);
	const settle = () => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
	const measure = () => page.evaluate(() => (globalThis as any).artworkProbe.measure());
	const resting = await measure();
	assert.deepEqual(resting.active, []);
	assert.deepEqual(resting.modeVisibility, ['visible', 'hidden'], 'D-pad mode paints no analog outer ring');
	for (let nibble = 0; nibble < 16; nibble += 1) {
		await t.test(`raw direction mask 0x${nibble.toString(16)} highlights all pressed arms without filling the game view`, async () => {
			const raw = nibble << 12;
			assert.equal(await page.evaluate(nibble => (globalThis as any).artworkProbe.setDirections(nibble), nibble), raw);
			await settle();
			const rendered = await measure();
			assert.equal(rendered.buttons, raw, 'opposing direction bits remain pressed in the model');
			assert.equal(rendered.sampledButtons, raw, 'the ordinary frame sample retains every raw direction bit');
			assert.deepEqual(rendered.active, directionIds.filter((_id, index) => (nibble & (1 << index)) !== 0), 'opposing arms remain independently highlighted');
			assert.ok(rendered.fills.every((fill: string) => fill === 'none'), 'even pressed artwork has no interior paint');
			assert.deepEqual(rendered.bounds, resting.bounds, 'state changes do not move or resize the artwork');
			assert.deepEqual(rendered.geometry, resting.geometry, 'artwork projection leaves acquisition geometry unchanged');
			await page.evaluate(() => (globalThis as any).artworkProbe.resetDirty());
			await settle();
			assert.equal((await measure()).dirty, false, 'an unchanged view frame does not rewrite the D-pad DOM');
		});
	}
	const pixels = PNG.sync.read(await page.locator('#d-pad-svg').screenshot());
	for (const [x, y] of [[0.5, 0.5], [0.05, 0.05], [0.5, 0.35], [0.5, 0.65], [0.35, 0.5], [0.65, 0.5]]) {
		const offset = (Math.trunc(y * pixels.height) * pixels.width + Math.trunc(x * pixels.width)) * 4;
		assert.deepEqual([...pixels.data.subarray(offset, offset + 4)], [31, 127, 211, 255], 'actual composed centre, corner and arm interiors leave the backdrop pixel intact');
	}
	await t.test('calibrated digital and analog ink stays inside the unchanged acquisition bank at DPR 1, 2, and 3', async rasterTest => {
		// This is actual Chromium paint evidence from the public model/view
		// producer, separate from the native multi-finger delivery tests.
		// Cover each layout family and each DPR without the Cartesian product.
		// Across the four cases the stick reaches all eight extreme directions.
		for (const [width, height, dpr, turn] of [
			[320, 240, 1, 0], [390, 763, 2, 2], [768, 980, 3, 4], [852, 393, 1, 6],
		]) {
			await rasterTest.test(`${width}×${height} at DPR ${dpr}`, async rasterCase => {
				const rasterPage = await openBrowserTestPage(rasterCase, { viewport: { width, height }, deviceScaleFactor: dpr }, 'unpaced');
				rasterPage.on('pageerror', error => errors.push(error.message));
				await rasterPage.setContent(artworkPage);
				await rasterPage.addScriptTag({ content: bundle.outputFiles[0].text });
				await rasterPage.evaluate(initializeArtwork);
				await rasterPage.evaluate(() => (globalThis as any).artworkProbe.observer.disconnect());
				await rasterPage.addStyleTag({ content: '.control-surface:not(#d-pad-controls), .host-control-surface { visibility: hidden !important; }' });
				await rasterPage.evaluate(({ width, height }) => (globalThis as any).artworkProbe.view.layout(0, 0, width, height), { width, height });
				const hidden = await rasterPage.addStyleTag({ content: '#d-pad-svg { visibility: hidden !important; }' });
				const blank = PNG.sync.read(await rasterPage.screenshot());
				await hidden.evaluate(element => element.parentNode!.removeChild(element));
				await hidden.dispose();
				for (const pose of [-2, -1, turn, turn + 1]) {
					const bank = await rasterPage.evaluate(pose => (globalThis as any).artworkProbe.pose(pose === -2 ? 'dpad' : 'stick', pose), pose);
					await rasterPage.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
					const raster = PNG.sync.read(await rasterPage.screenshot());
					assert.equal(raster.width, width * dpr, 'the browser raster uses the tested device pixel ratio');
					let inkPixels = 0;
					for (let offset = 0; offset < raster.data.length; offset += 4) {
						if (raster.data[offset] === blank.data[offset] && raster.data[offset + 1] === blank.data[offset + 1]
							&& raster.data[offset + 2] === blank.data[offset + 2]) continue;
						inkPixels += 1;
						const pixel = offset / 4, x = pixel % raster.width, y = Math.trunc(pixel / raster.width);
						for (const dx of [0, 1]) for (const dy of [0, 1]) assert.ok(
							Math.hypot((x + dx) / dpr - bank.x, (y + dy) / dpr - bank.y) <= bank.radius,
							`${width}x${height}/DPR${dpr}/pose${pose}: every painted pixel corner, including active strokes, lies in the unchanged acquisition circle`);
					}
					assert.ok(inkPixels > 0, 'the visible digital cross or stick actually painted pixels');
				}
			});
		}
	});
	await page.evaluate(() => {
		const probe = (globalThis as any).artworkProbe;
		probe.observer.disconnect();
		probe.input.dispose();
		probe.view.dispose();
	});
	assert.deepEqual(errors, []);
});
