import assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';

import { parseNodeToolingOptions } from '../node/tooling/node_tooling_options';

test('node tooling resolves artifact-owned ROM paths for a packaged test', () => {
	const command = parseNodeToolingOptions(['--test', 'tests/carts/demo.lua', '--case', 'boot', 'game'], true, 20);

	assert(command.kind === 'run');
	assert.deepEqual(command.options, {
		debug: true,
		romPath: path.resolve('dist/game.debug.rom'),
		systemRomPath: path.resolve('dist/system/bmsx-bios.debug.rom'),
		frameIntervalMs: 20,
		ttlMs: 0,
		captureDirectory: undefined,
		mode: { kind: 'plain' },
	});
	assert.deepEqual(command.tooling, { kind: 'test', path: path.resolve('tests/carts/demo.lua'), caseName: 'boot' });
});

test('node tooling explicit paths and TTL are authoritative', () => {
	const command = parseNodeToolingOptions([
		'--no-debug', '--rom', 'custom/cart.bin', '--system-rom', 'custom/system.bin', '--ttl', '2.5',
		'--capture-dir', 'captures/a', '--cpu-profile', '--input-timeline', 'timeline.json',
	], true, 20);

	assert(command.kind === 'run');
	assert.equal(command.options.debug, false);
	assert.equal(command.options.romPath, path.resolve('custom/cart.bin'));
	assert.equal(command.options.systemRomPath, path.resolve('custom/system.bin'));
	assert.equal(command.options.ttlMs, 2_500);
	assert.equal(command.options.captureDirectory, path.resolve('captures/a'));
	assert.deepEqual(command.options.mode, { kind: 'timeline', path: path.resolve('timeline.json') });
	assert.deepEqual(command.tooling, { kind: 'profile' });
});

test('node tooling runs Studio on a workspace under stepped control', () => {
	const command = parseNodeToolingOptions(['--studio-workspace', 'work', '--control', '0', '--stepped-control', 'game'], false, 20);

	assert(command.kind === 'run');
	assert.deepEqual(command.tooling, { kind: 'studio', workspaceRoot: path.resolve('work'), port: 0, stepped: true });
});

test('node tooling exposes help without requiring a ROM', () => {
	assert.deepEqual(parseNodeToolingOptions(['--help'], false, 20), { kind: 'help' });
});

test('node tooling leaves playing, timelines and control to the headless host', () => {
	for (const argv of [['game'], ['--input-timeline', 'timeline.json', 'game'], ['--control', '0', 'game']]) {
		assert.throws(() => parseNodeToolingOptions(argv, false, 20), /the headless host plays/);
	}
	assert.throws(() => parseNodeToolingOptions(['--test', 'test.lua', '--input-timeline', 'timeline.json', 'game'], false, 20), /--test runs alone/);
	assert.throws(() => parseNodeToolingOptions(['--input-timeline', 'a.json', '--control', '0', 'game'], false, 20), /Only one host mode/);
});
