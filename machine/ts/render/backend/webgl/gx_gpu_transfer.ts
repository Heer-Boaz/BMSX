import { gxGpuTransferHeight, gxGpuTransferWidth } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_COMMAND_COPY_VRAM_TO_VRAM, type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import type { GxGpuDirtyRegions } from '../gx_gpu_dirty_regions';
import { GX_GPU_DRAW_TARGET_COUNT } from '../gx_gpu_draw_targets';
import { gxGpuWriteQuadIndices } from '../gx_gpu_geometry';
import {
	gxGpuMaskBitSetWhileDrawing, gxGpuTransferEmittedPixelCount, gxGpuTransferX, gxGpuTransferY, submitGxGpuVramCopy,
} from '../gx_gpu_render_rules';
import { GxGpuTransfer } from '../gx_gpu_transfer';
import { GX_GPU_UPLOAD_ROWS, GxGpuUploads } from '../gx_gpu_uploads';
import { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../texture_params';
import { glSetTexture2DParams } from './gl_resources';
import type { WebGLGxGpuDrawTargets } from './gx_gpu_draw_targets';
import vertex from './shaders/gx_gpu_transfer.vert.glsl';
import fragment from './shaders/gx_gpu_transfer.frag.glsl';

class GxGpuTransferProgram {
	readonly setMaskBit: WebGLUniformLocation;
	mask = false;
	constructor(gl: WebGL2RenderingContext, readonly id: WebGLProgram) {
		this.setMaskBit = gl.getUniformLocation(id, 'u_setMaskBit');
	}
}

export class WebGLGxGpuTransfer {
	private readonly transfer = new GxGpuTransfer();
	private readonly uploads = new GxGpuUploads();
	private readonly extent = new GxGpuVramCopyRect();
	private readonly vao: WebGLVertexArrayObject;
	private readonly vertexBuffer: WebGLBuffer;
	private readonly indexBuffer: WebGLBuffer;
	private readonly uploadProgram: GxGpuTransferProgram;
	private readonly copyProgram: GxGpuTransferProgram;
	private readonly pages = new Array<WebGLTexture>(3);
	private page = -1;

	constructor(private readonly targets: WebGLGxGpuDrawTargets, private readonly demand: GxGpuDirtyRegions, defines: string) {
		const backend = targets.backend, gl = backend.gl;
		this.extent.right = GX_GPU_VRAM_X_ADDRESS_PERIOD;
		this.extent.bottom = backend.gxGpuVramTextureRows;
		const shader = backend.compileShader(gl.VERTEX_SHADER, vertex, 'gx_gpu_transfer', 'vs', defines);
		this.uploadProgram = new GxGpuTransferProgram(gl, backend.buildProgramWithVertexShader(
			shader, fragment, 'gx_gpu_upload', '#define GX_GPU_CPU_UPLOAD 1\n'));
		this.copyProgram = new GxGpuTransferProgram(gl, backend.buildProgramWithVertexShader(
			shader, fragment, 'gx_gpu_copy', '#define GX_GPU_CPU_UPLOAD 0\n'));
		gl.deleteShader(shader);

		this.vao = backend.createVertexArray();
		backend.bindVertexArray(this.vao);
		this.vertexBuffer = gl.createBuffer();
		backend.bindArrayBuffer(this.vertexBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, false, 8, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, false, 8, 4);
		const indices = new Uint16Array(GxGpuTransfer.quadCapacity * 6);
		for (let quad = 0; quad < GxGpuTransfer.quadCapacity; ++quad) gxGpuWriteQuadIndices(indices, quad * 6, quad * 4);
		this.indexBuffer = gl.createBuffer();
		backend.bindElementArrayBuffer(this.indexBuffer);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
		backend.accountUpload('index', indices.byteLength);
		backend.bindVertexArray(null);
	}

	destroy(): void {
		const backend = this.targets.backend, gl = backend.gl;
		backend.deleteVertexArray(this.vao);
		backend.destroyBuffer(this.vertexBuffer);
		backend.destroyBuffer(this.indexBuffer);
		gl.deleteProgram(this.uploadProgram.id);
		gl.deleteProgram(this.copyProgram.id);
		for (const texture of this.pages) if (texture) backend.destroyTexture(texture);
	}

	private uploadPage(pixels: Uint16Array, start: number, count: number): void {
		const backend = this.targets.backend, gl = backend.gl;
		this.page = (this.page + 1) % this.pages.length;
		backend.setActiveTexture(0);
		let texture = this.pages[this.page];
		if (!texture) {
			texture = this.pages[this.page] = gl.createTexture();
			backend.bindTexture2D(texture);
			gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16UI, GX_GPU_VRAM_X_ADDRESS_PERIOD, GX_GPU_UPLOAD_ROWS);
			glSetTexture2DParams(gl, RGBA8_LINEAR_TEXTURE_PARAMS);
		} else {
			backend.bindTexture2D(texture);
		}
		const rows = (count / GX_GPU_VRAM_X_ADDRESS_PERIOD) | 0;
		const tail = count % GX_GPU_VRAM_X_ADDRESS_PERIOD;
		if (rows) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, rows,
			gl.RED_INTEGER, gl.UNSIGNED_SHORT, pixels, start);
		if (tail) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, rows, tail, 1,
			gl.RED_INTEGER, gl.UNSIGNED_SHORT, pixels, start + rows * GX_GPU_VRAM_X_ADDRESS_PERIOD);
		backend.accountUpload('texture', count * 2);
	}

	replace(snapshot: Uint16Array): void {
		this.targets.regions.replace(true);
		this.uploadPage(snapshot, 0, snapshot.length);
		this.transfer.begin(0, 0, this.extent.right, 1, this.extent.bottom);
		this.transfer.emitUpload(this.extent, 0);
		this.transfer.endDraw(GX_GPU_DRAW_TARGET_COUNT, 0, 0, 0);
		this.draw(this.uploadProgram, this.pages[this.page], 0);
	}

	prepare(commands: GxGpuCommandBufferView, first: number, limit: number): void {
		const uploads = this.uploads;
		uploads.prepare(commands, first, limit);
		if (uploads.count) this.uploadPage(uploads.pixels, uploads.start, uploads.count);
	}

	execute(commands: GxGpuCommandBufferView, index: number): void {
		if (commands.commandKind[index] === GX_GPU_COMMAND_COPY_VRAM_TO_VRAM) {
			submitGxGpuVramCopy(this, commands, index, this.targets.backend.gxGpuVramTextureRowMask,
				WebGLGxGpuTransfer.selectCopy, WebGLGxGpuTransfer.copyArea);
			return;
		}
		const start = commands.commandWordStart[index], ext = commands.commandVramYAddressExtensionWord[index];
		const xy = commands.words[start + 1], size = commands.words[start + 2];
		const width = gxGpuTransferWidth(size);
		const pixels = gxGpuTransferEmittedPixelCount(width, gxGpuTransferHeight(size), commands.commandWordCount[index]);
		this.targets.regions.prepareUpload(this.transfer, this.uploads.offsets[index], gxGpuTransferX(xy), gxGpuTransferY(xy, ext),
			width, (pixels / width) | 0, pixels % width, ext);
		if (this.transfer.quadCount) this.draw(this.uploadProgram, this.pages[this.page], commands.commandMaskBitModeWord[index]);
	}

	private static selectCopy(gx: WebGLGxGpuTransfer, x: number, y: number, width: number, height: number, ext: number): void {
		gx.targets.regions.selectCopy(x, y, width, height, ext);
	}

	private static copyArea(gx: WebGLGxGpuTransfer, sx: number, sy: number, x: number, y: number, width: number,
		height: number, mask: number, ext: number, feedbackX: number): void {
		gx.targets.regions.prepareCopy(gx.transfer, gx.demand, sx, sy, x, y, width, height, ext, feedbackX);
		gx.draw(gx.copyProgram, gx.targets.base, mask);
	}

	private draw(program: GxGpuTransferProgram, texture: WebGLTexture, mask: number): void {
		const transfer = this.transfer, targets = this.targets, backend = targets.backend, gl = backend.gl;
		backend.bindVertexArray(this.vao);
		backend.bindArrayBuffer(this.vertexBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, transfer.vertices, gl.STREAM_DRAW, 0, transfer.quadCount * 16);
		backend.accountUpload('vertex', transfer.quadCount * 32);
		backend.useProgram(program.id);
		const set = gxGpuMaskBitSetWhileDrawing(mask);
		if (program.mask !== set) {
			gl.uniform1f(program.setMaskBit, +set);
			program.mask = set;
		}
		backend.setActiveTexture(0);
		backend.bindTexture2D(texture);
		targets.bindOpaque(mask);
		for (let i = 0; i < transfer.drawCount; ++i) {
			const draw = transfer.draws[i];
			targets.bindDraw(draw.target, false);
			backend.setViewportRect(-draw.left, -draw.top, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
			gl.drawElements(gl.TRIANGLES, draw.quadCount * 6, gl.UNSIGNED_SHORT, draw.firstQuad * 12);
		}
	}
}
