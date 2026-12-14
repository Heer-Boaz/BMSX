import { testConfig } from '../helpers/https_fixture.mjs';
import { loadRomAssetList } from '../../toolchain/ts/rompack/loader';
import { DatabaseSync } from 'node:sqlite';
import { withArtifactStoreLock } from '../../scripts/rompacker/artifact_lock';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { StudioBuildJobs } from '../../hosts/node/builds/jobs';
import { WorkspaceProjects } from '../../hosts/node/workspace/projects';
import { compareBuildVersions, isBuildTerminal, type StudioBuildRequest, type StudioBuildJob } from '../../hosts/common/studio_builds';
import { parseCartridgePackage, parseSystemRomImage } from '../../machine/ts/rompack/image';
import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { afterTest } from '../helpers/test_cleanup';

test('real worker builds, idempotent admission, cancellation and cache reuse without job history', { timeout: 120000 }, async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-jobs-'));
	let projects = new WorkspaceProjects(process.cwd(), join(root, 'workspace'));
	let jobs = await StudioBuildJobs.open(process.cwd(), root, projects);
	afterTest(t, async () => { await jobs.close(); await projects.close(); await rm(root, { recursive: true, force: true }); });
	const request: StudioBuildRequest = { requestId: randomUUID(), target: 'cpu_soak', debug: true, optLevel: 0 };
	const reordered = { optLevel: request.optLevel, debug: request.debug, target: request.target, requestId: request.requestId };
	let running = 0;
	const versions: StudioBuildJob['version'][] = [];
	const completed = Promise.withResolvers<StudioBuildJob>();
	const unwatch = jobs.subscribe(({ job }) => {
		if (job.request.requestId !== request.requestId) return;
		versions.push(job.version);
		if (job.state === 'running') running++;
		if (isBuildTerminal(job.state)) completed.resolve(job);
	});
	const [first, duplicate] = await Promise.all([jobs.admit(request), jobs.admit(reordered)]);
	assert.deepEqual(first.request, duplicate.request);
	await assert.rejects(jobs.admit({ ...request, optLevel: 3 }));
	const queued = { ...request, requestId: randomUUID() };
	await jobs.admit(queued);
	assert.equal((await jobs.cancel(queued.requestId)).state, 'cancelled');
	const result = await completed.promise; unwatch();
	assert.equal(result.state, 'completed', result.error);
	assert.ok(running > 0);
	for (let index = 1; index < versions.length; index++) assert.ok(compareBuildVersions(versions[index], versions[index - 1]) > 0);
	const artifact = await jobs.artifacts.read(result.artifact!);
	assert.equal(artifact.id, result.artifact);
	assert.equal(artifact.target, request.target);
	const system = await jobs.artifacts.read(artifact.systemId!);
	assert.equal(system.target, 'bmsx-bios');
	assert.notEqual(result.project.system.id, result.project.cartridge.id);
	assert.equal(result.project.system.projectRoot, system.recipe.projectRoot);
	assert.equal(result.project.cartridge.projectRoot, artifact.recipe.projectRoot);
	assert.deepEqual(system.outputs.map(output => output.file), ['system/bmsx-bios.debug.rom', 'system/index.bin']);
	assert.deepEqual(artifact.outputs.map(output => output.file), ['cpu_soak.debug.rom', 'index.bin']);
	// The cart links against this BIOS: its constants name the BIOS Strings.
	const bios = readBlua32BiosImports(parseSystemRomImage(await readFile(join(jobs.artifacts.directory(system.id), system.outputs[0].file))).bytes);
	for (const unit of [system, artifact]) {
		assert.equal(unit.recipe.domain, unit === system ? 'system' : 'cart');
		assert.equal(unit.recipe.debug, request.debug); assert.equal(unit.recipe.optLevel, request.optLevel);
		for (const output of unit.outputs) {
			const bytes = await readFile(join(jobs.artifacts.directory(unit.id), output.file));
			assert.equal(createHash('sha256').update(bytes).digest('hex'), output.digest);
			if (!output.file.endsWith('.rom')) continue;
			const files = await readFile(join(jobs.artifacts.directory(unit.id), unit.outputs[1].file));
			const { symbols } = await loadRomAssetList(bytes, unit === system ? 'system' : 'cart', files);
			const image = unit === system ? parseSystemRomImage(bytes) : parseCartridgePackage(bytes);
			assert.ok(image.header.blua32ImageByteCount > 0);
			assert.ok(image.header.blua32DiagnosticDirectoryOffset > 0, 'debug diagnostics are embedded, not standalone output files');
			const tooling = unit === system ? loadBlua32ToolingImage(image, SYSTEM_ROM_BASE, symbols)
				: loadBlua32ToolingImage(image, CART_ROM_BASE, symbols, bios.base);
			assert.notEqual(tooling!.symbols, null, 'Studio symbols match the published ROM');
		}
	}
	const cartridge = parseCartridgePackage(await readFile(join(jobs.artifacts.directory(artifact.id), artifact.outputs[0].file)));
	assert.deepEqual(cartridge.manifest, { title: 'CPU Soak', hardware: [{ type: 'rom' }] });
	assert.equal((await jobs.admit(reordered)).artifact, result.artifact);
	const interrupted = { ...request, requestId: randomUUID(), target: 'studio_test' };
	await jobs.admit(interrupted);
	assert.equal((await jobs.cancel(interrupted.requestId)).state, 'cancelled');
	// Context admission is durable workspace state, not the artifact's cache key.
	// Two separate admissions of the same configuration can reuse the same bytes.
	for (const directory of ['workspace', 'independent-admission']) {
		await jobs.close(); await projects.close();
		projects = new WorkspaceProjects(process.cwd(), join(root, directory));
		jobs = await StudioBuildJobs.open(process.cwd(), root, projects);
		assert.deepEqual(jobs.snapshot().jobs, []);
		assert.equal(jobs.get(request.requestId), undefined);
		const cachedRequest = { ...request, requestId: randomUUID() };
		const finished = Promise.withResolvers<StudioBuildJob>();
		const stop = jobs.subscribe(({ job }) => {
			if (job.request.requestId === cachedRequest.requestId && isBuildTerminal(job.state)) finished.resolve(job);
		});
		await jobs.admit(cachedRequest);
		const cached = await finished.promise; stop();
		assert.equal(cached.state, 'completed', cached.error);
		assert.equal(cached.artifact, result.artifact);
		if (directory === 'workspace') assert.deepEqual(cached.project, result.project);
		else {
			assert.notEqual(cached.project.cartridge.id, result.project.cartridge.id);
			assert.notEqual(cached.project.system.id, result.project.system.id);
			assert.equal(cached.project.cartridge.projectRoot, result.project.cartridge.projectRoot);
		}
	}
	// An admitted selector is not required to be another directory or socket.
	const alias = 'cpu_soak_alias', contextId = randomUUID();
	const contexts = new DatabaseSync(join(root, 'independent-admission', 'source-contexts.sqlite'));
	try {
		contexts.prepare('INSERT INTO source_contexts(id, project_root) VALUES (?, ?)').run(contextId, result.project.cartridge.projectRoot);
		contexts.prepare('INSERT INTO cartridge_selections(target, context_id) VALUES (?, ?)').run(alias, contextId);
	} finally { contexts.close(); }
	assert.ok((await jobs.projects.targets()).includes(alias));
	const aliasRequest = { ...request, requestId: randomUUID(), target: alias };
	const aliasDone = Promise.withResolvers<StudioBuildJob>();
	const stopAlias = jobs.subscribe(({ job }) => {
		if (job.request.requestId === aliasRequest.requestId && isBuildTerminal(job.state)) aliasDone.resolve(job);
	});
	await jobs.admit(aliasRequest);
	const aliased = await aliasDone.promise; stopAlias();
	assert.equal(aliased.state, 'completed', aliased.error);
	assert.equal(aliased.project.cartridge.id, contextId);
	const aliasArtifact = await jobs.artifacts.read(aliased.artifact!);
	assert.equal(aliasArtifact.recipe.projectRoot, result.project.cartridge.projectRoot);
	console.log('artifact', result.artifact, 'system outputs', system.outputs.length, 'cart outputs', artifact.outputs.length);
});

