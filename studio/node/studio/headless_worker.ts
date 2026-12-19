import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { NodeProgramCheckEngine } from '../program_check';
import { WorkbenchPreferences } from '../../workbench/services/preferences/preferences';
import { readFile } from 'node:fs/promises';
import { parentPort, workerData, Worker } from 'node:worker_threads';
import { HostFrameRunResult } from '../../../hosts/common/host_frame';
import { RemoteInput } from '../../../hosts/common/input/remote_input';
import type { StudioHeadlessCloseResult } from '../../common/studio_tools';
import { RealtimeHeadlessClock } from '../../../hosts/node/headless/clock';
import { createHeadlessMachine } from '../../../hosts/node/headless/host';
import { HEADLESS_DEFAULT_FRAME_INTERVAL_MS, RealtimeHeadlessFrameLoop } from '../../../hosts/node/headless/frame_loop';
import { capturePresentedImage, decodeImage, encodePngImage } from '../../../hosts/node/headless/screenshot';
import { HeadlessClipboard } from '../../../hosts/node/headless/clipboard';
import { CART_RESOURCES_FILE } from 'cartlib/tools/resources';
import { loadRomToolingMedia } from 'cartlib/tools/media';
import { IdeMicrotaskQueue } from '../../common/microtask_queue';
import { editorTextModelService } from '../../editor/model/model_service';
import { createLoadedProjectSourceCatalog } from '../../runtime/sources';
import type { WorkspaceSourceCatalog } from '../../workspace/source_catalog';
import { MemoryStorage } from '../../workspace/memory_storage';
import { prepareWorkbenchRuntime } from '../../workbench/machine_runtime';
import { disposeShortcutHandlers } from '../../workbench/mode';
import type { RuntimeIdeState } from '../../workbench/state';
import { shutdownWorkspaceStorage } from '../../workbench/workspace/storage';
import { runWorkbenchHostFrame } from '../../workbench/host_frame';
import { NodeGraphLayoutEngine } from '../graph_layout';
import { StudioUiService } from '../../workbench/services/assistant/ui_tools';
import { StudioToolRequests } from '../../workbench/services/assistant/tool_requests';
import type { HeadlessStudioOptions, HeadlessStudioReply, HeadlessStudioRequest } from './headless_protocol';
import { WorkerWorkspaceRecordProvider } from './workspace';

/** The ordinary workbench and compositor, hosted without a browser or desktop input. */
class HeadlessStudioRuntime {
	private readonly clock = new RealtimeHeadlessClock();
	private readonly machine;
	private workbench: RuntimeIdeState | undefined;
	private catalog: WorkspaceSourceCatalog | undefined;
	private ui: StudioUiService | undefined;
	private requests: StudioToolRequests | undefined;
	private frameLoop: { stop(): void } | undefined;
	private closing = false;
	private disposal: Promise<void> | undefined;

	public constructor(systemRom: Uint8Array, cartridgeRom: Uint8Array) {
		this.machine = createHeadlessMachine(systemRom, cartridgeRom, this.clock);
		this.machine.presenter.crt_postprocessing_enabled = false;
	}

	public async initialize(options: HeadlessStudioOptions, systemRom: Uint8Array,
		cartridgeRom: Uint8Array): Promise<void> {
		const build = dirname(options.cartridgeRomPath);
		const media = await loadRomToolingMedia(systemRom, cartridgeRom, {
			system: await readFile(join(dirname(options.systemRomPath), 'index.bin')),
			cartridge: await readFile(join(build, 'index.bin')),
			resources: existsSync(join(build, CART_RESOURCES_FILE)) ? await readFile(join(build, CART_RESOURCES_FILE)) : null,
		});
		const catalog = createLoadedProjectSourceCatalog(media.system, [{ admission: options.project.cartridge, layer: media.cartridge! }]);
		this.catalog = catalog;
		this.workbench = await prepareWorkbenchRuntime(media, this.machine.runtime, this.machine.presenter, this.machine.presentation,
			encodePngImage, decodeImage, this.machine.videoOutput, new WorkbenchPreferences(new MemoryStorage()), this.machine.input, this.machine.audioOutput, this.machine.runtimeTasks, this.machine.execution,
			this.machine.rewind, this.machine.hostOverlayMenu, new MemoryStorage(), options.project.cartridge, { catalog,
				cartridgeContextId: options.project.cartridge.id },
			options.recoveryIdentity, new WorkerWorkspaceRecordProvider(parentPort!), this.clock, new HeadlessClipboard(),
			new IdeMicrotaskQueue(), this.machine.logOutput,
			() => new NodeGraphLayoutEngine(new Worker(new URL('../../../studio/node/graph_layout_worker.cjs', import.meta.url))),
			() => new NodeProgramCheckEngine(new Worker(new URL('../../../studio/node/program_check_worker.mjs', import.meta.url))),
			undefined, undefined, 'installed');
		const editor = this.workbench.editor;
		this.ui = new StudioUiService(() => capturePresentedImage(this.machine.videoBackend), this.machine.presenter.canvasSize, this.machine.videoOutput,
			editorTextModelService, new RemoteInput(this.machine.input, this.clock, this.machine.input.dispatchEditingKey.bind(this.machine.input),
				event => editor.dispatchPointer(event), event => editor.dispatchWheel(event)));
		this.machine.systemOutput.flush(this.machine.runtime, this.machine.logOutput);
		this.requests = new StudioToolRequests(this.workbench.tools,
			{ sourceAccess: options.sourceAccess, reviewApproval: 'agent' }, this.ui);
		this.machine.runtime.frameScheduler.clearQueuedTime();
		this.machine.frameSession.currentTimeMs = this.clock.now();
		this.frameLoop = new RealtimeHeadlessFrameLoop(this.clock, HEADLESS_DEFAULT_FRAME_INTERVAL_MS).start(currentTime => {
			this.ui!.beforeFrame();
			const result = runWorkbenchHostFrame(this.machine.frameSession, this.machine.runtime, this.machine.presenter, this.machine.input, this.machine.audioOutput,
				this.machine.systemOutput, this.machine.logOutput, this.workbench!, this.machine.presentation, this.machine.hostOverlayMenu, currentTime);
			this.ui!.afterFrame(this.machine.presenter.presentationSequence);
			if (result === HostFrameRunResult.ExitRequested) void this.dispose(false).then(() => parentPort!.close());
		});
	}

