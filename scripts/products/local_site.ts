#!/usr/bin/env node
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { buildBrowserSite } from './browser_site';

// Build the complete library from the exported cart ROMs on the command line
// before replacing the served site. Studio and individual ROM exports live
// alongside it, outside this publication root.
async function main() {
	const roms = process.argv.slice(2);
	if (!roms.length || roms.includes('--help')) {
		console.log('Usage: bmsx-web dist/<cart>.rom [...]  (writes dist/site/)');
		process.exitCode = roms.length ? 0 : 1;
		return;
	}
	await mkdir('dist', { recursive: true });
	const stage = await mkdtemp('dist/.site-');
	try {
		await buildBrowserSite(`${stage}/site`, roms);
		await rm('dist/site', { recursive: true, force: true });
		await rename(`${stage}/site`, 'dist/site');
	} finally {
		await rm(stage, { recursive: true, force: true });
	}
}

main().catch(error => { console.error(error); process.exitCode = 1; });
