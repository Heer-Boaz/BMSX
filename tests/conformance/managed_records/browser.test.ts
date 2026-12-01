import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { BIOS_EXCEPTION_BRIDGE, BIOS_MANAGED_ENTRIES, BIOS_PREPARED_ENTRY,
	SYSTEM_KERNEL_MODULES } from '../../../toolchain/ts/rompack/system';
import { afterTest } from '../../helpers/test_cleanup';
import { runBrowserRecordConformance, schemaSource, systemSource, type BrowserFixtureSource } from './browser_runner';

// The same firmware sources and physical startup recipe as managed_system.ts.
// Keep file IO on the Node side; the browser receives source text, never ASTs,
// compiled words, descriptor tables, or emulated production APIs.
function firmwareSources(): BrowserFixtureSource[] {
	const paths = new Set([...SYSTEM_KERNEL_MODULES, 'kernel/reset', 'kernel/irq', 'kernel/cold_exception',
		'kernel/interrupts', BIOS_PREPARED_ENTRY.path, 'kernel/heap_bootstrap', 'kernel/boot_diagnostics',
		'kernel/root_activation', 'kernel/warm_bindings', 'number/tointeger', 'string/from_bytes',
		BIOS_EXCEPTION_BRIDGE.path, 'kernel/exception_report', 'kernel/protected_scope',
		'kernel/protected_return', 'kernel/coroutine_transfer', ...BIOS_MANAGED_ENTRIES.map(entry => entry.path),
		'base', 'string/byte', 'number/parse', 'number/decimal']);
	return [...Array.from(paths, path => ({ path, source: readFileSync(`machine/bios/${path}.lua`, 'utf8') })),
		{ path: 'tty/console', source: 'return {}' }, { path: 'browser_schema', source: schemaSource },
		{ path: 'main', source: systemSource }];
}

test('real Chromium compiles and executes the current managed record, array and unsigned Buffer contracts identically to Node', { timeout: 240_000 }, async t => {
	const bundle = await build({ entryPoints: [resolve('tests/conformance/managed_records/browser_runner.ts')],
		bundle: true, platform: 'browser', format: 'iife', globalName: 'managedRecordConformance',
		target: 'es2022', write: false, tsconfig: 'tsconfig.base.json' });
	const browser = await chromium.launch({ executablePath: process.env.BMSX_CHROMIUM_EXECUTABLE,
		headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
	afterTest(t, () => browser.close());
	const sources = firmwareSources();
	for (const optLevel of [0, 3] as const) await t.test(`O${optLevel}: System and cartridge source, both sockets`, async () => {
		const nodeResult = runBrowserRecordConformance(sources, optLevel);
		const context = await browser.newContext();
		try {
			const page = await context.newPage();
			const pageErrors: Error[] = [];
			page.on('pageerror', error => pageErrors.push(error));
			await page.addScriptTag({ content: bundle.outputFiles[0].text });
			const browserResult = await page.evaluate(({ sources, optLevel }) => {
				const api = (globalThis as typeof globalThis & {
					managedRecordConformance: typeof import('./browser_runner');
				}).managedRecordConformance;
				return api.runBrowserRecordConformance(sources, optLevel);
			}, { sources, optLevel });
			assert.deepEqual(pageErrors, []);
			assert.deepEqual(Buffer.from(browserResult.system, 'base64'), Buffer.from(nodeResult.system, 'base64'),
				'complete independently built System ROM bytes, including descriptors, manifest and symbols');
			assert.deepEqual(Buffer.from(browserResult.cart, 'base64'), Buffer.from(nodeResult.cart, 'base64'),
				'complete independently built cartridge ROM bytes');
			assert.deepEqual(browserResult.outcomes, nodeResult.outcomes, 'guest fields, TypeIds and exact guest cycle charges');
			assert.deepEqual(browserResult.types, nodeResult.types);
			assert.deepEqual(browserResult.imports, ['array<browser_schema.hidden_leaf?>', 'array<i32>', 'array<u32>', 'browser_schema.hidden_leaf', 'browser_schema.hidden_point', 'browser_schema.shared', 'buffer<u32>']);
			t.diagnostic(JSON.stringify({ optLevel, browser: await browser.version(),
				systemBytes: Buffer.from(nodeResult.system, 'base64').length, cartBytes: Buffer.from(nodeResult.cart, 'base64').length,
				outcomes: nodeResult.outcomes.map(({ slot, bootCycles, executionCycles }) => ({ slot, bootCycles, executionCycles })) }));
		} finally { await context.close(); }
	});
});
