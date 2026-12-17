import { BrowserInputHub } from '../../../hosts/browser/input';
import { BrowserProgramCheckEngine } from '../../../ide/browser/program_check';
import { BrowserTextInput } from '../../../hosts/browser/text_input';
import { HOST_SUPERVISOR_KEY_CODE } from '../../../hosts/common/input/shortcuts';
import { decodeImage, encodePngImage } from '../../../hosts/browser/image';
import { HttpWorkspaceRecordProvider } from '../../../ide/browser/workspace_records';
import { BrowserGraphLayoutEngine } from '../../../ide/browser/graph_layout';
import { BrowserVideoOutput } from '../../../hosts/browser/video_output';
import { Input } from '../../../hosts/common/input/manager';
import { VirtualHeadlessClock } from '../../../hosts/node/headless/clock';
import { HeadlessInputHub } from '../../../hosts/node/headless/input';
import { BrowserClipboard } from '../../../hosts/browser/clipboard';
import { HeadlessClipboard } from '../../../hosts/node/headless/clipboard';
import { reportClipboardFailure } from '../../../ide/input/clipboard';
import { WebGPUBackend } from '../../../machine/ts/render/backend/webgpu/backend';
import type { GPUBackend } from '../../../machine/ts/render/backend/backend';
import { createStudioDriver } from '../../helpers/studio_driver';
import { yieldBrowserTask } from './browser_task';

const WEBGPU_HOST_FRAMES_IN_FLIGHT = 8;

/** Actual Studio composition in a browser page; backend selection belongs to the test project. */
export async function createStudioFixture(canvas: HTMLCanvasElement, backend: GPUBackend, capture?: (name: string) => Promise<void>, nativeClipboard = false) {
	const bios = new Uint8Array(await (await fetch('/bios.rom')).arrayBuffer());
	const cart = new Uint8Array(await (await fetch('/cart.rom')).arrayBuffer());
	const clock = new VirtualHeadlessClock();
	const browserInput = nativeClipboard ? new BrowserInputHub(canvas, canvas, clock, null, HOST_SUPERVISOR_KEY_CODE) : undefined;
	const input = new Input(clock, browserInput ?? new HeadlessInputHub(), -1);
	const display = new BrowserVideoOutput(canvas, null, 'fit');
	const browserClipboard = nativeClipboard ? new BrowserClipboard() : undefined;
	let textInput: BrowserTextInput | undefined;
	const driver = await createStudioDriver({
		bios, cart, files: {
			system: new Uint8Array(await (await fetch('/build/system/index.bin')).arrayBuffer()),
			cartridge: new Uint8Array(await (await fetch('/build/index.bin')).arrayBuffer()),
		}, clock, input, display, backend, clipboard: browserClipboard ?? new HeadlessClipboard(), storage: localStorage,
		workspace: new HttpWorkspaceRecordProvider(), encodePngImage, decodeImage,
		createGraphLayoutEngine: () => new BrowserGraphLayoutEngine(new Worker('/graph-layout.worker.js')),
		createProgramCheckEngine: () => new BrowserProgramCheckEngine(new Worker('/program-check.worker.js')),
		attach(ide) {
			if (browserInput === undefined) return;
			textInput = new BrowserTextInput(canvas, display.geometry, ide.editor);
			browserClipboard!.bindInput(browserInput, () => ide.editor.clipboardTarget, reportClipboardFailure);
			browserInput.setKeyboardCapture(input.shouldCaptureKey);
			browserInput.setNativeKeyHandler(textInput.handleKey);
			browserInput.setNativePointerHandler(event => ide.editor.dispatchPointer(event));
			browserInput.setNativeWheelHandler(event => ide.editor.dispatchWheel(event));
		},
		layoutDisplay() { display.refreshLayout(); },
		beforeFrame() { display.prepareFrame(); },
		afterFrame() { display.finishFrame(); textInput?.refresh(); },
		async yieldFrame(hostFrames) {
			// Virtual time can submit far ahead of the real browser GPU. Keep a
			// bounded batch without dropping any host frame or emulating readback.
			if (backend instanceof WebGPUBackend && hostFrames % WEBGPU_HOST_FRAMES_IN_FLIGHT === 0) {
				await backend.device.queue.onSubmittedWorkDone();
			}
			await yieldBrowserTask();
		},
	});
	// A screenshot observes the next ordinary presented frame. This active
	// checkpoint advances the host and, unless paused, the guest.
	const captureCheckpoint = capture === undefined ? undefined : async (name: string) => {
		await driver.frame(); await capture(name);
	};
	return { ...driver, capture: captureCheckpoint };
}

export type StudioFixture = Awaited<ReturnType<typeof createStudioFixture>>;
