import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import type { RomArtifactStore } from '../../scripts/rompacker/artifacts';

/** Small opaque outputs exercise store ownership independently of guest compilation. */
export async function publishArtifact(store: RomArtifactStore, version: number, target = 'test'): Promise<RomArtifact> {
	const source = Buffer.from(`cartridge ${target} ${version}`), index = Buffer.from('identical index bytes');
	const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
	const contents = { target, recipe: { domain: 'cart' as const, debug: true, optLevel: 0 as const, projectRoot: target },
		rom: { file: `${target}.rom`, digest: digest(source) }, index: { file: `${target}.d/index.bin`, digest: digest(index) }, attachments: [] };
	const artifact = { id: digest(JSON.stringify(contents)), ...contents }, stage = store.staging(randomUUID());
	await mkdir(join(stage, `${target}.d`), { recursive: true });
	await writeFile(join(stage, `${target}.d`, 'index.bin'), index); await writeFile(join(stage, `${target}.rom`), source);
	await store.withSharedAccess(() => store.publish(stage, artifact));
	return artifact;
}
