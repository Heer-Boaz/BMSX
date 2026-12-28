import type { GPUBackend } from 'bmsx-machine/render/backend/backend';
import { WebGLBackend } from 'bmsx-machine/render/backend/webgl/backend';
import { WebGPUBackend } from 'bmsx-machine/render/backend/webgpu/backend';
import { CanvasSoftwareBackend } from './software_backend';

const WEBGL2_CONTEXT_ATTRIBUTES = { alpha: true, depth: true, antialias: false, premultipliedAlpha: true };

export async function createBrowserBackend(
	canvas: HTMLCanvasElement,
	gxGpuVramBytes: number,
	onCompilingShaders: () => void,
): Promise<GPUBackend> {
	const adapter = await navigator.gpu?.requestAdapter();
	if (!adapter) {
		const gl = canvas.getContext('webgl2', WEBGL2_CONTEXT_ATTRIBUTES) as WebGL2RenderingContext | null;
		return gl ? new WebGLBackend(gl, gxGpuVramBytes) : new CanvasSoftwareBackend(canvas, gxGpuVramBytes);
	}
	const device = await adapter.requestDevice();
	const context = canvas.getContext('webgpu');
	if (!context) {
		throw new Error('Unable to create WebGPU context.');
	}
	const format = navigator.gpu.getPreferredCanvasFormat();
	context.configure({
		device,
		format,
		alphaMode: 'opaque',
	});
	onCompilingShaders();
	return WebGPUBackend.create(device, context, format, gxGpuVramBytes);
}
