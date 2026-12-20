#!/usr/bin/env node
// Development server for the player and Studio, including workspace and Codex access over the LAN.
// Usage: node studio/server/serve-dist.mjs [--workspace <cart>] [--dir dist] [--port 8080] [--host 127.0.0.1] [--spa] [--cache <seconds|no-store>]

import { createServer } from 'node:https';
import { getLocalIPs, serverCredentials } from './https.mjs';
import { stat, access, readdir, realpath } from 'node:fs/promises';
import { createReadStream, constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { HttpError, WorkspaceHttpSession } from './http_security.mjs';
import { resolveRootedPath } from './rooted_path.mjs';
import { handleWorkspaceRequest } from './workspace_api.mjs';
import { handleFileImport } from './file_import.mjs';

const args = process.argv.slice(2);
function getArg(name, short, def) {
	const i = args.findIndex(a => a === `--${name}` || a === `-${short}`);
	if (i !== -1) {
		const v = args[i + 1];
		if (!v || v.startsWith('-')) return true; // boolean flag present
		return v;
	}
	return def;
}

if (args.includes('--help') || args.includes('-h')) {
	console.log(`HTTPS development server for ./dist
Usage: node studio/server/serve-dist.mjs [options]
Options:
  --workspace <path>    Open a cart checkout and its dist/ exports instead of the SDK workspace
  --site <path>         Mount the packaged game library at / alongside development files
  --build-store <path>  Artifact and job store (default: .bmsx/builds)
	-d, --dir <path>      Directory to serve (default: dist)
	-p, --port <number>   Port to listen on (default: 8080)
	-H, --host <address>  Host address (default: 127.0.0.1; use 0.0.0.0 for trusted LAN access)
			--spa             Fallback to index.html for unknown routes
			--cache <secs|no-store>  Cache-Control (default: no-store)
	-h, --help            Show this help
`);
	process.exit(0);
}

const dir = path.resolve(String(getArg('dir', 'd', 'dist')));
const port = Number(getArg('port', 'p', '8080'));
const host = String(getArg('host', 'H', '127.0.0.1'));
const spa = Boolean(getArg('spa', '', false));
const cacheArg = String(getArg('cache', '', 'no-store'));
const cacheHeader = cacheArg === 'no-store' ? 'no-store' : `public, max-age=${Number(cacheArg) || 0}`;
const COOP_COEP_HEADERS = {
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Cross-Origin-Embedder-Policy': 'require-corp',
	// Handig/veilig voor eigen assets:
	'Cross-Origin-Resource-Policy': 'same-origin',
};

const MIME = new Map(Object.entries({
	'.html': 'text/html; charset=utf-8',
	'.htm': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.cjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.webmanifest': 'application/manifest+json',
	'.map': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.ico': 'image/x-icon',
	'.wasm': 'application/wasm',
	'.mp3': 'audio/mpeg',
	'.mp4': 'video/mp4',
	'.ttf': 'font/ttf',
	'.otf': 'font/otf',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2'
}));

const root = await realpath(dir);
const workspace = getArg('workspace', null, undefined);
const projectRoot = await realpath(workspace ?? process.cwd());
const exportsRoot = workspace === undefined ? root : await resolveRootedPath(projectRoot, 'dist');
const workspaceSession = new WorkspaceHttpSession(host, projectRoot);
// The existing plain-Node entry owns its TypeScript support, not a separate launch mode.
// Constructing the endpoint starts no process and opens no account profile.
await import('tsx');
const { serveStudioPage, STUDIO_PAGE_ROUTES } = await import('./studio_page.ts');
const { PROCESS_SCOPE_SUPPORTED } = await import('studio/node/codex/process_scope/product');
const { CodexObserverHttpApi } = await import('../node/codex/observer_http.ts');
const { AssistantHttpApi } = await import('../node/assistant/http_api.ts');
const { CodexSession } = await import('../node/codex/session.ts');
const { StudioSessions } = await import('../node/studio/sessions.ts');
const { StudioMcpApi } = await import('../node/studio/mcp.ts');
const { openUrlInBrowser } = await import('bmsx-hosts/node/common/open_url.ts');
const { STUDIO_SESSION_TOOLS, STUDIO_TOOLS } = await import('../workbench/services/assistant/tool_catalog.ts');
const conversationViewers = new CodexObserverHttpApi(process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'));
const { DEFAULT_BUILD_STORE } = await import('bmsx/scripts/rompacker/artifacts');
const { StudioBuildJobs } = await import('../node/builds/jobs.ts');
const { handleBuildRequest } = await import('../node/builds/api.ts');
const { WorkspaceProjects } = await import('../node/workspace/projects.ts');
const { handleProjectRequest } = await import('../node/workspace/projects_api.ts');
const projects = new WorkspaceProjects(projectRoot, path.resolve(getArg('project-state', null, path.join(projectRoot, '.bmsx', 'studio'))));
const buildJobs = workspace === undefined
	? await StudioBuildJobs.open(projectRoot, path.resolve(getArg('build-store', null, path.join(projectRoot, DEFAULT_BUILD_STORE))), projects)
	: undefined;
/** @type {import('../common/studio_configuration.ts').StudioConfiguration} */
const studioConfiguration = {
	workspace: { kind: 'http', baseUrl: '' },
	assistant: PROCESS_SCOPE_SUPPORTED ? '' : undefined,
	conversations: '', server: { baseUrl: '', tools: true, builds: buildJobs !== undefined, projects: buildJobs !== undefined },
};
const tools = buildJobs ? STUDIO_TOOLS : STUDIO_SESSION_TOOLS;
const studioSessions = new StudioSessions(buildJobs);
const studioMcp = new StudioMcpApi(studioSessions, tools, buildJobs, buildJobs?.projects);
const codexProfile = path.join(process.env.XDG_STATE_HOME ?? path.join(os.homedir(), '.local', 'state'), 'bmsx', 'studio-codex');
const assistant = new AssistantHttpApi({ tools,
	openLoginPage: openUrlInBrowser,
	// The same root the workspace API serves sources from, so a Studio source path and a shell
	// path name the same file.
	open: options => CodexSession.open({ ...options, workspaceRoot: projectRoot, profileDirectory: codexProfile }) }, buildJobs, buildJobs?.projects);

async function handleCartsApi(req, res, url) {
	if (url.pathname !== '/__bmsx__/carts') {
		return false;
	}
	if (req.method !== 'GET') {
		res.writeHead(405, { 'Allow': 'GET' }).end();
		return true;
	}
	let entries;
	try {
		entries = await readdir(exportsRoot, { withFileTypes: true });
	} catch (err) {
		res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: String(err) }));
		return true;
	}
	const carts = entries
		.filter(entry => entry.isFile() && entry.name.endsWith('.rom') && !entry.name.startsWith('engine'))
		.map(entry => {
			const file = entry.name;
			const label = file.replace(/\.debug\.rom$/i, '').replace(/\.rom$/i, '');
			return { file, label, href: `/${file}` };
		});
	res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ carts }));
	return true;
}

