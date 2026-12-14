import { testCredentials, chromiumCertificate } from './https_fixture.mjs';
import { studioTestMedia } from './rom_artifact';
import type { TestContext } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { cp, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import type { Browser, BrowserContextOptions, LaunchOptions } from 'playwright';
import { WorkspaceHttpSession, HttpError } from '../../scripts/dev/http_security.mjs';
import { handleWorkspaceRequest } from '../../scripts/dev/workspace_api.mjs';
import { afterTest } from './test_cleanup';

let assets: ReturnType<typeof loadAssets> | undefined;

async function loadAssets() {
	const [{ outputFiles: [entry] }, { bios, cart, files }, worker] = await Promise.all([
		build({ entryPoints: ['tests/conformance/runtime_replay/studio_clipboard.ts'], bundle: true,
			platform: 'browser', format: 'esm', target: 'es2020', write: false, tsconfig: 'tsconfig.base.json',
			loader: { '.rgba': 'binary', '.glsl': 'text', '.wgsl': 'text', '.png': 'dataurl' } }),
		studioTestMedia(),
		readFile('dist/graph-layout.worker.js'),
	]);
	const html = '<!doctype html><link rel="icon" href="data:,"><style>body{margin:0;background:#000}#player-surface{position:fixed;inset:0}canvas{position:absolute;image-rendering:pixelated}</style><div id="player-surface"><canvas width="256" height="212"></canvas></div>';
	return new Map<string, { type: string; body: string | Uint8Array }>([
		['/', { type: 'text/html', body: html }],
		['/test.js', { type: 'text/javascript', body: entry.contents }],
		['/graph-layout.worker.js', { type: 'text/javascript', body: worker }],
		['/build/system/index.bin', { type: 'application/octet-stream', body: files.system }],
		['/build/index.bin', { type: 'application/octet-stream', body: files.cartridge }],
		['/bios.rom', { type: 'application/octet-stream', body: bios }],
		['/cart.rom', { type: 'application/octet-stream', body: cart }],
	]);
}

/**
 * Studio's clipboard scenario in a private Chromium over an isolated authored workspace and the real
 * workspace HTTP owners. Chromium's native clipboard is process-wide, so every test owns its browser.
 */
export async function createStudioBrowserFixture(t: TestContext, evidenceName: string,
	options: Pick<LaunchOptions, 'headless'> & Pick<BrowserContextOptions, 'permissions'> = {}) {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-studio-browser-'));
	let browser: Browser | undefined;
	let closeServer: (() => Promise<void>) | undefined;
	afterTest(t, async () => {
		try { await browser?.close(); }
		finally {
			try { await closeServer?.(); }
			finally { await rm(root, { recursive: true, force: true }); }
		}
	});
	const served = await (assets ??= loadAssets());
	for (const path of ['carts/studio_test', 'cartlib', 'machine/bios', 'tests/carts/studio_test']) {
		await cp(path, join(root, path), { recursive: true,
			filter: async path => (await stat(path)).isDirectory() || /\.(lua|yaml|yml)$/.test(path) });
	}
	const authority = new WorkspaceHttpSession('127.0.0.1', root);
	const server = createServer(testCredentials, async (request, response) => {
		try {
			const url = new URL(request.url!, 'https://local');
			if (url.pathname === '/__bmsx__/session') authority.bootstrap(request, response);
			else if (url.pathname === '/__bmsx__/lua') { authority.authorize(request); await handleWorkspaceRequest(root, request, response, url); }
			else {
				const asset = served.get(url.pathname);
				if (asset === undefined) response.writeHead(404).end();
				else response.writeHead(200, { 'Content-Type': asset.type }).end(asset.body);
			}
		} catch (error) {
			if (response.headersSent) response.destroy(error as Error);
			else response.writeHead(error instanceof HttpError ? error.status : (error as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500).end(String(error));
		}
	});
	server.listen(0, '127.0.0.1'); await once(server, 'listening');
	closeServer = async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); };
	const { chromium } = await import(process.env.BMSX_PLAYWRIGHT_MODULE || 'playwright');
	browser = await chromium.launch({ headless: options.headless ?? true, args: [chromiumCertificate, '--no-sandbox', '--disable-dev-shm-usage'] }) as Browser;
	const context = await browser.newContext({ viewport: { width: 768, height: 576 }, permissions: options.permissions ?? ['clipboard-read', 'clipboard-write'] });
	const page = await context.newPage();
	const observations = { errors: [] as Error[] };
	page.on('pageerror', error => observations.errors.push(error));
	page.on('console', message => console.log(`[${evidenceName}:${message.type()}] ${message.text()}`));
	const evidence = '/tmp/bmsx-studio-clipboard'; await mkdir(evidence, { recursive: true });
	await page.exposeFunction('capture', async (name: string) => { await page.screenshot({ path: join(evidence, `${evidenceName}-${name}.png`) }); });
	await page.goto(`https://127.0.0.1:${(server.address() as { port: number }).port}`);
	return { page, root, observations };
}
