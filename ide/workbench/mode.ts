import { FONT_VARIANTS } from '../../machine/ts/render/shared/bmsx_font';
import type { ProgramCheckEngineFactory } from './services/diagnostics/program_check_engine';
import type { WorkbenchPreferences } from './services/preferences/preferences';
import { openHome } from './contrib/home/editor_input';
import type { StudioSourceContext } from '../../hosts/common/studio_projects';
import type { ConversationObserverFactory } from '../../hosts/common/conversation_observer';
import type { GameImageCapture, ImageDecoder } from '../../hosts/common/image';
import type { AssistantConnectionFactory } from '../../hosts/common/assistant_protocol';
import type { GraphLayoutEngineFactory } from './services/graph_layout/engine';
import type { TestTargetFactory } from '../testing/target';
import type { PlaySessionFactory } from './services/play/session';
import type { HostRewind } from '../../hosts/common/rewind';
import type { HostExecutionControl } from '../../hosts/common/execution_control';
import type { RuntimeTaskQueue } from '../../hosts/common/runtime_task_queue';
import { KeyModifier } from '../../hosts/common/input/text';
import type { HostAudioOutput } from '../../hosts/common/audio_output';
import type { Input } from '../../hosts/common/input/manager';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import type { Clipboard } from '../../hosts/common/clipboard';
import type { HostClock } from '../../hosts/common/clock';
import { type LogOutput } from '../../hosts/common/log';
import type { MicrotaskQueue } from '../common/microtask_queue';
import type { KeyValueStorage } from '../workspace/key_value_storage';
import type { WorkspaceRecordProvider } from '../workspace/record_provider';
import type { VideoPresenter } from '../../machine/ts/render/video_presenter';
import type { WorkbenchDisplay, Viewport } from '../common/viewport';
import * as constants from '../common/constants';
import {
	HOST_IDE_BUTTON,
} from '../../hosts/common/input/shortcuts';
import { api as overlay_api } from '../runtime/overlay_api';
import {
	runtimeSourcesSupportIde,
	type RuntimeSourceState,
} from '../runtime/sources';
import { RuntimeIdeState } from './state';
import {
	initializeWorkspaceStorage,
	restoreWorkspaceStorageSession,
	shutdownWorkspaceStorage,
} from './workspace/storage';
import {
	applyAllWorkspaceSourceOverrides,
	discoverWorkspaceSources,
} from '../workspace/workspace';
import { workspaceRecords, type WorkspaceRecord } from '../workspace/records';
import {
	workspaceDirtyRecords,
	workspaceState,
} from './workspace/state';
import {
	toggleEditor,
} from './overlay_modes';

