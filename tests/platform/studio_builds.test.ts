import { loadRomAssetList } from '../../toolchain/ts/rompack/loader';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BuildStoreLockedError } from '../../hosts/node/builds/errors';
import { StudioBuildJobs } from '../../hosts/node/builds/jobs';
import { WorkspaceProjects } from '../../hosts/node/workspace/projects';
import { compareBuildVersions, isBuildTerminal, type StudioBuildRequest, type StudioBuildJob } from '../../hosts/common/studio_builds';
import { BuildLedger } from '../../hosts/node/builds/ledger';
import { parseCartridgePackage, parseSystemRomImage } from '../../machine/ts/rompack/image';
import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { afterTest } from '../helpers/test_cleanup';

test('real worker builds, idempotent admission, cancellation and restart reconciliation', { timeout: 120000 }, async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-jobs-'));
	let projects = new WorkspaceProjects(process.cwd(), join(root, 'workspace'));
	let jobs = await StudioBuildJobs.open(process.cwd(), root, projects);
	afterTest(t, async () => { await jobs.close(); await projects.close(); await rm(root, { recursive: true, force: true }); });
	await assert.rejects(StudioBuildJobs.open(process.cwd(), root, projects), BuildStoreLockedError);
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
	assert.equal(artifact.system.name, 'bmsx-bios');
	assert.equal(artifact.cart!.name, request.target);
	assert.ok(result.project !== undefined);
	assert.notEqual(result.project.system.id, result.project.cartridge.id);
	assert.equal(result.project.system.projectRoot, artifact.system.recipe.projectRoot);
	assert.equal(result.project.cartridge.projectRoot, artifact.cart!.recipe.projectRoot);
	assert.deepEqual(artifact.system.outputs.map(output => output.file), ['system/bmsx-bios.debug.rom', 'system/bmsx-bios.debug.rom.studio']);
	assert.deepEqual(artifact.cart!.outputs.map(output => output.file), ['cpu_soak.debug.rom', 'cpu_soak.debug.rom.studio']);
	// The cart links against this BIOS: its constants name the BIOS Strings.
	const bios = readBlua32BiosImports(parseSystemRomImage(await readFile(join(jobs.artifacts.directory(artifact.id), artifact.system.outputs[0].file))).bytes);
	for (const unit of [artifact.system, artifact.cart!]) {
		assert.equal(unit.recipe.domain, unit === artifact.system ? 'system' : 'cart');
		assert.equal(unit.recipe.debug, request.debug); assert.equal(unit.recipe.optLevel, request.optLevel);
		for (const output of unit.outputs) {
			const bytes = await readFile(join(jobs.artifacts.directory(artifact.id), output.file));
			assert.equal(createHash('sha256').update(bytes).digest('hex'), output.digest);
			if (!output.file.endsWith('.rom')) continue;
			const files = await readFile(join(jobs.artifacts.directory(artifact.id), output.file + '.studio'));
			const { symbols } = await loadRomAssetList(bytes, unit === artifact.system ? 'system' : 'cart', files);
			const image = unit === artifact.system ? parseSystemRomImage(bytes) : parseCartridgePackage(bytes);
			assert.ok(image.header.blua32ImageByteCount > 0);
			assert.ok(image.header.blua32DiagnosticDirectoryOffset > 0, 'debug diagnostics are embedded, not standalone output files');
			const tooling = unit === artifact.system ? loadBlua32ToolingImage(image, SYSTEM_ROM_BASE, symbols)
				: loadBlua32ToolingImage(image, CART_ROM_BASE, symbols, bios.base);
			assert.notEqual(tooling!.symbols, null, 'Studio symbols match the published ROM');
		}
	}
	const cartridge = parseCartridgePackage(await readFile(join(jobs.artifacts.directory(artifact.id), artifact.cart!.outputs[0].file)));
	assert.deepEqual(cartridge.manifest, { title: 'CPU Soak', hardware: [{ type: 'rom' }] });
	assert.equal((await jobs.admit(reordered)).artifact, result.artifact);
	const interrupted = { ...request, requestId: randomUUID(), target: 'studio_test' };
	await jobs.admit(interrupted);
	assert.equal((await jobs.cancel(interrupted.requestId)).state, 'cancelled');
	await jobs.close(); await projects.close();
	// Startup reconciles the durable publication intent against the actual commit, never re-executes it.
	const database = new DatabaseSync(join(root, 'jobs.sqlite'));
	database.prepare("UPDATE jobs SET state='publishing', record=json_set(record, '$.state', 'publishing') WHERE id=?").run(request.requestId);
	const lost = { ...first, request: { ...request, requestId: randomUUID() }, state: 'running' };
	database.prepare('INSERT INTO jobs VALUES (?, ?, ?, ?)').run(lost.request.requestId, lost.acceptedAt, lost.state, JSON.stringify(lost));
	database.close();
	projects = new WorkspaceProjects(process.cwd(), join(root, 'workspace'));
	jobs = await StudioBuildJobs.open(process.cwd(), root, projects);
	assert.equal((await jobs.get(request.requestId))!.state, 'completed');
	assert.ok(compareBuildVersions(jobs.get(request.requestId)!.version, result.version) > 0);
	assert.equal((await jobs.get(lost.request.requestId))!.state, 'interrupted');
	// Context admission is durable workspace state, not the artifact's cache key.
	// Two separate admissions of the same configuration can reuse the same bytes.
	for (const directory of ['workspace', 'independent-admission']) {
		await jobs.close(); await projects.close();
		projects = new WorkspaceProjects(process.cwd(), join(root, directory));
		jobs = await StudioBuildJobs.open(process.cwd(), root, projects);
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
			assert.notEqual(cached.project!.cartridge.id, result.project.cartridge.id);
			assert.notEqual(cached.project!.system.id, result.project.system.id);
			assert.equal(cached.project!.cartridge.projectRoot, result.project.cartridge.projectRoot);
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
	assert.equal(aliased.project!.cartridge.id, contextId);
	const aliasArtifact = await jobs.artifacts.read(aliased.artifact!);
	assert.equal(aliasArtifact.cart!.recipe.projectRoot, result.project.cartridge.projectRoot);
	console.log('artifact', result.artifact, 'system outputs', artifact.system.outputs.length, 'cart outputs', artifact.cart!.outputs.length);
});

