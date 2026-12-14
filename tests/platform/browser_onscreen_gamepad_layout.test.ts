import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';
import { openBrowserTestPage } from '../helpers/browser_test_pages';

test('control geometry follows CSS player layout independently of framebuffer resolution', async t => {
	const template = await readFile('hosts/browser/gamebase.html', 'utf8');
	const controls = template.slice(template.indexOf('<div id="controller-viewport"'), template.indexOf('<div id="gameContainer">'));
	const bundle = await build({
		stdin: { contents: `export { BrowserOnscreenGamepad } from './hosts/browser/onscreen_gamepad';
export { BrowserOnscreenGamepadView } from './hosts/browser/onscreen_gamepad_view';
export { BrowserVideoOutput } from './hosts/browser/video_output';
export { BrowserHostClock } from './hosts/browser/timing';`, resolveDir: process.cwd() },
		bundle: true, platform: 'browser', format: 'iife', globalName: 'layoutFixture', write: false, tsconfig: 'tsconfig.base.json',
	});

	const page = await openBrowserTestPage(t, { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true });
	await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${await readFile('hosts/browser/gamebase.css', 'utf8')}</style><div id="player-surface">${controls}<canvas id="gamescreen" width="320" height="240" style="display:block"></canvas></div>`);
	await page.addScriptTag({ content: bundle.outputFiles[0].text });
	await page.evaluate(() => {
		const api = (globalThis as any).layoutFixture;
		const pad = new api.BrowserOnscreenGamepad(new api.BrowserHostClock());
		pad.subscribe({ inputButton() {} });
		const view = new api.BrowserOnscreenGamepadView(document, window, pad);
		const video = new api.BrowserVideoOutput(document.getElementById('gamescreen'), view, 'fit');
		video.refreshLayout();
		(globalThis as any).layoutProbe = {
			pad, view, video,
			measure() {
				return ['gamescreen', 'd-pad-controls', 'button-controls', 'd-pad-svg', 'a_knop', 'b_knop'].map(id => {
					const bounds = document.getElementById(id)!.getBoundingClientRect();
					return { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height };
				});
			},
			presentation() {
				const canvas = document.getElementById('gamescreen')!.getBoundingClientRect();
				return {
					canvas: { left: canvas.left, top: canvas.top, width: canvas.width, height: canvas.height, bottom: canvas.bottom },
					deckTop: view.portraitDeckTop,
					controlTops: [...document.querySelectorAll('#controller-viewport .control-surface')].map(element => element.getBoundingClientRect().top),
				};
			},
		};
	});
	const measure = () => page.evaluate(() => (globalThis as any).layoutProbe.measure());
	const initial = await measure();
	assert.equal(initial[0].width, 524);
	assert.equal(initial[0].height, 393);
	assert.equal(initial[0].left, (852 - 524) / 2);
	assert.equal(initial[0].top, 0);
	for (const [width, height] of [[256, 192], [321, 240], [257, 240]]) {
		await page.evaluate(([width, height]) => {
			const video = (globalThis as any).layoutProbe.video;
			video.setDisplaySize(width, height, width, height);
			video.refreshLayout();
		}, [width, height]);
		assert.deepEqual(await measure(), initial, 'phone picture and controls are independent of framebuffer resolution');
	}

	for (const [width, height] of [[640, 480], [480, 360], [320, 240], [319, 239]]) {
		await page.setViewportSize({ width, height });
		await page.evaluate(() => {
			(globalThis as any).layoutProbe.video.setDisplaySize(320, 240, 320, 240);
			(globalThis as any).layoutProbe.video.refreshLayout();
		});
		const bounds = await measure();
		assert.ok(Math.abs(bounds[0].width - height * 4 / 3) < 0.02, `canvas width at ${width}x${height}`);
		assert.equal(bounds[0].height, height, `canvas height at ${width}x${height}`);
		assert.ok(bounds[1].left >= 0 && bounds[1].top >= 0);
		assert.ok(bounds[2].left >= 0 && bounds[2].top >= 0);
		assert.ok(bounds[1].left + bounds[1].width <= width);
		assert.ok(bounds[2].left + bounds[2].width <= width);
	}

	await page.setViewportSize({ width: 852, height: 393 });
	await page.evaluate(() => {
		const probe = (globalThis as any).layoutProbe;
		probe.video.setDisplaySize(320, 240, 320, 240);
		probe.video.refreshLayout();
		const a = document.getElementById('a_knop')!.getBoundingClientRect();
		probe.pad.beginContact(1, a.left + a.width / 2, a.top + a.height / 2, 14, 14, true);
	});
	await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
	const before = await measure();
	await page.setViewportSize({ width: 393, height: 852 });
	await page.evaluate(() => (globalThis as any).layoutProbe.video.refreshLayout());
	assert.equal(await page.evaluate(() => (globalThis as any).layoutProbe.pad.buttons), 0, 'true orientation geometry changes resample the retained contact immediately');
	const after = await measure();
	assert.equal(after[0].top, 0, 'portrait presentation starts at the safe top rather than the viewport centre');
	assert.notDeepEqual(after[4], before[4], 'orientation updates nominal action geometry');
	const sampled = await page.evaluate(bounds => {
		const pad = (globalThis as any).layoutProbe.pad;
		pad.moveContact(1, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, 14, 14, true);
		return pad.buttons;
	}, before[4]);
	assert.equal(sampled, 0, 'an unchanged next contact sample agrees with the geometry already admitted');
	await page.evaluate(() => {
		const probe = (globalThis as any).layoutProbe;
		const b = document.getElementById('b_knop')!.getBoundingClientRect();
		probe.pad.moveContact(1, b.left + b.width / 2, b.top + b.height / 2, 14, 14, true);
		const a = document.getElementById('a_knop')!.getBoundingClientRect();
		probe.pad.beginContact(2, a.left + a.width / 2, a.top + a.height / 2, 14, 14, true);
	});
	assert.equal(await page.evaluate(() => (globalThis as any).layoutProbe.pad.buttons), 3);
	await page.evaluate(() => {
		(globalThis as any).layoutProbe.pad.cancelContacts();
	});

	for (const profile of [
		{ viewport: { width: 320, height: 568 }, player: { left: 0, top: 0, width: 320, height: 568 }, insets: [0, 0, 0, 0] },
		{ viewport: { width: 390, height: 844 }, player: { left: 0, top: 0, width: 390, height: 844 }, insets: [47, 0, 34, 0] },
		{ viewport: { width: 430, height: 932 }, player: { left: 0, top: 0, width: 430, height: 932 }, insets: [47, 0, 34, 0] },
		{ viewport: { width: 768, height: 1024 }, player: { left: 0, top: 0, width: 768, height: 1024 }, insets: [24, 0, 20, 0] },
		{ viewport: { width: 1024, height: 900 }, player: { left: 60, top: 35, width: 360, height: 620 }, insets: [0, 0, 0, 0] },
	]) {
		await page.setViewportSize(profile.viewport);
		await page.evaluate(({ player, insets }) => {
			const style = document.getElementById('player-surface')!.style;
			style.left = `${player.left}px`;
			style.top = `${player.top}px`;
			style.right = 'auto';
			style.bottom = 'auto';
			style.width = `${player.width}px`;
			style.height = `${player.height}px`;
			style.padding = insets.map(inset => `${inset}px`).join(' ');
		}, profile);
		for (const renderWidth of [256, 257, 320, 321]) {
			await page.evaluate(width => {
				const probe = (globalThis as any).layoutProbe;
				probe.video.setDisplaySize(width, 240, width, 240);
				probe.video.refreshLayout();
			}, renderWidth);
			const { canvas, deckTop, controlTops } = await page.evaluate(() => (globalThis as any).layoutProbe.presentation());
			const safeTop = profile.player.top + profile.insets[0];
			const safeLeft = profile.player.left + profile.insets[3];
			const safeWidth = profile.player.width - profile.insets[1] - profile.insets[3];
			const maximumScale = Math.min(safeWidth / renderWidth, (deckTop - safeTop) / (renderWidth * 3 / 4));
			const fittedScale = profile.player.width < 600 ? maximumScale : Math.trunc(maximumScale * 2) / 2;
			assert.equal(canvas.top, safeTop, 'portrait canvas is top-aligned inside the actual player safe area');
			assert.ok(Math.abs(canvas.left - safeLeft - (safeWidth - canvas.width) / 2) < 0.03, 'portrait canvas remains horizontally centred');
			assert.ok(Math.abs(canvas.width - renderWidth * fittedScale) < 0.03, 'portrait fit uses the largest permitted scale');
			assert.ok(Math.abs(canvas.height - canvas.width * 0.75) < 0.03, 'portrait fit keeps the hardware presentation aspect');
			assert.ok(canvas.bottom <= deckTop, 'portrait canvas ends before the authored control deck boundary');
			assert.ok(controlTops.every((controlTop: number) => canvas.bottom <= controlTop), 'every control surface remains below the portrait screen');
		}
	}
	await page.evaluate(() => (globalThis as any).layoutProbe.video.dispose());
});
