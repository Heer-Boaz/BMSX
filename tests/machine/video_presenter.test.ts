import assert from 'node:assert/strict';
import test from 'node:test';

import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import type { HeadlessTexture } from 'bmsx-machine/render/backend/backend';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import type { CRTPipelineState } from 'bmsx-machine/render/presentation_chain';
import { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';

type DeviceOutput = Parameters<VideoPresenter['submitScanout']>[0];

/** A backend with a CRT pass; these frames draw nothing. */
class CrtBackend extends HeadlessGPUBackend {
	signal: HeadlessTexture | null = null;
	override executeGxGpuPresentation(): null { return null; }
	renderCRT(state: CRTPipelineState): void { this.signal = state.signalTex as HeadlessTexture | null; }
}

/** A host that can double low-resolution CRT pictures only. */
function present(backend: HeadlessGPUBackend) {
	const output = Object.assign(new OffscreenVideoOutput(256, 212), {
		presentationScale: (crt: boolean, width: number, height: number) => crt && width <= 320 && height <= 256 ? 2 : 1,
	});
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
	// The grille alone still needs the two complementary columns.
	presenter.enable_noise = presenter.enable_colorbleed = presenter.enable_scanlines = false;
	presenter.enable_blur = presenter.enable_glow = presenter.enable_fringing = false;
	assert.deepEqual(presented(), [640, 480, 320, 240]);
	// A CRT without effects is a plain copy.
	presenter.enable_aperture = false;
	assert.deepEqual(presented(), [320, 240, 320, 240]);
	// Studio's workspace owns its raster size, whatever the CRT does.
	presenter.setFixedRenderTargetSize(1000, 700, 500, 350);
	assert.deepEqual(presented(), [1000, 700, 500, 350]);
	presenter.useScanoutRenderTargetSize();
	assert.deepEqual(presented(), [320, 240, 320, 240]);
});

test('only doubled pictures with neighbour taps share a source-sized CRT signal', () => {
	const backend = new CrtBackend(PSX_MACHINE_SPEC.gxGpuVramBytes);
	const { presenter, presented } = present(backend);
	presenter.setScanoutSize(320, 240);
	assert.deepEqual(presented(), [640, 480, 320, 240]);
	const signal = backend.signal!;
	assert.deepEqual([signal.width, signal.height], [320, 240]);
	presented();
	assert.equal(backend.signal, signal);
	// The output stays the same size, but this time every pixel is a source pixel.
	presenter.setScanoutSize(640, 480);
	assert.deepEqual(presented(), [640, 480, 640, 480]);
	assert.equal(backend.signal, null);
	presenter.setScanoutSize(320, 240);
	presenter.enable_blur = presenter.enable_fringing = presenter.enable_scanlines = presenter.enable_aperture = false;
	assert.deepEqual(presented(), [640, 480, 320, 240]);
	assert.equal(backend.signal, null);
});

test('a backend without a CRT presents at the scanout size', () => {
	class CopyBackend extends HeadlessGPUBackend {
		override executeGxGpuPresentation(): null { return null; }
	}
	const { presenter, presented } = present(new CopyBackend(PSX_MACHINE_SPEC.gxGpuVramBytes));
	assert.equal(presenter.crt_postprocessing_enabled, true);
	assert.deepEqual(presented(), [256, 212, 256, 212]);
});
