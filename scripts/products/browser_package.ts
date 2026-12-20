import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { PLAYER_INPUT_TRACE_SCRIPT, PLAYER_MANIFEST, renderPlayerManifest, renderPlayerPage } from './player_page';
import { BROWSER_ICONS } from './browser_icons';
import { javascriptProductFilename } from './targets';
import type { CartDistribution } from './cart_distribution';

export async function packageBrowserGame(cart: CartDistribution, options: {
	host: string; output: string; variant: 'player' | 'trace' | 'player-with-ios';
	media?: { directory: string; base: URL; contentAddressed?: boolean };
}) {
	const { host, output, media } = options;
	const { debug } = cart;
	const systemRom = `system/${basename(cart.system)}`, cartRom = basename(cart.rom);
	const stage = join(dirname(output), `.bmsx-package-${randomUUID()}`);
	const [rom, bios] = await Promise.all([readFile(cart.rom), readFile(cart.system)]);
	let mediaPrefix = '';
	if (media?.contentAddressed) {
		const digests = [bios, rom].map(bytes => createHash('sha256').update(bytes).digest('hex'));
		mediaPrefix = createHash('sha256').update(JSON.stringify(digests)).digest('hex') + '/';
	}
	const mediaOutput = media ? join(media.directory, mediaPrefix) : stage;
	const systemUrl = media ? new URL(mediaPrefix + systemRom, media.base).href : systemRom;
	const cartUrl = media ? new URL(mediaPrefix + cartRom, media.base).href : cartRom;
	const script = javascriptProductFilename('browser-player', debug);
	await mkdir(stage, { recursive: true });
	try {
		await mkdir(join(mediaOutput, 'system'), { recursive: true });
		await writeFile(join(mediaOutput, systemRom), bios);
		await writeFile(join(mediaOutput, cartRom), rom);
		const title = parseCartridgePackage(rom).manifest.title ?? cart.target;
		// The cart's build publishes its own icons in its artwork folder; the host's serve otherwise.
		const icons = BROWSER_ICONS.map(file => existsSync(join(cart.attachments, 'artwork', file))
			? { file, path: join(cart.attachments, 'artwork', file) } : { file, path: join(host, file) });
		const chunks = (import.meta as ImportMeta & { playerChunks?: string[] }).playerChunks;
		const assets = chunks ? [script, ...chunks, PLAYER_MANIFEST] : [script, PLAYER_MANIFEST];
		const shared = await Promise.all([...assets.map(file => ({ file, path: join(host, file) })), ...icons]
			.map(async ({ file, path }) => ({ file, bytes: await readFile(path) })));
		await writePage(stage, options.variant === 'trace');
		if (options.variant === 'player-with-ios') {
			const ios = join(stage, 'ios');
			await mkdir(ios);
			await writePage(ios, true);
		}
		await rename(stage, output);
		const published = media ? mediaOutput : output;
		return { title, files: [join(published, systemRom), join(published, cartRom)], urls: [systemUrl, cartUrl] };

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
			await writeFile(join(directory, 'package.json'), JSON.stringify({ host: files,
				media: { system: systemRomUrl, cartridge: cartRomUrl } }, null, 2));
		}
	} finally { await rm(stage, { recursive: true, force: true }); }
}
