import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import type { GPUBackend } from '../backend';
import type { VideoPresenter } from '../../video_presenter';
import type { HostOverlayFrame } from '../../host_overlay/overlay_queue';
import type { CRTPipelineState, DeviceQuantizePipelineState, GxGpuPipelineState, Host2DPipelineState } from '../../presentation_chain';
import type { GxGpuDeviceOutput } from '../../../machine/devices/gx/device_output';
import { glSetTexture2DParams } from './gl_resources';
import { RGBA8_LINEAR_TEXTURE_PARAMS, type TextureParams } from '../texture_params';
import { TEXTURE_UNIT_POST_PROCESSING_SOURCE, TEXTURE_UNIT_UPLOAD } from './constants';
import { createHostOverlay, destroyHostOverlay, renderHost2D, type HostOverlayRuntime } from '../../host_overlay/webgl/pipeline';
import { WebGLDisplay } from '../../post/crt/webgl/pipeline';
import { WebGLDeviceQuantize } from '../../post/device_quantize/webgl/pipeline';
import { captureGxGpuVramCheckpoint, captureRenderedVramSnapshot, executeGxGpuVramCommands, WebGLGxGpuState } from './gx_gpu';
import type { GxGpu } from '../../../machine/devices/gx/gpu';
import { GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT } from 'bmsx-spec/gx/vram';

export class WebGLBackend implements GPUBackend {
	readonly type = 'webgl2';
	private display: WebGLDisplay;
	private deviceQuantize: WebGLDeviceQuantize;
	private overlay: HostOverlayRuntime;
	private readonly colorTargets = new WeakMap<WebGLTexture, WebGLFramebuffer>();
	private currentProgram: WebGLProgram = null;
	private currentVAO: WebGLVertexArrayObject = null;
	private currentArrayBuffer: WebGLBuffer = null;
	private currentElementArrayBuffer: WebGLBuffer = null;
	private cachedViewportX = -1;
	private cachedViewportY = -1;
	private cachedViewportW = -1;
	private cachedViewportH = -1;
	private cachedBlendEnabled: boolean = null;
	private cachedCullEnabled: boolean = null;
	private cachedDepthMask: boolean = null;
	private cachedDepthTestEnabled: boolean = null;
	private cachedDepthFunc: number = null;
	private cachedBlendEquationRgb = -1;
	private cachedBlendEquationAlpha = -1;
	private cachedBlendSrcRgb = -1;
	private cachedBlendDstRgb = -1;
	private cachedBlendSrcAlpha = -1;
	private cachedBlendDstAlpha = -1;
	private cachedBlendRed = 0;
	private cachedBlendGreen = 0;
	private cachedBlendBlue = 0;
	private cachedBlendAlpha = 0;
	private cachedBlendColorValid = false;
	private currentActiveTexUnit = 0;
	private boundTex2D: (WebGLTexture | null)[] = [];
	private boundUniformBuffers: (WebGLBuffer | null)[] = [];
	private boundUniformBufferOffsets = new Int32Array(16).fill(-1);
	private boundUniformBufferSizes = new Int32Array(16).fill(-1);
	private readonly uniformBufferAlignment: number;
	get context(): WebGL2RenderingContext { return this.gl; }
	public readonly gxGpuVramTextureRows: number;
	public readonly gxGpuVramTextureRowMask: number;
	public readonly gxGpuVramPhysicalWordMask: number;
	private gxGpuState: WebGLGxGpuState;
	constructor(readonly gl: WebGL2RenderingContext, gxGpuVramBytes: number) {
		this.uniformBufferAlignment = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
		this.gxGpuVramTextureRows = gxGpuVramBytes / GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT;
		this.gxGpuVramTextureRowMask = this.gxGpuVramTextureRows - 1;
		this.gxGpuVramPhysicalWordMask = (gxGpuVramBytes >>> 1) - 1;
		gl.disable(gl.DITHER);
		for (let unit = 0; unit < 32; unit += 1) {
			this.boundTex2D[unit] = null;
		}
	}

	resizePresentationTarget(width: number, height: number): void {
		this.gl.canvas.width = width;
		this.gl.canvas.height = height;
	}

	initializePresentation(presenter: VideoPresenter): void {
		this.gxGpuState = new WebGLGxGpuState(this);
		this.display = new WebGLDisplay(this, presenter);
	}

