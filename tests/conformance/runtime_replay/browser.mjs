import { testConfig, chromiumCertificate } from '../../helpers/https_fixture.mjs';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';

const mode = process.argv[2];
const mainAuthoring = mode === '--studio-main-authoring';
const activity = mode === '--studio-activity';
const buildOutput = mode === '--studio-build-output';
const preload = mode === '--studio-preload';
const session = mode === '--studio-session';
const studio = mainAuthoring || activity || buildOutput || preload || session;
const scenario = buildOutput ? { kind: 'build-output' } : activity ? { kind: 'activity' } : mainAuthoring ? { kind: 'main-authoring' } : preload ? { kind: 'preload' } : undefined;
const studioLabel = buildOutput ? 'STUDIO-BUILD-OUTPUT' : activity ? 'STUDIO-ACTIVITY' : mainAuthoring ? 'STUDIO-MAIN-AUTHORING' : preload ? 'STUDIO-PRELOAD' : 'STUDIO-SESSION';
const [bios, cart, screenshot] = process.argv.slice(studio ? 3 : 2);
if (!bios || !cart) throw new Error('Usage: browser.mjs [--studio-build-output | --studio-main-authoring | --studio-activity | --studio-preload | --studio-session] SYSTEM_ROM CART_ROM [SCREENSHOT_PNG]');

// Playwright is a host test tool, not part of the product bundle.
const { chromium } = await import(process.env.BMSX_PLAYWRIGHT_MODULE || 'playwright');
const backends = buildOutput ? ['software', 'webgl2'] : studio ? ['software', 'webgl2', 'webgpu'] : ['webgpu'];
const requestedBackend = process.env.BMSX_TEST_BACKEND;
if (requestedBackend !== undefined) assert.ok(backends.includes(requestedBackend), `Unsupported test backend: ${requestedBackend}`);

// All projects execute the same bundle, but each owns a browser context and
// an isolated writable workspace. Keep the browser, not any editor or page.
const { outputFiles: [bundle] } = await build({
	entryPoints: [resolve(import.meta.dirname, session ? 'browser_studio_session.ts' : studio ? 'browser_studio.ts' : 'browser_runner.ts')],
	bundle: true, platform: 'browser', format: 'esm', target: 'es2020', write: false,
	tsconfig: 'tsconfig.base.json', loader: { '.rgba': 'binary', '.glsl': 'text', '.wgsl': 'text', '.png': 'dataurl' },
});
const browser = await chromium.launch({ headless: true, args: [chromiumCertificate, '--no-sandbox', '--enable-unsafe-webgpu',
	'--enable-features=Vulkan', '--use-angle=vulkan', '--use-vulkan=swiftshader',
	'--use-webgpu-adapter=swiftshader', '--disable-vulkan-surface', '--disable-dev-shm-usage'] });
try {
	for (const backend of requestedBackend === undefined ? backends : [requestedBackend]) await runBrowserProject(backend);
} finally { await browser.close(); }
if (studio) console.log(`${studioLabel}:PASS`);

