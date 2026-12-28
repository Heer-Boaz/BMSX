import { HostMeshBuffers, HostMeshPositionBuffers, HostMeshSceneTargets, hostMeshReflected, writeHostMeshClipMatrix,
	type HostMesh, type HostMeshScene, type HostMeshTarget } from '../mesh';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../../backend/texture_params';
import type { WebGLBackend } from '../../backend/webgl/backend';
import type { HostBitmapTextures } from '../bitmap';

import vertex from './shaders/host_mesh.vert.glsl';
import fragment from './shaders/host_mesh.frag.glsl';
import texturedFragment from './shaders/host_mesh_textured.frag.glsl';
import gxTexturedFragment from './shaders/host_mesh_gx_textured.frag.glsl';

type MeshBuffers = { vao: WebGLVertexArrayObject; indices: WebGLBuffer | undefined; uvs: WebGLBuffer | undefined; positions: Float32Array; count: number; indexType: number };
const DISCARD_DEPTH = [0x8d00]; // DEPTH_ATTACHMENT, never sampled.

export type WebGLHostMeshTarget = HostMeshTarget & { color: WebGLTexture; depth: WebGLRenderbuffer; framebuffer: WebGLFramebuffer };

/** Owned host geometry uploads and a private reversed-depth target for each viewport. */
export class WebGLHostMeshScenes {
	public readonly targets: HostMeshSceneTargets<WebGLHostMeshTarget>;
	private readonly positionBuffers: HostMeshPositionBuffers<WebGLBuffer>;
	private readonly meshes: HostMeshBuffers<MeshBuffers>;
	private readonly programs: { program: WebGLProgram; matrix: WebGLUniformLocation; color: WebGLUniformLocation }[];
	private readonly matrix = new Float32Array(16);
	public constructor(private readonly backend: WebGLBackend, private readonly bitmaps: HostBitmapTextures<WebGLTexture>) {
		const gl = backend.gl;
		this.programs = [fragment, texturedFragment, gxTexturedFragment].map((source, index) => {
			const program = backend.buildProgram(vertex, source, 'host_mesh');
			backend.useProgram(program);
			if (index !== 0) gl.uniform1i(gl.getUniformLocation(program, 'bitmap'), 0);
			return { program, matrix: gl.getUniformLocation(program, 'clip_from_model'), color: gl.getUniformLocation(program, 'color') };
		});
		this.positionBuffers = new HostMeshPositionBuffers(
			positions => backend.createVertexBuffer(positions, 'static'), buffer => backend.destroyBuffer(buffer));
		this.meshes = new HostMeshBuffers(mesh => this.createMesh(mesh), mesh => {
			backend.deleteVertexArray(mesh.vao);
			if (mesh.indices !== undefined) backend.destroyBuffer(mesh.indices);
			if (mesh.uvs !== undefined) backend.destroyBuffer(mesh.uvs);
			this.positionBuffers.release(mesh.positions);
		});
		this.targets = new HostMeshSceneTargets((width, height) => {
			const color = backend.createTexture(null, width, height, RGBA8_LINEAR_TEXTURE_PARAMS);
			const framebuffer = backend.createRenderTarget(color);
			const depth = gl.createRenderbuffer();
			gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
			gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, width, height);
			gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
			return { width, height, color, depth, framebuffer };
		}, (target, scene) => this.render(target, scene), target => {
			gl.deleteFramebuffer(target.framebuffer); gl.deleteRenderbuffer(target.depth); backend.destroyTexture(target.color);
		});
	}
	private createMesh(mesh: HostMesh): MeshBuffers {
		const backend = this.backend, gl = backend.gl;
		const positions = this.positionBuffers.retain(mesh.positions);
		const vao = backend.createVertexArray() as WebGLVertexArrayObject;
		backend.bindVertexArray(vao); backend.bindArrayBuffer(positions);
		gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
		let uvs: WebGLBuffer | undefined;
		if (mesh.texture !== undefined) {
			uvs = backend.createVertexBuffer(mesh.texture.uvs, 'static'); backend.bindArrayBuffer(uvs);
			gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
		}
		let indices: WebGLBuffer | undefined;
		if (mesh.indices !== undefined) {
			indices = gl.createBuffer()!;
			backend.bindElementArrayBuffer(indices); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
		}
		backend.bindVertexArray(null);
		return { vao, indices, uvs, positions: mesh.positions, count: mesh.drawCount,
			indexType: mesh.indexComponentType === 5121 ? gl.UNSIGNED_BYTE : mesh.indexComponentType === 5123 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT };
	}
	private render(target: WebGLHostMeshTarget, scene: HostMeshScene): void {
		const backend = this.backend, gl = backend.gl;
		gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true);
		backend.setDepthMask(true); backend.setDepthTestEnabled(true);
		backend.setBlendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
		gl.clearColor(0, 0, 0, 0);
		gl.clearDepth(0);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		backend.setViewportRect(0, 0, target.width, target.height);
		for (const instance of scene.instances) {
			const mesh = instance.mesh, geometry = this.meshes.get(mesh);
			const program = this.programs[mesh.shader]; backend.useProgram(program.program);
			backend.setDepthFunc(mesh.layered ? gl.GEQUAL : gl.GREATER); backend.setBlendEnabled(mesh.layered);
			backend.setDepthMask(!mesh.layered);
			writeHostMeshClipMatrix(this.matrix, scene, instance);
			gl.uniformMatrix4fv(program.matrix, false, this.matrix);
			gl.uniform4f(program.color, mesh.red, mesh.green, mesh.blue, mesh.alpha);
			if (mesh.texture !== undefined) {
				const bitmap = this.bitmaps.get(mesh.texture.bitmap);
				backend.setActiveTexture(0); backend.bindTexture2D(bitmap);
			}
			backend.setCullEnabled(!mesh.doubleSided); gl.frontFace(hostMeshReflected(instance) ? gl.CW : gl.CCW);
			backend.bindVertexArray(geometry.vao);
			if (geometry.indices === undefined) gl.drawArrays(gl.TRIANGLES, 0, geometry.count);
			else gl.drawElements(gl.TRIANGLES, geometry.count, geometry.indexType, 0);
		}
		backend.bindVertexArray(null); gl.frontFace(gl.CCW);
		gl.invalidateFramebuffer(gl.FRAMEBUFFER, DISCARD_DEPTH);
	}
	public dispose(): void {
		this.targets.dispose(); this.meshes.dispose(); for (const { program } of this.programs) this.backend.gl.deleteProgram(program);
	}
}
