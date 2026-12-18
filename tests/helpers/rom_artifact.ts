import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import { RomArtifactStore, romBuildKey } from '../../scripts/rompacker/artifacts';
import { readExportedRomBuildFiles } from '../../cartlib/tools/resources';
import type { RomBuildFiles } from '../../cartlib/tools/media';

/** Small opaque outputs exercise store ownership independently of guest compilation. */
export async function publishArtifact(store: RomArtifactStore, version: number, target = 'test'): Promise<RomArtifact> {
	const source = Buffer.from(`cartridge ${target} ${version}`), index = Buffer.from('identical index bytes');
	const outputs = [source, index].map((bytes, i) => ({ file: i === 0 ? target + '.rom' : 'index.bin',
		digest: createHash('sha256').update(bytes).digest('hex') }));
	const contents = { target, key: romBuildKey([target, version]),
		recipe: { domain: 'cart' as const, debug: true, optLevel: 0 as const, projectRoot: target, toolchain: 'test' },
		inputs: romBuildKey(source.toString()), outputs };
	const artifact = { id: romBuildKey(contents), ...contents }, stage = store.staging(randomUUID());
	await mkdir(stage, { recursive: true });
	await writeFile(join(stage, 'index.bin'), index); await writeFile(join(stage, `${target}.rom`), source);
	await store.withSharedAccess(() => store.publish(stage, artifact));
	return artifact;
}

// A suite installs its media before starting the workers. Share only the immutable inputs.
const media = new Map<string, Promise<{ bios: Uint8Array; cart: Uint8Array; files: RomBuildFiles }>>();
export function studioTestMedia(path = 'dist/studio_test.debug.rom') {
	let inputs = media.get(path);
	if (!inputs) {
		const system = 'dist/system/bmsx-bios.debug.rom';
		inputs = Promise.all([readFile(system), readFile(path), readExportedRomBuildFiles(new RomArtifactStore(), system, path)])
			.then(([bios, cart, files]) => ({ bios, cart, files }));
		media.set(path, inputs);
	}
	return inputs;
}
