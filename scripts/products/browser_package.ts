import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { PLAYER_INPUT_TRACE_SCRIPT, PLAYER_MANIFEST, renderPlayerManifest, renderPlayerPage } from './player_page';
import { BROWSER_ICONS } from './browser_icons';
import { javascriptProductFilename } from './targets';
import type { RomArtifactStore } from '../rompacker/artifacts';
import type { RomArtifact } from '../../toolchain/ts/rompack/build_manifest';

export async function packageBrowserGame(store: RomArtifactStore, artifact: RomArtifact, options: {
	host: string; output: string; variant: 'player' | 'trace' | 'player-with-ios';
	media?: { directory: string; base: URL };
}) {
	const { host, output, media } = options;
	const debug = artifact.recipe.debug;
	if (artifact.systemId === undefined) throw new Error('A browser package requires a cartridge artifact, not a system-only build.');
	const system = await store.read(artifact.systemId);
	const systemRom = system.outputs.find(output => output.file.endsWith('.rom'))!.file;
	const cartRom = artifact.outputs.find(output => output.file.endsWith('.rom'))!.file;
	const stage = join(dirname(output), `.bmsx-package-${randomUUID()}`);
	const mediaOutput = media ? media.directory : stage;
	const systemUrl = media ? new URL(systemRom, media.base).href : systemRom;
	const cartUrl = media ? new URL(cartRom, media.base).href : cartRom;
	const script = javascriptProductFilename('browser-player', debug);
	await mkdir(stage, { recursive: true });
	try {
		await store.export(system, mediaOutput);
		await store.export(artifact, mediaOutput);
		const title = parseCartridgePackage(await readFile(join(store.directory(artifact.id), cartRom))).manifest.title ?? artifact.target;
		// The cart's build publishes its own icons from its artwork folder; the host's serve otherwise.
		const icons = BROWSER_ICONS.map(file => artifact.outputs.some(output => output.file === `artwork/${file}`)
			? { file, path: join(store.directory(artifact.id), 'artwork', file) } : { file, path: join(host, file) });
		const shared = await Promise.all([{ file: script, path: join(host, script) }, { file: PLAYER_MANIFEST, path: join(host, PLAYER_MANIFEST) }, ...icons]
			.map(async ({ file, path }) => ({ file, bytes: await readFile(path) })));
		await writePage(stage, options.variant === 'trace');
		if (options.variant === 'player-with-ios') {
			const ios = join(stage, 'ios');
			await mkdir(ios);
			await writePage(ios, true);
		}
		await rename(stage, output);
		return { title, files: [join(media ? media.directory : output, systemRom), join(media ? media.directory : output, cartRom)], urls: [systemUrl, cartUrl] };

		async function writePage(directory: string, trace: boolean) {
			const prefix = !media && directory !== stage ? '../' : '';
			const systemRomUrl = prefix + systemUrl, cartRomUrl = prefix + cartUrl;
			const template = `player${trace ? '.input-trace' : ''}${debug ? '.debug' : ''}.template.html`;
			const hostFiles = [...shared, { file: template, bytes: await readFile(join(host, template)) }];
			if (trace) hostFiles.push({ file: PLAYER_INPUT_TRACE_SCRIPT, bytes: await readFile(join(host, PLAYER_INPUT_TRACE_SCRIPT)) });
			const files: { file: string; digest: string }[] = [];
			for (const selected of hostFiles) {
				const file = selected.file === template ? 'index.html' : selected.file;
				const bytes = selected.file === template ? Buffer.from(renderPlayerPage(selected.bytes.toString('utf8'), title, cartRomUrl, systemRomUrl))
					: selected.file === PLAYER_MANIFEST ? Buffer.from(renderPlayerManifest(selected.bytes.toString('utf8'), title))
					: selected.bytes;
				await writeFile(join(directory, file), bytes);
				files.push({ file, digest: createHash('sha256').update(bytes).digest('hex') });
			}
			await writeFile(join(directory, 'package.json'), JSON.stringify({ artifact: artifact.id, host: files,
				media: { system: systemRomUrl, cartridge: cartRomUrl } }, null, 2));
		}
	} finally { await rm(stage, { recursive: true, force: true }); }
}