	releasePresentation(): void {
		this.bindVertexArray(null);
		this.useProgram(null);
		if (this.overlay) destroyHostOverlay(this, this.overlay);
		this.display.dispose();
		this.deviceQuantize?.dispose();
		this.gxGpuState.dispose();
		this.gxGpuState = null;
		this.display = null;
		this.deviceQuantize = null;
		this.overlay = null;
	}

	executeGxGpuPresentation(output: GxGpuDeviceOutput, state: GxGpuPipelineState, commit: boolean, quantize: boolean): WebGLTexture | null {
		const gx = this.gxGpuState;
		if (commit) gx.targets.regions.pinnedDisplay = -1;
		executeGxGpuVramCommands(gx, output, output.commandBuffer.presentCommandCount);
		if (!commit) return null;
		const scanout = output.pcrtcScanout;
		if (scanout.outputWidth === state.width && scanout.outputHeight === state.height) {
			const texture = gx.display.select(scanout, quantize);
			if (texture !== null) return texture;
		}
		gx.display.release();
		const target = (state.target ??= this.createColorTexture(state.width, state.height, false)) as WebGLTexture;
		gx.scanout.draw(this.colorTargets.get(target), state.width, state.height, scanout);
		return target;
	}

	releaseGxGpuDisplay(): void {
		this.gxGpuState.display.release();
	}

	renderDeviceQuantize(state: DeviceQuantizePipelineState): void {
		this.deviceQuantize ??= new WebGLDeviceQuantize(this);
		this.deviceQuantize.draw(state, this.colorTargets.get(state.targetColorTex as WebGLTexture));
		this.gxGpuState.display.release();
	}

	presentTexture(texture: WebGLTexture): void {
		this.display.present(texture);
	}

	renderCRT(state: CRTPipelineState): void {
		this.display.renderCRT(state, state.signalTex === null ? null : this.colorTargets.get(state.signalTex as WebGLTexture));
	}

	renderHost2D(state: Host2DPipelineState, frame: HostOverlayFrame): void {
		this.overlay ??= createHostOverlay(this);
		renderHost2D(this, this.overlay, state, frame);
	}

	drawFullscreen(source: WebGLTexture, framebuffer: WebGLFramebuffer | null, width: number, height: number): void {
		const gl = this.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		this.setViewportRect(0, 0, width, height);
		this.setDepthTestEnabled(false);
		this.setCullEnabled(false);
		this.setBlendEnabled(false);
		this.setActiveTexture(TEXTURE_UNIT_POST_PROCESSING_SOURCE);
		this.bindTexture2D(source);
		this.bindVertexArray(null);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	createTexture(data: Uint8Array | null, width: number, height: number, desc: TextureParams): WebGLTexture {
		const gl = this.gl;
		const texture = gl.createTexture();
		this.setActiveTexture(TEXTURE_UNIT_UPLOAD);
		this.bindTexture2D(texture);
		glSetTexture2DParams(gl, desc);
		const single = desc.format === 'r8unorm';
		const format = single ? gl.R8 : desc.format === 'rgba8unorm-srgb' ? gl.SRGB8_ALPHA8 : gl.RGBA8;
		gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
		if (data !== null) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, single ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, data);
		return texture;
	}

	updateTexture(texture: WebGLTexture, data: Uint8Array, width: number, height: number): void {
		const gl = this.gl;
		this.setActiveTexture(TEXTURE_UNIT_UPLOAD);
		this.bindTexture2D(texture);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
	}

