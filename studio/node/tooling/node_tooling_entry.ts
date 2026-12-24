import { NodeProgramCheckEngine } from '../program_check';
import { randomUUID } from 'node:crypto';
import { decodeImage, encodePngImage } from 'bmsx-hosts/node/headless/screenshot';
import { runCpuProfile } from './profile_runner';
import { runGuestTests } from './test_runner';
import { Worker } from 'node:worker_threads';
import { NodeGraphLayoutEngine } from '../graph_layout';
import * as path from 'node:path';

import { prepareWorkbenchRuntime } from '../../workbench/machine_runtime';
import { runWorkbenchHostFrame } from '../../workbench/host_frame';
import { IdeMicrotaskQueue } from '../../common/microtask_queue';
import { HeadlessClipboard } from 'bmsx-hosts/node/headless/clipboard';
import { HEADLESS_DEFAULT_FRAME_INTERVAL_MS } from 'bmsx-hosts/node/headless/frame_loop';
import { createHeadlessFrames, createHeadlessMachine, headlessControlCaptureDirectory, serveHeadlessControl } from 'bmsx-hosts/node/headless/host';
import { HostControlSession } from 'bmsx-hosts/node/headless/control_session';
import { RemoteInput } from 'bmsx-hosts/common/input/remote_input';
import { MemoryStorage } from '../../workspace/memory_storage';
import { WorkbenchPreferences } from '../../workbench/services/preferences/preferences';
import { shutdownWorkspaceStorage } from '../../workbench/workspace/storage';
import { readToolingMedia } from './media';
import { NODE_TOOLING_HELP, parseNodeToolingOptions } from './node_tooling_options';
import { DiskWorkspaceRecordProvider } from '../workspace_records';
import { WorkspaceProjects } from '../workspace/projects';
import type { StudioSourceContext } from '../../common/studio_projects';
import { createLoadedProjectSourceCatalog, type RuntimeSourceBindings } from '../../runtime/sources';


async function main(): Promise<void> {
	const command = parseNodeToolingOptions(process.argv.slice(2), HEADLESS_DEFAULT_FRAME_INTERVAL_MS);
	if (command.kind === 'help') {
		console.log(NODE_TOOLING_HELP);
		return;
	}
	const { options, tooling } = command;
	console.log(`[tooling] Loading ROM: ${options.romPath}`);
	console.log(`[tooling] Loading system ROM: ${options.systemRomPath}`);
	const media = await readToolingMedia(options);
	if (tooling.kind === 'test') return runGuestTests(media, options, tooling);
	if (tooling.kind === 'profile') return runCpuProfile(media, options);
	const { clock, frames, stepped } = createHeadlessFrames(options.mode, options.frameIntervalMs, false);
	const machine = createHeadlessMachine(media.system.bytes, media.cartridge!.bytes, clock, true);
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
}

main().then(() => process.exit(0), error => {
	console.error('[tooling] Fatal error:', error);
	process.exit(1);
});
