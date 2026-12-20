import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { hostname } from 'node:os';

export class HttpError extends Error {
	constructor(status, message) { super(message); this.status = status; }
}

export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function studioOrigin(value) {
	const url = new URL(value);
	const local = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
	if ((!local && url.protocol !== 'https:') || url.username || url.password
		|| url.pathname !== '/' || url.search || url.hash) {
		throw new Error('Expected a loopback HTTP or HTTPS Studio origin, without credentials, path, query or fragment.');
	}
	return url;
}

/** Same-origin workspace authority belongs to one development server, including its trusted LAN clients. */
export class WorkspaceHttpSession {
	#token = randomBytes(32).toString('base64url');
	#authorization = Buffer.from(`Bearer ${this.#token}`);
	#lanHosts;
	#workspaceRoot;

	constructor(host, workspaceRoot) {
		if (!LOOPBACK_HOSTS.has(host)) {
			const machine = hostname().toLowerCase();
			this.#lanHosts = new Set([host.toLowerCase(), machine, `${machine}.local`]);
		}
		this.#workspaceRoot = workspaceRoot;
	}

	// Protect exported media and application routes against DNS rebinding too.
	admitRequest(req) {
		const port = req.socket.localPort;
		const host = req.headers.host;
		const suffix = `:${port}`;
		const defaultPort = req.socket.encrypted ? 443 : 80;
		const name = host?.endsWith(suffix) ? host.slice(0, -suffix.length) : port === defaultPort ? host : undefined;
		const lan = this.#lanHosts && name && (this.#lanHosts.has(name) || isIP(name));
		if (!LOOPBACK_HOSTS.has(name) && !lan) {
			throw new HttpError(403, 'Workspace Host is not an admitted server address.');
		}
		const origin = `${req.socket.encrypted ? 'https' : 'http'}://${host}`;
		if (req.headers.origin !== undefined && req.headers.origin !== origin) {
			throw new HttpError(403, 'Cross-origin workspace access is forbidden.');
		}
		return origin;
	}

	admitSite(req) {
		const site = req.headers['sec-fetch-site'];
		if (site !== undefined && site !== 'same-origin') throw new HttpError(403, 'Cross-site workspace access is forbidden.');
	}

	bootstrap(req, res) {
		this.admitSite(req);
		if (req.headers['x-bmsx-client'] !== 'studio') throw new HttpError(403, 'Workspace bootstrap requires the Studio client header.');
		if (req.method !== 'GET') throw new HttpError(405, 'Workspace bootstrap requires GET.');
		res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
			.end(JSON.stringify({ workspaceToken: this.#token, workspaceRoot: this.#workspaceRoot }));
	}

	authorize(req) {
		this.admitSite(req);
		const authorization = Buffer.from(req.headers.authorization ?? '');
		if (authorization.length !== this.#authorization.length || !timingSafeEqual(authorization, this.#authorization)) {
			throw new HttpError(401, 'Workspace session is missing or expired.');
		}
	}
}
