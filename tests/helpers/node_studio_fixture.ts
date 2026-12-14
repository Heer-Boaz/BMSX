import type { TestContext } from 'node:test';
import { cp, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { Input } from '../../hosts/common/input/manager';
import { OffscreenVideoOutput } from '../../hosts/common/offscreen_video_output';
import { HeadlessClipboard } from '../../hosts/node/headless/clipboard';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { HeadlessInputHub } from '../../hosts/node/headless/input';
import { decodeImage, encodePngImage } from '../../hosts/node/headless/screenshot';
import { clearBackgroundTasks } from '../../ide/common/background_tasks';
import { inputFocus } from '../../ide/input/focus';
import { pointerCapture } from '../../ide/input/pointer/capture';
import { NodeGraphLayoutEngine } from '../../ide/node/graph_layout';
import { DiskWorkspaceRecordProvider } from '../../ide/node/workspace_records';
import { MemoryStorage } from '../../ide/workspace/memory_storage';
import type { WorkspaceRecordProvider } from '../../ide/workspace/record_provider';
import { HeadlessGPUBackend } from '../../machine/ts/render/headless/backend';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import type { ScriptedAssistant } from './scripted_assistant';
import { createStudioDriver } from './studio_driver';
import { afterTest } from './test_cleanup';

// The browser fixture's window: a 256x212 scanout fitted into 768x576.
const WINDOW_WIDTH = 768, WINDOW_HEIGHT = 576;
const AUTHORED_SOURCES = ['carts/studio_test', 'cartlib', 'machine/bios', 'tests/carts/studio_test'];

let roms: Promise<[Uint8Array, Uint8Array, Uint8Array, Uint8Array]> | undefined;

type NodeStudioOptions = {
	assistant?: ScriptedAssistant;
	/** Authored inputs written into the private workspace before Studio boots from it. */
	prepare?: (root: string) => Promise<void>;
	workspace?: (root: string) => WorkspaceRecordProvider;
};

/** Actual Studio in the Node host, over a private copy of the authored workspace and a scripted assistant. */
export async function createNodeStudioFixture(t: TestContext, { assistant, prepare, workspace = root => new DiskWorkspaceRecordProvider(root) }: NodeStudioOptions = {}) {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-studio-'));
	const engines: NodeGraphLayoutEngine[] = [];
	let shutdown: (() => Promise<void>) | undefined;
	afterTest(t, async () => {
		try { await shutdown?.(); }
		finally { await rm(root, { recursive: true, force: true }); }
	});
	for (const path of AUTHORED_SOURCES) {
		await cp(path, join(root, path), { recursive: true,
			filter: async path => (await stat(path)).isDirectory() || /\.(lua|yaml|yml)$/.test(path) });
	}
	await prepare?.(root);
	const [bios, cart, system, cartridge] = await (roms ??= Promise.all([readFile('dist/system/bmsx-bios.debug.rom'), readFile('dist/studio_test.debug.rom'), readFile('dist/system/bmsx-bios.debug.rom.studio'), readFile('dist/studio_test.debug.rom.studio')]));
	const clock = new VirtualHeadlessClock();
	const input = new Input(clock, new HeadlessInputHub(), -1);
	const display = new OffscreenVideoOutput(256, 212);
	const storage = new MemoryStorage();
	const driver = await createStudioDriver({
		bios, cart, files: { system, cartridge }, clock, input, display, backend: new HeadlessGPUBackend(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes),
		clipboard: new HeadlessClipboard(), storage, workspace: workspace(root), encodePngImage, decodeImage,
		connectAssistant: assistant?.connect,
		createGraphLayoutEngine: () => {
			const engine = new NodeGraphLayoutEngine(new Worker(resolve('ide/node/graph_layout_worker.cjs')));
			engines.push(engine);
			return engine;
		},
		layoutDisplay() { display.workspace.layout(WINDOW_WIDTH, WINDOW_HEIGHT, 1); },
		beforeFrame() {},
		afterFrame() {},
		// Provider events and tool results are delivered between frames, as from a stream.
		async yieldFrame() { await setImmediate(); assistant?.throwIfFailed(); },
	});
	const { ide, presenter, audio, tasks } = driver;
	shutdown = async () => {
		inputFocus.setTarget(null); pointerCapture.interrupt(false);
		try { await ide.editor.shutdown(); await tasks.join(); }
		finally {
			for (const engine of engines) engine.dispose();
			clearBackgroundTasks();
			presenter.dispose(); audio.dispose(); input.dispose();
		}
	};
	return { ...driver, root, assistant };
}

export type NodeStudioFixture = Awaited<ReturnType<typeof createNodeStudioFixture>>;
