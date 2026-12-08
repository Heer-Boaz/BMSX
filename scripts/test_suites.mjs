import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

// The one test entry point behind `npm test`: a named suite with the inputs
// it builds, or selected Node test files. scripts/test.sh has already
// installed the memory budget that every step here inherits.
const root = resolve(import.meta.dirname, '..');
const node = process.execPath;
const tooling = [node, 'dist/host_headless_tooling.debug.js', '--system-rom', 'dist/system/bmsx-bios.debug.rom'];

const product = (target, ...flags) => ['npm', 'run', 'build:product', '--', '--target', target, ...flags];
const bios = ['npm', 'run', 'build:bios', '--', '--debug'];
const cart = (name, ...flags) => ['npm', 'run', 'build:cart', '--', name, ...flags];
const debugCart = name => cart(name, '--debug');
const areas = area => ['bash', 'scripts/test_node_areas.sh', area];
const selected = files => ['bash', 'scripts/test_node_areas.sh', 'selected', ...files];
const source = entry => [join(root, 'node_modules/.bin/tsx'), '--tsconfig', 'tsconfig.base.json', entry];
const bundled = entry => [node, 'scripts/run_node_conformance.mjs', entry];
const pixelParity = (...args) => [node, 'scripts/render/pixel_parity.mjs', ...args];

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
	lua: { about: 'all four Node test areas', steps: [bios, debugCart('studio_test'), areas('all')] },
	machine: { about: 'tests/machine', steps: [areas('machine')] },
	toolchain: { about: 'tests/toolchain', steps: [areas('toolchain')] },
	hosts: { about: 'tests/hosts', steps: [areas('hosts')] },
	studio: { about: 'tests/studio', steps: [bios, debugCart('studio_test'), areas('studio')] },
	rompacker: { about: 'tests/rompacker', steps: [areas('rompacker')] },
	'browser-platform': { about: 'tests/platform/browser_*', steps: [areas('browser-platform')] },

	// Integration
	suite: {
		about: 'everything', usage: 'suite <native-release-build> <native-debug-build> <interpreter-build>',
		steps: [['bash', 'scripts/test_suite.sh']],
	},
	headless: {
		about: 'headless areas, CTest and conformance', usage: 'headless <native-release-build> <native-debug-build> <interpreter-build>',
		steps: [[node, 'scripts/test_headless.mjs']],
	},
	platform: {
		about: 'tests/platform with its packaged inputs; all of it, or the given files', usage: 'platform [test files]',
		steps: files => files.length === 0 ? [[node, 'scripts/test_platform.mjs']] : [
			['npx', 'playwright', 'install', 'chromium'],
			product('node-host-tools'), product('browser-studio', '--debug'), bios,
			debugCart('studio_test'), debugCart('hot_resume_test'),
			selected(files),
		],
	},
	'studio-assistant': {
		about: 'Studio Assistant tools in one browser worker',
		steps: [product('node-host-tools'), debugCart('studio_test'), product('browser-studio', '--debug'),
			[node, '--import', 'tsx', 'scripts/test_platform.mjs', 'assistant']],
	},
	'ide-authoring': {
		about: 'headless Studio authoring',
		steps: [product('node-headless-tooling', '--debug'), debugCart('hot_resume_test'),
			[node, '--test', '--test-concurrency=1', 'tests/ide/user_io_authoring.mjs']],
	},
	'hot-resume': {
		about: 'headless Studio Hot Resume',
		steps: [product('node-headless-tooling', '--debug'), debugCart('hot_resume_test'), debugCart('cartridge_data_conformance'),
			[...tooling, '--slot1', 'dist/cartridge_data_conformance.debug.rom',
				'--ide-test', 'tests/ide/hot_resume_entry_edit.idetest.js', 'hot_resume_test']],
	},

	// One built cart on the headless tooling host
	cart: {
		about: 'a Lua test file on a built cart', usage: 'cart <rom> <test-file> [host options]',
		steps(args) {
			const [[rom, test], options] = operands(this.usage, 2, args);
			return [[...tooling, '--test', test, rom, ...options]];
		},
	},
	ide: {
		about: 'an IDE test file on a built cart', usage: 'ide <rom> <ide-test-file> [host options]',
		steps(args) {
			const [[rom, test], options] = operands(this.usage, 2, args);
			return [[...tooling, ...options, '--ide-test', test, rom]];
		},
	},

	// Presentation
	presentation: {
		about: 'headless presentation scenarios; all default ones, or the named one', usage: 'presentation [scenario]',
		steps: [[node, 'scripts/test_headless_presentations.mjs', 'all']],
	},
	'render-parity': {
		about: 'native against headless pixels',
		steps: [product('node-headless-tooling'), product('libretro-wsl'), ['make', 'libretro-host-wsl'],
			cart('renderhwtest'), cart('bare_metal_cart'), pixelParity('renderhwtest'),
			pixelParity('bare_metal_cart', '--timeline', 'tests/carts/bare_metal_cart/parity.json')],
	},

	// Conformance and backend parity
	'terminal-parity': { steps: [bundled('tests/conformance/terminal/run.ts')] },
	'frame-evaluation-parity': { steps: [bundled('tests/conformance/frame_evaluation/run.ts')] },
	'firmware-fsm-parity': { steps: [source('tests/conformance/frame_evaluation/native_fsm.ts')] },
	'bios-float-parity': { steps: [source('tests/conformance/bios_float/run.ts')] },
	'pow-parity': { steps: [source('tests/conformance/pow/run.ts')] },
	'heap-allocator-parity': { steps: [source('tests/conformance/heap_allocator/run.ts')] },
	'symbols-parity': { steps: [source('tests/conformance/symbols/run.ts')] },
	'host-shortcuts-parity': { steps: [source('tests/conformance/host_shortcuts/run.ts')] },
	'keyboard-parity': { steps: [source('tests/conformance/keyboard/run.ts')] },
	'geometry-parity': { steps: [source('tests/conformance/geometry/run.ts')] },
	'geometry-runtime-migration': { steps: [source('tests/conformance/geometry/runtime_migration.ts')] },
	'cartridge-conformance': { steps: [[node, 'tests/conformance/cartridge/run.mjs']] },
	coroutines: { steps: [source('tests/conformance/coroutine/run.ts')] },
	'gc-stress': { steps: [bundled('tests/conformance/gc_stress/run.ts')] },
	'gc-pressure': { steps: [bundled('tests/conformance/gc_stress/pressure.ts')] },
	'table-iteration': { steps: [source('tests/conformance/table_iteration/run.ts')] },
	'runtime-replay': { steps: [[node, 'tests/conformance/runtime_replay/run.mjs']] },
};

const [name, ...args] = process.argv.slice(2);
if (name === undefined) {
	console.error('Usage: npm test -- <suite> [arguments] | [node test options] <test files>\n\nSuites:');
	const conformance = [];
	for (const [suite, { about, usage }] of Object.entries(suites)) {
		if (about === undefined) conformance.push(suite);
		else console.error(`  ${usage ?? suite}\n      ${about}`);
	}
	console.error(`\nConformance suites:\n  ${conformance.join(', ')}`);
	process.exit(2);
}

let steps;
if (Object.hasOwn(suites, name)) {
	const suite = suites[name];
	if (typeof suite.steps === 'function') {
		steps = suite.steps(args);
	} else {
		steps = suite.steps.slice();
		steps.push([...steps.pop(), ...args]);
	}
} else {
	steps = [selected([name, ...args])];
}
for (const [command, ...commandArgs] of steps) {
	const { status, signal, error } = spawnSync(command, commandArgs, { cwd: root, stdio: 'inherit' });
	if (error) throw error;
	if (status !== 0) process.exit(signal === null ? status : 1);
}
