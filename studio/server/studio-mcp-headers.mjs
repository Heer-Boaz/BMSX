#!/usr/bin/env node
import { readFile, realpath } from 'node:fs/promises';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { studioWorkspaceUrl } from './http_security.mjs';
import { join } from 'node:path';
import { httpsDirectory } from './https.mjs';
import { json } from 'node:stream/consumers';

// Claude Code and Codex both request fresh headers when connecting.
// No credentials in argv, configuration, files or stderr; stdout belongs to the client.
try {
	const server = studioWorkspaceUrl(process.argv[2]);
	const expectedWorkspace = process.argv[3] ?? await realpath(process.cwd());
	const secure = server.protocol === 'https:';
	const get = secure ? httpsGet : httpGet;
	const ca = secure ? await readFile(join(httpsDirectory, 'rootCA.pem')) : undefined;
	// This one-shot helper owns its connection. Abort must destroy the pending socket,
	// not leave a global fetch connector alive after the admission deadline.
	const response = await new Promise((resolve, reject) => {
		get(new URL('__bmsx__/session', server), {
			headers: { 'X-BMSX-Client': 'studio' }, ca, rejectUnauthorized: true, agent: false, signal: AbortSignal.timeout(5000),
		}, resolve).once('error', reject);
	});
	try {
		if (response.statusCode !== 200) throw new Error(`Studio admission failed (${response.statusCode}).`);
		const { workspaceToken, workspaceRoot } = await json(response);
		if (workspaceRoot !== expectedWorkspace) throw new Error(`Studio workspace mismatch: expected ${expectedWorkspace}; server serves ${workspaceRoot}.`);
		process.stdout.write(JSON.stringify({ Authorization: `Bearer ${workspaceToken}` }));
	} finally {
		response.destroy();
	}
} catch (error) {
	console.error(`Studio MCP unavailable: ${error.message}\nStart the existing BMSX server for this workspace; then reconnect Studio MCP.`);
	process.exitCode = 1;
}
