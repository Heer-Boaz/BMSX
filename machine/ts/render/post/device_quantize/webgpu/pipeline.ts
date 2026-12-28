import { GX_GPU_DISPLAY_SHADER, type GxGpuDisplay } from '../../../backend/webgpu/gx_gpu_display';
import type { WebGPUBackend } from '../../../backend/webgpu/backend';
import type { DeviceQuantizePipelineState } from '../../../presentation_chain';
import { DEVICE_QUANTIZE_LUT_HEIGHT, DEVICE_QUANTIZE_LUT_WIDTH, type DeviceQuantizeLuts } from '../lut';
import fullscreenVertex from '../../webgpu/shaders/fullscreen.vert.wgsl';
import fragment from './shaders/device_quantize.frag.wgsl';

export class WebGPUDeviceQuantize {
	private readonly pipeline: GPURenderPipeline;
	private readonly textures = new Map<DeviceQuantizeLuts, { texture: GPUTexture; group: GPUBindGroup }>();
	private readonly attachment: GPURenderPassColorAttachment = { view: null, loadOp: 'clear', storeOp: 'store' };
	private readonly pass: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };

	constructor(private readonly backend: WebGPUBackend, private readonly display: GxGpuDisplay) {
		const device = backend.device;
		const lut = device.createBindGroupLayout({
			entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }],
		});
		this.pipeline = device.createRenderPipeline({
			label: 'webgpu_device_quantize',
			layout: device.createPipelineLayout({ bindGroupLayouts: [display.layout, lut] }),
			vertex: { module: device.createShaderModule({ code: fullscreenVertex }) },
			fragment: { module: device.createShaderModule({ code: GX_GPU_DISPLAY_SHADER + fragment }), targets: [{ format: 'rgba8unorm' }] },
		});
	}

	draw(encoder: GPUCommandEncoder, state: DeviceQuantizePipelineState): void {
		const backend = this.backend;
		let lut = this.textures.get(state.luts);
		if (!lut) {
			const texture = backend.createSampledTexture(state.luts.texture, DEVICE_QUANTIZE_LUT_WIDTH, DEVICE_QUANTIZE_LUT_HEIGHT);
			const group = backend.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(1),
				entries: [{ binding: 0, resource: backend.textureView(texture) }] });
			lut = { texture, group };
			this.textures.set(state.luts, lut);
		}
		this.attachment.view = backend.textureView(state.targetColorTex as GPUTexture);
		const pass = encoder.beginRenderPass(this.pass);
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, this.display.source(state.colorTex as GPUTexture), this.display.offset, 0, 1);
		pass.setBindGroup(1, lut.group);
		pass.draw(3);
		pass.end();
	}

	dispose(): void {
		for (const { texture } of this.textures.values()) texture.destroy();
	}
}
