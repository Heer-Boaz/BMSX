#!/usr/bin/env node
import { launchStudioClient } from './studio-client.mjs';

await launchStudioClient('claude', ({ args, endpoint, headersHelper }) => {
	const config = { mcpServers: { bmsx: { type: 'http', url: endpoint, headersHelper } } };
	// --mcp-config is variadic. Keep a positional prompt out of its list of configurations.
	const end = args.indexOf('--');
	args.splice(end === -1 ? args.length : end, 0, '--mcp-config', JSON.stringify(config));
	return args;
});