function getType(p) {
	const ext = path.extname(p).toLowerCase();
	return MIME.get(ext) || 'application/octet-stream';
}

async function fileExists(p) {
	try { await access(p); return true; } catch { return false; }
}

const site = getArg('site', null, undefined);
const siteRoot = site && await realpath(site);
const siteEntries = siteRoot && new Set(await readdir(siteRoot));

const server = createServer(serverCredentials(), async (req, res) => {
	try {
		const requestUrl = new URL(req.url || '/', 'https://localhost');

		// Always enable cross-origin isolation (required for SharedArrayBuffer)
		for (const [k, v] of Object.entries(COOP_COEP_HEADERS)) {
			res.setHeader(k, v);
		}

		res.setHeader('X-Content-Type-Options', 'nosniff');
		res.setHeader('X-Frame-Options', 'DENY');
		res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
		if (requestUrl.pathname === '/__bmsx__/session') {
			workspaceSession.bootstrap(req, res);
			return;
		}
		if (requestUrl.pathname === '/__bmsx__/lua') {
			workspaceSession.authorize(req);
			await handleWorkspaceRequest(projectRoot, req, res, requestUrl);
			return;
		}
		if (requestUrl.pathname.startsWith('/__bmsx__/projects/')) {
			workspaceSession.authorize(req);
			if (studioConfiguration.server.projects || req.method === 'POST') await handleProjectRequest(projects, req, res, requestUrl);
			else res.writeHead(404).end();
			return;
		}
		if (requestUrl.pathname === '/__bmsx__/files') {
			workspaceSession.authorize(req);
			await handleFileImport(projectRoot, req, res, requestUrl);
			return;
		}
		if (requestUrl.pathname.startsWith('/__bmsx__/conversations/')) {
			workspaceSession.authorize(req);
			await conversationViewers.handle(req, res, requestUrl.pathname);
			return;
		}
		if (requestUrl.pathname.startsWith('/__bmsx__/assistant/')) {
			workspaceSession.authorize(req);
			await assistant.handle(req, res, requestUrl.pathname);
			return;
		}
		if (requestUrl.pathname === '/__bmsx__/mcp') {
			workspaceSession.authorize(req);
			await studioMcp.handle(req, res);
			return;
		}
		if (requestUrl.pathname === '/__bmsx__/builds' || requestUrl.pathname.startsWith('/__bmsx__/builds/')) {
			workspaceSession.authorize(req);
			if (buildJobs) await handleBuildRequest(buildJobs, req, res, requestUrl);
			else res.writeHead(404).end();
			return;
		}
		if (requestUrl.pathname.startsWith('/__bmsx__/studio/')) {
			workspaceSession.authorize(req);
			await studioSessions.handle(req, res, requestUrl.pathname);
			return;
		}
		if (await handleCartsApi(req, res, requestUrl)) {
			return;
		}
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { Allow: 'GET,HEAD' }).end();
			return;
		}
		const urlPath = requestUrl.pathname;
		const studioTemplate = STUDIO_PAGE_ROUTES.get(urlPath);
		if (studioTemplate !== undefined) {
			await serveStudioPage(root, studioTemplate, studioConfiguration, req, res);
			return;
		}

		// The package owns its entire subtree, including manifests, artwork
		// and media. Explicit ROM launches use the development player.
		const relative = decodeURIComponent(urlPath.slice(1));
		const entry = relative.split('/', 1)[0];
		const library = siteEntries && (entry === '' || siteEntries.has(entry))
			&& !(urlPath === '/index.html' && requestUrl.searchParams.has('rom'));
		// Only exported media comes from the cart. Scripts and pages belong to Studio.
		const media = /(?:\.rom|\.d\/(?:index|resources)\.bin)$/.test(relative);
		const staticRoot = library ? siteRoot : media ? exportsRoot : root;
		let target;
		let st;
		try {
			target = await resolveRootedPath(staticRoot, relative);
			st = await stat(target);
			if (st.isDirectory()) {
				if (!urlPath.endsWith('/')) {
					res.writeHead(301, { Location: `${urlPath}/${requestUrl.search}` }).end();
					return;
				}
				const idx = await resolveRootedPath(staticRoot, path.relative(staticRoot, path.join(target, 'index.html')));
				if (await fileExists(idx)) {
					target = idx;
					st = await stat(target);
				} else {
					res.writeHead(403).end('Directory listing denied.');
					return;
				}
			}
		} catch (error) {
			if (error.code !== 'ENOENT') throw error;
			if (spa && !library) {
				const idx = await resolveRootedPath(root, 'index.html');
				try {
					st = await stat(idx);
					target = idx;
				} catch {
					res.writeHead(404).end('Not Found');
					return;
				}
			} else {
				res.writeHead(404).end('Not Found');
				return;
			}
		}

		const type = getType(target);
		res.setHeader('Content-Type', type);
		res.setHeader('Content-Length', st.size);
		res.setHeader('Last-Modified', st.mtime.toUTCString());
		res.setHeader('Cache-Control', cacheHeader);
		if (req.method === 'HEAD') res.end();
		else createReadStream(target, { flags: constants.O_RDONLY | constants.O_NOFOLLOW }).on('error', error => res.destroy(error)).pipe(res);
	} catch (error) {
		if (error instanceof HttpError) res.writeHead(error.status).end(error.message);
		else if (error.code === 'ENOENT') res.writeHead(404).end('Not Found');
		else if (error instanceof SyntaxError || error instanceof URIError) res.writeHead(400).end('Bad Request');
		else { console.error(error); res.writeHead(500).end('Internal Server Error'); }
	}
});

