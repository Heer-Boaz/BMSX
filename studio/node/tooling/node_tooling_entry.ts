import { NodeProgramCheckEngine } from '../program_check';
import { randomUUID } from 'node:crypto';
import { decodeImage, encodePngImage } from '../../../hosts/node/headless/screenshot';
import { runGuestTests } from './test_runner';
import { Worker } from 'node:worker_threads';
import { NodeGraphLayoutEngine } from '../graph_layout';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { prepareWorkbenchRuntime } from '../../workbench/machine_runtime';
import { runWorkbenchHostFrame } from '../../workbench/host_frame';
import { IdeMicrotaskQueue } from '../../common/microtask_queue';
import { HeadlessClipboard } from '../../../hosts/node/headless/clipboard';
import { HEADLESS_DEFAULT_FRAME_INTERVAL_MS } from '../../../hosts/node/headless/frame_loop';
import { bootHeadlessMachine, createHeadlessFrames, createHeadlessMachine, headlessControlCaptureDirectory, playHeadless,
	playHeadlessTimeline, serveHeadlessControl, type HeadlessFrame } from '../../../hosts/node/headless/host';
import { captureDirectoryFor } from '../../../hosts/node/headless/options';
import { HostControlSession } from '../../../hosts/node/headless/control_session';
import { RemoteInput } from '../../../hosts/common/input/remote_input';
import { MemoryStorage } from '../../workspace/memory_storage';
import { WorkbenchPreferences } from '../../workbench/services/preferences/preferences';
import { shutdownWorkspaceStorage } from '../../workbench/workspace/storage';
import { CpuProfilerSession, formatCpuProfilerReport } from '../../../scripts/bootrom/cpu_profiler';
import { loadBlua32ToolingImage } from '../../../toolchain/ts/rompack/blua32_media';
import { readExportedRomBuildFiles } from 'cartlib/tools/resources';
import { RomArtifactStore } from '../../../scripts/rompacker/artifacts';
import { loadRomToolingMedia } from 'cartlib/tools/media';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { runCpuProfileHostFrame } from '../../../scripts/bootrom/platforms/cpu_profile_frame';
import { NODE_TOOLING_HELP, parseNodeToolingOptions } from './node_tooling_options';
import { DiskWorkspaceRecordProvider } from '../workspace_records';
import { WorkspaceProjects } from '../workspace/projects';
import type { StudioSourceContext } from '../../common/studio_projects';
import { createLoadedProjectSourceCatalog, type RuntimeSourceBindings } from '../../runtime/sources';

declare const BMSX_BOOTROM_DEBUG: boolean;

async function main(): Promise<void> {
	const command = parseNodeToolingOptions(process.argv.slice(2), BMSX_BOOTROM_DEBUG, HEADLESS_DEFAULT_FRAME_INTERVAL_MS);
	if (command.kind === 'help') {
		console.log(NODE_TOOLING_HELP);
		return;
	}
	const { options, tooling } = command;
	console.log(`[tooling] Loading ROM: ${options.romPath}`);
	console.log(`[tooling] Loading system ROM: ${options.systemRomPath}`);
	const [systemRom, cartridgeRom] = await Promise.all([fs.readFile(options.systemRomPath), fs.readFile(options.romPath)]);
	const media = await loadRomToolingMedia(systemRom, cartridgeRom,
		await readExportedRomBuildFiles(new RomArtifactStore(), options.systemRomPath, options.romPath));
	if (tooling.kind === 'test') {
		await runGuestTests(media, tooling.path, captureDirectoryFor(options, tooling.path), options.ttlMs === 0 ? 60_000 : options.ttlMs, tooling.caseName);
		return;
	}
	const { clock, frames, stepped } = createHeadlessFrames(options.mode, options.frameIntervalMs, false);
	const machine = createHeadlessMachine(systemRom, cartridgeRom, clock);
	if (tooling.kind === 'studio') {
		const projects = new WorkspaceProjects(tooling.workspaceRoot, path.join(tooling.workspaceRoot, '.bmsx/studio'));
		let context: StudioSourceContext | null;
		let sourceBindings: RuntimeSourceBindings;
		try {
			const cartridgeLayer = media.cartridge;
			context = cartridgeLayer === null ? null : await projects.resolveSource(cartridgeLayer.index.projectRootPath);
			const catalog = createLoadedProjectSourceCatalog(media.system, context === null ? [] : [{ admission: context, layer: cartridgeLayer! }]);
			sourceBindings = { catalog, cartridgeContextId: context === null ? null : context.id };
		} finally { await projects.close(); }
		const clipboard = new HeadlessClipboard();
		const ide = await prepareWorkbenchRuntime(
			media, machine.runtime, machine.presenter, machine.presentation, encodePngImage, decodeImage, machine.videoOutput,
			new WorkbenchPreferences(new MemoryStorage()), machine.input, machine.audioOutput,
			machine.runtimeTasks, machine.execution, machine.rewind, machine.hostOverlayMenu,
			new MemoryStorage(), context, sourceBindings, randomUUID(), new DiskWorkspaceRecordProvider(tooling.workspaceRoot), clock,
			clipboard, new IdeMicrotaskQueue(), machine.logOutput,
			() => new NodeGraphLayoutEngine(new Worker(path.join(__dirname, 'graph-layout.node-worker.cjs'))),
			() => new NodeProgramCheckEngine(new Worker(path.join(__dirname, 'program-check.node-worker.cjs'))),
		);
		machine.systemOutput.flush(machine.runtime, machine.logOutput);
		machine.audioOutput.device.select(machine.audioOutput);
		const captureDirectory = await headlessControlCaptureDirectory();
		const control = new HostControlSession(new RemoteInput(machine.input, clock, machine.input.dispatchEditingKey.bind(machine.input),
			event => ide.editor.dispatchPointer(event), event => ide.editor.dispatchWheel(event)), machine.videoBackend, captureDirectory, clipboard);
		try {
			await serveHeadlessControl(machine, clock, frames, stepped, tooling.port, options.ttlMs, control,
				currentTime => runWorkbenchHostFrame(machine.frameSession, machine.runtime, machine.presenter, machine.input, machine.audioOutput,
					machine.systemOutput, machine.logOutput, ide, machine.presentation, machine.hostOverlayMenu, currentTime), captureDirectory);
		} finally {
			await shutdownWorkspaceStorage();
		}
		return;
	}
	const profile = new CpuProfilerSession({
		system: loadBlua32ToolingImage(media.system, SYSTEM_ROM_BASE, media.system.index.symbols),
		cartridge: media.cartridge === null ? null : loadBlua32ToolingImage(media.cartridge, CART_ROM_BASE, media.cartridge.index.symbols,
			readBlua32BiosImports(media.system.bytes).base),
	});
	bootHeadlessMachine(machine);
	const frame: HeadlessFrame = currentTime => runCpuProfileHostFrame(machine.frameSession, machine.runtime, machine.presenter, machine.input,
		machine.audioOutput, machine.systemOutput, machine.logOutput, machine.presentation, machine.hostOverlayMenu, profile, currentTime);
	try {
		if (options.mode.kind === 'timeline') await playHeadlessTimeline(machine, clock, frames, options, options.mode.path, frame);
		else await playHeadless(machine, clock, frames, options.ttlMs, frame);
	} finally {
		console.log('[tooling] Fantasy CPU profiler report:');
		console.log(formatCpuProfilerReport(profile.snapshot(), { topPaths: 60, topFunctions: 60 }));
	}
}

main().then(() => process.exit(0), error => {
	console.error('[tooling] Fatal error:', error);
	process.exit(1);
});
