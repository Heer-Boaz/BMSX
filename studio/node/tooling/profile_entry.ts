#!/usr/bin/env node
import { HEADLESS_DEFAULT_FRAME_INTERVAL_MS } from 'bmsx-hosts/node/headless/frame_loop';
import { parseHeadlessOptions } from 'bmsx-hosts/node/headless/options';
import { readToolingMedia } from './media';
import { runCpuProfile } from './profile_runner';

async function main(): Promise<void> {
	const options = parseHeadlessOptions(process.argv.slice(2), HEADLESS_DEFAULT_FRAME_INTERVAL_MS);
	if (options === 'help') {
		console.log(`Usage: bmsx-profile <cart> [--ttl <seconds>] [--input-timeline <file>] [--capture-dir <dir>]
Profile guest instructions and estimated base cycles. Build the cart first.
Use --rom <path> instead of <cart> for a custom output directory.
--system-rom <path> selects the BIOS. Both ROMs need their companion indexes.`);
		return;
	}
	if (options.mode.kind === 'control') throw new Error('bmsx-profile does not support --control.');
	await runCpuProfile(await readToolingMedia(options), options);
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
