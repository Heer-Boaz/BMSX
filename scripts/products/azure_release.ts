import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { buildBrowserSite } from './browser_site';
import { pushPagesMedia } from './pages_media';

async function main() {
	const site = resolve(process.argv[2]), pages = resolve(process.argv[3]);
	const { files, urls } = await buildBrowserSite(site, pages);
	console.log('GitHub Pages:', await pushPagesMedia(pages, files, 'Publish BMSX cartridge and BIOS media'));

	// A successful push does not mean Pages has served the new paths yet.
	const deadline = Date.now() + 300_000;
	await Promise.all(urls.map(async url => {
		for (;;) {
			const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
			if (response.ok) return;
			if (response.status !== 404 || Date.now() >= deadline) throw new Error(`${url}: HTTP ${response.status}`);
			await delay(5000);
		}
	}));
	console.log('Azure site ready:', site);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
