import type { WorkbenchPreferences } from './services/preferences/preferences';
import type { ProgramCheckEngineFactory } from './services/diagnostics/program_check_engine';
import type { ConversationObserverFactory } from '../../hosts/common/conversation_observer';
import type { StudioSourceContext } from '../../hosts/common/studio_projects';
import { GameCaptureService } from '../../hosts/common/game_capture';
import type { RenderPresentationState } from '../../hosts/common/presentation_state';
import type { ImageDecoder, PngImageEncoder } from '../../hosts/common/image';
import type { AssistantConnectionFactory } from '../../hosts/common/assistant_protocol';
import type { GraphLayoutEngineFactory } from './services/graph_layout/engine';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { PlayRuntimeSession } from './play_runtime';
import { activateEditor } from './overlay_modes';
import type { HostRewind } from '../../hosts/common/rewind';
import type { HostExecutionControl } from '../../hosts/common/execution_control';
import type { HostOverlayMenu } from '../../hosts/common/host_overlay_menu';
import type { RuntimeTaskQueue } from '../../hosts/common/runtime_task_queue';
import { createRuntimeSourceState, type RuntimeSourceBindings } from '../runtime/sources';
import type { RuntimeIdeState } from './state';
import type { RomToolingMedia } from '../../toolchain/ts/rompack/media';
import * as workbenchMode from './mode';
import type { Clipboard } from '../../hosts/common/clipboard';
import type { MicrotaskQueue } from '../common/microtask_queue';
import type { KeyValueStorage } from '../workspace/key_value_storage';
import type { WorkspaceRecordProvider } from '../workspace/record_provider';
import type { WorkbenchDisplay } from '../common/viewport';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import type { VideoPresenter } from '../../machine/ts/render/video_presenter';
import type { Input } from '../../hosts/common/input/manager';
import type { HostAudioOutput } from '../../hosts/common/audio_output';
import type { HostClock } from '../../hosts/common/clock';
import type { LogOutput } from '../../hosts/common/log';

export async function prepareWorkbenchRuntime(
	media: RomToolingMedia,
	runtime: Runtime,
	presenter: VideoPresenter,
	presentation: RenderPresentationState,
	encodePngImage: PngImageEncoder,
	decodeImage: ImageDecoder,
	display: WorkbenchDisplay,
	preferences: WorkbenchPreferences,
	input: Input,
	audioOutput: HostAudioOutput,
	runtimeTasks: RuntimeTaskQueue,
	execution: HostExecutionControl,
	rewind: HostRewind,
	hostMenu: HostOverlayMenu,
	storage: KeyValueStorage,
	workspaceContext: StudioSourceContext,
	sourceBindings: RuntimeSourceBindings,
	recoverySessionId: string,
	workspaceFiles: WorkspaceRecordProvider,
	clock: HostClock,
	clipboard: Clipboard,
	microtasks: MicrotaskQueue,
	logOutput: LogOutput,
	createGraphLayoutEngine: GraphLayoutEngineFactory,
	createProgramCheckEngine: ProgramCheckEngineFactory,
	connectAssistant?: AssistantConnectionFactory,
	observeConversation?: ConversationObserverFactory,
	startupSource: 'workspace' | 'installed' = 'workspace',
): Promise<RuntimeIdeState> {
	const sources = createRuntimeSourceState(
		media.system,
		media.cartridge,
		sourceBindings,
	);
	const viewport = presenter.viewportSize;
	const ide = await workbenchMode.initializeIdeFeatures(
		runtime,
		presenter,
		new GameCaptureService(presenter, presentation, runtimeTasks, encodePngImage),
		decodeImage,
		display,
		preferences,
		input,
		audioOutput,
		runtimeTasks,
		execution,
		rewind,
		storage,
		workspaceContext,
		recoverySessionId,
		workspaceFiles,
		clock,
		clipboard,
		microtasks,
		logOutput,
		{ width: viewport.x, height: viewport.y },
		sources,
		createGraphLayoutEngine,
		createProgramCheckEngine,
		(systemRom, cartridgeRom, model, input) => new OffscreenMachine(systemRom, cartridgeRom, model, input),
		(systemRom, cartridgeRom, model, input, program) => new PlayRuntimeSession(
			new OffscreenMachine(systemRom, cartridgeRom, model, input), program, audioOutput.device, logOutput),
		connectAssistant,
		observeConversation,
	);
	ide.editor.onDidChangeActive(active => {
		if (active) hostMenu.dismiss();
	});
	const startup = ide.boots.start(startupSource).result!;
	if (startup.status === 'rejected' || startup.status === 'failed') {
		ide.editor.handleRuntimeTaskError(startup.error, 'Startup failed');
		activateEditor(ide.editor, sources, runtime);
	}
	return ide;
}
