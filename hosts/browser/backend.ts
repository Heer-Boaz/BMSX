import type { GPUBackend } from 'bmsx-machine/render/backend/backend';
import { WebGLBackend } from 'bmsx-machine/render/backend/webgl/backend';
import { WebGPUBackend } from 'bmsx-machine/render/backend/webgpu/backend';
import { CanvasSoftwareBackend } from './software_backend';

const WEBGL2_CONTEXT_ATTRIBUTES = { alpha: true, depth: true, antialias: false, premultipliedAlpha: true };

/** The pipelines that WebGPU compiles fill the last 20% of the boot bar. */
export async function createBrowserBackend(canvas: HTMLCanvasElement, gxGpuVramBytes: number): Promise<GPUBackend> {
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
	const progress = document.getElementById('boot-progress') as HTMLProgressElement;
	let started = 0;
	// All pipelines start together, so the first one that is ready already knows how many there are.
	const counted = <Descriptor, Pipeline>(compile: (descriptor: Descriptor) => Promise<Pipeline>) => async (descriptor: Descriptor) => {
		++started;
		const pipeline = await compile.call(device, descriptor);
		progress.value += 0.2 / started;
		return pipeline;
	};
	device.createRenderPipelineAsync = counted(device.createRenderPipelineAsync);
	device.createComputePipelineAsync = counted(device.createComputePipelineAsync);
	const backend = await WebGPUBackend.create(device, context, format, gxGpuVramBytes);
	delete device.createRenderPipelineAsync;
	delete device.createComputePipelineAsync;
	return backend;
}
