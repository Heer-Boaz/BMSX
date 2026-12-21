import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { createLoadedProjectSourceCatalog } from '../../runtime/sources';
import { stripProjectRootPrefix } from '../../workspace/path';
import { captureFixtureMedia } from '../../testing/fixture_media';
import { WorkspaceRecords } from '../../workspace/records';
import { discoverWorkspaceSources } from '../../workspace/workspace';
import { DiskWorkspaceRecordProvider } from '../workspace_records';
import { WorkspaceProjects } from '../workspace/projects';
import type { StudioSourceContext } from '../../common/studio_projects';
import { ScenarioTestCollection } from '../../testing/scenario/test_collection';
import { ScenarioResultService } from '../../testing/scenario/result_service';
import { TestRun } from '../../testing/run';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import type { RomToolingMedia } from 'cartlib/tools/media';
import { captureDirectoryFor, type HeadlessOptions } from 'bmsx-hosts/node/headless/options';
import type { NodeToolingMode } from './node_tooling_options';
import { encodeScreenshotPng } from 'bmsx-hosts/node/headless/screenshot';
import { OffscreenMachine } from '../../common/offscreen_machine';

/** The CLI and Studio drive the same isolated run owner, not separate guest protocols. */
export async function runGuestTests(media: RomToolingMedia, options: HeadlessOptions, test: Extract<NodeToolingMode, { kind: 'test' }>): Promise<void> {
	const { path: testPath, caseName } = test;
	const outputDir = captureDirectoryFor(options, testPath);
	const ttlMs = options.ttlMs === 0 ? 60_000 : options.ttlMs;
	const workspacePath = path.relative(process.cwd(), path.resolve(testPath)).split(path.sep).join('/');
	const projects = new WorkspaceProjects(process.cwd(), path.join(process.cwd(), '.bmsx/studio'));
	let cartridgeContext: StudioSourceContext;
	try { cartridgeContext = await projects.resolveSource(media.cartridge!.index.projectRootPath); }
	finally { await projects.close(); }
	const catalog = createLoadedProjectSourceCatalog(media.system, [{ admission: cartridgeContext, layer: media.cartridge! }]);
	const records = new WorkspaceRecords(new DiskWorkspaceRecordProvider(process.cwd()));
	try { await discoverWorkspaceSources(catalog, records); }
	finally { await records.close(); }
	const context = catalog.getContext(cartridgeContext.id);
	const collection = new ScenarioTestCollection(catalog);
	const sourcePath = stripProjectRootPrefix(workspacePath, cartridgeContext.projectRoot);
	const module = collection.findModuleBySourcePath(cartridgeContext.id, sourcePath);
	const source = context.luaSources.path2lua[sourcePath].src;
	collection.updateSource(module, source, 0);
	const cases = collection.resolveNode(module);
	const selected = caseName === undefined ? cases : cases.filter(test => test.caseName === caseName);
	if (selected.length === 0) throw new Error(`No test named '${caseName}' in '${sourcePath}'.`);
	const sources = selected.map(test => ({ test, source, sourceRevision: 0 }));
	const results = new ScenarioResultService();
	const result = results.beginRun(caseName === undefined ? module.id : selected[0].id, sources);
	const writes: Promise<void>[] = [];
	let captureIndex = 0;
	const run = new TestRun(result, captureFixtureMedia(media.system, context, PSX_MACHINE_SPEC), results, catalog,
		(systemRom, cartridgeRom, model, input) => new OffscreenMachine(systemRom, cartridgeRom, model, input), () => {}, undefined,
		(target, label) => {
			const frame = target.backend.latestPresentedFrame!;
			const png = encodeScreenshotPng(frame.width, frame.height, target.backend.borrowPresentedPixels());
			const output = path.join(outputDir, `frame_${String(++captureIndex).padStart(5, '0')}.png`);
			writes.push(mkdir(outputDir, { recursive: true }).then(() => writeFile(output, png)));
			console.log(`[test:capture] ${label}: ${output}`);
		});
	const started = performance.now();
	try {
		await run.prepare();
		while (run.active) {
			if (writes.length > 0) {
				await Promise.all(writes);
				writes.length = 0;
			}
			run.advance();
			if (performance.now() - started >= ttlMs) {
				run.cancel();
				throw new Error(`Test run exceeded its ${ttlMs} ms wall-clock budget.`);
			}
			await setImmediate();
		}
		for (const item of result.items) {
			console.log(`[test] ${item.test.caseName}: ${item.state}`);
			for (let index = 0; index < item.logs.length; index += 1) console.log(`[test:log] ${item.logs.at(index).text}`);
			for (const failure of item.failures) console.error(`[test:${failure.phase}] ${failure.message}\n${failure.stackTrace}`);
		}
		await Promise.all(writes);
		if (result.state !== 'passed') throw new Error(`${result.failedCount} failed, ${result.passedCount} passed, ${result.skippedCount} skipped`);
	} finally {
		run.dispose();
		catalog.dispose();
		await Promise.all(writes);
	}
}