test('ledger upgrades existing receipts and orders lifetimes without persisting progress ticks', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-ledger-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const request: StudioBuildRequest = { requestId: randomUUID(), target: 'cpu_soak', debug: true, optLevel: 0 };
	const legacy = { request, state: 'running', phase: 'Compile', acceptedAt: 1, updatedAt: 2 };
	const database = new DatabaseSync(join(root, 'jobs.sqlite'));
	database.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY, accepted_at INTEGER NOT NULL, state TEXT NOT NULL, record TEXT NOT NULL)');
	database.prepare('INSERT INTO jobs VALUES(?, ?, ?, ?)').run(request.requestId, legacy.acceptedAt, legacy.state, JSON.stringify(legacy));
	database.close();
	const original = await BuildLedger.open(root);
	const migrated = original.read(request.requestId)!;
	assert.deepEqual(migrated.request, request);
	assert.equal(migrated.state, legacy.state);
	assert.equal(migrated.artifactAvailable, false);
	assert.deepEqual(migrated.version, { generation: 0, sequence: 0 });
	const observedProgress = { generation: original.generation, sequence: 100 };
	original.close();
	const projects = new WorkspaceProjects(process.cwd(), join(root, 'workspace'));
	const restarted = await StudioBuildJobs.open(process.cwd(), root, projects);
	try {
		const recovered = restarted.get(request.requestId)!;
		assert.equal(recovered.state, 'interrupted');
		assert.ok(compareBuildVersions(recovered.version, observedProgress) > 0);
	} finally { await restarted.close(); await projects.close(); }
});

