#!/usr/bin/env node
import { launchStudioClient } from './studio-client.mjs';

await launchStudioClient('codex', ({ args, root, endpoint, headersHelper }) => {
	const configuration = [
		'-c', 'mcp_servers.bmsx.enabled=true',
		'-c', 'mcp_servers.bmsx.required=true',
		'-c', 'mcp_servers.bmsx.startup_readiness="connection"',
		'-c', `mcp_servers.bmsx.url=${JSON.stringify(endpoint)}`,
		'-c', `mcp_servers.bmsx.http_headers_helper=${JSON.stringify(headersHelper)}`,
	];
	// Native subcommand config flags replace the root flag list. Route raw overrides
	// through one native scope so tool filters survive, with our admission values last.
	const overrides = [], forwarded = [];
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '--') { forwarded.push(...args.slice(i)); break; }
		if (arg === '-c' || arg === '--config') {
			if (i + 1 === args.length) throw new Error(`${arg} requires key=value.`);
			overrides.push(arg, args[++i]);
		} else if (arg.startsWith('--config=') || arg.startsWith('-c') && arg.length > 2) {
			overrides.push(arg);
		} else forwarded.push(arg);
	}
	return ['-C', root, ...overrides, ...configuration, ...forwarded];
});
