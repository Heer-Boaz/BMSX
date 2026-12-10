import { valueTag, ValueTag } from '../../../machine/ts/spec/blua32/value';
import { asInteger } from '../../../machine/ts/machine/cpu/value';
import { WorkbenchPreferences } from '../../../ide/workbench/services/preferences/preferences';
import { mapDisplayPointToViewport } from '../../../machine/ts/render/video_output';
import { CodeEditorPane } from '../../../ide/workbench/contrib/code_editor/editor_pane';
import type { EditorGroupView } from '../../../ide/workbench/services/editor/editor_group';
import { HostAudioDevice } from '../../../hosts/common/audio_device';
import { BrowserInputHub } from '../../../hosts/browser/input';
import { BrowserTextInput } from '../../../hosts/browser/text_input';
import { RemoteInput } from '../../../hosts/common/input/remote';
import { HOST_SUPERVISOR_KEY_CODE } from '../../../hosts/common/input/shortcuts';
import { decodeImage, encodePngImage } from '../../../hosts/browser/image';
import type { AssistantConnectionFactory } from '../../../hosts/common/assistant_protocol';
import { HttpWorkspaceRecordProvider } from '../../../ide/browser/workspace_records';
import { loadRomToolingMedia } from '../../../toolchain/ts/rompack/media';
import { stripProjectRootPrefix } from '../../../ide/workspace/path';
import { createLoadedProjectSourceCatalog } from '../../../ide/runtime/sources';
import { TEST_STUDIO_SYSTEM_CONTEXT_ID, TEST_STUDIO_CARTRIDGE_CONTEXT_ID } from '../../helpers/studio_source_contexts';
import { getCodeAreaBounds, resolveTextPositionBounds } from '../../../ide/editor/ui/view/view';
import { BrowserGraphLayoutEngine } from '../../../ide/browser/graph_layout';
import type { RectBounds } from '../../../machine/ts/common/rect';
import { HostExecutionControl } from '../../../hosts/common/execution_control';
import { BrowserVideoOutput } from '../../../hosts/browser/video_output';
import { HostAudioOutput, type AudioOutputPuller } from '../../../hosts/common/audio_output';
import { HostFrameSession } from '../../../hosts/common/frame_session';
import { HostOverlayMenu } from '../../../hosts/common/host_overlay_menu';
import { HostOnScreenKeyboard } from '../../../hosts/common/host_on_screen_keyboard';
import { HostKeyboardInteraction } from '../../../hosts/common/input/host_keyboard_interaction';
import { OnScreenKeyboard } from '../../../hosts/common/input/on_screen_keyboard';
import { NATIVE_KEYBOARD_PAGES } from '../../../hosts/common/input/on_screen_keyboard_keys';
import { Input } from '../../../hosts/common/input/manager';
import { initializeMachineRuntime, initializeMachineVideoPresenter } from '../../../hosts/common/machine_runtime';
import { RenderPresentationState } from '../../../hosts/common/presentation_state';
import { HostRewind } from '../../../hosts/common/rewind';
import { RuntimeTaskQueue } from '../../../hosts/common/runtime_task_queue';
import { SystemOutputLog } from '../../../hosts/common/system_output_log';
import { VirtualHeadlessClock } from '../../../hosts/node/headless/clock';
import { HeadlessInputHub } from '../../../hosts/node/headless/input';
import { prepareWorkbenchRuntime } from '../../../ide/workbench/machine_runtime';
import { runWorkbenchHostFrame } from '../../../ide/workbench/host_frame';
import { IdeMicrotaskQueue } from '../../../ide/common/microtask_queue';
import { BrowserClipboard } from '../../../hosts/browser/clipboard';
import { HeadlessClipboard } from '../../../hosts/node/headless/clipboard';
import { reportClipboardFailure } from '../../../ide/input/clipboard';
import { createHeadlessIdeHarness } from '../../../ide/testing/headless_harness';
import { RecordingLogOutput } from '../../../ide/testing/recording_log_output';
import { IO_INP_KEYS, IO_INP_STATUS, IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from '../../../machine/ts/spec/bmsx/io';
import { IO_WORD_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import { hidKeyUsageForCode } from '../../../hosts/common/input/hid_keys';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { WebGPUBackend } from '../../../machine/ts/render/backend/webgpu/backend';
import type { GPUBackend } from '../../../machine/ts/render/backend/backend';
import type { EditorCommandId } from '../../../ide/common/commands';
import type { CommandQuickPickItem } from '../../../ide/workbench/contrib/commands/quick_pick_provider';
import { editorChromeState } from '../../../ide/workbench/ui/chrome_state';
import { editorViewState } from '../../../ide/editor/ui/view/state';
import type { EditorTabId } from '../../../ide/workbench/ui/tab/id';
import { measureText } from '../../../ide/editor/common/text/layout';
import { yieldBrowserTask } from './browser_task';

const WEBGPU_HOST_FRAMES_IN_FLIGHT = 8;

export function check(condition: boolean, message: string): void {
	if (!condition) throw new Error(message);
}

/** Pointer actionability consumes production text geometry rather than duplicating its projection. */
export function codePositionBounds(test: StudioFixture, row: number, column: number) {
	const target = { left: 0, top: 0, right: 0, bottom: 0 };
	resolveTextPositionBounds(sourcePane(test).code, row, column, target);
	target.top = (target.top + target.bottom) / 2;
	target.right = target.left + 1;
	target.bottom = target.top + 1;
	const bounds = getCodeAreaBounds(sourcePane(test).code);
	check(target.left >= bounds.textLeft && target.right < bounds.codeRight
		&& target.top >= bounds.codeTop && target.bottom < bounds.codeBottom, 'navigation pointer target must be visible');
	return target;
}

/** Actual Studio composition; backend selection belongs to the test project. */
export async function createStudioFixture(canvas: HTMLCanvasElement, backend: GPUBackend, capture?: (name: string) => Promise<void>, connectAssistant?: AssistantConnectionFactory, nativeClipboard = false) {
	const bios = new Uint8Array(await (await fetch('/bios.rom')).arrayBuffer());
	const cart = new Uint8Array(await (await fetch('/cart.rom')).arrayBuffer());
	const clock = new VirtualHeadlessClock();
	const browserInput = nativeClipboard ? new BrowserInputHub(canvas, canvas, clock, null, HOST_SUPERVISOR_KEY_CODE) : undefined;
	const input = new Input(clock, browserInput ?? new HeadlessInputHub(), -1);
	const runtime = initializeMachineRuntime(bios, cart, PSX_MACHINE_SPEC, input);
	const display = new BrowserVideoOutput(canvas, null, 'fit');
	const presenter = initializeMachineVideoPresenter(runtime, display, backend);
	display.refreshLayout();
	presenter.crt_postprocessing_enabled = false;
	let puller: AudioOutputPuller | null = null;
	const observations = { hostFrames: 0, audioFrames: 0, suspended: false, expectedFaultSequence: 0 };
	const samples = new Int16Array(2048);
	const audio = new HostAudioOutput(new HostAudioDevice({
		setRuntimeAudioPuller(value) { puller = value; },
		pumpRuntimeAudio() { if (puller) observations.audioFrames += puller(samples, 960, 48000); },
		resume() { observations.suspended = false; }, suspend() { observations.suspended = true; }, setEmulationFrameTimeSec() {},
	}), runtime.machine.audioController, runtime.timing.ufpsScaled);
	const log = new RecordingLogOutput({ log(level, message) { if (level === 3) console.error(message); } });
	const tasks = new RuntimeTaskQueue(audio, presenter);
	const screen = new RenderPresentationState();
	const execution = new HostExecutionControl(audio);
	const rewind = new HostRewind(runtime, presenter, screen, tasks, audio, log);
	const session = new HostFrameSession(runtime.timing.ufpsScaled, clock.now(), rewind, execution);
	const keyboardModel = new OnScreenKeyboard(input, NATIVE_KEYBOARD_PAGES);
	const keyboardView = new HostOnScreenKeyboard(presenter, keyboardModel);
	const keyboardInteraction = new HostKeyboardInteraction(input, keyboardModel, presenter, keyboardView);
	const menu = new HostOverlayMenu(presenter, runtime, input, rewind, execution, keyboardInteraction);
	const browserClipboard = nativeClipboard ? new BrowserClipboard() : undefined;
	const clipboard = nativeClipboard ? browserClipboard! : new HeadlessClipboard();
	const media = await loadRomToolingMedia(bios, cart);
	const context = { id: TEST_STUDIO_CARTRIDGE_CONTEXT_ID, projectRoot: media.cartridge!.index.projectRootPath };
	const system = { id: TEST_STUDIO_SYSTEM_CONTEXT_ID, projectRoot: media.system.index.projectRootPath };
	const catalog = createLoadedProjectSourceCatalog({ admission: system, layer: media.system }, [{ admission: context, layer: media.cartridge! }]);
	const ide = await prepareWorkbenchRuntime(media, runtime, presenter, screen, encodePngImage, decodeImage, display, new WorkbenchPreferences(localStorage), input,
		audio, tasks, execution, rewind, menu, localStorage, context, { catalog, systemContextId: system.id, cartridgeContextId: context.id }, 'runtime-replay-session', new HttpWorkspaceRecordProvider(), clock, clipboard, new IdeMicrotaskQueue(), log, () => new BrowserGraphLayoutEngine(new Worker('/graph-layout.worker.js')), connectAssistant);
	const remote = new RemoteInput(input, clock, input.dispatchEditingKey.bind(input),
		event => ide.editor.dispatchPointer(event), event => ide.editor.dispatchWheel(event));
	let textInput: BrowserTextInput | undefined;
	if (browserInput !== undefined) {
		textInput = new BrowserTextInput(canvas, display.geometry, ide.editor);
		browserClipboard!.bindInput(browserInput, () => ide.editor.clipboardTarget, reportClipboardFailure);
		browserInput.setKeyboardCapture(input.shouldCaptureKey);
		browserInput.setNativeKeyHandler(textInput.handleKey);
		browserInput.setNativePointerHandler(event => ide.editor.dispatchPointer(event));
		browserInput.setNativeWheelHandler(event => ide.editor.dispatchWheel(event));
	}
	const output = new SystemOutputLog();
	const harness = createHeadlessIdeHarness(ide, runtime, log);
	const history = runtime.history;
	const cycles = () => runtime.machine.scheduler.currentNowCycles();
	const frame = async () => {
		display.prepareFrame();
		clock.advance(runtime.timing.frameDurationMs);
		runWorkbenchHostFrame(session, runtime, presenter, input, audio, output, log, ide, screen, menu, clock.now());
		display.finishFrame();
		textInput?.refresh();
		if (ide.editor.isActive) {
			const viewport = ide.overlayRenderer.viewportSize;
			check(presenter.viewportSize.x === viewport.width && presenter.viewportSize.y === viewport.height,
				'Studio layout and presentation target must agree, including frames that restore machine state');
		}
		observations.hostFrames += 1;
		// Virtual time can submit far ahead of the real browser GPU. Keep a
		// bounded batch without dropping any host frame or emulating readback.
		if (backend instanceof WebGPUBackend && observations.hostFrames % WEBGPU_HOST_FRAMES_IN_FLIGHT === 0) {
			await backend.device.queue.onSubmittedWorkDone();
		}
		await yieldBrowserTask();
		check(ide.fault.hostFrameFailure === undefined, 'workbench host frame failed');
		check(runtime.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE) <= observations.expectedFaultSequence, 'unexpected guest fault');
	};
	// Model admission can complete after the preceding host frame. A screenshot
	// observes the next ordinary presented frame, never merely that admission.
	// This active checkpoint advances the host and, unless paused, the guest.
	const captureCheckpoint = capture === undefined ? undefined : async (name: string) => {
		await frame(); await capture(name);
	};
	const until = async (predicate: () => boolean, message: string) => {
		console.info(`STUDIO: ${message}`);
		for (let index = 0; index < 8000 && !predicate(); index += 1) await frame();
		check(predicate(), `${message}: cycles=${cycles()} ready=${tasks.ready} pause=${execution.userPaused} editor=${ide.editor.isActive} control=${ide.debugger.plans.controlActive} mutation=${ide.debugger.plans.mutationActive} history=${history.mode}`);
	};
	const setKey = (key: string, down: boolean) => {
		remote.apply([{ type: 'key', code: key, down }]);
	};
	const pointerButtons = { pointer_primary: 'primary', pointer_secondary: 'secondary', pointer_aux: 'aux' } as const;
	const setPointerButton = (button: 'pointer_primary' | 'pointer_secondary' | 'pointer_aux', down: boolean) => {
		remote.apply([{ type: 'button', button: pointerButtons[button], down }]);
	};
	const press = async (...keys: string[]) => {
		for (const key of keys) setKey(key, true);
		await frame();
		for (const key of keys) setKey(key, false);
		await frame();
	};
	/** Guest input is sampled independently of host-frame keyboard dispatch. */
	const releaseGuestKey = async (key: string) => {
		setKey(key, false);
		const usage = hidKeyUsageForCode(key);
		const address = IO_INP_KEYS + (usage >>> 5) * IO_WORD_SIZE;
		const mask = 1 << (usage & 31);
		await until(() => (runtime.machine.memory.readIoU32(address) & mask) === 0, `${key} release reaches the ICU`);
		const releasedSample = runtime.machine.memory.readIoU32(IO_INP_STATUS);
		await until(() => runtime.machine.memory.readIoU32(IO_INP_STATUS) !== releasedSample,
			`cart consumes the released ${key} snapshot`);
	};
	const movePointer = (bounds: RectBounds) => {
		const displayRect = display.measureDisplay();
		const viewport = ide.overlayRenderer.viewportSize;
		const x = displayRect.left + (bounds.left + bounds.right) * displayRect.width / (viewport.width * 2);
		const y = displayRect.top + (bounds.top + bounds.bottom) * displayRect.height / (viewport.height * 2);
		remote.apply([{ type: 'pointer', x, y }]);
		const point = { x: 0, y: 0 };
		mapDisplayPointToViewport(displayRect, viewport.width, viewport.height, x, y, point);
		return { viewportX: point.x, viewportY: point.y };
	};
	/** A preview click must hit its actual content surface, not an occluding tool window. */
	const visiblePreviewPoint = (bounds: Readonly<RectBounds>): RectBounds => {
		for (let y = bounds.top + 1; y < bounds.bottom; y += 1) {
			for (let x = bounds.left + 1; x < bounds.right; x += 1) {
				if (ide.editor.surfaces.hitTest(x, y) === ide.editor.editorParts.activeGroup.paneSurface) return { left: x, top: y, right: x, bottom: y };
			}
		}
		throw new Error('The embedded preview has no unobscured pointer target');
	};
	const click = async (target: Readonly<RectBounds> | (() => Readonly<RectBounds>), heldFrames = 1, button: 'pointer_primary' | 'pointer_secondary' | 'pointer_aux' = 'pointer_primary') => {
		// Host frames publish both the pending browser resize and workbench
		// hover layout. A browser rAF alone publishes neither of these.
		for (let stableFrames = 0; stableFrames < 2;) {
			const bounds = typeof target === 'function' ? target() : target;
			const { left, top, right, bottom } = bounds;
			const { left: displayLeft, top: displayTop, width, height } = display.measureDisplay();
			const { width: logicalWidth, height: logicalHeight } = ide.overlayRenderer.viewportSize;
			movePointer(bounds);
			await frame();
			const current = typeof target === 'function' ? target() : target;
			const client = display.measureDisplay(), logical = ide.overlayRenderer.viewportSize;
			if (client.left === displayLeft && client.top === displayTop && client.width === width && client.height === height
				&& logical.width === logicalWidth && logical.height === logicalHeight
				&& current.left === left && current.top === top && current.right === right && current.bottom === bottom) stableFrames++;
			else { stableFrames = 0; console.info('STUDIO: pointer waits for workbench target layout'); }
		}
		setPointerButton(button, true);
		for (let index = 0; index < heldFrames; index += 1) await frame();
		setPointerButton(button, false);
		await frame();
	};
	/** Reach a real tab strip; independent same-resource views require their exact group. */
	const clickTab = async (id: EditorTabId, heldFrames = 1, owner?: EditorGroupView) => {
		await frame();
		let group = owner;
		if (group === undefined) {
			const groups = ide.editor.editorParts.groups.filter(group => group.model.findById(id) !== undefined);
			check(groups.length === 1, `tab ${id} has one concrete owning group`);
			group = groups[0];
		}
		check(group.model.findById(id) !== undefined, `tab ${id} belongs to its explicitly addressed group`);
		const part = ide.editor.editorParts.partForGroup(group);
		if (part.window !== undefined) {
			const model = part.window.model, header = model.header;
			let titlePoint: RectBounds | undefined;
			for (let y = header.top + 4; y < Math.min(header.bottom, header.top + 4 + model.font!.lineHeight) && titlePoint === undefined; y++) {
				for (let x = header.left + 4; x < header.left + 4 + measureText(model.displayTitle); x++) {
					if (ide.editor.surfaces.hitTest(x, y) === part.surface) {
						titlePoint = { left: x, right: x, top: y, bottom: y }; break;
					}
				}
			}
			check(titlePoint !== undefined, `tab ${id} has an unobscured owning window title`);
			await click(titlePoint!);
		}
		const tab = group.model.findById(id)!, strip = group.tabStrip;
		const bounds = strip.layoutState.items.peek(group.model.indexOf(tab)).bounds;
		const viewport = strip.layoutState.viewportBounds;
		const delta = bounds.left < viewport.left ? bounds.left - viewport.left
			: bounds.right > viewport.right ? bounds.right - viewport.right : 0;
		if (delta !== 0) {
			movePointer(viewport); await frame();
			const steps = Math.sign(delta) * Math.ceil(Math.abs(delta) / (editorViewState.charAdvance * 4));
			remote.apply([{ type: 'wheel', deltaY: steps }]);
			await frame();
		}
		const target = { left: 0, right: 0, top: 0, bottom: 0 };
		await click(() => {
			const item = strip.layoutState.items.peek(group!.model.indexOf(tab));
			const labelRight = item.closeBounds.right > item.closeBounds.left ? item.closeBounds.left : item.bounds.right;
			target.left = Math.max(viewport.left, item.bounds.left);
			target.right = Math.min(viewport.right, labelRight);
			target.top = item.bounds.top; target.bottom = item.bounds.bottom;
			check(target.right > target.left, `tab ${id} has a visible label target after scrolling and hover`);
			return target;
		}, heldFrames);
		check(ide.editor.editorParts.activeGroup === group && group.model.activeTab.id === id, `tab ${id} opens through its owning visible strip`);
	};
	const openMenu = async (menu: keyof typeof editorChromeState.menuEntryBounds) => {
		check(ide.editor.isActive, 'menu commands require editor focus');
		if (!ide.editor.menubar.expanded) await click(editorChromeState.menuButtonBounds);
		// Hover changes the category of an expanded menu; pressing it afterward closes it.
		movePointer(editorChromeState.menuEntryBounds[menu]);
		await frame();
		check(ide.editor.menubar.activeMenu === menu, `${menu} opens through its visible pointer target`);
	};
	const runMenuCommand = async (command: EditorCommandId, heldFrames = 1) => {
		await openMenu('run');
		await clickContextCommand(command, heldFrames);
	};
	const runPaletteCommand = async (query: string): Promise<void> => {
		await press('ControlLeft', 'ShiftLeft', 'KeyP');
		const picker = ide.editor.quickInput;
		check(picker.visible, 'palette: the IDE shortcut opens the shared picker');
		await clipboard.writeText(query);
		await press('ControlLeft', 'KeyV');
		const commandIndex = picker.model.list.rows.findIndex(({ item }) => (item as CommandQuickPickItem).command === query || item.label === query);
		check(commandIndex >= 0, `palette: ${query} is an enabled registered command`);
		for (let index = 0; index < commandIndex; index += 1) await press('ArrowDown');
		check(picker.model.list.selectionIndex === commandIndex, `palette: keyboard selects ${query}`);
		await press('Enter');
	};
	// Some workflows arm a menu gesture and then cancel it by moving out of
	// the menu. They need the same revealed row as a completed pointer click.
	const revealContextCommand = async (command: EditorCommandId) => {
		const menu = ide.editor.contextMenu;
		const row = menu.model.rows.find(row => row.command === command)!;
		check(menu.visible && row !== undefined && row.enabled, `menu command must be available: ${command}`);
		const viewport = menu.model.viewport;
		let top = viewport.offsetTop + row.top, bottom = viewport.offsetTop + row.bottom;
		const delta = top < viewport.bounds.top ? top - viewport.bounds.top : bottom > viewport.bounds.bottom ? bottom - viewport.bounds.bottom : 0;
		if (delta !== 0) {
			movePointer(viewport.bounds); await frame();
			remote.apply([{ type: 'wheel', deltaY: delta / menu.model.rowHeight }]); await frame();
			top = viewport.offsetTop + row.top; bottom = viewport.offsetTop + row.bottom;
		}
		check(top >= viewport.bounds.top && bottom <= viewport.bounds.bottom, `menu command must be visible: ${command}`);
		return { left: viewport.bounds.left, right: viewport.bounds.right, top, bottom };
	};
	const clickContextCommand = async (command: EditorCommandId, heldFrames = 1) => {
		await click(await revealContextCommand(command), heldFrames);
	};
	const settle = () => until(() => tasks.ready && !rewind.seeking, 'seek/queue must settle');
	const guest = ide.guest;
	const waitForTestFrame = async () => {
		await until(() => valueTag(guest.global('studio_test_ready')) === ValueTag.True
			&& asInteger(guest.global('studio_test_rendered_frames')) > 0 && tasks.ready,
			'dedicated Studio test cartridge completed its first render');
		const renderedAt = cycles();
		await until(() => screen.gameFrame.presentationSequence !== undefined
			&& screen.gameFrame.cycles >= renderedAt && tasks.ready,
			'the completed test-cartridge frame is published by the presenter');
	};
	audio.device.select(audio);
	return { runtime, presenter, ide, execution, rewind, tasks, history, harness, guest, clock, input, remote, clipboard, observations,
		frame, until, setKey, setPointerButton, press, releaseGuestKey, movePointer, visiblePreviewPoint, click, clickTab, openMenu, runMenuCommand, runPaletteCommand, revealContextCommand, clickContextCommand, settle, cycles, waitForTestFrame, capture: captureCheckpoint };
}

export type StudioFixture = Awaited<ReturnType<typeof createStudioFixture>>;

/** The retained real Source pane belonging to this fixture's concrete editor group. */
export function sourcePane(test: Pick<StudioFixture, 'ide'>): CodeEditorPane | undefined {
	return test.ide.editor.editorParts.activeGroup.panes.getPane('code_editor') as CodeEditorPane | undefined;
}


/** Shared product file-creation flow; callers author bytes and choose Save/Reboot themselves. */
export async function createStudioLuaSource(test: StudioFixture, path: string, source: string) {
	const root = test.ide.sources.catalog.getContext(test.ide.editor.editorParts.activeGroup.model.activeTab.resource!.contextId).projectRootPath;
	await test.press('ControlLeft', 'KeyN');
	await test.press('ControlLeft', 'KeyA');
	await test.clipboard.writeText(stripProjectRootPrefix(path, root));
	await test.press('ControlLeft', 'KeyV');
	await test.press('Enter');
	await test.until(() => !test.ide.editor.quickInput.visible, `New File creates ${path}`);
	const model = test.harness.getActiveEditorDocument().model;
	check(model.resource.path === stripProjectRootPrefix(path, root), 'New File opens its actual working copy');
	model.pushEditOperations([{ offset: 0, deleteLength: model.buffer.length, text: source }]);
	return model;
}
