import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { runHostFrame } from '../common/host_frame';
import { completeBrowserBoot, prepareBrowserStartup, showBrowserBootError } from './boot';
import { createBrowserMachine, runBrowserFrames } from './machine';
import { browserCartridgePath, type BrowserBootMedia } from './media';
import { BrowserSaveStorage } from './save_storage';

declare const BMSX_BROWSER_DEBUG: boolean;

export async function runBrowserPlayer(pendingMedia: Promise<BrowserBootMedia>): Promise<void> {
	try {
		const [media, startup] = await prepareBrowserStartup(BMSX_BROWSER_DEBUG, pendingMedia);
		const machine = createBrowserMachine(startup, media,
			new BrowserSaveStorage(new URL(browserCartridgePath(document.body.dataset.defaultRom), window.location.href).pathname.split('/').pop()!));
		startup.controlView?.showButtons(parseCartridgePackage(media.cartridgeRom).manifest.buttons);
		const { runtime, presenter, audioOutput, systemOutput, presentation, frameSession, hostOverlayMenu } = machine;
		runtime.resetForSystemBoot();
		runtime.boot();
		systemOutput.flush(runtime, startup.logOutput);
		audioOutput.device.select(audioOutput);
		runBrowserFrames(startup, machine, currentTime => runHostFrame(frameSession, runtime, presenter, startup.input, audioOutput,
			systemOutput, startup.logOutput, presentation, hostOverlayMenu, currentTime));
		completeBrowserBoot();
	} catch (error) {
		showBrowserBootError(error);
	}
}
