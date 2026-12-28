import type { WebGPUBackend } from '../../../backend/webgpu/backend';
import type { DeviceQuantizePipelineState } from '../../../presentation_chain';
import { DEVICE_QUANTIZE_LUT_HEIGHT, DEVICE_QUANTIZE_LUT_WIDTH, type DeviceQuantizeLuts } from '../lut';
import fullscreenVertex from '../../webgpu/shaders/fullscreen.vert.wgsl';
import fragment from './shaders/device_quantize.frag.wgsl';

export class WebGPUDeviceQuantize {
	private readonly pipeline: GPURenderPipeline;
	private readonly textures = new Map<DeviceQuantizeLuts, GPUTexture>();
	private readonly attachment: GPURenderPassColorAttachment = { view: null, loadOp: 'clear', storeOp: 'store' };
	private readonly pass: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };
	private revision = -1;
	private source: GPUBindGroup;

	constructor(private readonly backend: WebGPUBackend) {
		const device = backend.device;
		this.pipeline = device.createRenderPipeline({
			label: 'webgpu_device_quantize', layout: 'auto',
			vertex: { module: device.createShaderModule({ code: fullscreenVertex }) },
			fragment: { module: device.createShaderModule({ code: fragment }), targets: [{ format: 'rgba8unorm' }] },
		});
	}

	draw(encoder: GPUCommandEncoder, state: DeviceQuantizePipelineState): void {
		const backend = this.backend;
		if (this.revision !== state.configurationRevision) {
			let lut = this.textures.get(state.luts);
			if (!lut) {
				lut = backend.createSampledTexture(state.luts.texture, DEVICE_QUANTIZE_LUT_WIDTH, DEVICE_QUANTIZE_LUT_HEIGHT);
				this.textures.set(state.luts, lut);
			}
			this.source = backend.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [
				{ binding: 0, resource: backend.textureView(state.colorTex as GPUTexture) },
				{ binding: 1, resource: backend.textureView(lut) },
			] });
			this.revision = state.configurationRevision;
		}
		this.attachment.view = backend.textureView(state.targetColorTex as GPUTexture);
		const pass = encoder.beginRenderPass(this.pass);
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, this.source);
		pass.draw(3);
		pass.end();
	}

	dispose(): void {
		for (const texture of this.textures.values()) texture.destroy();
	}
}