export async function initializeIdeFeatures(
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
	storage: KeyValueStorage,
	workspaceContext: StudioSourceContext,
	recoverySessionId: string,
	workspaceFiles: WorkspaceRecordProvider,
	clock: HostClock,
	clipboard: Clipboard,
	microtasks: MicrotaskQueue,
	logOutput: LogOutput,
	viewport: Viewport,
	sources: RuntimeSourceState,
	createGraphLayoutEngine: GraphLayoutEngineFactory,
	createProgramCheckEngine: ProgramCheckEngineFactory,
	createTestTarget: TestTargetFactory,
	createPlaySession: PlaySessionFactory,
	connectAssistant?: AssistantConnectionFactory,
	observeConversation?: ConversationObserverFactory,
): Promise<RuntimeIdeState> {
	constants.setIdeThemeVariant(constants.DEFAULT_THEME);
	const editorAvailable = runtimeSourcesSupportIde(sources);
	let workspacePayload = null;
	let observedSources: ReadonlyMap<string, WorkspaceRecord> | undefined;
	if (editorAvailable) {
		workspacePayload = await initializeWorkspaceStorage(
			storage,
			clock,
			workspaceContext,
			recoverySessionId,
			sources.catalog,
			workspaceFiles,
			logOutput,
		);
		observedSources = await discoverWorkspaceSources(sources.catalog);
	} else {
		await shutdownWorkspaceStorage();
	}
	if (editorAvailable) await applyAllWorkspaceSourceOverrides(
		sources.catalog,
		workspaceDirtyRecords,
		observedSources,
	);
	const state = new RuntimeIdeState(
		runtime,
		presenter,
		gameCapture,
		decodeImage,
		display,
		preferences,
		input,
		audioOutput,
		runtimeTasks,
		execution,
		rewind,
		clock,
		clipboard,
		microtasks,
		logOutput,
		viewport,
		sources,
		workspaceDirtyRecords,
		createGraphLayoutEngine,
		createProgramCheckEngine,
		createTestTarget,
		createPlaySession,
		connectAssistant,
		observeConversation,
		editorAvailable ? workspaceRecords! : undefined,
	);
	if (!editorAvailable) {
		disposeShortcutHandlers(state);
		return state;
	}
	const restored = await restoreWorkspaceStorageSession(
		state.editor,
		sources.catalog,
		state.debugger,
		workspacePayload,
	);
	if (!restored) throw new Error('Workspace recovery was cancelled by workspace retirement.');
	if (state.editor.editorParts.main.groups.every(group => group.model.tabs.length === 0))
		openHome(state.editor.editorParts.main.activeGroup, workspaceState.context, { pinned: false });
	registerRuntimeShortcuts(state, runtime, input);
	return state;
}

export function registerRuntimeShortcuts(
	state: RuntimeIdeState,
	runtime: Runtime,
	input: Input,
): void {
	disposeShortcutHandlers(state);
	const registry = input.getGlobalShortcutRegistry();
	const disposers: Array<() => void> = [];
	disposers.push(registry.registerControlShortcut(
		1,
		HOST_IDE_BUTTON,
		{ kind: 'press', onPressed: () => toggleEditor(
			state.editor,
			state.sources,
			state.overlayRenderer,
			runtime,
		) },
	));
	disposers.push(registry.registerKeyboardShortcut(1, 'KeyT', () => {
		input.getPlayerInput(1).inputHandlers.keyboard?.consumeKey('KeyT');
		const next = FONT_VARIANTS[(FONT_VARIANTS.indexOf(state.editor.fontVariant) + 1) % FONT_VARIANTS.length];
		state.editor.preferences.fontVariant = next;
	}, KeyModifier.ctrl | KeyModifier.shift));
	state.shortcutDisposers = disposers;
}

export function disposeShortcutHandlers(state: RuntimeIdeState): void {
	if (state.shortcutDisposers.length === 0) {
		return;
	}
	for (let i = 0; i < state.shortcutDisposers.length; i += 1) {
		state.shortcutDisposers[i]();
	}
	state.shortcutDisposers = [];
}

export function tickIdeInput(state: RuntimeIdeState, input: Input): void {
	if (!state.editor.isActive) {
		return;
	}
	const pollFrame = input.getPlayerInput(1).pollFrame;
	if (pollFrame === state.lastIdeInputFrame) {
		return;
	}
	state.lastIdeInputFrame = pollFrame;
	state.editor.tickInput();
}

export function tickIDE(state: RuntimeIdeState, deltaSeconds: number): void {
	if (!state.editor.isActive) {
		return;
	}
	if (state.overlayRenderer.drawFramePending) {
		return;
	}
	state.editor.update(deltaSeconds);
	state.overlayRenderer.drawFramePending = true;
}

export function tickIDEDraw(state: RuntimeIdeState): void {
	if (!state.editor.isActive) {
		return;
	}
	try {
		drawIde(state);
	} finally {
		state.overlayRenderer.drawFramePending = false;
	}
}

export function drawIde(state: RuntimeIdeState): void {
	const overlayRenderer = state.overlayRenderer;
	try {
		overlayRenderer.beginFrame();
		overlay_api.beginFrame(overlayRenderer);
		state.editor.draw();
	} finally {
		overlayRenderer.endFrame();
	}
}
