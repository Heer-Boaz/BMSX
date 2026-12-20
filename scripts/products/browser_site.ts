import { constants, existsSync } from 'node:fs';
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { escapeUTF8 } from 'entities';
import { BROWSER_ICONS } from './browser_icons';
import { PLAYER_MANIFEST } from './player_page';
import { packageBrowserGame } from './browser_package';
import { cartDistribution } from './cart_distribution';

const root = join(import.meta.dirname, '../..');
const host = join(root, 'dist');

type SiteOptions = {
	title?: string;
	previous?: string;
	media?: { directory: string; base: URL };
};

/** Assemble a static site from exported cartridges; publishing it belongs to the site owner. */
export async function buildBrowserSite(site: string, roms: readonly string[], options: SiteOptions = {}) {
	const carts = roms.map(cartDistribution);
	const { previous, media, title = 'Games' } = options;
	const titles = new Map<string, string>();
	const files: string[] = [], urls: string[] = [];
	await cp(join(root, 'deploy/site'), site, { recursive: true, force: false, errorOnExist: true });
	for (const file of BROWSER_ICONS) await cp(join(host, file), join(site, file));
	if (previous) {
		// Preserve the complete released player, including the original BIOS and ROM URLs.
		for (const entry of await readdir(previous, { withFileTypes: true })) {
			if (!entry.isDirectory() || carts.some(cart => cart.target === entry.name)) continue;
			const source = join(previous, entry.name);
			await cp(source, join(site, entry.name), { recursive: true, mode: constants.COPYFILE_FICLONE });
			const manifest = JSON.parse(await readFile(join(source, PLAYER_MANIFEST), 'utf8'));
			titles.set(entry.name, manifest.name);
		}
	}
	for (const cart of carts) {
		const game = await packageBrowserGame(cart, {
			host, output: join(site, cart.target), variant: 'player-with-ios',
			media: media && { ...media, contentAddressed: true },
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
	const library = escapeUTF8(title);
	await writeFile(index, template.replace(/\{\{BMSX_(LIBRARY|GAMES)\}\}/g,
		(_, slot) => slot === 'LIBRARY' ? library : entries.join('\n\t\t\t\t')));
	return { files, urls };
}
