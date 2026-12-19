import { createHash } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { escapeUTF8 } from 'entities';
import { PLAYER_MANIFEST } from './player_page';
import { packageBrowserGame } from './browser_package';
import { cartDistribution } from './cart_distribution';

/** The local HTTPS origin and Azure publish the same library and game pages.
 * Only Azure exports the ROMs to a separate GitHub Pages origin. Each game is
 * an exported cart build; the library shows the cover attached to it. */
export async function buildBrowserSite(site: string, roms: readonly string[], azure?: { pages: string; previous: string }) {
	const carts = roms.map(cartDistribution);
	const pages = azure?.pages;
	const titles = new Map<string, string>();
	const files: string[] = [], urls: string[] = [];
	await cp('deploy/azure', site, { recursive: true, dereference: true, force: false, errorOnExist: true });
	if (azure) {
		// Preserve the complete released player, including the original BIOS and ROM URLs.
		for (const entry of await readdir(azure.previous, { withFileTypes: true })) {
			if (!entry.isDirectory() || carts.some(cart => cart.target === entry.name)) continue;
			const source = join(azure.previous, entry.name);
			await cp(source, join(site, entry.name), { recursive: true, mode: constants.COPYFILE_FICLONE });
			const manifest = JSON.parse(await readFile(join(source, PLAYER_MANIFEST), 'utf8'));
			titles.set(entry.name, manifest.name);
		}
	}
	for (const cart of carts) {
		// Media are published once per pair of ROMs.
		const digests = await Promise.all([cart.system, cart.rom].map(async path => createHash('sha256').update(await readFile(path)).digest('hex')));
		const mediaPath = `bmsx-media/${createHash('sha256').update(JSON.stringify(digests)).digest('hex')}/`;
		const game = await packageBrowserGame(cart, {
			host: 'dist', output: join(site, cart.target), variant: 'player-with-ios',
			media: pages ? { directory: join(pages, mediaPath), base: new URL(mediaPath, 'https://heer-boaz.github.io/') } : undefined,
		});
		const cover = join(cart.attachments, 'artwork', 'cover.png');
		if (existsSync(cover)) await cp(cover, join(site, cart.target, 'cover.png'));
		console.log(`${cart.target}: ${game.title}`);
		titles.set(cart.target, game.title);
		files.push(...game.files);
		urls.push(...game.urls);
	}
	const index = join(site, 'index.html');
	const template = await readFile(index, 'utf8');
	const entries = [...titles.keys()].sort().map(target => {
		const cover = `${target}/${existsSync(join(site, target, 'cover.png')) ? 'cover' : 'icon-512'}.png`;
		return `<li><a href="${target}/"><img src="${cover}" alt=""><span class="label">${escapeUTF8(titles.get(target)!)}</span></a></li>`;
	});
	await writeFile(index, template.replace('{{BMSX_GAMES}}', () => entries.join('\n\t\t\t\t')));
	return { files, urls };
}
