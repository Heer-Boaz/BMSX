import assert from 'node:assert/strict';
import test from 'node:test';

import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';

type DeviceOutput = Parameters<VideoPresenter['submitScanout']>[0];

/** A backend with a CRT pass; these frames draw nothing. */
class CrtBackend extends HeadlessGPUBackend {
	override executeGxGpuPresentation(): null { return null; }
	renderCRT(): void {}
}

/** A presenter on a host that gives the CRT two pixels per scanout pixel, and the size of its next frame. */
function present(backend: HeadlessGPUBackend) {
	const output = Object.assign(new OffscreenVideoOutput(256, 212), { presentationScale: 2 });
	backend.resizePresentationTarget(256, 212);
	const presenter = new VideoPresenter(output, backend, 256, 212);
	presenter.initialize();
	return { presenter, presented() {
		presenter.submitScanout({ pcrtcScanout: { outputActive: false } } as DeviceOutput, false);
		presenter.present();
		const { width, height } = backend.latestPresentedFrame!;
		return [width, height, presenter.displayedViewportSize.x, presenter.displayedViewportSize.y];
	} };
}

test('the presentation target has the host scale only while the CRT draws', () => {
	const { presenter, presented } = present(new CrtBackend(PSX_MACHINE_SPEC.gxGpuVramBytes));
	assert.deepEqual(presented(), [512, 424, 256, 212]);
	presenter.crt_postprocessing_enabled = false;
	assert.deepEqual(presented(), [256, 212, 256, 212]);
	presenter.setScanoutSize(320, 240);
	assert.deepEqual(presented(), [320, 240, 320, 240]);
	presenter.crt_postprocessing_enabled = true;
	assert.deepEqual(presented(), [640, 480, 320, 240]);
	// A CRT without effects is a plain copy.
	presenter.enable_noise = presenter.enable_colorbleed = presenter.enable_scanlines = false;
	presenter.enable_blur = presenter.enable_glow = presenter.enable_fringing = false;
	assert.deepEqual(presented(), [320, 240, 320, 240]);
	// Studio's workspace owns its raster size, whatever the CRT does.
	presenter.setFixedRenderTargetSize(1000, 700, 500, 350);
	assert.deepEqual(presented(), [1000, 700, 500, 350]);
	presenter.useScanoutRenderTargetSize();
	assert.deepEqual(presented(), [320, 240, 320, 240]);
});

test('a backend without a CRT presents at the scanout size', () => {
	class CopyBackend extends HeadlessGPUBackend {
		override executeGxGpuPresentation(): null { return null; }
	}
	const { presenter, presented } = present(new CopyBackend(PSX_MACHINE_SPEC.gxGpuVramBytes));
	assert.equal(presenter.crt_postprocessing_enabled, true);
	assert.deepEqual(presented(), [256, 212, 256, 212]);
});
