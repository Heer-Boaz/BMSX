import { mkdir, readFile, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { createLoadedProjectSourceCatalog } from '../../../../ide/runtime/sources';
import { WorkspaceProjects } from '../../../../hosts/node/workspace/projects';
import type { StudioSourceContext } from '../../../../hosts/common/studio_projects';
import { ScenarioTestCollection } from '../../../../ide/testing/scenario/test_collection';
import { ScenarioResultService } from '../../../../ide/testing/scenario/result_service';
import { TestRun } from '../../../../ide/testing/run';
import type { TestBudgets } from '../../../../ide/testing/execution';
import { PSX_MACHINE_SPEC } from '../../../../machine/ts/spec/bmsx/model';
import { loadRomToolingMedia } from '../../../../toolchain/ts/rompack/media';
import { encodeScreenshotPng } from '../../../../hosts/node/headless/screenshot';
import { OffscreenMachine } from '../../../../hosts/common/offscreen_machine';

export type GuestTestMeasurement = {
	readonly name: string;
	readonly state: string;
	readonly bootCycles: number;
	readonly phaseCycles: number;
	readonly machineCycles: number;
	readonly logicalTicks: number;
};

/** The CLI and Studio drive the same isolated run owner, not separate guest protocols. */
export async function runGuestTests(systemRom: Uint8Array, cartridgeSlots: readonly [Uint8Array, Uint8Array | null], testPath: string, outputDir: string, ttlMs: number, caseName?: string, budgets?: TestBudgets): Promise<readonly GuestTestMeasurement[]> {
	const sourcePath = path.relative(process.cwd(), path.resolve(testPath)).split(path.sep).join('/');
	const source = await readFile(testPath, 'utf8');
	const media = await loadRomToolingMedia(systemRom, cartridgeSlots);
	const projects = new WorkspaceProjects(process.cwd(), path.join(process.cwd(), '.bmsx/studio'));
	let systemContext: StudioSourceContext, primaryContext: StudioSourceContext, companionContext: StudioSourceContext | null;
	try {
		[systemContext, primaryContext, companionContext] = await Promise.all([
			projects.resolveSource(media.system.index.projectRootPath),
			projects.resolveSource(media.cartridgeSlots[0]!.index.projectRootPath),
			media.cartridgeSlots[1] === null ? null : projects.resolveSource(media.cartridgeSlots[1].index.projectRootPath),
		]);
	} finally { await projects.close(); }
	const contexts = [{ admission: primaryContext, layer: media.cartridgeSlots[0]! }];
	if (companionContext !== null && companionContext.id !== primaryContext.id) {
		contexts.push({ admission: companionContext, layer: media.cartridgeSlots[1]! });
	}
	const catalog = createLoadedProjectSourceCatalog({ admission: systemContext, layer: media.system }, contexts);
	const collection = new ScenarioTestCollection(catalog);
	const module = collection.findModuleBySourcePath(primaryContext.id, sourcePath);
	collection.updateSource(module, source, 0);
	const cases = collection.resolveNode(module);
	const selected = caseName === undefined ? cases : cases.filter(test => test.caseName === caseName);
	if (selected.length === 0) throw new Error(`No test named '${caseName}' in '${sourcePath}'.`);
	const sources = selected.map(test => ({ test, source, sourceRevision: 0 }));
	const results = new ScenarioResultService();
	const result = results.beginRun(caseName === undefined ? module.id : selected[0].id, sources);
	const writes: Promise<void>[] = [];
	const measurements: GuestTestMeasurement[] = [];
	let captureIndex = 0;
	const run = new TestRun(result, { systemRom, cartridgeSlots,
		sourceContexts: [systemContext.id, primaryContext.id, companionContext === null ? null : companionContext.id],
		sourceSelection: { kind: 'packaged' },
		machineModel: PSX_MACHINE_SPEC, optLevel: 3 }, results,
		(systemRom, cartridgeSlots, model, input) => new OffscreenMachine(systemRom, cartridgeSlots, model, input), () => {}, budgets,
		(target, label) => {
			const frame = target.backend.latestPresentedFrame!;
			const png = encodeScreenshotPng(frame.width, frame.height, target.backend.borrowPresentedPixels());
			const output = path.join(outputDir, `frame_${String(++captureIndex).padStart(5, '0')}.png`);
			writes.push(mkdir(outputDir, { recursive: true }).then(() => writeFile(output, png)));
			console.log(`[test:capture] ${label}: ${output}`);
		}, undefined, execution => {
			const measurement: GuestTestMeasurement = {
				name: execution.result.test.caseName, state: execution.result.state,
				bootCycles: execution.bootCycles, phaseCycles: execution.phaseCycles,
				machineCycles: execution.target.runtime.machine.scheduler.nowCycles,
				logicalTicks: execution.target.runtime.frameScheduler.lastTickSequence,
			};
			measurements.push(measurement);
			console.log(`[test:cycles] ${JSON.stringify(measurement)}`);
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
		return measurements;
	} finally {
		run.dispose();
		catalog.dispose();
		await Promise.all(writes);
	}
}
