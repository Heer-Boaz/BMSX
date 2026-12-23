#!/usr/bin/env tsx
import { parseArgs } from 'node:util';
import { reportBuildDiagnostics } from 'bmsx-sdk/scripts/lib/build_reporter';
import { convertCartAssets } from './build';

/** cartlib's own part of a cart's build, which `bmsx-build` runs before it links the cart (`bmsx.build` in
 * cartlib's package.json): convert the project's `res` folder into objects. */
async function main(): Promise<void> {
	const { positionals: [project, output], values: { verbose } } = parseArgs({ allowPositionals: true,
		options: { verbose: { type: 'boolean', default: false } } });
	await convertCartAssets(project, output, { kind: 'filesystem' }, event => {
		if (event.type === 'diagnostic') reportBuildDiagnostics(event);
		else if (verbose || event.type === 'phase') process.stdout.write(`${event.message}\n`);
	});
}

main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
