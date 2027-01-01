import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { escapeUTF8 } from 'entities';
import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { BROWSER_ICONS } from './browser_icons';
import { cartDistribution } from './cart_distribution';
import { PLAYER_INPUT_TRACE_SCRIPT, PLAYER_MANIFEST, PLAYER_SYSTEM_ROM, renderPlayerManifest, renderPlayerPage } from './player_page';
import { javascriptProductFilename } from './targets';

const root = join(import.meta.dirname, '../..');
const host = join(root, 'dist');
const GAMES = 'games.json';
const NETPLAY = 'netplay.json';
const COVER = 'cover.png';

type SiteOptions = {
	title?: string;
	previous?: string;
	media?: { directory: string; base: URL };
	/** Where the players of this site find each other: a WebSocket address that passes on, within a path,
	 * what each sends to the others, and the ICE servers of their connections. Without it nobody plays together. */
	netplay?: { signal: string; iceServers: { urls: string | string[]; username?: string; credential?: string }[] };
};

/** The cartridge is a public URL, or a path from the site's root. */
type SiteGame = { title: string; cartridge: string };

/**
 * Assemble a static site from exported cartridges; publishing it belongs to the site owner.
 * All games share the player and the BIOS at the site's root. A game's folder holds its pages, icons and cover,
 * so that it installs as an app of its own. The games of `previous` stay; without cartridges its BIOS stays too.
 */
export async function buildBrowserSite(site: string, roms: readonly string[], options: SiteOptions = {}) {
	const carts = roms.map(cartDistribution);
	const { previous, media, title: library = 'Games' } = options;
	const games: Record<string, SiteGame> = previous ? JSON.parse(await readFile(join(previous, GAMES), 'utf8')) : {};
	const artwork: Record<string, string> = {};
	for (const target in games) artwork[target] = join(previous!, target);
	const files: string[] = [], urls: string[] = [];
	await cp(join(root, 'deploy/site'), site, { recursive: true, force: false, errorOnExist: true });
	const chunks = (import.meta as ImportMeta & { playerChunks?: string[] }).playerChunks ?? [];
	for (const file of [...BROWSER_ICONS, javascriptProductFilename('browser-player', false), ...chunks, PLAYER_INPUT_TRACE_SCRIPT]) {
		await cp(join(host, file), join(site, file));
	}
	await cp(carts.length !== 0 ? carts[0].system : join(previous!, PLAYER_SYSTEM_ROM), join(site, PLAYER_SYSTEM_ROM));
	for (const cart of carts) {
		const rom = await readFile(cart.rom);
		const { title } = parseCartridgePackage(rom).manifest;
		const path = `${media ? createHash('sha256').update(rom).digest('hex') : cart.target}/${basename(cart.rom)}`;
		const file = join(media ? media.directory : site, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, rom);
		const cartridge = media ? new URL(path, media.base).href : path;
		games[cart.target] = { title, cartridge };
		artwork[cart.target] = join(cart.attachments, 'artwork');
		files.push(file);
		urls.push(cartridge);
		console.log(`${cart.target}: ${title}`);
	}
	const pages = await Promise.all([['', ''], ['ios', '.input-trace']].map(async ([folder, variant]) => ({
		folder, template: await readFile(join(host, `player${variant}.template.html`), 'utf8'),
	})));
	const manifest = await readFile(join(host, PLAYER_MANIFEST), 'utf8');
	const entries: string[] = [];
	for (const target of Object.keys(games).sort()) {
		const { title, cartridge } = games[target];
		for (const { folder, template } of pages) {
			const output = join(site, target, folder), toRoot = folder ? '../../' : '../';
			await mkdir(output, { recursive: true });
			await writeFile(join(output, 'index.html'), renderPlayerPage(template, title, media ? cartridge : toRoot + cartridge, toRoot));
			await writeFile(join(output, PLAYER_MANIFEST), renderPlayerManifest(manifest, title));
			for (const icon of BROWSER_ICONS) {
				const own = join(artwork[target], icon);
				await cp(existsSync(own) ? own : join(host, icon), join(output, icon));
			}
		}
		const cover = join(artwork[target], COVER), covered = existsSync(cover);
		if (covered) await cp(cover, join(site, target, COVER));
		entries.push(`<li><a href="${target}/"><img src="${target}/${covered ? COVER : 'icon-512.png'}" alt=""><span class="label">${escapeUTF8(title)}</span></a></li>`);
	}
	await writeFile(join(site, GAMES), JSON.stringify(games, null, '\t') + '\n');
	await writeFile(join(site, NETPLAY), JSON.stringify(options.netplay ?? {}, null, '\t') + '\n');
	const index = join(site, 'index.html');
	const template = await readFile(index, 'utf8');
	await writeFile(index, template.replace(/\{\{BMSX_(LIBRARY|GAMES)\}\}/g,
		(_, slot) => slot === 'LIBRARY' ? escapeUTF8(library) : entries.join('\n\t\t\t\t')));
	return { files, urls };
}
