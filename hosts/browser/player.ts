import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { runHostFrame } from '../common/host_frame';
import { completeBrowserBoot, prepareBrowserStartup, loadBrowserMedia, showBrowserBootError } from './boot';
import { createBrowserMachine, runBrowserFrames } from './machine';

declare const BMSX_BROWSER_DEBUG: boolean;

async function startBrowserPlayer(): Promise<void> {
	try {
		const [media, startup] = await prepareBrowserStartup(BMSX_BROWSER_DEBUG,
			loadBrowserMedia(document.body.dataset.systemRom, document.body.dataset.defaultRom));
		const machine = createBrowserMachine(startup, media);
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

window.addEventListener('load', () => {
	void startBrowserPlayer();
}, { once: true });
