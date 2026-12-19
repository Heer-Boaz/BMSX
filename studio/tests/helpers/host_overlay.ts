import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import { OverlayRenderer } from '../../runtime/overlay_renderer';
import { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';

export function createHostOverlayFixture(width: number, height: number) {
	const backend = new HeadlessGPUBackend(width, height, PSX_MACHINE_SPEC.gxGpuVramBytes);
	backend.resizePresentationTarget(width, height);
	const output = new OffscreenVideoOutput(width, height);
	const presenter = new VideoPresenter(output, backend, width, height);
	const queue = presenter.hostOverlayQueue;
	const renderer = new OverlayRenderer(queue, { width, height });
	return { backend, output, presenter, queue, renderer };
}
