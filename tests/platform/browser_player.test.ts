import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Locator, Page } from 'playwright';
import { PNG } from 'pngjs';
import { renderPlayerPage } from '../../scripts/products/player_page';
import { openBrowserTestPage, pressStudioChord, waitForBrowserFrame } from '../helpers/browser_test_pages';

// Contract 17: the browser player shows a cart's picture, and a key pressed in
// the browser reaches the cart. carts/host_smoke shows blue, red while A is held.
// The player's audio worker needs a cross-origin isolated page, as the real site serves it.
const ISOLATED = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const SERVED: Readonly<Record<string, string>> = {
	'engine.js': 'dist/engine.js',
	'system/bmsx-bios.rom': 'dist/system/bmsx-bios.rom',
	'host_smoke.rom': 'dist/host_smoke.rom',
};

async function waitForPicture(screen: Locator, wanted: 'red' | 'blue') {
	let seen = 'nothing';
	for (const deadline = Date.now() + 10_000; Date.now() < deadline;) {
		if (await screen.isVisible()) {
			const png = PNG.sync.read(await screen.screenshot());
			const at = ((png.height >> 1) * png.width + (png.width >> 1)) * 4;
			const [r, , b] = png.data.subarray(at, at + 3);
			seen = `rgb ${r},${png.data[at + 1]},${b}`;
			if (wanted === 'red' ? r > 2 * b + 32 : b > 2 * r + 32) return;
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
	assert.fail(`the player did not show ${wanted}; the centre was ${seen}`);
}

async function servePlayer(page: Page) {
	const template = await readFile('dist/player.template.html', 'utf8');
	await page.route('http://localhost/player/**', async route => {
		const name = new URL(route.request().url()).pathname.slice('/player/'.length);
		if (name === '') return route.fulfill({ contentType: 'text/html', headers: ISOLATED,
			body: renderPlayerPage(template, 'Host Smoke', 'host_smoke.rom', '') });
		const file = SERVED[name];
		return file === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ headers: ISOLATED, body: await readFile(file) });
	});
}

async function loadPlayer(page: Page) {
	await servePlayer(page);
	await page.goto('http://localhost/player/');
	await page.getByText('Press any key').waitFor();
	await page.keyboard.press('Enter');
	const screen = page.locator('#gamescreen');
	await waitForPicture(screen, 'blue');
	return screen;
}

test('the browser player shows the cart picture, passes a held key to the cart and leaves the browser its own keys', async t => {
	const page = await openBrowserTestPage(t);
	const errors: string[] = [];
	page.on('pageerror', error => errors.push(error.message));
	// Registered before the player's own listeners; read after they ran.
	await page.addInitScript(() => {
		const blocked: Record<string, boolean> = (window as any).blockedKeys = {};
		window.addEventListener('keydown', event => { setTimeout(() => { blocked[event.code] = event.defaultPrevented; }); }, true);
	});
	const screen = await loadPlayer(page);
	await page.keyboard.down('KeyA');
	await waitForPicture(screen, 'red');
	await page.keyboard.up('KeyA');
	await waitForPicture(screen, 'blue');
	// F10 is the player's menu; fullscreen and the developer tools belong to the browser.
	for (const key of ['F11', 'F12', 'F10']) await page.keyboard.press(key);
	await page.waitForFunction(() => 'F10' in (window as any).blockedKeys);
	assert.deepEqual(await page.evaluate(() => (window as any).blockedKeys), { Enter: false, KeyA: true, F11: false, F12: false, F10: true });
	assert.deepEqual(errors, []);
});

test('picture fits the available 4:3 frame independently of CRT, then zooms around the centre', async t => {
	const page = await openBrowserTestPage(t, { viewport: { width: 1366, height: 768 } });
	const screen = await loadPlayer(page);
	const fit = { x: 171, y: 0, width: 1024, height: 768 };
	assert.deepEqual(await screen.boundingBox(), fit);
	const rasterWidth = () => screen.evaluate((canvas: HTMLCanvasElement) => canvas.width);
	const crtWidth = await rasterWidth();
	const openDisplay = ['F10', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'KeyX'];
	for (const key of [...openDisplay, 'ArrowDown', 'ArrowDown', 'KeyX', 'ArrowLeft']) await pressStudioChord(page, key);
	assert.equal(await rasterWidth(), crtWidth / 2);
	assert.deepEqual(await screen.boundingBox(), fit);
	for (const key of ['F10', ...openDisplay, 'ArrowDown']) await pressStudioChord(page, key);
	for (const visible of [0.95, 0.9, 1]) {
		await pressStudioChord(page, 'ArrowRight');
		const box = (await screen.boundingBox())!;
		assert.ok(Math.abs(box.width - fit.width / visible) < 0.1);
		assert.ok(Math.abs(box.height - fit.height / visible) < 0.1);
		assert.ok(Math.abs(box.x + box.width / 2 - 683) < 0.1);
		assert.ok(Math.abs(box.y + box.height / 2 - 384) < 0.1);
		assert.equal(await rasterWidth(), crtWidth / 2);
	}
	await pressStudioChord(page, 'ArrowRight');
	// Rotate without reopening the player. The short axis switches, so the
	// crop must switch with it instead of removing pixels from all four edges.
	await page.setViewportSize({ width: 390, height: 844 });
	await waitForBrowserFrame(page);
	const portrait = (await screen.boundingBox())!;
	assert.ok(Math.abs(-portrait.x / portrait.width - 0.025) < 0.001);
	assert.ok(portrait.y > 0 && portrait.y + portrait.height < 844);
	await page.setViewportSize({ width: 844, height: 390 });
	await waitForBrowserFrame(page);
	const landscape = (await screen.boundingBox())!;
	assert.ok(Math.abs(-landscape.y / landscape.height - 0.025) < 0.001);
	assert.ok(landscape.x > 0 && landscape.x + landscape.width < 844);
});