	async readColorTexture(handle: WebGLTexture, state: GxGpuPipelineState): Promise<Uint8Array<ArrayBuffer>> {
		const gl = this.gl;
		const { width, height } = state;
		const pixels = new Uint8Array(width * height * 4);
		if (handle === this.gxGpuState.display.texture) {
			// Materialize the retained view only for a requested game screenshot.
			const target = (state.target ??= this.createColorTexture(width, height, false)) as WebGLTexture;
			this.display.present(handle, this.colorTargets.get(target));
		} else {
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.colorTargets.get(handle));
		}
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		const words = new Uint32Array(pixels.buffer);
		for (let top = 0, bottom = words.length - width; top < bottom; top += width, bottom -= width) {
			for (let x = 0; x < width; ++x) {
				const value = words[top + x];
				words[top + x] = words[bottom + x];
				words[bottom + x] = value;
			}
		}
		return pixels;
	}

	destroyTexture(handle: WebGLTexture): void {
		const framebuffer = this.colorTargets.get(handle);
		if (framebuffer !== undefined) {
			this.gl.deleteFramebuffer(framebuffer);
			this.colorTargets.delete(handle);
		}
		for (let unit = 0; unit < this.boundTex2D.length; ++unit) {
			if (this.boundTex2D[unit] === handle) this.boundTex2D[unit] = null;
		}
		this.gl.deleteTexture(handle);
	}

	createColorTexture(width: number, height: number, clear: boolean): WebGLTexture {
		const gl = this.gl;
		const texture = this.createTexture(null, width, height, RGBA8_LINEAR_TEXTURE_PARAMS);
		const framebuffer = this.createRenderTarget(texture);
		this.colorTargets.set(texture, framebuffer);
		if (clear) {
			gl.clearColor(0, 0, 0, 1);
			gl.clear(gl.COLOR_BUFFER_BIT);
		}
		return texture;
	}

	createRenderTarget(color: WebGLTexture): WebGLFramebuffer {
		const gl = this.gl;
		const framebuffer = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
		return framebuffer;
	}

	useProgram(program: WebGLProgram): void {
		if (this.currentProgram === program) return;
		this.gl.useProgram(program);
		this.currentProgram = program;
	}
	compileShader(type: number, source: string, label: string, stage: string, shaderDefines = ''): WebGLShader {
		const gl = this.gl;
		const shader = gl.createShader(type)!;
		if (shaderDefines.length !== 0) {
			const versionEnd = source.indexOf('\n') + 1;
			source = source.slice(0, versionEnd) + shaderDefines + source.slice(versionEnd);
		}
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			const log = gl.getShaderInfoLog(shader);
			gl.deleteShader(shader);
			throw new Error(`Shader compile failed (${label}:${stage}): ${log}`);
		}
		return shader;
	}
	// Program linking borrows both shaders; the compiling build operation owns deletion.
	linkProgram(vertexShader: WebGLShader, fragmentShader: WebGLShader, label: string): WebGLProgram {
		const gl = this.gl;
		const program = gl.createProgram()!;
		gl.attachShader(program, vertexShader);
		gl.attachShader(program, fragmentShader);
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			const log = gl.getProgramInfoLog(program);
			gl.deleteProgram(program);
			throw new Error(`Program link failed (${label}): ${log}`);
		}
		return program;
	}
	// Shared-vertex builds borrow the vertex shader and own the fragment shader they compile.
	buildProgramWithVertexShader(
		vertexShader: WebGLShader,
		fragmentSource: string,
		label: string,
		shaderDefines = '',
	): WebGLProgram {
		const fragmentShader = this.compileShader(
			this.gl.FRAGMENT_SHADER, fragmentSource, label, 'fs', shaderDefines,
		);
		try {
			return this.linkProgram(vertexShader, fragmentShader, label);
		} finally {
			this.gl.deleteShader(fragmentShader);
		}
	}
	buildProgram(vsSource: string, fsSource: string, label: string, shaderDefines = ''): WebGLProgram {
		const gl = this.gl;
		const vertexShader = this.compileShader(gl.VERTEX_SHADER, vsSource, label, 'vs', shaderDefines);
		try {
			const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, fsSource, label, 'fs', shaderDefines);
			try {
				return this.linkProgram(vertexShader, fragmentShader, label);
			} finally {
				gl.deleteShader(fragmentShader);
			}
		} finally {
			gl.deleteShader(vertexShader);
		}
	}

	createVertexBuffer(data: ArrayBufferView, usage: 'static' | 'dynamic'): WebGLBuffer {
		const gl = this.gl;
		const buffer = gl.createBuffer();
		this.bindArrayBuffer(buffer);
		gl.bufferData(gl.ARRAY_BUFFER, data, usage === 'static' ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
		return buffer;
	}

	destroyBuffer(buffer: WebGLBuffer): void {
		if (this.currentArrayBuffer === buffer) {
			this.currentArrayBuffer = null;
		}
		if (this.currentElementArrayBuffer === buffer) {
			this.currentElementArrayBuffer = null;
		}
		for (let bindingIndex = 0; bindingIndex < this.boundUniformBuffers.length; bindingIndex += 1) {
			if (this.boundUniformBuffers[bindingIndex] === buffer) {
				this.boundUniformBuffers[bindingIndex] = null;
				this.boundUniformBufferOffsets[bindingIndex] = -1;
				this.boundUniformBufferSizes[bindingIndex] = -1;
			}
		}
		this.gl.deleteBuffer(buffer);
	}
	uniformBufferStride(byteSize: number): number {
		const alignment = this.uniformBufferAlignment;
		return byteSize + (alignment - byteSize % alignment) % alignment;
	}
	createUniformBuffer(byteSize: number, usage: 'static' | 'dynamic'): WebGLBuffer {
		const gl = this.gl;
		const buf = gl.createBuffer();
		if (!buf) throw new Error('Failed to create uniform buffer');
		gl.bindBuffer(gl.UNIFORM_BUFFER, buf);
		gl.bufferData(gl.UNIFORM_BUFFER, byteSize, usage === 'static' ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
		gl.bindBuffer(gl.UNIFORM_BUFFER, null);
		return buf;
	}

	updateUniformBuffer(buf: WebGLBuffer, data: ArrayBufferView, dstByteOffset = 0): void {
		const gl = this.gl;
		gl.bindBuffer(gl.UNIFORM_BUFFER, buf);
		gl.bufferSubData(gl.UNIFORM_BUFFER, dstByteOffset, data);
	}

	bindUniformBufferRange(bindingIndex: number, buf: WebGLBuffer, byteOffset: number, byteSize: number): void {
		if (this.boundUniformBuffers[bindingIndex] === buf
			&& this.boundUniformBufferOffsets[bindingIndex] === byteOffset
			&& this.boundUniformBufferSizes[bindingIndex] === byteSize) return;
		const gl = this.gl;
		gl.bindBufferRange(gl.UNIFORM_BUFFER, bindingIndex, buf, byteOffset, byteSize);
		this.boundUniformBuffers[bindingIndex] = buf;
		this.boundUniformBufferOffsets[bindingIndex] = byteOffset;
		this.boundUniformBufferSizes[bindingIndex] = byteSize;
	}

	// --- Render state helpers ---
	setActiveTexture(unit: number): void {
		if (this.currentActiveTexUnit === unit) return;
		this.gl.activeTexture(this.gl.TEXTURE0 + unit);
		this.currentActiveTexUnit = unit;
	}
	bindTexture2D(tex: WebGLTexture): void {
		const unit = this.currentActiveTexUnit;
		if (this.boundTex2D[unit] === tex) return;
		this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
		this.boundTex2D[unit] = tex;
	}
	beginFrame(): void {}
	endFrame(): void {}

	executeGxGpuCommandDrain(gxGpu: GxGpu): void {
		const output = gxGpu.readDeviceOutput();
		executeGxGpuVramCommands(this.gxGpuState, output, output.commandBuffer.commandCount);
		gxGpu.retireExecutedCommands();
	}
	executeGxGpuReadback(gxGpu: GxGpu): void {
		const output = gxGpu.readDeviceOutput();
		executeGxGpuVramCommands(this.gxGpuState, output, output.commandBuffer.commandCount);
		this.gxGpuState.readback.complete(output.readbackPort);
		gxGpu.retireExecutedCommands();
	}
	finishGxGpuReadbacks(): void { /* GPUREAD completes synchronously on this backend. */ }
	captureGxGpuVramSnapshot(gxGpu: GxGpu): void {
		const output = gxGpu.readVramCaptureOutput();
		captureRenderedVramSnapshot(this.gxGpuState, gxGpu, output);
	}
	captureGxGpuVramCheckpoint(gxGpu: GxGpu, video: VideoMemoryImage): void {
		captureGxGpuVramCheckpoint(this.gxGpuState, gxGpu, gxGpu.readVramCaptureOutput(), video.slot);
	}
	restoreGxGpuVramCheckpoint(video: VideoMemoryImage): void {
		this.gxGpuState.targets.restoreCheckpoint(video.slot);
	}
	releaseGxGpuVramCheckpoints(): void {
		this.gxGpuState.targets.releaseCheckpoints();
	}
	bindArrayBuffer(buf: WebGLBuffer): void {
		if (this.currentArrayBuffer === buf) return;
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buf);
		this.currentArrayBuffer = buf;
	}
	bindElementArrayBuffer(buf: WebGLBuffer): void {
		if (this.currentElementArrayBuffer === buf) return;
		this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, buf);
		this.currentElementArrayBuffer = buf;
	}
	createVertexArray(): WebGLVertexArrayObject {
		const vao = this.gl.createVertexArray();
		if (!vao) throw new Error('Failed to create VAO');
		return vao;
	}
	bindVertexArray(vao: WebGLVertexArrayObject): void {
		// VAO switch changes the element-array binding association.
		// Invalidate cached ARRAY/ELEMENT_ARRAY buffers so subsequent
		// bind calls actually rebind for the new VAO.
		if (this.currentVAO === vao) return;
		this.gl.bindVertexArray(vao);
		this.currentVAO = vao;
		// In WebGL2, ELEMENT_ARRAY_BUFFER binding is stored per-VAO.
		// If we keep the cache, we might skip binding the index buffer
		// for a freshly bound VAO, leading to INVALID_OPERATION on draw.
		this.currentElementArrayBuffer = null;
		// ARRAY_BUFFER binding is global but used during vertexAttribPointer;
		// clearing avoids stale cache preventing intended binds during VAO setup.
		this.currentArrayBuffer = null;
	}
	deleteVertexArray(vao: WebGLVertexArrayObject): void {
		if (vao) this.gl.deleteVertexArray(vao);
	}

	setViewportRect(x: number, y: number, w: number, h: number): void {
		if (this.cachedViewportX === x && this.cachedViewportY === y && this.cachedViewportW === w && this.cachedViewportH === h) return;
		this.gl.viewport(x, y, w, h);
		this.cachedViewportX = x;
		this.cachedViewportY = y;
		this.cachedViewportW = w;
		this.cachedViewportH = h;
	}
	setCullEnabled(enabled: boolean): void {
		if (this.cachedCullEnabled === enabled) return;
		if (enabled) this.gl.enable(this.gl.CULL_FACE); else this.gl.disable(this.gl.CULL_FACE);
		this.cachedCullEnabled = enabled;
	}
	setDepthMask(write: boolean): void {
		if (this.cachedDepthMask === write) return;
		this.gl.depthMask(write);
		this.cachedDepthMask = write;
	}
	setDepthTestEnabled(enabled: boolean): void {
		if (this.cachedDepthTestEnabled === enabled) return;
		if (enabled) this.gl.enable(this.gl.DEPTH_TEST); else this.gl.disable(this.gl.DEPTH_TEST);
		this.cachedDepthTestEnabled = enabled;
	}
	setDepthFunc(func: number): void {
		if (this.cachedDepthFunc === func) return;
		this.gl.depthFunc(func);
		this.cachedDepthFunc = func;
	}
	setBlendEnabled(enabled: boolean): void {
		if (this.cachedBlendEnabled === enabled) return;
		if (enabled) this.gl.enable(this.gl.BLEND); else this.gl.disable(this.gl.BLEND);
		this.cachedBlendEnabled = enabled;
	}
	setBlendEquationSeparate(rgb: number, alpha: number): void {
		if (this.cachedBlendEquationRgb === rgb && this.cachedBlendEquationAlpha === alpha) return;
		this.gl.blendEquationSeparate(rgb, alpha);
		this.cachedBlendEquationRgb = rgb;
		this.cachedBlendEquationAlpha = alpha;
	}
	setBlendFuncSeparate(srcRgb: number, dstRgb: number, srcAlpha: number, dstAlpha: number): void {
		if (this.cachedBlendSrcRgb === srcRgb
			&& this.cachedBlendDstRgb === dstRgb
			&& this.cachedBlendSrcAlpha === srcAlpha
			&& this.cachedBlendDstAlpha === dstAlpha) return;
		this.gl.blendFuncSeparate(srcRgb, dstRgb, srcAlpha, dstAlpha);
		this.cachedBlendSrcRgb = srcRgb;
		this.cachedBlendDstRgb = dstRgb;
		this.cachedBlendSrcAlpha = srcAlpha;
		this.cachedBlendDstAlpha = dstAlpha;
	}
	setBlendColor(red: number, green: number, blue: number, alpha: number): void {
		if (this.cachedBlendColorValid
			&& this.cachedBlendRed === red
			&& this.cachedBlendGreen === green
			&& this.cachedBlendBlue === blue
			&& this.cachedBlendAlpha === alpha) return;
		this.gl.blendColor(red, green, blue, alpha);
		this.cachedBlendRed = red;
		this.cachedBlendGreen = green;
		this.cachedBlendBlue = blue;
		this.cachedBlendAlpha = alpha;
		this.cachedBlendColorValid = true;
	}
}
