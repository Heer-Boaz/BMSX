import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { spawnSync } from 'cross-spawn';
import { readRomCompanionFile } from '../../tools/exported_build';
import { CART_RESOURCES_FILE } from '../../tools/resources';

/** What `bmsx-build` needs to build a cart with this checkout of cartlib, which the tests run in. */
export const CART_PACKAGE = JSON.stringify({ dependencies: { cartlib: '*' } });
export const THIS_CARTLIB = ['--override', `cartlib=${process.cwd()}`];

const MANIFEST = 'shortname: cart\ntitle: Test cart\nbuttons: []\nhardware:\n    - type: rom\n';

/** A cart project holding these resource files (paths below `res`), built with bmsx-build as a
 * cart project that depends on this cartlib builds: the exported ROM, its index and its resources. */
export async function buildCart(t: TestContext, files: Readonly<Record<string, string | Uint8Array>>) {
	const root = await mkdtemp(join(tmpdir(), 'cartlib-cart-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const project = join(root, 'cart');
	for (const [path, bytes] of Object.entries({ 'manifest/manifest.rommanifest': MANIFEST, ...files })) {
		await mkdir(dirname(join(project, 'res', path)), { recursive: true });
		await writeFile(join(project, 'res', path), bytes);
	}
	await writeFile(join(project, 'package.json'), CART_PACKAGE);
	const result = spawnSync('bmsx-build', [project, ...THIS_CARTLIB, '--output-dir', join(root, 'dist')], { encoding: 'utf8' });
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	const rom = join(root, 'dist', 'cart.rom');
	return { rom: await readFile(rom), index: (await readRomCompanionFile(rom, 'index.bin'))!, resources: (await readRomCompanionFile(rom, CART_RESOURCES_FILE))! };
}
