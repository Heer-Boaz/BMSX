#!/usr/bin/env node
// Development server for the player and Studio, including workspace and Codex access over the LAN.
// Usage: node --import tsx studio/server/serve-dist.mjs [--workspace <cart>] [--dir dist] [--port 8080] [--host 127.0.0.1] [--spa] [--cache <seconds|no-store>]

import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { parseArgs } from 'node:util';
import { getLocalIPs, serverCredentials } from './https.mjs';
import { stat, access, readdir, realpath } from 'node:fs/promises';
import { createReadStream, constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { HttpError, LOOPBACK_HOSTS, StudioHttpOrigin, HttpSession } from './http_security.mjs';
import { resolveRootedPath } from './rooted_path.mjs';
import { handleWorkspaceRequest } from './workspace_api.mjs';
import { handleFileImport } from './file_import.mjs';
import { serveStudioPage, STUDIO_PAGE_ROUTES } from './studio_page.ts';
import { PROCESS_SCOPE_EXECUTABLE } from '../node/codex/process_scope/scope.ts';
import { CodexObserverHttpApi } from '../node/codex/observer_http.ts';
import { AssistantHttpApi } from '../node/assistant/http_api.ts';
import { CodexSession } from '../node/codex/session.ts';
import { StudioSessions } from '../node/studio/sessions.ts';
import { StudioMcpApi } from '../node/studio/mcp.ts';
import { openUrlInBrowser } from 'bmsx-hosts/node/common/open_url.ts';
import { STUDIO_TOOLS } from '../workbench/services/assistant/tool_catalog.ts';
import { StudioBuildJobs } from '../node/builds/jobs.ts';
import { handleBuildRequest } from '../node/builds/api.ts';
import { WorkspaceProjects } from '../node/workspace/projects.ts';
import { handleProjectRequest } from '../node/workspace/projects_api.ts';

const distribution = import.meta.studio;
const { values } = parseArgs({ options: {
	host: { type: 'string', short: 'H', default: '127.0.0.1' },
	port: { type: 'string', short: 'p', default: '8080' },
	https: { type: 'boolean' },
	'cert-ip': { type: 'string', multiple: true, default: [] },
	workspace: { type: 'string', multiple: true },
	'project-state': { type: 'string' },
	dir: { type: 'string', short: 'd', default: 'dist' },
	site: { type: 'string' },
	spa: { type: 'boolean' },
	cache: { type: 'string', default: 'no-store' },
	help: { type: 'boolean', short: 'h' },
} });

if (values.help) {
	console.log(distribution ? `Usage: bmsx-studio [options]
Run npm run build in the project before opening the browser.` : `Usage: node --import tsx studio/server/serve-dist.mjs [options]
  --site <path>         Mount the packaged game library at /
  -d, --dir <path>      Directory to serve (default: dist)
  --spa                 Serve index.html for unknown routes
  --cache <seconds|no-store>  Cache-Control (default: no-store)`);
	console.log(`  --workspace <path>    Open a cart checkout; repeat to mount each at /<folder>/
  -p, --port <number>   Port to listen on (default: 8080)
  -H, --host <address>  Bind address (default: 127.0.0.1). Non-loopback requires HTTPS.
  --https               Use HTTPS even on loopback. HTTPS requires OpenSSL.
  -h, --help            Show this help`);
	process.exit(0);
}

const dir = distribution ? path.resolve(import.meta.dirname, distribution.dist) : path.resolve(values.dir);
const port = Number(values.port);
// Bind local HTTP to a literal address, never to the result of a DNS lookup.
const host = values.host === 'localhost' ? '127.0.0.1' : values.host;
const address = host.includes(':') ? `[${host}]` : host;
const secure = values.https || !LOOPBACK_HOSTS.has(address);
const spa = values.spa;
const cacheArg = values.cache;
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
const httpOrigin = new StudioHttpOrigin(address);
const codexProfile = path.join(process.env.XDG_STATE_HOME ?? path.join(os.homedir(), '.local', 'state'), 'bmsx', 'studio-codex');
const folders = values.workspace ?? [distribution ? process.cwd() : undefined];
const multiple = folders.length > 1;
if (multiple && values['project-state']) throw new Error('--project-state requires one workspace.');
const workspaces = new Map();
for (const workspace of folders) {
	const projectRoot = await realpath(workspace ?? process.cwd());
	const name = path.basename(projectRoot);
	const baseUrl = multiple ? '/' + encodeURIComponent(name) : '';
	if (workspaces.has(name)) throw new Error(`Duplicate workspace folder: ${name}`);
	const exportsRoot = workspace === undefined ? root : await resolveRootedPath(projectRoot, 'dist');
	const workspaceSession = new HttpSession();
	const conversationViewers = new CodexObserverHttpApi(process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'));
	const projects = new WorkspaceProjects(projectRoot, path.resolve(values['project-state'] ?? path.join(projectRoot, '.bmsx', 'studio')), workspace !== undefined);
	const buildJobs = new StudioBuildJobs(projects, exportsRoot);
	const projectCreation = workspace === undefined ? projects : undefined;
	/** @type {import('../common/studio_configuration.ts').StudioConfiguration} */
	const studioConfiguration = {
		workspace: { kind: 'http', baseUrl },
		assistant: PROCESS_SCOPE_EXECUTABLE ? baseUrl : undefined,
		conversations: baseUrl, server: { baseUrl, tools: true, builds: true, projects: projectCreation !== undefined },
	};
	const assistant = PROCESS_SCOPE_EXECUTABLE && new AssistantHttpApi({ tools: STUDIO_TOOLS,
		openLoginPage: openUrlInBrowser,
		// The same root the workspace API serves sources from, so a Studio source path and a shell
		// path name the same file.
		open: options => CodexSession.open({ ...options, workspaceRoot: projectRoot, profileDirectory: codexProfile }) }, buildJobs, projectCreation);
	workspaces.set(name, { name, baseUrl, projectRoot, exportsRoot, workspaceSession, conversationViewers, projects,
		buildJobs, projectCreation, studioConfiguration, assistant });
}

const singleWorkspace = multiple ? undefined : workspaces.values().next().value;
const studioSessions = new StudioSessions();
const mcpSession = new HttpSession();
const studioMcp = new StudioMcpApi(studioSessions, STUDIO_TOOLS, workspaces, singleWorkspace?.projectCreation);

const index = multiple && '<!doctype html><meta charset="utf-8"><title>BMSX Studio</title><h1>BMSX Studio</h1>'
	+ Array.from(workspaces.values(), ({ baseUrl }) =>
		`<p><a href="${baseUrl}/">${baseUrl.slice(1)}</a> · <a href="${baseUrl}/player">Player</a></p>`).join('');

async function handleCartsApi(req, res, url, exportsRoot, baseUrl) {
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
			const label = file.replace(/\.rom$/i, '');
			return { file, label, href: `${baseUrl}/${file}` };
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

let playerRoot;
const site = distribution ? undefined : values.site;
const siteRoot = site && await realpath(site);
const siteEntries = siteRoot && new Set(await readdir(siteRoot));

if (secure) execFileSync(process.execPath, [path.join(import.meta.dirname, 'setup_https.mjs'), ...values['cert-ip']], { stdio: 'inherit' });
const server = secure ? createHttpsServer(serverCredentials()) : createHttpServer();
server.on('request', async (req, res) => {
	try {
		const requestUrl = new URL(req.url, httpOrigin.admitRequest(req));

		// Always enable cross-origin isolation (required for SharedArrayBuffer)
		for (const [k, v] of Object.entries(COOP_COEP_HEADERS)) {
			res.setHeader(k, v);
		}

		res.setHeader('X-Content-Type-Options', 'nosniff');
		res.setHeader('X-Frame-Options', 'DENY');
		res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");

		if (requestUrl.pathname === '/__bmsx__/mcp/session') {
			mcpSession.bootstrap(req, res);
			return;
		}
		if (requestUrl.pathname === '/__bmsx__/mcp') {
			mcpSession.authorize(req);
			await studioMcp.handle(req, res);
			return;
		}

		let workspace = singleWorkspace;
		if (multiple) {
			if (requestUrl.pathname === '/') {
				res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(index);
				return;
			}
			const slash = requestUrl.pathname.indexOf('/', 1);
			const folder = requestUrl.pathname.slice(1, slash < 0 ? undefined : slash);
			workspace = workspaces.get(decodeURIComponent(folder));
			if (!workspace) throw new HttpError(404, 'Unknown workspace');
			requestUrl.pathname = slash < 0 ? '/' : requestUrl.pathname.slice(slash);
		}
		const { baseUrl, projectRoot, exportsRoot, workspaceSession, conversationViewers, projects,
			buildJobs, studioConfiguration, assistant } = workspace;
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
		if (assistant && requestUrl.pathname.startsWith('/__bmsx__/assistant/')) {
			workspaceSession.authorize(req);
			await assistant.handle(req, res, requestUrl.pathname);
			return;
		}
		if (requestUrl.pathname === '/__bmsx__/builds' || requestUrl.pathname.startsWith('/__bmsx__/builds/')) {
			workspaceSession.authorize(req);
			await handleBuildRequest(buildJobs, req, res, requestUrl);
			return;
		}
		if (requestUrl.pathname.startsWith('/__bmsx__/studio/')) {
			workspaceSession.authorize(req);
			await studioSessions.handle(workspace, req, res, requestUrl.pathname);
			return;
		}
		if (await handleCartsApi(req, res, requestUrl, exportsRoot, baseUrl)) {
			return;
		}
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { Allow: 'GET,HEAD' }).end();
			return;
		}
		const urlPath = requestUrl.pathname;
		if (distribution && (urlPath === '/' || urlPath === '/player')) {
			const [target] = await projects.targets();
			const page = urlPath === '/' ? distribution.page : 'player/index.html';
			res.writeHead(302, { Location: `${baseUrl}/${page}?rom=${target}.rom`, 'Cache-Control': 'no-store' }).end();
			return;
		}
		const studioTemplate = STUDIO_PAGE_ROUTES.get(urlPath);
		if (studioTemplate !== undefined) {
			await serveStudioPage(root, studioTemplate, studioConfiguration, req, res);
			return;
		}

		// The package owns its entire subtree, including manifests, artwork
		// and media. Explicit ROM launches use the development player.
		const player = distribution && urlPath.startsWith('/player/');
		const relative = decodeURIComponent(urlPath.slice(player ? '/player/'.length : 1));
		const entry = relative.split('/', 1)[0];
		const library = siteEntries && (entry === '' || siteEntries.has(entry))
			&& !(urlPath === '/index.html' && requestUrl.searchParams.has('rom'));
		// Only exported media comes from the cart. Scripts and pages belong to Studio.
		const media = /(?:\.rom|\.d\/(?:index|resources)\.bin)$/.test(relative);
		let staticRoot = library ? siteRoot : media ? exportsRoot : root;
		if (player && !media) {
			playerRoot ??= path.join(path.dirname(createRequire(import.meta.url).resolve('bmsx-player/package.json')), 'dist');
			staticRoot = playerRoot;
		}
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
	const wildcard = host === '0.0.0.0' || host === '::';
	const origin = `${secure ? 'https' : 'http'}://${wildcard ? '127.0.0.1' : address}:${port}`;
	console.log(`Serving ${root} at ${origin}/`);
	for (const { baseUrl, projectRoot } of workspaces.values()) {
		console.log(`Workspace: ${projectRoot}\n  ${origin}${baseUrl}/`);
	}
	console.log(`Studio MCP: ${origin}/__bmsx__/mcp`);
	for (const client of ['claude', 'codex']) {
		const command = distribution ? `bmsx-studio-${client}` : `node "${path.join(import.meta.dirname, `studio-${client}.mjs`)}"`;
		console.log(`${command} --server ${origin}`);
	}
	if (wildcard) {
		console.log('On your LAN:');
		for (const ip of getLocalIPs()) console.log(`  https://${ip}:${port}/`);
		console.log('LAN clients can access workspace sources and the Studio Codex profile.');
	}

});

let shutdown;
const stop = () => {
	// Stop admission, then join active operations before closing their project databases.
	// Killing every socket here would interrupt an already accepted source save.
	if (shutdown) return;
	const pending = [studioMcp.close(), studioSessions.close(), new Promise((resolve, reject) => {
		server.close(error => error ? reject(error) : resolve());
	})];
	for (const { buildJobs, conversationViewers, assistant } of workspaces.values()) {
		pending.push(buildJobs.close(), conversationViewers.close(), assistant?.close());
	}
	shutdown = Promise.allSettled(pending).then(async results => {
		await Promise.all(Array.from(workspaces.values(), ({ projects }) => projects.close()));
		for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1; }
	}).catch(error => { console.error(error); process.exitCode = 1; });
};
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