server.listen(port, host, () => {
	const port = server.address().port;
	const ips = getLocalIPs();
	console.log(`Serving ${root}\nWorkspace: ${projectRoot}\n  https://localhost:${port}/\n`);
	console.log(`Studio APIs: same-origin, session-authorized; ${PROCESS_SCOPE_SUPPORTED ? 'Codex starts on Connect' : `embedded Codex unavailable on ${process.platform}`}`);
	console.log(`Studio MCP: https://127.0.0.1:${port}/__bmsx__/mcp (existing CLI conversations; no Studio login required)`);
	if (buildJobs) console.log('Studio MCP can explicitly start isolated headless Studios from completed workspace builds; no browser window required.');
	console.log(`Studio Codex (from ${projectRoot}): node ${path.join(import.meta.dirname, 'studio-codex.mjs')} --server https://127.0.0.1:${port} (requires native Studio tools)`);
	if ((host === '0.0.0.0' || host === '::') && ips.length) {
		console.log('On your LAN:');
		for (const ip of ips) console.log(`  https://${ip}:${port}/`);
		console.log('LAN clients can access workspace sources and the Studio Codex profile.');
	}

});

let shutdown;
const stop = () => {
	// Stop admission, then join both the assistant process and accepted HTTP IO.
	// Killing every socket here would interrupt an already accepted source save.
	shutdown ??= Promise.allSettled([buildJobs?.close(), conversationViewers.close(), studioMcp.close(), studioSessions.close(), assistant.close(), new Promise((resolve, reject) => {
		server.close(error => error ? reject(error) : resolve());
	})]).then(async results => {
		await projects.close();
		for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1; }
	}).catch(error => { console.error(error); process.exitCode = 1; });
};
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
