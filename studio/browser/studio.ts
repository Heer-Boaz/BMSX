import { WorkbenchPreferences } from '../workbench/services/preferences/preferences';
import { HttpWorkspaceBuilds } from './builds';
import { HttpWorkspaceProjects } from './projects';
import { resolveBrowserSourceContext } from './source_contexts';
import { openBrowserWorkspaceSession } from './workspace_session';
import { importWorkspaceFiles } from './file_import';
import { loadPublishedBuild, openPublishedBuild } from './published_media';
import { loadRomToolingMedia } from 'cartlib/tools/media';
import { createLoadedProjectSourceCatalog } from '../runtime/sources';
import { showEditorMessage } from '../common/feedback_state';
import { HttpConversationObserver } from './conversation_observer';
import { captureCanvasImage, decodeImage, encodePngImage } from 'bmsx-hosts/browser/image';
import { StudioUiService } from '../workbench/services/assistant/ui_tools';
import { AssistantHttpConnection } from './assistant_connection';
import { StudioServerConnection } from './server_connection';
import { WorkspaceEditReviewInput } from '../workbench/contrib/edit_review/editor_input';
import { StudioHttpSession } from './http_session';
import { BrowserGraphLayoutEngine } from './graph_layout';
import { BrowserProgramCheckEngine } from './program_check';
import {
	completeBrowserBoot,
	prepareBrowserStartup,
	browserCartridgePath, fetchBuffer,
	showBrowserBootError,
} from 'bmsx-hosts/browser/boot';
import { BrowserClipboard } from 'bmsx-hosts/browser/clipboard';
import { BrowserTextInput } from 'bmsx-hosts/browser/text_input';
import { reportClipboardFailure } from '../input/clipboard';
import { HttpWorkspaceRecordProvider } from './workspace_records';
import { IndexedDbWorkspaceRecordProvider } from './indexeddb_workspace_records';
import { ScopedKeyValueStorage } from '../workspace/key_value_storage';
import type { StudioConfiguration } from '../common/studio_configuration';
import { IdeMicrotaskQueue } from '../common/microtask_queue';
import { prepareWorkbenchRuntime } from '../workbench/machine_runtime';
import { persistWorkspaceSessionLocally } from '../workbench/workspace/storage';
import { runWorkbenchHostFrame } from '../workbench/host_frame';
import { createBrowserMachine, runBrowserFrames } from 'bmsx-hosts/browser/machine';
import { romCompanion } from 'bmsx-sdk/toolchain/ts/rompack/build_manifest';
import { CART_RESOURCES_FILE } from 'cartlib/tools/resources';

declare const BMSX_BROWSER_DEBUG: boolean;

async function loadStudioMedia(system: string, cartridge: string) {
	/** A file of the build exported at `path`, in its ROM's companion folder; null when it published none. */
	const buildFile = async (path: string, file: string) => {
		const response = await fetch(`${romCompanion(path)}/${file}`, { cache: 'no-cache' });
		if (response.status === 404 && file !== 'index.bin') return null;
		if (!response.ok) throw new Error(`No workspace build for ${path}. Rebuild it before opening Studio.`);
		return new Uint8Array(await response.arrayBuffer());
	};
	const [systemRom, cartridgeRom, biosIndex, cartIndex, resources] = await Promise.all([
		fetchBuffer(system), fetchBuffer(cartridge), buildFile(system, 'index.bin'), buildFile(cartridge, 'index.bin'), buildFile(cartridge, CART_RESOURCES_FILE),
	]);
	return { media: { systemRom, cartridgeRom }, files: { system: biosIndex!, cartridge: cartIndex!, resources } };
}

