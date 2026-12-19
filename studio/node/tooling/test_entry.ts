#!/usr/bin/env node
import { HEADLESS_DEFAULT_FRAME_INTERVAL_MS } from 'bmsx-hosts/node/headless/frame_loop';
import { parseNodeToolingOptions } from './node_tooling_options';
import { readToolingMedia } from './media';
import { runGuestTests } from './test_runner';

async function main(): Promise<void> {
	const command = parseNodeToolingOptions(process.argv.slice(2), true, HEADLESS_DEFAULT_FRAME_INTERVAL_MS);
	const usage = 'Usage: bmsx-test <cart> --test <file.lua> [--case <name>] [--ttl <seconds>] [--capture-dir <dir>]\nBuild the debug ROM first. Use --rom <path> instead of <cart> for a custom output directory.';
	if (command.kind === 'help') {
		console.log(usage);
		return;
	}
	if (command.tooling.kind !== 'test') throw new Error(usage);
	await runGuestTests(await readToolingMedia(command.options), command.options, command.tooling);
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