test('existing server exposes the same durable jobs to HTTP and MCP without a browser or account', { timeout: 120000 }, async t => {
	const { spawn } = await import('node:child_process');
	const { once } = await import('node:events');
	const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
	const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
	const { setTimeout: delay } = await import('node:timers/promises');
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-http-'));
	const child = spawn(process.execPath, ['scripts/serve-dist.mjs', '--host', '127.0.0.1', '--port', '0', '--build-store', root], { stdio: ['ignore', 'pipe', 'pipe'] });
	const exit = once(child, 'exit');
	afterTest(t, async () => { child.kill(); await exit; await rm(root, { recursive: true, force: true }); });
	let log = '';
	const address = await new Promise<string>((resolve, reject) => {
		child.stderr.on('data', bytes => { log += bytes; });
		child.on('exit', code => reject(new Error(`Server ${code}: ${log}`)));
		child.stdout.on('data', bytes => { log += bytes; const match = /http:\/\/localhost:\d+/.exec(log); if (match) resolve(match[0].replace('localhost', '127.0.0.1')); });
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
	for (const unit of [artifact.system, artifact.cart]) for (const output of unit.outputs) {
		const media = await fetch(`${address}/__bmsx__/builds/artifacts/${job.artifact}/${output.file}`, { headers });
		assert.equal(media.status, 200); assert.ok((await media.arrayBuffer()).byteLength > 0);
	}
	const malformed = await fetch(`${address}/__bmsx__/builds/jobs/${randomUUID()}`, { method: 'PUT', headers, body: JSON.stringify({ ...request, target: '../outside' }) });
	assert.equal(malformed.status, 400);
});

test('a second server reports the locked build store without a stack trace', { timeout: 30000 }, async t => {
	const { spawn } = await import('node:child_process');
	const { once } = await import('node:events');
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-locked-'));
	const owner = await BuildLedger.open(root);
	const child = spawn(process.execPath, ['scripts/serve-dist.mjs', '--host', '127.0.0.1', '--port', '0',
		'--build-store', root, '--project-state', join(root, 'workspace')], { stdio: ['ignore', 'ignore', 'pipe'] });
	const closed = once(child, 'close');
	afterTest(t, async () => { child.kill('SIGKILL'); await closed; owner.close(); await rm(root, { recursive: true, force: true }); });
	let log = '';
	child.stderr.on('data', bytes => { log += bytes; });
	const [code] = await closed;
	assert.equal(code, 1, log);
	assert.ok(log.includes(join(root, 'jobs.sqlite')), log); // Names what to look for; the wording is not the contract.
	assert.doesNotMatch(log, /^\s+at /m);
});

test('a killed server releases ledger ownership and interrupts, rather than replays, its admitted job', { timeout: 30000 }, async t => {
	const { spawn } = await import('node:child_process');
	const { once } = await import('node:events');
	const { resolve } = await import('node:path');
	const { pathToFileURL } = await import('node:url');
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-killed-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const request: StudioBuildRequest = { requestId: randomUUID(), target: 'cpu_soak', debug: true, optLevel: 2 };
	const program = `import { StudioBuildJobs } from ${JSON.stringify(pathToFileURL(resolve('hosts/node/builds/jobs.ts')).href)};
        import { WorkspaceProjects } from ${JSON.stringify(pathToFileURL(resolve('hosts/node/workspace/projects.ts')).href)};
		const jobs = await StudioBuildJobs.open(${JSON.stringify(process.cwd())}, ${JSON.stringify(root)}, new WorkspaceProjects(${JSON.stringify(process.cwd())}, ${JSON.stringify(join(root, 'workspace'))}));
		jobs.subscribe(({job}) => { if(job.state === 'running') process.send('admitted'); });
		await jobs.admit(${JSON.stringify(request)});`;
	const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', program], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
	const closed = once(child, 'exit'); afterTest(t, async () => { child.kill('SIGKILL'); await closed; });
	await once(child, 'message'); child.kill('SIGKILL'); await closed;
	const projects = new WorkspaceProjects(process.cwd(), join(root, 'workspace'));
	const replacement = await StudioBuildJobs.open(process.cwd(), root, projects);
	try {
		assert.equal(replacement.get(request.requestId)!.state, 'interrupted');
		assert.equal((await replacement.admit(request)).state, 'interrupted');
		assert.equal(replacement.snapshot().jobs.length, 1);
	} finally { await replacement.close(); await projects.close(); }
});
