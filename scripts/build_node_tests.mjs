import { build } from 'esbuild';
import { NODE_TEST_BUNDLE_OPTIONS } from './lib/node_test_bundle.mjs';

const [outdir, ...entryPoints] = process.argv.slice(2);
// One entry per source test file keeps Node in charge of discovery,
// sharding and process isolation. Shared ESM chunks retain native bindings.
// The Studio's program check thread is compiled with them (BMSX_PROGRAM_CHECK_WORKER).
await build({
	...NODE_TEST_BUNDLE_OPTIONS,
	entryPoints: [...entryPoints, 'ide/node/program_check_worker.ts'],
	outbase: NODE_TEST_BUNDLE_OPTIONS.absWorkingDir,
	outdir,
	format: 'esm',
	splitting: true,
	outExtension: { '.js': '.mjs' },
});
