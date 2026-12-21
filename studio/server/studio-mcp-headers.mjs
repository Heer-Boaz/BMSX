#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { studioServerUrl } from './http_security.mjs';
import { join } from 'node:path';
import { httpsDirectory } from './https.mjs';
import { json } from 'node:stream/consumers';

// Claude Code and Codex both request fresh headers when connecting.
// No credentials in argv, configuration, files or stderr; stdout belongs to the client.
try {
	const server = studioServerUrl(process.argv[2]);
	const secure = server.protocol === 'https:';
	const get = secure ? httpsGet : httpGet;
	const ca = secure ? await readFile(join(httpsDirectory, 'rootCA.pem')) : undefined;
	// This one-shot helper owns its connection. Abort must destroy the pending socket,
	// not leave a global fetch connector alive after the admission deadline.
	const response = await new Promise((resolve, reject) => {
		get(new URL('__bmsx__/mcp/session', server), {
			headers: { 'X-BMSX-Client': 'studio' }, ca, rejectUnauthorized: true, agent: false, signal: AbortSignal.timeout(5000),
		}, resolve).once('error', reject);
	});
	try {
		if (response.statusCode !== 200) throw new Error(`Studio admission failed (${response.statusCode}).`);
		const { token } = await json(response);
		process.stdout.write(JSON.stringify({ Authorization: `Bearer ${token}` }));
	} finally {
		response.destroy();
	}
} catch (error) {
	console.error(`Studio MCP unavailable: ${error.message}\nStart the Studio server, then reconnect MCP.`);
	process.exitCode = 1;
}
