import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const platform = 'tests/platform';
const mode = process.argv[2];

if (mode === undefined || mode === 'suite') {
	const env = { ...process.env, TSX_TSCONFIG_PATH: resolve(root, 'tsconfig.base.json') };
	async function execute(command, args) {
		const [status, signal] = await once(spawn(command, args, { cwd: root, env, stdio: 'inherit' }), 'close');
		if (status !== 0) console.error(`${command} ${args.join(' ')} exited with ${signal ?? status}`);
		return status === 0;
	}

	// All packaged Studio tests consume these products. Refresh them once rather
	// than rerunning the focused npm entrypoints with overlapping preparation.
	const ready = await Promise.all([
		execute('npm', ['run', 'build:product', '--', '--target', 'node-host-tools']),
		execute('npm', ['run', 'build:product', '--', '--target', 'browser-studio', '--debug']),
		execute('npm', ['run', 'build:product', '--', '--target', 'browser-player', '--debug']),
		(async () => {
			if (!await execute('npm', ['run', 'build:bios', '--', '--debug'])) return false;
			for (const cart of ['studio_test', 'edit_restart_test', 'host_smoke']) {
				if (!await execute('npm', ['run', 'build:cart', '--', cart, '--debug'])) return false;
			}
			return true;
		})(),
	]);
	if (ready.includes(false)) process.exit(1);

	const files = readdirSync(resolve(root, platform)).filter(file =>
		/\.test\.(ts|mjs)$/.test(file) && !file.startsWith('browser_')
			&& file !== 'studio_external_clipboard.test.ts').map(file => `${platform}/${file}`);
	const node = process.execPath;
	const loader = ['--import', 'tsx', '--import', './tests/helpers/test_setup.ts'];
	const isolated = execute(node, [...loader, '--test', '--test-concurrency=3', ...files]);
	const browser = execute('bash', ['scripts/test_node_areas.sh', 'browser-platform']);
	const lanes = [isolated, browser];
	if (mode === 'suite') {
		// Do not stack the packaged hosts on top of both Studio pools.
		lanes.push(Promise.all([isolated, browser]).then(() =>
			execute('bash', ['scripts/test_packaged_hosts.sh', ...process.argv.slice(3)])));
	}
	const results = await Promise.allSettled(lanes);
	const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
	if (errors.length !== 0) throw new AggregateError(errors, 'Platform test runner failed');
	if (results.some(result => !result.value)) process.exitCode = 1;
} else {
	console.error('Usage: test_platform.mjs [suite <release-build> <debug-build>]');
	process.exitCode = 2;
}
