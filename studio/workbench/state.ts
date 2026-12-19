import type { WorkbenchPreferences } from './services/preferences/preferences';
import type { ProgramCheckEngineFactory } from './services/diagnostics/program_check_engine';
import type { ConversationObserverFactory } from '../common/conversation_observer';
import type { GameImageCapture, ImageDecoder } from 'bmsx-hosts/common/image';
import type { AssistantConnectionFactory } from '../common/assistant_protocol';
import type { GraphLayoutEngineFactory } from './services/graph_layout/engine';
import type { HostRewind } from 'bmsx-hosts/common/rewind';
import type { HostExecutionControl } from 'bmsx-hosts/common/execution_control';
import type { WorkbenchDisplay, Viewport } from '../common/viewport';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { HostAudioOutput } from 'bmsx-hosts/common/audio_output';
import type { Input } from 'bmsx-hosts/common/input/manager';
import type { Clipboard } from 'bmsx-hosts/common/clipboard';
import type { HostClock } from 'bmsx-hosts/common/clock';
import type { LogOutput } from 'bmsx-hosts/common/log';
import type { MicrotaskQueue } from '../common/microtask_queue';
import { RuntimeCartEditor, type CartEditor } from '../cart_editor';
import { OverlayRenderer } from '../runtime/overlay_renderer';
import type { RuntimeSourceState } from '../runtime/sources';
import type { RuntimeTaskQueue } from 'bmsx-hosts/common/runtime_task_queue';
import type { PlaySessionFactory } from './services/play/session';
import type { TestTargetFactory } from '../testing/target';
import { editorTextModelService } from '../editor/model/model_service';
import type { WorkspaceRecord, WorkspaceRecords } from '../workspace/records';
import { clearAllRuntimeErrorOverlays } from '../runtime_error/navigation';
import { pointerHover } from '../input/pointer/hover';
import { StudioWorkbench } from './workbench';
import { activateEditor } from './overlay_modes';
import { presentRuntimeDebuggerStop } from './contrib/debugger/controller';
import { openHostError } from './contrib/host_error/editor_input';

export class RuntimeIdeState extends StudioWorkbench {
	public readonly editor: CartEditor;
	public readonly overlayRenderer: OverlayRenderer;
	public lastIdeInputFrame = -1;
	public shortcutDisposers: Array<() => void> = [];
	public constructor(
		runtime: Runtime,
		presenter: VideoPresenter,
		gameCapture: GameImageCapture,
		decodeImage: ImageDecoder,
		display: WorkbenchDisplay,
		preferences: WorkbenchPreferences,
		input: Input,
		audioOutput: HostAudioOutput,
		runtimeTasks: RuntimeTaskQueue,
		execution: HostExecutionControl,
		rewind: HostRewind,
		clock: HostClock,
		clipboard: Clipboard,
		microtasks: MicrotaskQueue,
		logOutput: LogOutput,
		viewport: Viewport,
		sources: RuntimeSourceState,
		workspaceDirtyRecords: ReadonlyMap<string, WorkspaceRecord>,
		createGraphLayoutEngine: GraphLayoutEngineFactory,
		createProgramCheckEngine: ProgramCheckEngineFactory,
		createTestTarget: TestTargetFactory,
		createPlaySession: PlaySessionFactory,
		connectAssistant?: AssistantConnectionFactory,
		observeConversation?: ConversationObserverFactory,
		workspaceFiles?: WorkspaceRecords,
	) {
		super({ runtime, input, audioOutput, runtimeTasks, execution, rewind, clock, microtasks, logOutput, sources,
			models: editorTextModelService, workspaceDirtyRecords, workspaceFiles, gameCapture, createTestTarget, createPlaySession, createProgramCheckEngine });
		this.overlayRenderer = new OverlayRenderer(presenter.hostOverlayQueue, viewport);
		this.editor = new RuntimeCartEditor(
			this, presenter, display, preferences, input, clock, clipboard, logOutput,
			viewport, this.overlayRenderer, decodeImage, createGraphLayoutEngine,
			connectAssistant, observeConversation,
		);
		this.editor.updateViewport(viewport);
		this.onDidReplaceMachine(() => {
			this.editor.terminal.discard();
			for (const group of this.editor.editorParts.groups) clearAllRuntimeErrorOverlays(group);
			pointerHover.clear();
		});
		this.onDidStop(() => {
			activateEditor(this.editor, sources, runtime);
			void presentRuntimeDebuggerStop(this.editor, this.debugger, sources.catalog).catch(error => this.failHostFrame(error));
		});
		this.onDidFailHostFrame(stack => {
			this.overlayRenderer.abandonFrame();
			openHostError(this.editor.editorParts.activeGroup, stack);
			this.editor.activate();
		});
	}
}
