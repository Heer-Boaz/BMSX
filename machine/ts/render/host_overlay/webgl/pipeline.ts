import { HostBitmapTextures, type HostBitmap } from '../bitmap';
import type { HostMeshScene } from '../mesh';
import { WebGLHostMeshScenes } from './mesh';
import type { HostOverlayFrame } from '../overlay_queue';
import type { Host2DPipelineState } from '../../presentation_chain';
import { RGBA8_LINEAR_TEXTURE_PARAMS, RGBA8_SRGB_TEXTURE_PARAMS } from '../../backend/texture_params';
import type { WebGLBackend } from '../../backend/webgl/backend';
import { buildGxGpuDisplayProgram } from '../../backend/webgl/gx_gpu_display';
import {
	HOST_OVERLAY_INSTANCE_FLOAT_BYTES,
	HOST_OVERLAY_INSTANCE_FLOATS,
	HostOverlayQuadStream,
} from '../quad_stream';
import { HostAtlasTextures, type HostAtlas } from '../atlas';
import { HostOverlayClipState } from '../clip';
import vertexShaderCode from './shaders/host_overlay.vert.glsl';
import fragmentShaderCode from './shaders/host_overlay.frag.glsl';

export type HostOverlayRuntime = {
	gl: WebGL2RenderingContext;
	bitmaps: HostBitmapTextures<WebGLTexture>;
	meshScenes: WebGLHostMeshScenes;
	meshTextures: (WebGLTexture | undefined)[];
	program: WebGLProgram;
	vao: WebGLVertexArrayObject;
	cornerBuffer: WebGLBuffer;
	instanceFloatBuffer: WebGLBuffer;
	instanceTextureKindBuffer: WebGLBuffer;
	atlases: HostAtlasTextures<WebGLTexture>;
	glyphSampler: WebGLSampler;
	stream: HostOverlayQuadStream;
	instanceCapacity: number;
	offscreenSize: WebGLUniformLocation;
	logicalSize: WebGLUniformLocation;
	clip: HostOverlayClipState;
	floatAttributeLocations: number[];
	textureKindLocation: number;
	instanceStart: number;
};

const HOST_OVERLAY_TEXTURE_UNIT = 0;
const UNIT_QUAD_CORNERS = new Float32Array([
	0, 0,
	0, 1,
	1, 0,
	1, 0,
	0, 1,
	1, 1,
]);

const INSTANCE_ATTRIBUTES = [
	{ name: 'i_origin', size: 2, offset: 0 },
	{ name: 'i_axis_x', size: 2, offset: 2 * Float32Array.BYTES_PER_ELEMENT },
	{ name: 'i_axis_y', size: 2, offset: 4 * Float32Array.BYTES_PER_ELEMENT },
	{ name: 'i_uv0', size: 2, offset: 6 * Float32Array.BYTES_PER_ELEMENT },
	{ name: 'i_uv1', size: 2, offset: 8 * Float32Array.BYTES_PER_ELEMENT },
	{ name: 'i_color', size: 4, offset: 10 * Float32Array.BYTES_PER_ELEMENT },
	{ name: 'i_distance_range', size: 1, offset: 14 * Float32Array.BYTES_PER_ELEMENT },
];

// WebGL2 has no base-instance draw. The pass owns its VAO's instance origins.
function bindInstanceStart(backend: WebGLBackend, state: HostOverlayRuntime, start: number): void {
	if (state.instanceStart === start) return;
	const gl = state.gl;
	backend.bindArrayBuffer(state.instanceFloatBuffer);
	for (let index = 0; index < INSTANCE_ATTRIBUTES.length; index += 1) {
		const attribute = INSTANCE_ATTRIBUTES[index];
		gl.vertexAttribPointer(state.floatAttributeLocations[index], attribute.size, gl.FLOAT, false,
			HOST_OVERLAY_INSTANCE_FLOAT_BYTES, start * HOST_OVERLAY_INSTANCE_FLOAT_BYTES + attribute.offset);
	}
	backend.bindArrayBuffer(state.instanceTextureKindBuffer);
	gl.vertexAttribIPointer(state.textureKindLocation, 1, gl.UNSIGNED_INT, Uint32Array.BYTES_PER_ELEMENT,
		start * Uint32Array.BYTES_PER_ELEMENT);
	state.instanceStart = start;
}

