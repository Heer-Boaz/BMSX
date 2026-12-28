import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'cross-spawn';
import { parseCartridgePackage } from 'bmsx-sdk/spec/rompack/image';
import { parseCartridgeIndex } from '../tools/loader';
import { CART_PACKAGE, THIS_CARTLIB } from './helpers/cart_build';

test('a build with cartlib publishes external source-free resources as the cartridge its manifest names, even system', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-external-data-cart-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const projectRoot = join(root, 'project'), resourceRoot = join(projectRoot, 'res');
	const outputRoot = join(root, 'output');
	await mkdir(join(resourceRoot, 'manifest'), { recursive: true });
	await writeFile(join(resourceRoot, 'manifest', 'manifest.rommanifest'),
		'shortname: system\ntitle: External data probe\nbuttons: []\nhardware:\n    - type: rom\n    - type: mailbox\n');
	await writeFile(join(projectRoot, 'package.json'), CART_PACKAGE);
	const probeBytes = Buffer.from('external-probe');
	await writeFile(join(resourceRoot, 'probe.bin'), probeBytes);
	const build = (...args: string[]) => {
		const result = spawnSync('bmsx-build', [projectRoot, ...THIS_CARTLIB, '--output-dir', outputRoot, ...args], { encoding: 'utf8' });
		assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	};
	build();
	// Built again against the BIOS where the first build exported it, the cart's folders leave the BIOS's alone.
	const bios = join(outputRoot, 'system', 'bmsx-bios.rom'), biosBytes = await readFile(bios);
	build('--system-rom', bios);
	assert.deepEqual(await readFile(bios), biosBytes);
	await access(join(outputRoot, 'system', 'bmsx-bios.d', 'index.bin'));
	const packageBytes = await readFile(join(outputRoot, 'system.rom'));
	const image = parseCartridgePackage(packageBytes);
	assert.deepEqual(image.manifest, { title: 'External data probe', buttons: 0, romPresent: true, ramByteCount: null, mailboxPresent: true });
	assert.equal(image.header.blua32StartupFunctionAddress, 0, 'data alone links into an image with nothing to start');
	// The export is the build: the ROM with its index and attachments in its companion folder.
	const index = await parseCartridgeIndex(packageBytes, await readFile(join(outputRoot, 'system.d', 'index.bin')),
		await readFile(join(outputRoot, 'system.d', 'resources.bin')));
	const data = index.entries.filter(entry => entry.type !== 'code');
	assert.deepEqual(data.map(entry => [entry.type, entry.resid]), [['bin', 'probe']]);
	const [probe] = data;
	assert.deepEqual(packageBytes.subarray(probe.start!, probe.end!), probeBytes);
});

