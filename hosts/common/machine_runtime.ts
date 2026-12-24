import { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { gxGpuDisplayModeScreenWidth, gxGpuVerticalVisibleLines } from 'bmsx-machine/machine/devices/gx/gpu_display';
import type { MachineModelSpec } from 'bmsx-spec/bmsx/model';
import { parseSystemRomImage } from 'bmsx-spec/rompack/image';
import type { InputControllerInputSource } from 'bmsx-machine/machine/devices/input/contracts';
import { RenderPassLibrary } from 'bmsx-machine/render/backend/pass/library';
import { Font } from 'bmsx-machine/render/shared/bmsx_font';
import { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { VideoOutput } from 'bmsx-machine/render/video_output';
import type { GPUBackend } from 'bmsx-machine/render/backend/backend';
import { cartridgeMediaFromImage } from './cartridge_media';

export function initializeMachineRuntime(
	systemRom: Uint8Array,
	cartridgeRom: Uint8Array | null,
	machineModel: MachineModelSpec,
	input: InputControllerInputSource,
): Runtime {
	const systemImage = parseSystemRomImage(systemRom);
	return new Runtime({
		systemRomBytes: systemImage.bytes,
		cartridge: cartridgeMediaFromImage(cartridgeRom),
		machineModel,
	}, input);
}

export function initializeMachineVideoPresenter(
	runtime: Runtime,
	output: VideoOutput,
	backend: GPUBackend,
	crtPostprocessing: boolean,
): VideoPresenter {
	const gpuOutput = runtime.machine.gxGpu.readDeviceOutput();
	const viewportWidth = gxGpuDisplayModeScreenWidth(gpuOutput.displayModeWord);
	const viewportHeight = gxGpuVerticalVisibleLines(
		gpuOutput.verticalDisplayRangeWord,
		gpuOutput.displayModeWord,
	);
	backend.resizePresentationTarget(viewportWidth, viewportHeight);
	output.setDisplaySize(viewportWidth, viewportHeight, viewportWidth, viewportHeight);
	const presenter = new VideoPresenter(
		output,
		backend,
		viewportWidth,
		viewportHeight,
	);
	presenter.default_font = new Font();
	// The passes build what the presenter's options ask for, so those are set first.
	presenter.crt_postprocessing_enabled = crtPostprocessing;
	presenter.initialize(new RenderPassLibrary(backend, presenter));
	presenter.initializeDefaultTextures();
	return presenter;
}
