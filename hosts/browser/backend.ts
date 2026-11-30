import type { GPUBackend } from '../../machine/ts/render/backend/backend';
import { WebGLBackend } from '../../machine/ts/render/backend/webgl/backend';
import { WebGPUBackend } from '../../machine/ts/render/backend/webgpu/backend';
import { CanvasSoftwareBackend } from './software_backend';

const WEBGL2_CONTEXT_ATTRIBUTES = { alpha: true, depth: true, antialias: false, premultipliedAlpha: true };

export function createWebGLBackend(canvas: HTMLCanvasElement, gxGpuVramBytes: number): WebGLBackend {
	const gl = canvas.getContext('webgl2', WEBGL2_CONTEXT_ATTRIBUTES) as WebGL2RenderingContext;
	if (!gl) {
		throw new Error('Unable to create WebGL2 context.');
	}
	return new WebGLBackend(gl, gxGpuVramBytes);
}

function createSoftwareBackend(canvas: HTMLCanvasElement, gxGpuVramBytes: number): GPUBackend {
	return (new CanvasSoftwareBackend(canvas, gxGpuVramBytes) as any) as GPUBackend; // Cast to GPUBackend to satisfy the return type, but this is pretty hideous
}

export async function createBrowserBackend(canvas: HTMLCanvasElement, gxGpuVramBytes: number): Promise<GPUBackend> {
	// Prefer WebGPU if available.
	// If no adapter is available, fall back to WebGL or software backend.
	try {
		return await createWebGPUBackend(canvas, gxGpuVramBytes);
	}
	catch (e) {
		try {
			// Attempt to create a WebGL backend if WebGPU is not available.
			return createWebGLBackend(canvas, gxGpuVramBytes);
		} catch (e) {
			try {
				// If WebGL creation fails, fall back to the software backend.
				return createSoftwareBackend(canvas, gxGpuVramBytes)
			} catch (e) {
				// This should never happen under normal circumstances, as the software backend should always be available.
				throw new Error('Unable to create any GPU backend, not even software, which should always be available so this is a weird error.');
			}
		}
	}
}

/** Construct the selected WebGPU backend; browser capability selection stays above this boundary. */
export async function createWebGPUBackend(
	canvas: HTMLCanvasElement,
	gxGpuVramBytes: number,
): Promise<WebGPUBackend> {
	const gpu = navigator.gpu;
	if (!gpu) {
		throw new Error('WebGPU is not supported in this browser.');
	}
	const adapter = await gpu.requestAdapter();
	if (!adapter) {
		throw new Error('Unable to get WebGPU adapter.');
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
	return new WebGPUBackend(device, context, format, gxGpuVramBytes);
}