async function runBrowserProject(backend) {
	const directory = await mkdtemp(join(tmpdir(), `bmsx-${backend}-rewind-`));
	let context;
	let server;
	try {
		await writeFile(join(directory, 'test.js'), bundle.contents);
		await writeFile(join(directory, 'index.html'), '<!doctype html><link rel="icon" href="data:,"><style>body{margin:0;background:#000}#player-surface{position:fixed;inset:0}canvas{position:absolute;image-rendering:pixelated}</style><div id="player-surface"><canvas width="256" height="212"></canvas></div>');
		await copyFile(bios, join(directory, 'bios.rom'));
		if (studio) {
			await import('tsx');
			const { RomArtifactStore } = await import('../../../scripts/rompacker/artifacts.ts');
			const store = new RomArtifactStore();
			await mkdir(join(directory, 'build/system'), { recursive: true });
			await writeFile(join(directory, 'build/system/index.bin'), await store.readExportIndex(bios, 'system'));
			if (!preload) await writeFile(join(directory, 'build/index.bin'), await store.readExportIndex(cart, 'cart'));
			await copyFile('dist/graph-layout.worker.js', join(directory, 'graph-layout.worker.js'));
			const sourceRoots = preload ? ['cartlib', 'machine/bios']
				: ['carts/edit_restart_test', 'cartlib', 'machine/bios'];
			for (const root of sourceRoots) {
				await cp(root, join(directory, root), { recursive: true,
					filter: async path => (await stat(path)).isDirectory() || path.endsWith('.lua') || /\.ya?ml$/.test(path) });
			}
		}
		if (preload) {
			// Source identities must be relative to the workspace that Studio opens.
			execFileSync('git', ['init', '--quiet'], { cwd: directory });
			execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'),
				resolve(import.meta.dirname, 'build_cartridges.ts'), directory, resolve(bios)], { cwd: directory, stdio: 'inherit' });
		} else {
			await copyFile(cart, join(directory, 'cart.rom'));
		}
		if (session) await writeFile(join(directory, 'carts/edit_restart_test/session_assert.lua'),
			"return { kind = 'unit', tests = { session = function() end } }\n");
		// The actual product file API, rooted in an isolated workspace. No recovery
		// fallback, API mock, or writes to the developer's cart sources.
		server = spawn(process.execPath, [resolve('scripts/serve-dist.mjs'), '--dir', directory,
			'--port', '0', '--host', '127.0.0.1'], { cwd: directory, env: { ...process.env, XDG_CONFIG_HOME: testConfig }, stdio: ['ignore', 'pipe', 'inherit'] });
		const address = await new Promise((resolve, reject) => {
			let output = '';
			server.on('error', reject);
			server.on('exit', code => reject(new Error(`product server exited with ${code}`)));
			server.stdout.on('data', chunk => {
				output += chunk;
				const match = /https:\/\/localhost:\d+/.exec(output);
				if (match) resolve(match[0].replace('localhost', '127.0.0.1'));
			});
		});
		context = await browser.newContext({ viewport: { width: 768, height: 576 } });
		const page = await context.newPage();
		const pageErrors = [];
		page.on('pageerror', error => { pageErrors.push(error); console.error(error); });
		page.on('console', message => console.log(`[browser:${message.type()}] ${message.text()}`));
		if (screenshot) await page.exposeFunction('captureStudioCheckpoint', async checkpoint => {
			const { dir, name, ext } = parse(screenshot);
			await page.screenshot({ path: join(dir, `${name}-${backend}-${checkpoint}${ext}`) });
		});
		await page.goto(address);
		let result = await page.evaluate(async ({ studio, session, backend, scenario, capture }) => {
			const test = await import('/test.js');
			return session ? test.studioSessionBackends[backend](document.querySelector('canvas')) : studio ? test.runStudio(backend, document.querySelector('canvas'), scenario,
				capture ? globalThis.captureStudioCheckpoint : undefined)
				: test.runBrowserRewindConformance(document.querySelector('canvas'));
		}, { studio, session, backend, scenario, capture: screenshot !== undefined });
		if (session) {
			// A real page navigation fires pagehide; the next import has no old JS models,
			// inputs, subscriptions, semantic cache, run state or layout workers.
			await page.reload();
			result = await page.evaluate(async ({ backend, expected }) => {
				const test = await import('/test.js');
				return test.studioSessionBackends[backend](document.querySelector('canvas'), expected);
			}, { backend, expected: result });
		}
		if (pageErrors.length !== 0) throw new AggregateError(pageErrors, 'Uncaught browser workflow errors');
		if (screenshot) {
			const { dir, name, ext } = parse(screenshot);
			await page.screenshot({ path: studio ? join(dir, `${name}-${backend}${ext}`) : screenshot });
		}
		console.log(JSON.stringify({ backend, ...result }));
		console.log(studio ? `${studioLabel}:${backend}:PASS` : 'RUNTIME-WEBGPU-REWIND:PASS');
	} finally {
		if (context) await context.close();
		if (server && server.exitCode === null && server.signalCode === null) {
			const exited = new Promise(resolve => server.once('exit', resolve));
			server.kill();
			await exited;
		}
		await rm(directory, { recursive: true, force: true });
	}
}
