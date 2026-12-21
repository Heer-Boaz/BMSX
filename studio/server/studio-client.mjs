import { spawn } from 'cross-spawn';
import { studioWorkspaceUrl } from './http_security.mjs';
import { join } from 'node:path';
import { realpath } from 'node:fs/promises';

// Configure only this invocation. The CLI stays on PATH and its own config remains untouched.
export async function launchStudioClient(client, commandArgs) {
	const args = process.argv.slice(2);
	if (args[0] === '--help') {
		console.log(`Usage: bmsx-studio-${client} [--server http://127.0.0.1:8080] [-- <${client} arguments>]\n`
			+ 'Start Studio first and run this command from the same cart directory.');
		return;
	}
	try {
		const server = studioWorkspaceUrl(args[0] === '--server' ? args[1] : 'http://127.0.0.1:8080');
		if (args[0] === '--server') args.splice(0, 2);
		if (args[0] === '--') args.shift();
		const root = await realpath(process.cwd());
		const endpoint = new URL('__bmsx__/mcp', server).href;
		// Both clients execute a shell command to obtain fresh headers at connection time.
		// This is a non-secret shell argument, serialized for the helper's actual shell.
		const headersHelper = [process.execPath, join(import.meta.dirname, 'studio-mcp-headers.mjs'), server.href, root]
			.map(value => process.platform === 'win32' ? `"${value}"` : `'${value.replaceAll("'", "'\\''")}'`).join(' ');
		const argv = commandArgs({ args, root, endpoint, headersHelper });
		const child = spawn(client, argv, { cwd: root, stdio: 'inherit' });
		console.error(`Studio MCP: ${endpoint} (workspace ${root})`);
		const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'].map(signal => {
			const listener = () => { child.kill(signal); };
			process.on(signal, listener);
			return { signal, listener };
		});
		child.once('error', error => { console.error(error.message); process.exitCode = 1; });
		child.once('exit', (code, signal) => {
			for (const forwarded of signals) process.removeListener(forwarded.signal, forwarded.listener);
			if (signal !== null) process.kill(process.pid, signal);
			else process.exitCode = code;
		});
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
