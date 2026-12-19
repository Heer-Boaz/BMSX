import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseCartridgePackage } from '../../machine/ts/rompack/image';
import { RomArtifactStore } from '../../scripts/rompacker/artifacts';
import { afterTest } from '../../tests/helpers/test_cleanup';
import { parseCartridgeIndex } from '../tools/loader';

/** A cart build links against a BIOS build exported from the same store. */
function buildBios(root: string, store: string): string {
	const output = join(root, 'bios');
	const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts', '--mode', 'bios',
		'--output-dir', output, '--store-dir', store], { encoding: 'utf8' });
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	return join(output, 'system', 'bmsx-bios.rom');
}

test('the CLI publishes external source-free resources as a cartridge even when named system', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-external-data-cart-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const projectRoot = join(root, 'project'), resourceRoot = join(projectRoot, 'res');
	const outputRoot = join(root, 'output');
	const store = new RomArtifactStore(join(root, 'store'));
	await mkdir(join(resourceRoot, 'manifest'), { recursive: true });
	await writeFile(join(resourceRoot, 'manifest', 'manifest.rommanifest'),
		'title: External data probe\nhardware:\n    - type: rom\n    - type: mailbox\n');
	const probeBytes = Buffer.from('external-probe');
	await writeFile(join(resourceRoot, 'probe.bin'), probeBytes);
	const result = spawnSync(process.execPath, [
		'--import', 'tsx', 'cartlib/tools/build_cli.ts', 'system', '--project', projectRoot,
		'--system-rom', buildBios(root, store.root),
		'--output-dir', outputRoot, '--store-dir', store.root,
	], { encoding: 'utf8' });
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	const packageBytes = await readFile(join(outputRoot, 'system.rom'));
	const image = parseCartridgePackage(packageBytes);
	assert.deepEqual(image.manifest.hardware, [{ type: 'rom' }, { type: 'mailbox' }]);
	assert.equal(image.header.blua32StartupFunctionAddress, 0, 'data alone links into an image with nothing to start');
	const index = await parseCartridgeIndex(packageBytes, (await store.readExportFile(join(outputRoot, 'system.rom'), 'index.bin'))!,
		await store.readExportFile(join(outputRoot, 'system.rom'), 'resources.bin'));
	const data = index.entries.filter(entry => entry.type !== 'code');
	assert.deepEqual(data.map(entry => [entry.type, entry.resid]), [['bin', 'probe']]);
	const [probe] = data;
	assert.deepEqual(packageBytes.subarray(probe.start!, probe.end!), probeBytes);

	const artifact = (await store.currentArtifacts()).find(artifact => artifact.target === 'system');
	assert.ok(artifact);
	assert.equal(artifact.recipe.domain, 'cart');
	for (const output of artifact.outputs) {
		const published = await readFile(join(store.directory(artifact.id), output.file));
		assert.equal(createHash('sha256').update(published).digest('hex'), output.digest);
		if (output.file.endsWith('.rom')) assert.deepEqual(await readFile(join(outputRoot, output.file)), published);
	}
});

