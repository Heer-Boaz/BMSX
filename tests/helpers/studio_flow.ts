import type { TestContext } from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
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
import { MemoryStorage } from '../../ide/workspace/memory_storage';
import type { WorkspaceRecord } from '../../ide/workspace/record_provider';
import type { RenderPassLibrary } from '../../machine/ts/render/backend/pass/library';
import { HeadlessGPUBackend } from '../../machine/ts/render/headless/backend';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import type { ScriptedAssistant } from './scripted_assistant';
import { createStudioDriver } from './studio_driver';
import { afterTest } from './test_cleanup';
import { MemoryWorkspaceFiles } from './workspace_files';

const WINDOW_WIDTH = 768, WINDOW_HEIGHT = 576;

/** The carts a flow can boot, each with the authored sources its Studio workspace holds. */
const CARTS = {
	studio_test: { rom: 'dist/studio_test.debug.rom', sources: ['carts/studio_test', 'cartlib', 'machine/bios', 'tests/carts/studio_test'] },
	edit_restart_test: { rom: 'dist/edit_restart_test.debug.rom', sources: ['carts/edit_restart_test', 'cartlib', 'machine/bios'] },
} as const;

// Read once per process: every flow starts from the same authored files and ROMs.
const authored = new Map<string, readonly [string, WorkspaceRecord][]>();
const roms = new Map<string, Uint8Array>();

function authoredSources(directory: string): readonly [string, WorkspaceRecord][] {
	let records = authored.get(directory);
	if (records === undefined) {
		records = [];
		for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
			if (!entry.isFile() || !/\.(lua|yaml|yml)$/.test(entry.name)) continue;
			const path = `${entry.parentPath}/${entry.name}`;
			(records as [string, WorkspaceRecord][]).push([path, { contents: readFileSync(path, 'utf8'), updatedAt: Math.round(statSync(path).mtimeMs) }]);
		}
		authored.set(directory, records);
	}
	return records;
}

function rom(path: string): Uint8Array {
	let bytes = roms.get(path);
	if (bytes === undefined) roms.set(path, bytes = readFileSync(path));
	return bytes;
}

/** The headless backend with the Studio overlay pass off: its frames are published and never drawn. */
class PictureFreeBackend extends HeadlessGPUBackend {
	public override registerBuiltinPasses(registry: RenderPassLibrary): void {
		super.registerBuiltinPasses(registry);
		registry.setPassEnabled('host_overlay', false);
	}
}

type StudioFlowOptions = {
	cart?: keyof typeof CARTS;
	assistant?: ScriptedAssistant;
	/** The workspace to fill with the authored sources; a test passes its own to make a write fail. */
	files?: MemoryWorkspaceFiles;
	/** Local recovery storage; a test passes the storage of an earlier Studio to start it again. */
	storage?: MemoryStorage;
	/** Draw the Studio picture. Only a flow that reads the picture needs it. */
	picture?: boolean;
};

/**
 * The actual Studio in the Node host on a virtual clock, over an in-memory workspace
 * that starts as the authored sources of its cart.
 */
export async function startStudio(t: TestContext, {
	cart = 'studio_test', assistant, files = new MemoryWorkspaceFiles('workspace'), storage = new MemoryStorage(), picture = false,
}: StudioFlowOptions = {}) {
	const engines: NodeGraphLayoutEngine[] = [];
	if (files.records.size === 0) {
		for (const directory of CARTS[cart].sources) for (const [path, record] of authoredSources(directory)) files.records.set(path, record);
	}
	const clock = new VirtualHeadlessClock();
	const input = new Input(clock, new HeadlessInputHub(), -1);
	const display = new OffscreenVideoOutput(256, 212);
	const driver = await createStudioDriver({
		files: { system: rom('dist/system/bmsx-bios.debug.rom.studio'), cartridge: rom(CARTS[cart].rom + '.studio') },
		bios: rom('dist/system/bmsx-bios.debug.rom'), cart: rom(CARTS[cart].rom), clock, input, display,
		backend: new (picture ? HeadlessGPUBackend : PictureFreeBackend)(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes),
		clipboard: new HeadlessClipboard(), storage, workspace: files, encodePngImage, decodeImage,
		connectAssistant: assistant?.connect,
		createGraphLayoutEngine: () => {
			const engine = new NodeGraphLayoutEngine(new Worker(resolve('ide/node/graph_layout_worker.cjs')));
			engines.push(engine);
			return engine;
		},
		layoutDisplay() { display.workspace.layout(WINDOW_WIDTH, WINDOW_HEIGHT, 1); },
		beforeFrame() {},
		afterFrame() {},
		async yieldFrame() { await setImmediate(); assistant?.throwIfFailed(); },
	});
	const { ide, presenter, audio, tasks } = driver;
	/** Shut the Studio down as closing its window does; its workspace and storage stay for a restart. */
	const close = async () => {
		inputFocus.setTarget(null); pointerCapture.interrupt(false);
		try { await ide.editor.shutdown(); await tasks.join(); }
		finally {
			for (const engine of engines) engine.dispose();
			engines.length = 0;
			clearBackgroundTasks();
			presenter.dispose(); audio.dispose(); input.dispose();
		}
	};
	let closed: Promise<void> | undefined;
	afterTest(t, () => closed ??= close());
	const toolLifetime = new AbortController();
	afterTest(t, () => toolLifetime.abort());
	let toolContext: ReturnType<typeof ide.editor.tools.open> | undefined;
	/**
	 * Call an assistant tool as a provider's tool request does, without a conversation,
	 * and run frames until it answers. A refused call throws.
	 */
	const toolResult = async (name: string, input: unknown = {}) => {
		const context = toolContext ??= ide.editor.tools.open(toolLifetime.signal);
		type Result = Awaited<ReturnType<typeof context.execute>>;
		let settled = false, result: Result | undefined, failure: unknown;
		void (async () => context.execute(name, input))().then(value => { result = value; settled = true; }, error => { failure = error; settled = true; });
		await driver.until(() => settled, `tool ${name} answers`);
		if (failure !== undefined) throw failure;
		return result!;
	};
	/** End the tool context, as the end of a conversation turn does; the next call opens a new one. */
	const endToolTurn = () => { toolContext?.dispose(); toolContext = undefined; };
	/** The data a tool answers with. */
	const tool = async (name: string, input: unknown = {}): Promise<any> => (await toolResult(name, input)).data;
	return { ...driver, files, storage, assistant, tool, toolResult, endToolTurn, close: () => closed ??= close() };
}

export type StudioFlow = Awaited<ReturnType<typeof startStudio>>;

/** Where to click row `index` of a tree or list, clear of its disclosure arrow. */
export function rowBounds(tree: { scroll: number; layout: { contentTop: number; contentRight: number; rowHeight: number } }, index: number) {
	const { layout } = tree, top = layout.contentTop + (index - (tree.scroll | 0)) * layout.rowHeight;
	return { left: layout.contentRight - 24, right: layout.contentRight - 8, top, bottom: top + layout.rowHeight };
}
