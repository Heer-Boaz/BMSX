import { spawn } from 'node:child_process';
import { closeSync, createReadStream, mkdirSync, mkdtempSync, openSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const buildPaths = process.argv.slice(2);
if (buildPaths.length !== 2) {
	console.error('Usage: npm test -- headless <native-release-build> <native-debug-build>');
	process.exit(2);
}
const [release, debug] = buildPaths.map(path => resolve(root, path));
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

async function conformance(tests) {
	for (const [name, args = [], build] of tests) {
		const env = build === undefined ? process.env : { ...process.env, BMSX_TEST_NATIVE_BUILD_DIR: build };
		await run(name, process.execPath, [suites, name, ...args], env);
	}
}

try {
	const ctest = run('Debug CTest', 'ctest', ['--test-dir', debug, '-j4', '--output-on-failure', '--no-tests=error']);
	// The cart builders all consume this BIOS. On a miss, don't compile it
	// independently in the Studio and replay lanes.
	const bios = run('Debug BIOS', 'npm', ['run', 'build:bios', '--', '--debug']);
	const builtinRom = bios.then(ready => ready && run('BIOS builtins test ROM', 'npm', ['run', 'build:cart', '--', 'emptycart', '--debug']));
	const units = bios.then(async ready => {
		let built = ready;
		// The carts of the Studio flows and of tests/machine/monitor.test.ts.
		for (const cart of ['studio_test', 'edit_restart_test', 'monitor_test', 'memory_fault_manual', 'memory_recovery_manual', 'monitor_fault_probe']) {
			built = built && await run(`Cart ${cart}`, 'npm', ['run', 'build:cart', '--', cart, '--debug']);
		}
		if (built) {
			await run('Node test areas', 'bash', ['scripts/test_node_areas.sh', 'headless'], {
				...process.env,
				BMSX_TEST_NATIVE_BUILD_DIR: release,
			});
		}
	});
	const replay = bios.then(ready => {
		if (ready) return conformance([['runtime-replay', ['--native-build-dir', release, '--system-rom', 'dist/system/bmsx-bios.debug.rom']]]);
	});
	const nativeWorkersReleased = Promise.all([ctest, replay]);
	const presentations = 'scripts/test_headless_presentations.mjs';
	const presentationInputs = replay.then(async () => {
		if (await bios) return run('Headless presentation inputs', process.execPath, [presentations, 'prepare']);
		return false;
	});

	const stages = await Promise.allSettled([
		units,
		// Published host and cart inputs can build alongside the assertions,
		// but the machines for the scenarios need the Node workers' budget.
		Promise.all([units, presentationInputs]).then(([, ready]) => {
			if (ready) return run('Headless presentation scenarios', process.execPath, [presentations, 'run']);
		}),
		Promise.all([units, presentationInputs, builtinRom]).then(([, toolingReady, romReady]) => {
			if (toolingReady && romReady) return run('BIOS Lua builtins', process.execPath, [suites, 'cart',
				'emptycart', 'tests/carts/emptycart/bios_runtime_assert.lua']);
		}),
		// Start the long compiler lane once CTest releases its workers.
		ctest.then(() => conformance([
			['frame-evaluation-parity', [], release],
			['gc-stress', [], release],
			['bios-float-parity', [], release],
		])),
		// Don't stack the remaining conformance jobs on replay's live machines.
		nativeWorkersReleased.then(() => conformance([
			['geometry-parity', [join(debug, 'bmsx_geometry_conformance_runner')]],
			['geometry-runtime-migration', [join(debug, 'bmsx_geometry_runtime_migration_runner')]],
			['heap-allocator-parity', [join(debug, 'bmsx_heap_allocator_conformance_runner')]],
			['pow-parity', [join(debug, 'bmsx_pow_conformance_runner')]],
			['keyboard-parity', [join(debug, 'bmsx_keyboard_conformance_runner')]],
			['host-shortcuts-parity', [join(debug, 'bmsx_host_shortcuts_conformance_runner')]],
		])),
		nativeWorkersReleased.then(() => conformance([
			['coroutines', [], release],
			['table-iteration', [], release],
			['symbols-parity', [], debug],
		])),
		replay.then(() => conformance([
			['gc-pressure', [], release],
		])),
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