test('existing server exposes the same live jobs to HTTP and MCP without a browser or account', { timeout: 120000 }, async t => {
	const { spawn } = await import('node:child_process');
	const { once } = await import('node:events');
	const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
	const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
	const { setTimeout: delay } = await import('node:timers/promises');
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-http-'));
	const child = spawn(process.execPath, ['scripts/serve-dist.mjs', '--host', '127.0.0.1', '--port', '0', '--build-store', root], { env: { ...process.env, XDG_CONFIG_HOME: testConfig }, stdio: ['ignore', 'pipe', 'pipe'] });
	const exit = once(child, 'exit');
	afterTest(t, async () => { child.kill(); await exit; await rm(root, { recursive: true, force: true }); });
	let log = '';
	const address = await new Promise<string>((resolve, reject) => {
		child.stderr.on('data', bytes => { log += bytes; });
		child.on('exit', code => reject(new Error(`Server ${code}: ${log}`)));
		child.stdout.on('data', bytes => { log += bytes; const match = /https:\/\/localhost:\d+/.exec(log); if (match) resolve(match[0].replace('localhost', '127.0.0.1')); });
	});
	assert.equal((await fetch(`${address}/__bmsx__/builds`)).status, 401);
	const { workspaceToken, workspaceRoot } = await (await fetch(`${address}/__bmsx__/session`, { headers: { 'X-BMSX-Client': 'studio' } })).json();
	assert.equal(workspaceRoot, await realpath(process.cwd()), 'the server publishes its workspace identity without a browser or account');
	const headers = { Authorization: `Bearer ${workspaceToken}`, 'Content-Type': 'application/json' };
	assert.equal((await fetch(`${address}/__bmsx__/mcp`, { method: 'POST' })).status, 401);
	assert.equal((await fetch(`${address}/__bmsx__/mcp`, { method: 'POST', headers: { ...headers, Origin: 'https://untrusted.example' } })).status, 403);
	const request: StudioBuildRequest = { requestId: randomUUID(), target: 'cpu_soak', debug: true, optLevel: 0 };
	const url = `${address}/__bmsx__/builds/jobs/${request.requestId}`;
	const accepted = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(request) });
	assert.equal(accepted.status, 200); await accepted.body!.cancel(); // Observer discards the acknowledgement; it owns no job lifetime.
	const client = new Client({ name: 'build-probe', version: '1.0.0' });
	const transport = new StreamableHTTPClientTransport(new URL(`${address}/__bmsx__/mcp`), { requestInit: { headers } });
	await client.connect(transport);
	const duplicate = await client.callTool({ name: 'studio_build_cart', arguments: request });
	assert.notEqual(duplicate.isError, true, JSON.stringify(duplicate));
	await transport.terminateSession(); await client.close(); // Work continues without an MCP subscriber too.
	let job: StudioBuildJob;
	do { await delay(100); job = await (await fetch(url, { headers })).json(); } while (!isBuildTerminal(job.state));
	assert.equal(job.state, 'completed', job.error);
	const snapshot = await (await fetch(`${address}/__bmsx__/builds`, { headers })).json();
	assert.equal(snapshot.jobs.length, 1);
	const artifact = await (await fetch(`${address}/__bmsx__/builds/artifacts/${job.artifact}`, { headers })).json();
	const system = await (await fetch(`${address}/__bmsx__/builds/artifacts/${artifact.systemId}`, { headers })).json();
	for (const unit of [system, artifact]) for (const output of unit.outputs) {
		const media = await fetch(`${address}/__bmsx__/builds/artifacts/${unit.id}/${output.file}`, { headers });
		assert.equal(media.status, 200); assert.ok((await media.arrayBuffer()).byteLength > 0);
	}
	const malformed = await fetch(`${address}/__bmsx__/builds/jobs/${randomUUID()}`, { method: 'PUT', headers, body: JSON.stringify({ ...request, target: '../outside' }) });
	assert.equal(malformed.status, 400);
});

test('a build waiting for collection remains queued and can be cancelled without starting a producer', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-collection-wait-'));
	const projects = new WorkspaceProjects(process.cwd(), join(root, 'workspace'));
	const jobs = await StudioBuildJobs.open(process.cwd(), root, projects);
	const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
	const collection = withArtifactStoreLock(root, 'exclusive', async () => { entered.resolve(); await release.promise; });
	afterTest(t, async () => { release.resolve(); await collection; await jobs.close(); await projects.close(); await rm(root, { recursive: true, force: true }); });
	await entered.promise;
	const request = { requestId: randomUUID(), target: 'cpu_soak', debug: true, optLevel: 0 as const };
	const states: string[] = [], stop = jobs.subscribe(({ job }) => states.push(job.state));
	await jobs.admit(request);
	assert.equal((await jobs.cancel(request.requestId)).state, 'cancelled');
	release.resolve(); await collection; stop();
	assert.deepEqual(states, ['queued', 'cancelled']);
});
