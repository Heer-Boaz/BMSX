import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { isBuildTerminal, type StudioBuildJob } from '../common/studio_builds';
import { StudioBuildJobs } from '../node/builds/jobs';
import { WorkspaceProjects } from '../node/workspace/projects';

test('Studio runs the cart’s npm script and opens only its latest successful export', { timeout: 30000 }, async t => {
	const root = await mkdtemp(join(tmpdir(), 'studio game-'));
	const projects = new WorkspaceProjects(root, join(root, '.bmsx/studio'), true);
	const builds = new StudioBuildJobs(projects, join(root, 'dist'));
	t.after(async () => {
		await builds.close();
		await projects.close();
		await rm(root, { recursive: true, force: true });
	});
	await mkdir(join(root, 'res/manifest'), { recursive: true });
	await writeFile(join(root, 'res/manifest/manifest.rommanifest'), 'shortname: "2025"\n');
	await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: { build: 'node build.mjs' } }));
	await writeFile(join(root, 'build.mjs'), `
		import { mkdirSync, writeFileSync } from 'node:fs';
		console.log('cart script:', ...process.argv.slice(2));
		for (const name of ['dist/2025.debug', 'dist/system/bmsx-bios.debug']) {
			mkdirSync(name + '.d', { recursive: true });
			writeFileSync(name + '.rom', 'game');
			writeFileSync(name + '.d/index.bin', 'index');
		}
	`);
	const request = () => ({ requestId: randomUUID(), target: '2025', debug: true, optLevel: 2 as const });
	const run = async () => {
		const input = request();
		const result = Promise.withResolvers<StudioBuildJob>();
		const stop = builds.subscribe(({ job }) => {
			if (job.request.requestId === input.requestId && isBuildTerminal(job.state)) result.resolve(job);
		});
		try { await builds.admit(input); return await result.promise; }
		finally { stop(); }
	};

	assert.deepEqual(await projects.targets(), ['2025']);
	const first = await run(), id = first.request.requestId;
	assert.equal(first.project.cartridge.id, (await projects.resolveSource('')).id);
	assert.match(builds.log(id), /cart script: --debug -O2/);
	assert.deepEqual(first.output, { cartridge: '2025.debug.rom', system: 'system/bmsx-bios.debug.rom' });
	const second = await run();
	assert.equal(builds.get(id)!.output, undefined);
	assert.deepEqual(second.output, first.output);
	await writeFile(join(root, 'build.mjs'), "console.error('invalid level'); process.exitCode = 1;");
	const failed = await run();
	assert.equal(failed.state, 'failed');
	assert.match(builds.log(failed.request.requestId), /invalid level/);
	assert.deepEqual(builds.get(second.request.requestId)!.output, first.output);

	// Killing npm alone would leave this subprocess running and holding the log pipe.
	await writeFile(join(root, 'build.mjs'), "console.log('started child'); setTimeout(() => {}, 10000);");
	const active = await builds.admit(request());
	while (!builds.log(active.request.requestId).includes('started child')) await delay(20, undefined, { signal: t.signal });
	const queued = await builds.admit(request());
	assert.equal((await builds.cancel(queued.request.requestId)).state, 'cancelled');
	assert.equal((await builds.cancel(active.request.requestId)).state, 'cancelled');
	assert.equal(await readFile(join(root, 'dist/2025.debug.rom'), 'utf8'), 'game');
});
