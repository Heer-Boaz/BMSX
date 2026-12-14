import { testConfig } from './https_fixture.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { renderStudioPage, STUDIO_CONFIGURATION_ELEMENT, STANDALONE_STUDIO_CONFIGURATION } from '../../scripts/products/studio_page.ts';

/** The production Studio entry on a private root, with a `codex` stand-in first on its PATH. */
export async function createAssistantEntryFixture(t, host = '127.0.0.1') {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-assistant-entry-'));
	const dist = join(root, 'dist'), bin = join(root, 'bin'), state = join(root, 'state'), trace = join(root, 'codex-calls');
	await mkdir(dist); await mkdir(bin);
	await writeFile(join(dist, 'index.html'), '<!doctype html><p>Studio entry fixture</p>');
	const template = `<!doctype html>${STUDIO_CONFIGURATION_ELEMENT}<p>Studio application</p>`;
	await writeFile(join(dist, 'studio.debug.template.html'), template);
	await writeFile(join(dist, 'studio.debug.html'), renderStudioPage(template, STANDALONE_STUDIO_CONFIGURATION));
	await writeFile(join(root, 'source.lua'), 'return 1');
	// Exercise the actual production entry without touching an account or opening a model connection.
	await writeFile(join(bin, 'codex'), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(trace)}\n[ "$1" = "--version" ] || exit 4\necho codex-cli 0.0.0\n`, { mode: 0o700 });
	const child = spawn(process.execPath, [resolve('scripts/serve-dist.mjs'), '--dir', dist, '--port', '0', '--host', host],
		{ cwd: root, env: { ...process.env, XDG_CONFIG_HOME: testConfig, NODE_OPTIONS: '', XDG_STATE_HOME: state, PATH: `${bin}:${process.env.PATH}` }, stdio: ['ignore', 'pipe', 'pipe'] });
	const exited = once(child, 'exit');
	t.after(async () => { child.kill(); await exited; await rm(root, { recursive: true }); });
	let output = '';
	const address = await new Promise((resolveAddress, reject) => {
		child.on('error', reject);
		child.on('exit', code => reject(new Error(`Studio entry exited ${code}: ${output}`)));
		child.stderr.on('data', bytes => { output += bytes; });
		child.stdout.on('data', bytes => {
			output += bytes;
			const match = (host === '0.0.0.0' ? /On your LAN:\n\s+(https:\/\/[\d.]+:\d+)/ : /(https:\/\/localhost:\d+)/).exec(output);
			if (match) resolveAddress(match[1].replace('localhost', '127.0.0.1'));
		});
	});
	const request = (route, init) => fetch(address + route, init);
	return { root, dist, state, bin, trace, child, exited, address, request };
}
