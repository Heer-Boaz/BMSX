import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Locator } from 'playwright';
import { PNG } from 'pngjs';
import { renderPlayerPage } from '../../scripts/products/player_page';
import { openBrowserTestPage } from '../helpers/browser_test_pages';

// Contract 17: the browser player shows a cart's picture, and a key pressed in
// the browser reaches the cart. carts/host_smoke shows blue, red while A is held.
// The player's audio worker needs a cross-origin isolated page, as the real site serves it.
const ISOLATED = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const SERVED: Readonly<Record<string, string>> = {
	'engine.debug.js': 'dist/engine.debug.js',
	'bmsx-bios.rom': 'dist/system/bmsx-bios.rom',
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

test('the browser player shows the cart picture, passes a held key to the cart and leaves the browser its own keys', async t => {
	const template = await readFile('dist/player.debug.template.html', 'utf8');
	const page = await openBrowserTestPage(t);
	const errors: string[] = [];
	page.on('pageerror', error => errors.push(error.message));
	// Registered before the player's own listeners; read after they ran.
	await page.addInitScript(() => {
		const blocked: Record<string, boolean> = (window as any).blockedKeys = {};
		window.addEventListener('keydown', event => { setTimeout(() => { blocked[event.code] = event.defaultPrevented; }); }, true);
	});

	await page.route('http://localhost/player/**', async route => {
		const name = new URL(route.request().url()).pathname.slice('/player/'.length);
		if (name === '') return route.fulfill({ contentType: 'text/html', headers: ISOLATED,
			body: renderPlayerPage(template, 'Host Smoke', 'host_smoke.rom', 'bmsx-bios.rom') });
		const file = SERVED[name];
		return file === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ headers: ISOLATED, body: await readFile(file) });
	});
	await page.goto('http://localhost/player/');
	const screen = page.locator('#gamescreen');
	await waitForPicture(screen, 'blue');
	await page.keyboard.down('KeyA');
	await waitForPicture(screen, 'red');
	await page.keyboard.up('KeyA');
	await waitForPicture(screen, 'blue');
	// F10 is the player's menu; fullscreen and the developer tools belong to the browser.
	for (const key of ['F11', 'F12', 'F10']) await page.keyboard.press(key);
	await page.waitForFunction(() => 'F10' in (window as any).blockedKeys);
	assert.deepEqual(await page.evaluate(() => (window as any).blockedKeys), { KeyA: true, F11: false, F12: false, F10: true });
	assert.deepEqual(errors, []);
});
