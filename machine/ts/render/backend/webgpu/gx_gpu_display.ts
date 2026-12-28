import type { GxGpuPcrtcScanout } from '../../../machine/devices/gx/gpu_pcrtc';
import type { GxGpuPipelineState } from '../../presentation_chain';
import fullscreenVertex from '../../post/webgpu/shaders/fullscreen.vert.wgsl';
import { GX_GPU_DISPLAY_TARGET as DISPLAY, GX_GPU_DRAW_TARGET_COUNT as BASE } from '../gx_gpu_draw_targets';
import type { WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import display from './shaders/gx_gpu_display.wgsl';
import extract from './shaders/gx_gpu_extract.frag.wgsl';
import words from './shaders/gx_gpu_words.wgsl';

export const GX_GPU_DISPLAY_SHADER = words + display;
const VIEW_BYTES = 32;
const PROGRESSIVE = 2;

export function createGxGpuDisplayLayout(device: GPUDevice): GPUBindGroupLayout {
	return device.createBindGroupLayout({ entries: [
		{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
		{ binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { hasDynamicOffset: true } },
	] });
}

export class GxGpuDisplay {
	readonly layout: GPUBindGroupLayout;
	readonly binding: GPUBufferBinding;
	readonly offset = new Uint32Array(1);
	private readonly slotBytes: number;
	private readonly views = Array.from({ length: 4 }, () => new Uint32Array(VIEW_BYTES >> 2));
	private readonly sources = new WeakMap<GPUTexture, GPUBindGroup>();
	private readonly pipelines = new Array<GPURenderPipeline>(2);
	private readonly attachment: GPURenderPassColorAttachment = { view: null, loadOp: 'clear', storeOp: 'store' };
	private readonly pass: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };

	constructor(private readonly targets: WebGpuGxGpuDrawTargets) {
		const device = targets.backend.device;
		// Slot zero stays zero-initialized for an ordinary RGBA8 texture.
		// Cache one view per field plus two distinct extract inputs: a
		// strided extract and display can share one WebGPU command buffer.
		this.slotBytes = Math.max(VIEW_BYTES, device.limits.minUniformBufferOffsetAlignment);
		const buffer = device.createBuffer({ size: (1 + this.views.length) * this.slotBytes,
			usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.binding = { buffer, size: VIEW_BYTES };
		this.layout = targets.backend.displayPrograms.sourceLayout;
	}

	source(texture: GPUTexture): GPUBindGroup {
		let source = this.sources.get(texture);
		if (!source) {
			const backend = this.targets.backend;
			source = backend.device.createBindGroup({ layout: this.layout, entries: [
				{ binding: 0, resource: backend.textureView(texture) },
				{ binding: 1, resource: this.binding },
			] });
			this.sources.set(texture, source);
		}
		return source;
	}

	private setView(slot: number, x: number, y: number, width: number, height: number, stride: number, field: number): void {
		const view = this.views[slot];
		this.offset[0] = (slot + 1) * this.slotBytes;
		if (view[0] === x && view[1] === y && view[2] === width && view[3] === height
			&& view[4] === stride && view[5] === field) return;
		view[0] = x;
		view[1] = y;
		view[2] = width;
		view[3] = height;
		view[4] = stride;
		view[5] = field;
		this.targets.backend.device.queue.writeBuffer(this.binding.buffer, this.offset[0], view);
	}

	select(scanout: GxGpuPcrtcScanout, quantize: boolean): GPUTexture | null {
		const targets = this.targets, regions = targets.regions;
		const index = regions.findDisplay(scanout);
		if (index < 0) return null;
		const width = scanout.outputWidth, height = scanout.outputHeight;
		const circuit = scanout.circuits[0], stride = circuit.linearFieldSourceRowStep;
		const slot = scanout.interlaced ? scanout.field : 0;
		const field = scanout.interlaced ? slot : PROGRESSIVE;
		const texture = targets.textures[index];
		if (index !== BASE || quantize) {
			// A LUT consumes the view immediately and retains its own output.
			// Otherwise the VFB stays pinned until the first write or commit.
			if (!quantize) regions.pinnedDisplay = index;
			this.setView(slot, regions.displayX, regions.displayY, width, height, stride, field);
			return texture;
		}
		const rows = circuit.fieldDisplayLineCount;
		regions.prepareDisplay(width, rows, stride === 1);
		if (stride === 2) {
			this.setView(2 + slot, regions.displayX, regions.displayY, width, rows, stride, PROGRESSIVE);
			this.extract(targets.stream.outsidePass(), texture, targets.textures[DISPLAY], width, rows, true);
		}
		this.setView(slot, 0, 0, width, height, 1, field);
		return targets.textures[DISPLAY];
	}

	private extract(encoder: GPUCommandEncoder, texture: GPUTexture, target: GPUTexture,
		width: number, height: number, rawField: boolean): void {
		const backend = this.targets.backend, device = backend.device;
		let pipeline = this.pipelines[+rawField];
		if (!pipeline) {
			const entryPoint = rawField ? 'field' : 'rgb';
			pipeline = this.pipelines[+rawField] = device.createRenderPipeline({
				label: 'gx_gpu_' + entryPoint,
				layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
				vertex: { module: device.createShaderModule({ code: fullscreenVertex }) },
				fragment: { module: device.createShaderModule({ code: GX_GPU_DISPLAY_SHADER + extract }),
					entryPoint, targets: [{ format: 'rgba8unorm' }] },
			});
		}
		this.attachment.view = backend.textureView(target);
		const pass = encoder.beginRenderPass(this.pass);
		pass.setPipeline(pipeline);
		pass.setBindGroup(0, this.source(texture), this.offset, 0, 1);
		pass.setScissorRect(0, 0, width, height);
		pass.draw(3);
		pass.end();
	}

	capture(encoder: GPUCommandEncoder, texture: GPUTexture, state: GxGpuPipelineState): GPUTexture {
		if (this.offset[0] === 0) return texture;
		const target = (state.target ??= this.targets.backend.createColorTexture(state.width, state.height, false)) as GPUTexture;
		this.extract(encoder, texture, target, state.width, state.height, false);
		return target;
	}

	release(): void {
		this.targets.regions.pinnedDisplay = -1;
		this.offset[0] = 0;
	}

	dispose(): void {
		this.binding.buffer.destroy();
	}
}
