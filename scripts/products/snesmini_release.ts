import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import { packRelease, stageRelease } from './release_package';

/** Publish the native products, not their cross-compiler, sysroot or build tree. */
export async function buildMiniRelease(): Promise<string> {
	const name = 'bmsx-snesmini';
	const stage = await stageRelease(name);
	for (const file of ['dist/snesmini/core/current', 'dist/snesmini/host/current', 'dist/system/bmsx-bios.rom',
		'hosts/browser/res/icons/icon-512.png', 'scripts/snesmini/install_hakchi.sh', 'scripts/snesmini/run.sh',
		'scripts/snesmini/control.py', 'scripts/snesmini/input_stream.py', 'scripts/snesmini/mini_keyboard.py',
		'scripts/snesmini/keyboard_bindings.py']) {
		await cp(file, join(stage, file), { recursive: true, dereference: true });
	}
	await build({
		entryPoints: ['scripts/snesmini/deploy.ts'], outfile: join(stage, 'scripts/snesmini/deploy.js'),
		bundle: true, platform: 'node', format: 'esm', target: 'node22',
		banner: { js: "#!/usr/bin/env node\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
	});
	return packRelease(stage, {
		name, type: 'module',
		bin: { [name]: './scripts/snesmini/deploy.js', 'bmsx-snesmini-run': './scripts/snesmini/run.sh',
			'bmsx-snesmini-control': './scripts/snesmini/control.py' },
		engines: { node: '>=22.5' },
	});
}
