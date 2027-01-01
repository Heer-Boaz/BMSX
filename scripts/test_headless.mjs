import { spawn } from 'node:child_process';
import { closeSync, createReadStream, mkdirSync, mkdtempSync, openSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const buildPaths = process.argv.slice(2);
if (buildPaths.length !== 1) {
	console.error('Usage: npm test -- headless <native-release-build>');
	process.exit(2);
}
const release = resolve(root, buildPaths[0]);
// Share the workspace artifact directory between stage reports and inputs.
const artifacts = join(root, '.bmsx');
mkdirSync(artifacts, { recursive: true });
const directory = mkdtempSync(join(artifacts, 'headless-tests-'));
const reports = [];
const suites = 'scripts/test_suites.mjs';

async function run(name, command, args, env = process.env) {
	const filename = join(directory, `${reports.length}.log`);
	const report = { name, filename };
	reports.push(report);
	const start = performance.now();
	const log = openSync(filename, 'w');
	try {
		const child = spawn(command, args, { env, cwd: root, stdio: ['ignore', log, log] });
		report.status = await new Promise(resolveRun => {
			child.once('error', error => { report.error = error; });
			child.once('close', (code, signal) => resolveRun(signal ?? code));
		});
	} finally {
		closeSync(log);
	}
	report.seconds = (performance.now() - start) / 1000;
	return report.status === 0;
}

try {
	// The cart builders all consume this BIOS.
	const bios = run('BIOS', 'npm', ['run', 'build:bios']);
	const tooling = run('Debug headless tooling', 'npm', ['run', 'build:product', '--', '--target', 'node-headless-tooling', '--debug']);
	const builtinRom = bios.then(ready => ready && run('BIOS builtins test ROM', 'npm', ['run', 'build:cart', '--', 'carts/emptycart']));
	const units = bios.then(async ready => {
		let built = ready;
		// The carts of the Studio flows and of tests/machine/monitor.test.ts.
		for (const cart of ['studio_test', 'edit_restart_test', 'monitor_test', 'memory_fault_manual', 'memory_recovery_manual', 'monitor_fault_probe']) {
			built = built && await run(`Cart ${cart}`, 'npm', ['run', 'build:cart', '--', `carts/${cart}`]);
		}
		if (built) {
			await run('Node test areas', 'bash', ['scripts/test_node_areas.sh', 'headless'], {
				...process.env,
				BMSX_TEST_NATIVE_BUILD_DIR: release,
			});
			await run('Studio tests', process.execPath, ['studio/tests/run.mjs']);
		}
	});
	const replay = bios.then(ready => {
		if (ready) return run('runtime-replay', process.execPath, [suites, 'runtime-replay', '--native-build-dir', release,
			'--system-rom', 'dist/system/bmsx-bios.rom']);
	});

	const netplay = bios.then(async ready => {
		if (ready && await run('Cart netplay_test', 'npm', ['run', 'build:cart', '--', 'carts/netplay_test'])) {
			await run('netplay', 'bash', ['scripts/test_node_areas.sh', 'netplay']);
		}
	});

	const stages = await Promise.allSettled([
		units,
		replay,
		netplay,
		Promise.all([units, tooling, builtinRom]).then(([, toolingReady, romReady]) => {
			if (toolingReady && romReady) return run('BIOS Lua builtins', process.execPath, [suites, 'cart',
				'emptycart', 'carts/emptycart/tests/bios_runtime_assert.lua']);
		}),
	]);
	const failures = stages.filter(stage => stage.status === 'rejected').map(stage => stage.reason);
	if (failures.length !== 0) throw new AggregateError(failures, 'Headless test runner failed');
	for (const { name, filename, status, seconds, error } of reports) {
		console.log(`\n=== ${name} (${seconds.toFixed(2)} s, status ${status}) ===`);
		for await (const chunk of createReadStream(filename)) {
			await new Promise((resolveWrite, reject) => process.stdout.write(chunk, error => {
				if (error) reject(error);
				else resolveWrite();
			}));
		}
		if (error !== undefined) console.error(error);
		if (status !== 0) process.exitCode = 1;
	}
} finally {
	rmSync(directory, { recursive: true, force: true });
}
