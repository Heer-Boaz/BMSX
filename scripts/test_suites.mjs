import { buildNativeTestTargets } from '../tests/helpers/native_conformance.mjs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The one test entry point behind `npm test`: a named suite with the inputs
// it builds, or selected Node test files. scripts/test.sh has already
// installed the memory budget that every step here inherits.
const root = resolve(import.meta.dirname, '..');
const node = process.execPath;
const tooling = [node, 'dist/host_headless_tooling.debug.js', '--system-rom', 'dist/system/bmsx-bios.rom'];

const product = (target, ...flags) => ['npm', 'run', 'build:product', '--', '--target', target, ...flags];
const bios = ['npm', 'run', 'build:bios'];
const cart = name => ['npm', 'run', 'build:cart', '--', `carts/${name}`];
// The carts tests/machine/monitor.test.ts runs on the BIOS.
const monitorCarts = ['monitor_test', 'memory_fault_manual', 'memory_recovery_manual', 'monitor_fault_probe'].map(cart);
// The browser player and the cart tests/platform/browser_player.test.ts runs on it.
const browserPlayer = [product('browser-player'), bios, cart('host_smoke')];
const machineTargets = ['bmsx_program_runner', 'bmsx_execute_rom', 'bmsx_monitor_runner'];
const areas = area => ['bash', 'scripts/test_node_areas.sh', area];
const selected = files => ['bash', 'scripts/test_node_areas.sh', 'selected', ...files];
const pixelParity = (...args) => [node, 'scripts/render/pixel_parity.mjs', ...args];
const studioTests = [node, 'studio/tests/run.mjs'];
const cartlibTests = [node, 'cartlib/tests/run.mjs'];

function operands(usage, count, args) {
	if (args.length < count) {
		console.error(`Usage: npm test -- ${usage}`);
		process.exit(2);
	}
	return [args.slice(0, count), args.slice(count)];
}

// A suite is its ordered steps. Arguments after the suite name extend the
// last step, unless the suite places them itself.
const suites = {
	// Node test areas
	lua: { about: 'the machine and toolchain Node test areas', steps: [bios, ...monitorCarts, areas('all')], native: machineTargets },
	machine: { about: 'tests/machine', steps: [bios, ...monitorCarts, areas('machine')], native: machineTargets },
	toolchain: { about: 'tests/toolchain', steps: [areas('toolchain')], native: ['bmsx_program_runner'] },
	studio: { about: "Studio's tests, by its own runner", steps: [bios, cart('studio_test'), cart('edit_restart_test'), studioTests] },
	rompacker: { about: 'tests/rompacker', steps: [areas('rompacker')] },
	'cartlib-tools': { about: "cartlib's tooling tests, by its own runner: the asset build, converters and ROM tooling", steps: [bios, cartlibTests] },
	netplay: { about: 'a machine that players on several hosts share', steps: [bios, cart('netplay_test'), areas('netplay')] },
	'browser-platform': { about: 'tests/platform/browser_*', steps: [...browserPlayer, areas('browser-platform')] },
	release: { about: 'carts outside the repository, built and played with the installed releases alone', steps: [product('toolchain'), product('node-headless-player'), product('player'), product('studio'), [node, '--test', 'tests/release/outside.test.mjs']] },

	// Integration
	suite: {
		about: 'everything', usage: 'suite <native-release-build> <native-debug-build>',
		steps: [['bash', 'scripts/test_suite.sh']],
	},
	headless: {
		about: 'headless areas, rewind and the BIOS builtins', usage: 'headless <native-release-build>',
		steps: [[node, 'scripts/test_headless.mjs']],
	},
	'studio-authoring': {
		about: 'headless Studio authoring',
		steps: [product('node-headless-tooling', '--debug'), bios, cart('edit_restart_test'),
			[node, '--test', '--test-concurrency=1', 'studio/tests/user_io_authoring.mjs']],
	},

	// One built cart on the headless tooling host
	cart: {
		about: 'a Lua test file on a built cart', usage: 'cart <rom> <test-file> [host options]',
		steps(args) {
			const [[rom, test], options] = operands(this.usage, 2, args);
			return [[...tooling, '--test', test, rom, ...options]];
		},
	},

	// Hosts
	'render-parity': {
		about: 'native against headless pixels',
		steps: [product('node-headless-player'), product('libretro-wsl'), ['make', 'libretro-host-wsl'],
			['npm', 'run', 'build:bios'], cart('host_smoke'), [node, '--test', 'tests/platform/libretro_picture.test.mjs'],
			cart('bare_metal_cart'),
			pixelParity('bare_metal_cart', '--timeline', 'tests/carts/bare_metal_cart/monitor.json'),
			pixelParity('bare_metal_cart', '--timeline', 'tests/carts/bare_metal_cart/parity.json')],
	},

	'runtime-replay': { about: 'rewind and replay on the TS host, the C++ host and the libretro core', steps: [[node, 'tests/conformance/runtime_replay/run.mjs']] },
};

const [name, ...args] = process.argv.slice(2);
if (name === undefined) {
	console.error('Usage: npm test -- <suite> [arguments] | [node test options] <test files>\n\nSuites:');
	for (const [suite, { about, usage }] of Object.entries(suites)) console.error(`  ${usage ?? suite}\n      ${about}`);
	process.exit(2);
}

let steps;
if (Object.hasOwn(suites, name)) {
	const suite = suites[name];
	if (suite.native) process.env.BMSX_TEST_NATIVE_BUILD_DIR = buildNativeTestTargets(suite.native);
	if (typeof suite.steps === 'function') {
		steps = suite.steps(args);
	} else {
		steps = suite.steps.slice();
		steps.push([...steps.pop(), ...args]);
	}
} else if (name.startsWith('studio/')) {
	steps = [[...studioTests, name, ...args]];
} else if (name.startsWith('cartlib/')) {
	steps = [[...cartlibTests, name, ...args]];
} else {
	steps = [selected([name, ...args])];
}
// Products reach each other only by package name and layers only as their rules allow: every run
// checks that first.
steps.unshift([node, '--import', 'tsx', 'scripts/audit_architecture_boundaries.ts']);
for (const [command, ...commandArgs] of steps) {
	const { status, signal, error } = spawnSync(command, commandArgs, { cwd: root, stdio: 'inherit' });
	if (error) throw error;
	if (status !== 0) process.exit(signal === null ? status : 1);
}