async function startBrowserStudio(): Promise<void> {
	let browserFiles: IndexedDbWorkspaceRecordProvider | undefined;
	try {
		const configuration: StudioConfiguration = JSON.parse(document.getElementById('bmsx-studio-configuration')!.dataset.settings!);
		// Independent protocols on the same server share admission, not availability or lifetime.
		const sessions = new Map<string, StudioHttpSession>();
		const httpSession = (baseUrl: string): StudioHttpSession => {
			let session = sessions.get(baseUrl);
			if (session === undefined) { session = new StudioHttpSession(baseUrl); sessions.set(baseUrl, session); }
			return session;
		};
		const parameters = new URL(location.href).searchParams;
		const buildRequest = parameters.get('build');
		if (buildRequest !== null && !configuration.server?.builds) throw new Error('Opening a published build requires the workspace build service.');
		const published = buildRequest === null ? undefined : await loadPublishedBuild(httpSession(configuration.server!.baseUrl), buildRequest);
		const output = published === undefined
			? { system: document.body.dataset.systemRom!, cartridge: browserCartridgePath(document.body.dataset.defaultRom) }
			: published.output!;
		const { media, files } = await loadStudioMedia(output.system, output.cartridge);
		const options = await prepareBrowserStartup(BMSX_BROWSER_DEBUG);
		const sourceMedia = await loadRomToolingMedia(media.systemRom, media.cartridgeRom, files);
		const workspace = configuration.workspace;
		// A raw-media open admits its selected source folder. Only a build receipt
		// can supply the named project's identity; matching filesystem roots cannot.
		const workspaceCartridge = sourceMedia.cartridge;
		const workspaceContext = workspaceCartridge === null ? null : buildRequest !== null ? published!.project.cartridge
			: workspace.kind === 'browser' ? await resolveBrowserSourceContext(workspaceCartridge.index.projectRootPath)
				: await new HttpWorkspaceProjects(httpSession(workspace.baseUrl)).resolveSource(workspaceCartridge.index.projectRootPath);
		const sourceBindings = workspaceContext === null
			? { catalog: createLoadedProjectSourceCatalog(sourceMedia.system, []), cartridgeContextId: null }
			: { catalog: createLoadedProjectSourceCatalog(sourceMedia.system, [{ admission: workspaceContext, layer: workspaceCartridge! }]), cartridgeContextId: workspaceContext.id };
		const browserSession = await openBrowserWorkspaceSession();
		if (workspace.kind === 'browser') browserFiles = await IndexedDbWorkspaceRecordProvider.open();
		const workspaceFiles = workspace.kind === 'browser' ? browserFiles! : new HttpWorkspaceRecordProvider(httpSession(workspace.baseUrl));
		const storage = workspace.kind === 'browser'
			? new ScopedKeyValueStorage(window.localStorage, 'bmsx.standalone:') : window.localStorage;
		const machine = createBrowserMachine(options, media);
		// The player's settings menu has no place here; the on-screen keyboard button stays.
		document.getElementById('host-menu-control').remove();
		const { runtime, presenter, audioOutput, systemOutput, runtimeTasks, presentation, execution, rewind, frameSession, hostOverlayMenu } = machine;
		const clipboard = new BrowserClipboard();
		const ide = await prepareWorkbenchRuntime(
			sourceMedia,
			runtime,
			presenter,
			presentation,
			encodePngImage,
			decodeImage,
			options.videoOutput,
			new WorkbenchPreferences(window.localStorage),
			options.input,
			audioOutput,
			runtimeTasks,
			execution,
			rewind,
			hostOverlayMenu,
			storage,
			workspaceContext,
			sourceBindings,
			browserSession.identity,
			workspaceFiles,
			options.clock,
			clipboard,
			new IdeMicrotaskQueue(),
			options.logOutput,
			() => new BrowserGraphLayoutEngine(new Worker(new URL('./graph-layout.worker.js', document.baseURI))),
			() => new BrowserProgramCheckEngine(new Worker(new URL('./program-check.worker.js', document.baseURI))),
			configuration.assistant === undefined ? undefined : (signal, onEvent) => AssistantHttpConnection.open(httpSession(configuration.assistant), signal, onEvent),
			configuration.conversations === undefined ? undefined : (signal, onEvent) => HttpConversationObserver.open(httpSession(configuration.conversations), signal, onEvent),
			buildRequest === null ? 'workspace' : 'installed',
		);
		ide.recording.host = {
			async prepareCodecs() {
				if (!window.VideoEncoder || !window.AudioEncoder) throw new Error('Recording needs WebCodecs on HTTPS or localhost.');
			},
			async save(name, mp4) {
				const link = document.createElement('a');
				link.href = URL.createObjectURL(new Blob([mp4], { type: 'video/mp4' }));
				link.download = name;
				link.click();
				setTimeout(() => URL.revokeObjectURL(link.href), 60000);
				return name;
			},
		};
		clipboard.bindInput(options.browserInput, () => ide.editor.clipboardTarget, reportClipboardFailure);
		const canvas = document.getElementById('gamescreen') as HTMLCanvasElement;
		const ui = new StudioUiService(() => captureCanvasImage(canvas), presenter.canvasSize, options.videoOutput, ide.models);
		const textInput = new BrowserTextInput(canvas, options.videoOutput.geometry, ide.editor);
		options.browserInput.setNativeKeyHandler(textInput.handleKey);
		options.browserInput.setNativePointerHandler(event => ide.editor.dispatchPointer(event));
		options.browserInput.setNativeWheelHandler(event => ide.editor.dispatchWheel(event));
		if (workspace.kind === 'http') ide.editor.importFiles = (directory, signal) => importWorkspaceFiles(httpSession(workspace.baseUrl), directory, signal);
		systemOutput.flush(runtime, options.logOutput);
		window.addEventListener('pagehide', (event) => {
			ide.editor.assistant.disconnect();
			ide.editor.observedConversation.disconnect();
			persistWorkspaceSessionLocally();
			if (!event.persisted) {
				options.browserInput.setNativeKeyHandler(undefined);
				options.browserInput.setNativePointerHandler(undefined);
				options.browserInput.setNativeWheelHandler(undefined);
				textInput.dispose();
				ui.dispose();
				browserFiles?.close();
			}
		});
		// Keep the lease for this document's lifetime, including a cached page.
		// The browser releases it when the document dies, not merely on pagehide.
		window.addEventListener('pageshow', event => { if (event.persisted) browserSession.activate(); });
		runBrowserFrames(options, machine, currentTime => {
			const result = runWorkbenchHostFrame(frameSession, runtime, presenter, options.input, audioOutput, systemOutput,
				options.logOutput, ide, presentation, hostOverlayMenu, currentTime);
			textInput.refresh();
			ui.afterFrame(presenter.presentationSequence);
			return result;
		});
		const projectName = workspaceContext.projectRoot.length === 0 ? output.cartridge : workspaceContext.projectRoot;
		document.title = `${projectName}${buildRequest === null ? '' : ` [opened ${buildRequest.slice(0, 12)}]`} - BMSX Studio`;
		const server = configuration.server;
		if (server !== undefined) {
			if (server.projects) ide.editor.projects = new HttpWorkspaceProjects(httpSession(server.baseUrl));
			const builds = server.builds ? new HttpWorkspaceBuilds(httpSession(server.baseUrl), job => {
				showEditorMessage(`${job.request.target}: ${job.phase}. Studio: Build Jobs`, job.state === 'completed' ? 'success' : 'error', 6);
			}) : undefined;
			ide.editor.builds = builds;
			if (builds !== undefined) {
				ide.editor.openPublishedBuild = openPublishedBuild;
				ide.editor.tools.openBuild = async (requestId, signal) => {
					const job = await builds.get(requestId);
					signal?.throwIfAborted();
					if (!job?.output) throw new Error('Only a completed build that has not been replaced can be opened.');
					return openPublishedBuild(job.request.requestId);
				};
			}
			const connection = new StudioServerConnection(httpSession(server.baseUrl),
				{ title: document.title, url: location.href, tools: server.tools, builds: server.builds }, ide.editor.tools, proposal => {
					ide.editor.activate();
					ide.editor.editorParts.editorDestination(ide.editor.editorParts.activeGroup).openEditor(new WorkspaceEditReviewInput(proposal));
				}, (state, detail) => {
					ide.editor.serverConnectionState = state;
					ide.editor.serverConnectionDetail = detail;
				}, builds, ui);
			ide.editor.retryServerConnection = () => connection.retry();
			window.addEventListener('pagehide', event => {
				if (event.persisted) connection.suspend();
				else { connection.dispose(); builds?.dispose(); }
			});
			window.addEventListener('pageshow', event => { if (event.persisted) connection.resume(); });
			document.addEventListener('freeze', () => connection.suspend());
			document.addEventListener('resume', () => connection.resume());
			document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') connection.wake(); });
			window.addEventListener('online', () => connection.wake());
			connection.resume();
		}
		completeBrowserBoot();
	} catch (error) {
		browserFiles?.close();
		showBrowserBootError(error);
	}
}

window.addEventListener('load', () => {
	void startBrowserStudio();
}, { once: true });