export function createHostOverlay(backend: WebGLBackend): HostOverlayRuntime {
	const gl = backend.gl;
	const program = buildGxGpuDisplayProgram(backend, vertexShaderCode, fragmentShaderCode, 'HostOverlay');
	const stream = new HostOverlayQuadStream();
	const vao = backend.createVertexArray();
	const cornerBuffer = backend.createVertexBuffer(UNIT_QUAD_CORNERS, 'static');
	const instanceFloatBuffer = backend.createVertexBuffer(stream.floatData, 'dynamic');
	const instanceTextureKindBuffer = backend.createVertexBuffer(stream.textureKinds, 'dynamic');
	const atlases = new HostAtlasTextures(atlas => backend.createTexture(atlas.pixels, atlas.width, atlas.height,
		atlas.srgb ? RGBA8_SRGB_TEXTURE_PARAMS : RGBA8_LINEAR_TEXTURE_PARAMS) as WebGLTexture, texture => backend.destroyTexture(texture));
	const glyphSampler = gl.createSampler()!;
	gl.samplerParameteri(glyphSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.samplerParameteri(glyphSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.samplerParameteri(glyphSampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.samplerParameteri(glyphSampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

	backend.bindVertexArray(vao);
	backend.bindArrayBuffer(cornerBuffer);
	const cornerLocation = gl.getAttribLocation(program, 'a_corner');
	gl.enableVertexAttribArray(cornerLocation);
	gl.vertexAttribPointer(cornerLocation, 2, gl.FLOAT, false, 0, 0);
	backend.bindArrayBuffer(instanceFloatBuffer);
	const floatAttributeLocations: number[] = [];
	for (const attribute of INSTANCE_ATTRIBUTES) {
		const location = gl.getAttribLocation(program, attribute.name);
		floatAttributeLocations.push(location);
		gl.enableVertexAttribArray(location);
		gl.vertexAttribPointer(location, attribute.size, gl.FLOAT, false, HOST_OVERLAY_INSTANCE_FLOAT_BYTES, attribute.offset);
		gl.vertexAttribDivisor(location, 1);
	}
	backend.bindArrayBuffer(instanceTextureKindBuffer);
	const textureKindLocation = gl.getAttribLocation(program, 'i_texture_kind');
	gl.enableVertexAttribArray(textureKindLocation);
	gl.vertexAttribIPointer(textureKindLocation, 1, gl.UNSIGNED_INT, Uint32Array.BYTES_PER_ELEMENT, 0);
	gl.vertexAttribDivisor(textureKindLocation, 1);
	backend.bindVertexArray(null);
	backend.bindArrayBuffer(null);
	backend.useProgram(program);
	gl.uniform1i(gl.getUniformLocation(program, 'u_texture0'), HOST_OVERLAY_TEXTURE_UNIT);
	gl.uniform1i(gl.getUniformLocation(program, 'u_frame'), HOST_OVERLAY_TEXTURE_UNIT + 1);
	gl.uniform1i(gl.getUniformLocation(program, 'u_glyph'), HOST_OVERLAY_TEXTURE_UNIT + 2);

	const bitmaps = new HostBitmapTextures(
			image => backend.createTexture(image.pixels, image.width, image.height, RGBA8_LINEAR_TEXTURE_PARAMS) as WebGLTexture,
			(texture, image) => backend.updateTexture(texture, image.pixels, image.width, image.height),
			texture => backend.destroyTexture(texture),
		);
	return {
		gl,
		meshScenes: new WebGLHostMeshScenes(backend, bitmaps),
		meshTextures: [], bitmaps,
		program,
		vao,
		cornerBuffer,
		instanceFloatBuffer,
		instanceTextureKindBuffer,
		atlases,
		glyphSampler,
		stream,
		instanceCapacity: stream.capacity,
		offscreenSize: gl.getUniformLocation(program, 'u_offscreenSize'),
		logicalSize: gl.getUniformLocation(program, 'u_logicalSize'),
		clip: new HostOverlayClipState(),
		floatAttributeLocations,
		textureKindLocation,
		instanceStart: 0,
	};
}

export function destroyHostOverlay(backend: WebGLBackend, state: HostOverlayRuntime): void {
	state.bitmaps.dispose();
	state.meshScenes.dispose();
	backend.destroyBuffer(state.cornerBuffer);
	backend.destroyBuffer(state.instanceFloatBuffer);
	backend.destroyBuffer(state.instanceTextureKindBuffer);
	backend.deleteVertexArray(state.vao);
	state.atlases.dispose();
	state.gl.deleteSampler(state.glyphSampler);
	state.gl.deleteProgram(state.program);
}

function bindPassState(backend: WebGLBackend, state: HostOverlayRuntime, passState: Host2DPipelineState): void {
	const gl = backend.gl;
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	backend.useProgram(state.program);
	gl.uniform2f(state.offscreenSize, passState.width, passState.height);
	gl.uniform2f(state.logicalSize, passState.overlayWidth, passState.overlayHeight);
	backend.setViewportRect(0, 0, passState.width, passState.height);
	backend.setCullEnabled(false);
	backend.setDepthTestEnabled(false);
	backend.setDepthMask(false);
	backend.setBlendEnabled(true);
	backend.setBlendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
	gl.bindSampler(HOST_OVERLAY_TEXTURE_UNIT + 2, state.glyphSampler);
	backend.setActiveTexture(HOST_OVERLAY_TEXTURE_UNIT + 1);
	backend.bindTexture2D(passState.frameTexture as WebGLTexture);
	backend.bindVertexArray(state.vao);
}

function renderStream(backend: WebGLBackend, state: HostOverlayRuntime, passState: Host2DPipelineState): void {
	const stream = state.stream;
	const count = stream.count;
	if (count === 0) {
		return;
	}
	// Render each changed 3D viewport before rebinding the 2D overlay pass.
	state.meshTextures.length = stream.batchCount;
	const densityX = passState.width / passState.overlayWidth, densityY = passState.height / passState.overlayHeight;
	for (let index = 0; index < stream.batchCount; index++) {
		const batch = stream.batches[index], scene = batch.scene;
		state.meshTextures[index] = scene === undefined ? undefined
			: state.meshScenes.targets.get(scene, densityX * batch.meshScale, densityY * batch.meshScale).color;
	}
	bindPassState(backend, state, passState);
	const gl = state.gl;
	backend.bindArrayBuffer(state.instanceFloatBuffer);
	if (state.instanceCapacity !== stream.capacity) gl.bufferData(gl.ARRAY_BUFFER, stream.floatData.byteLength, gl.DYNAMIC_DRAW);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, stream.floatData, 0, count * HOST_OVERLAY_INSTANCE_FLOATS);
	backend.bindArrayBuffer(state.instanceTextureKindBuffer);
	if (state.instanceCapacity !== stream.capacity) {
		gl.bufferData(gl.ARRAY_BUFFER, stream.textureKinds.byteLength, gl.DYNAMIC_DRAW);
		state.instanceCapacity = stream.capacity;
	}
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, stream.textureKinds, 0, count);
	const clip = state.clip;
	clip.reset(passState.overlayWidth, passState.overlayHeight, passState.width, passState.height);
	gl.enable(gl.SCISSOR_TEST);
	let bitmap: HostBitmap | undefined;
	let scene: HostMeshScene | undefined;
	let atlas: HostAtlas | undefined;
	for (let index = 0; index < stream.batchCount; index += 1) {
		const batch = stream.batches[index];
		const end = index + 1 < stream.batchCount ? stream.batches[index + 1].start : count;
		clip.set(batch.clip);
		if (end === batch.start || clip.left === clip.right || clip.top === clip.bottom) continue;
		if (atlas !== batch.atlas) {
			atlas = batch.atlas;
			const texture = state.atlases.get(atlas);
			backend.setActiveTexture(HOST_OVERLAY_TEXTURE_UNIT);
			backend.bindTexture2D(texture);
			backend.setActiveTexture(HOST_OVERLAY_TEXTURE_UNIT + 2);
			backend.bindTexture2D(texture);
		}
		if (bitmap !== batch.bitmap || scene !== batch.scene) {
			bitmap = batch.bitmap;
			scene = batch.scene;
			const texture = scene !== undefined ? state.meshTextures[index]!
				: bitmap === undefined ? passState.frameTexture as WebGLTexture : state.bitmaps.get(bitmap);
			// Uploads use their own texture unit. Bind the draw unit after resource admission.
			backend.setActiveTexture(HOST_OVERLAY_TEXTURE_UNIT + 1);
			backend.bindTexture2D(texture);
		}
		gl.scissor(clip.left, passState.height - clip.bottom, clip.right - clip.left, clip.bottom - clip.top);
		bindInstanceStart(backend, state, batch.start);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, end - batch.start);
	}
	gl.disable(gl.SCISSOR_TEST);
	gl.bindSampler(HOST_OVERLAY_TEXTURE_UNIT + 2, null);
	backend.bindVertexArray(null);
	backend.setBlendEnabled(false);
	backend.setDepthMask(true);
}

export function renderHost2D(backend: WebGLBackend, state: HostOverlayRuntime, pass: Host2DPipelineState, frame: HostOverlayFrame): void {
	const stream = state.stream;
	stream.reset(pass.overlayWidth, pass.overlayHeight);
	for (let i = 0; i < frame.commandCount; ++i) stream.appendEntry(frame.commandKinds[i], frame.commandRefs[i]);
	renderStream(backend, state, pass);
}
