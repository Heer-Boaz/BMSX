import { gxGpuTransferHeight, gxGpuTransferWidth } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_COMMAND_COPY_VRAM_TO_VRAM, type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import type { GxGpuDirtyRegions } from '../gx_gpu_dirty_regions';
import { GX_GPU_DRAW_TARGET_COUNT } from '../gx_gpu_draw_targets';
import {
	gxGpuMaskBitCheckBeforeDraw, gxGpuTransferEmittedPixelCount, gxGpuTransferX, gxGpuTransferY, submitGxGpuVramCopy,
} from '../gx_gpu_render_rules';
import { GX_GPU_UPLOAD_ROWS, GxGpuUploads } from '../gx_gpu_uploads';
import { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import { GX_GPU_CHECK_MASK, type WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import { GX_GPU_DRAW_LAYOUT } from './gx_gpu_stream';
import position from './shaders/gx_gpu_raster_position.wgsl';
import transfer from './shaders/gx_gpu_transfer.wgsl';
import words from './shaders/gx_gpu_words.wgsl';

const TRANSFER: GPUVertexBufferLayout = {
	arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'uint16x4' }],
};

export class WebGpuGxGpuTransfer {
	private readonly uploads = new GxGpuUploads();
	private readonly extent = new GxGpuVramCopyRect();
	private readonly uploadLayout: GPUBindGroupLayout;
	private readonly page: GPUBuffer;
	private readonly pageGroup: GPUBindGroup;
	private readonly upload = new Array<GPURenderPipeline>(2);
	private readonly copy = new Array<GPURenderPipeline>(2);

	constructor(private readonly targets: WebGpuGxGpuDrawTargets, private readonly demand: GxGpuDirtyRegions) {
		const device = targets.backend.device;
		this.extent.right = GX_GPU_VRAM_X_ADDRESS_PERIOD;
		this.extent.bottom = targets.backend.gxGpuVramTextureRows;
		this.uploadLayout = device.createBindGroupLayout({
			entries: [{ binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }],
		});
		this.page = device.createBuffer({
			size: GX_GPU_UPLOAD_ROWS * GX_GPU_VRAM_X_ADDRESS_PERIOD * 2,
			usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
		});
		this.pageGroup = this.bindWords(this.page);
		const module = device.createShaderModule({ label: 'gx_gpu_transfer', code: words + position + transfer });
		const vertex = { module, entryPoint: 'vs_main', buffers: [TRANSFER, GX_GPU_DRAW_LAYOUT] };
		const upload = device.createPipelineLayout({ bindGroupLayouts: [this.uploadLayout] });
		const copy = device.createPipelineLayout({ bindGroupLayouts: [targets.sourceLayout] });
		for (let check = 0; check < 2; ++check) {
			const colors: GPUColorTargetState[] = [{ format: 'rgba8unorm', blend: check ? GX_GPU_CHECK_MASK : undefined }];
			this.upload[check] = device.createRenderPipeline({
				label: 'gx_gpu_upload', layout: upload, vertex, fragment: {
					module, entryPoint: 'fs_upload', targets: colors, constants: { pitch: GX_GPU_VRAM_X_ADDRESS_PERIOD },
				},
			});
			this.copy[check] = device.createRenderPipeline({
				label: 'gx_gpu_copy', layout: copy, vertex, fragment: { module, entryPoint: 'fs_copy', targets: colors },
			});
		}
	}

	bindWords(buffer: GPUBuffer): GPUBindGroup {
		return this.targets.backend.device.createBindGroup({
			layout: this.uploadLayout, entries: [{ binding: 1, resource: { buffer } }],
		});
	}

	replace(snapshot: Uint8Array): void {
		const targets = this.targets, backend = targets.backend;
		backend.device.queue.writeBuffer(this.page, 0, snapshot);
		backend.accountUpload('texture', snapshot.byteLength);
		targets.regions.replace(true);
		this.writeVram(this.pageGroup);
		// The first command interval can reuse this page immediately.
		targets.stream.submit();
	}

	writeVram(source: GPUBindGroup): void {
		const targets = this.targets, transfer = targets.stream.transfer;
		transfer.begin(0, 0, this.extent.right, 1, this.extent.bottom);
		transfer.emitUpload(this.extent, 0);
		transfer.endDraw(GX_GPU_DRAW_TARGET_COUNT, 0, 0, 0);
		targets.stream.drawTransfer(targets.textures, source, this.upload[0], 0);
	}

	prepare(commands: GxGpuCommandBufferView, first: number, limit: number): void {
		const uploads = this.uploads;
		uploads.prepare(commands, first, limit);
		if (!uploads.count) return;
		const backend = this.targets.backend;
		backend.device.queue.writeBuffer(this.page, 0, uploads.pixels.buffer, uploads.start * 2, uploads.count * 2);
		backend.accountUpload('texture', uploads.count * 2);
	}

	execute(commands: GxGpuCommandBufferView, index: number): void {
		const targets = this.targets, stream = targets.stream;
		if (commands.commandKind[index] === GX_GPU_COMMAND_COPY_VRAM_TO_VRAM) {
			submitGxGpuVramCopy(this, commands, index, targets.backend.gxGpuVramTextureRowMask,
				WebGpuGxGpuTransfer.selectCopy, WebGpuGxGpuTransfer.copyArea);
			return;
		}
		const start = commands.commandWordStart[index], ext = commands.commandVramYAddressExtensionWord[index];
		const xy = commands.words[start + 1], size = commands.words[start + 2], mask = commands.commandMaskBitModeWord[index];
		const width = gxGpuTransferWidth(size);
		const pixels = gxGpuTransferEmittedPixelCount(width, gxGpuTransferHeight(size), commands.commandWordCount[index]);
		stream.reserveTransfer();
		targets.regions.prepareUpload(stream.transfer, this.uploads.offsets[index], gxGpuTransferX(xy), gxGpuTransferY(xy, ext),
			width, (pixels / width) | 0, pixels % width, ext);
		stream.drawTransfer(targets.textures, this.pageGroup, this.upload[+gxGpuMaskBitCheckBeforeDraw(mask)], mask);
	}

	private static selectCopy(gx: WebGpuGxGpuTransfer, x: number, y: number, width: number, height: number, ext: number): void {
		gx.targets.regions.selectCopy(x, y, width, height, ext);
	}

	private static copyArea(gx: WebGpuGxGpuTransfer, sx: number, sy: number, x: number, y: number, width: number,
		height: number, mask: number, ext: number, feedbackX: number): void {
		const targets = gx.targets, stream = targets.stream;
		stream.reserveTransfer();
		targets.regions.prepareCopy(stream.transfer, gx.demand, sx, sy, x, y, width, height, ext, feedbackX);
		stream.drawTransfer(targets.textures, targets.source, gx.copy[+gxGpuMaskBitCheckBeforeDraw(mask)], mask);
	}

	dispose(): void {
		this.page.destroy();
	}
}
