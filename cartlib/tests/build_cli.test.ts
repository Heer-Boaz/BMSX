import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseCartridgePackage } from 'bmsx/spec/rompack/image';
import { RomArtifactStore } from 'bmsx/scripts/rompacker/artifacts';
import { romBuildFiles } from 'bmsx/toolchain/ts/rompack/build_manifest';
import { parseCartridgeIndex } from '../tools/loader';

test('the CLI publishes external source-free resources as a cartridge even when named system', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-external-data-cart-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const projectRoot = join(root, 'system'), resourceRoot = join(projectRoot, 'res');
	const outputRoot = join(root, 'output');
	const store = new RomArtifactStore(join(root, 'store'));
	await mkdir(join(resourceRoot, 'manifest'), { recursive: true });
	await writeFile(join(resourceRoot, 'manifest', 'manifest.rommanifest'),
		'title: External data probe\nhardware:\n    - type: rom\n    - type: mailbox\n');
	const probeBytes = Buffer.from('external-probe');
	await writeFile(join(resourceRoot, 'probe.bin'), probeBytes);
	const result = spawnSync(process.execPath, [
		'--import', 'tsx', 'tools/build_cli.ts', projectRoot,
		'--output-dir', outputRoot, '--store-dir', store.root,
	], { encoding: 'utf8' });
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	const packageBytes = await readFile(join(outputRoot, 'system.rom'));
	const image = parseCartridgePackage(packageBytes);
	assert.deepEqual(image.manifest.hardware, [{ type: 'rom' }, { type: 'mailbox' }]);
	assert.equal(image.header.blua32StartupFunctionAddress, 0, 'data alone links into an image with nothing to start');
	// The export is the build: the ROM with its index and attachments in its companion folder.
	const index = await parseCartridgeIndex(packageBytes, await readFile(join(outputRoot, 'system', 'index.bin')),
		await readFile(join(outputRoot, 'system', 'resources.bin')));
	const data = index.entries.filter(entry => entry.type !== 'code');
	assert.deepEqual(data.map(entry => [entry.type, entry.resid]), [['bin', 'probe']]);
	const [probe] = data;
	assert.deepEqual(packageBytes.subarray(probe.start!, probe.end!), probeBytes);

	const artifact = (await store.currentArtifacts()).find(artifact => artifact.target === 'system');
	assert.ok(artifact);
	assert.equal(artifact.recipe.domain, 'cart');
	for (const output of romBuildFiles(artifact)) {
		const published = await readFile(join(store.directory(artifact.id), output.file));
		assert.equal(createHash('sha256').update(published).digest('hex'), output.digest);
		assert.deepEqual(await readFile(join(outputRoot, output.file)), published);
	}
});

