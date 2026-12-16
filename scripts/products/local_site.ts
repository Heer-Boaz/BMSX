import { mkdtemp, rename, rm } from 'node:fs/promises';
import { buildBrowserSite } from './browser_site';

// Build the complete library before replacing the served site. Studio and
// individual ROM exports live alongside it, outside this publication root.
async function main() {
	const stage = await mkdtemp('dist/.site-');
	try {
		const targets = process.argv.slice(2);
		await buildBrowserSite(`${stage}/site`, targets.length ? targets : ['2025', 'nemesis_s']);
		await rm('dist/site', { recursive: true, force: true });
		await rename(`${stage}/site`, 'dist/site');
	} finally {
		await rm(stage, { recursive: true, force: true });
	}
}

main().catch(error => { console.error(error); process.exitCode = 1; });
