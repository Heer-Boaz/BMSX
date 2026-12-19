import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { readRomCompanionFile } from '../../tools/exported_build';
import { CART_RESOURCES_FILE } from '../../tools/resources';

const MANIFEST = 'shortname: cart\ntitle: Test cart\nhardware:\n    - type: rom\n';

/** A cart project holding these resource files (paths below `res`), built with cartlib-build as a
 * cart project builds: the exported ROM, its index and its resources. */
export async function buildCart(t: TestContext, files: Readonly<Record<string, string | Uint8Array>>, debug: boolean) {
	const root = await mkdtemp(join(tmpdir(), 'cartlib-cart-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const project = join(root, 'cart');
	for (const [path, bytes] of Object.entries({ 'manifest/manifest.rommanifest': MANIFEST, ...files })) {
		await mkdir(dirname(join(project, 'res', path)), { recursive: true });
		await writeFile(join(project, 'res', path), bytes);
	}
	const result = spawnSync(process.execPath, ['--import', 'tsx', 'tools/build_cli.ts', project,
		'--output-dir', join(root, 'dist'), '--store-dir', join(root, 'store'), ...debug ? ['--debug'] : []], { encoding: 'utf8' });
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	const rom = join(root, 'dist', `cart${debug ? '.debug' : ''}.rom`);
	return { rom: await readFile(rom), index: (await readRomCompanionFile(rom, 'index.bin'))!, resources: (await readRomCompanionFile(rom, CART_RESOURCES_FILE))! };
}