	public async handle(message: HeadlessStudioRequest): Promise<void> {
		switch (message.type) {
			case 'execute': {
				if (this.closing) return;
				const result = await this.requests!.execute(message.request, message.operation);
				if (result !== undefined) this.reply({ type: 'result', request: message.request, result });
				break;
			}
			case 'cancel': this.requests!.cancel(message.request); break;
			case 'release': this.requests!.release(message.context); break;
			case 'close': {
				const dirty: { contextId: string; path: string }[] = [];
				for (const model of editorTextModelService.models) {
					if (model.dirty) dirty.push({ contextId: model.identity.contextId, path: model.identity.path });
				}
				if (dirty.length !== 0 && !message.discardUnsaved) {
					this.reply({ type: 'closed', request: message.request, result: { status: 'dirty', resources: dirty } });
					return;
				}
				await this.dispose(message.discardUnsaved);
				this.closed(message.request);
				break;
			}
			case 'shutdown':
				await this.dispose(false);
				this.closed(message.request);
		}
	}

	private closed(request: string): void {
		const result: StudioHeadlessCloseResult = { status: 'closed' };
		this.reply({ type: 'closed', request, result });
		parentPort!.close();
	}
	private reply(reply: HeadlessStudioReply): void { parentPort!.postMessage(reply); }

	public dispose(discardUnsaved: boolean): Promise<void> {
		if (this.disposal !== undefined) return this.disposal;
		this.closing = true;
		this.frameLoop?.stop();
		this.requests?.close(new Error('Headless Studio closed'));
		this.ui?.dispose();
		if (this.workbench !== undefined) disposeShortcutHandlers(this.workbench);
		this.disposal = (async () => {
			try { await this.workbench?.shutdown(); }
			finally {
				try {
					await this.machine.runtimeTasks.join();
					if (discardUnsaved) for (const model of editorTextModelService.models) if (model.dirty) model.revert();
				} finally {
					try {
						if (this.workbench !== undefined) await this.workbench.editor.shutdown();
						else await shutdownWorkspaceStorage();
					}
					finally {
						if (this.workbench === undefined) {
							editorTextModelService.clear();
							this.catalog?.dispose();
						}
						this.machine.input.dispose();
						this.machine.audioOutput.dispose();
						this.machine.presenter.dispose();
					}
				}
			}
		})();
		return this.disposal;
	}
}


async function main(): Promise<void> {
	const options: HeadlessStudioOptions = workerData;
	let studio: HeadlessStudioRuntime | undefined;
	try {
		const [systemRom, cartridgeRom] = await Promise.all([readFile(options.systemRomPath), readFile(options.cartridgeRomPath)]);
		studio = new HeadlessStudioRuntime(systemRom, cartridgeRom);
		await studio.initialize(options, systemRom, cartridgeRom);
		parentPort!.on('message', (message: HeadlessStudioRequest) => {
			void studio!.handle(message).catch(async error => {
				parentPort!.postMessage({ type: 'failed', error });
				try { await studio!.dispose(false); } finally { parentPort!.close(); }
			});
		});
		parentPort!.postMessage({ type: 'ready' });
	} catch (error) {
		parentPort!.postMessage({ type: 'failed', error });
		try { await studio?.dispose(false); } finally { parentPort!.close(); }
	}
}

void main();
