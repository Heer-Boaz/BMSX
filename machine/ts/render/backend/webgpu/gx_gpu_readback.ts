import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import { GX_GPU_READBACK_SUBMITTED, type GxGpuReadbackPortView } from '../../../machine/devices/gx/gpu_command_buffer';
import { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import type { WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import type { WebGpuGxGpuTransfer } from './gx_gpu_transfer';
import readback from './shaders/gx_gpu_readback.wgsl';
import vramRead from './shaders/gx_gpu_vram_read.wgsl';
import words from './shaders/gx_gpu_words.wgsl';

type VramStorage = { words: GPUBuffer; read: GPUBindGroup; write: GPUBindGroup };

export class GxGpuReadback {
	readonly snapshot: Uint8Array;
	private readonly snapshotWords: Uint32Array;
	private readonly damage = new GxGpuVramCopyRect();
	private readonly params = new Uint32Array(8);
	private readonly uniform: GPUBuffer;
	private readonly pipeline: GPUComputePipeline;
	private readonly destinationLayout: GPUBindGroupLayout;
	private readonly host: VramStorage;
	private readonly mapped: GPUBuffer;
	private readonly checkpoints: VramStorage[] = [];

	constructor(private readonly targets: WebGpuGxGpuDrawTargets, private readonly transfer: WebGpuGxGpuTransfer) {
		const backend = targets.backend, device = backend.device;
		const size = GX_GPU_VRAM_X_ADDRESS_PERIOD * backend.gxGpuVramTextureRows * 2;
		this.snapshot = new Uint8Array(size);
		this.snapshotWords = new Uint32Array(this.snapshot.buffer);
		this.uniform = device.createBuffer({ size: this.params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.mapped = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
		this.destinationLayout = device.createBindGroupLayout({ entries: [
			{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: {} },
			{ binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
		] });
		this.host = this.createStorage(GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
		const module = device.createShaderModule({ label: 'gx_gpu_readback', code: words + vramRead + readback });
		this.pipeline = device.createComputePipeline({
			layout: device.createPipelineLayout({ bindGroupLayouts: [targets.readLayout, this.destinationLayout] }),
			compute: { module, entryPoint: 'pack' },
		});
	}

	private createStorage(usage: GPUBufferUsageFlags): VramStorage {
		const device = this.targets.backend.device;
		const words = device.createBuffer({ size: this.snapshot.byteLength, usage: GPUBufferUsage.STORAGE | usage });
		const write = device.createBindGroup({ layout: this.destinationLayout, entries: [
			{ binding: 0, resource: { buffer: this.uniform } },
			{ binding: 1, resource: { buffer: words } },
		] });
		return { words, read: this.transfer.bindWords(words), write };
	}

	// GPUREAD maps a separate staging buffer. Restoring from the same
	// packed exchange storage leaves the GP0 upload page free for this frame.
	replace(snapshot: Uint8Array): void {
		this.snapshot.set(snapshot);
		this.targets.backend.device.queue.writeBuffer(this.host.words, 0, snapshot);
		this.targets.regions.replace(true);
		this.transfer.writeVram(this.host.read);
	}

	private pack(destination: GPUBindGroup, x: number, y: number, width: number, height: number, yMask: number): void {
		const targets = this.targets, params = this.params;
		params[0] = x;
		params[1] = y;
		params[2] = width;
		params[3] = height;
		params[4] = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
		params[5] = yMask;
		targets.backend.device.queue.writeBuffer(this.uniform, 0, params);
		const pass = targets.stream.outsidePass().beginComputePass();
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, targets.read());
		pass.setBindGroup(1, destination);
		pass.dispatchWorkgroups((width + 15) >> 4, (height + 7) >> 3);
		pass.end();
	}

	private async read(x: number, y: number, width: number, height: number, yMask: number): Promise<ArrayBuffer> {
		const stream = this.targets.stream;
		this.pack(this.host.write, x, y, width, height, yMask);
		const bytes = (width * height * 2 + 3) & ~3;
		stream.outsidePass().copyBufferToBuffer(this.host.words, 0, this.mapped, 0, bytes);
		stream.submit();
		await this.mapped.mapAsync(GPUMapMode.READ, 0, bytes);
		return this.mapped.getMappedRange(0, bytes);
	}

	async complete(port: GxGpuReadbackPortView): Promise<void> {
		const token = port.token;
		const mask = gxGpuVramYAddressMask(port.vramYAddressExtensionWord) & this.targets.backend.gxGpuVramTextureRowMask;
		const contents = await this.read(port.x, port.y, port.width, port.height, mask);
		// The supervisor may have switched read ports during mapAsync.
		if (port.phase === GX_GPU_READBACK_SUBMITTED && port.token === token) {
			port.pixelBytes.set(new Uint8Array(contents));
			port.completeReadback(token);
		}
		this.mapped.unmap();
	}

	async captureSnapshot(): Promise<void> {
		const dirty = this.targets.regions.takeSnapshotDamage(this.damage);
		if (dirty.left >= dirty.right || dirty.top >= dirty.bottom) {
			// A replacement already supplied the host bytes; only its upload
			// can still be pending in the frame stream.
			this.targets.stream.submit();
			return;
		}
		const left = dirty.left & ~1, right = (dirty.right + 1) & ~1;
		const width = right - left, height = dirty.bottom - dirty.top;
		const contents = new Uint32Array(await this.read(left, dirty.top, width, height, this.targets.backend.gxGpuVramTextureRowMask));
		const pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1;
		let dst = dirty.top * pitch + (left >> 1);
		if (width === GX_GPU_VRAM_X_ADDRESS_PERIOD || height === 1) {
			this.snapshotWords.set(contents, dst);
		} else {
			const words = width >> 1;
			let src = 0;
			for (let row = 0; row < height; ++row, dst += pitch) {
				for (let i = 0; i < words; ++i) this.snapshotWords[dst + i] = contents[src++];
			}
		}
		this.mapped.unmap();
	}

	// Preserve the actual 16-bit words on the GPU. Neither direction
	// needs a host map or materialization of the resident drawing targets.
	captureCheckpoint(slot: number): void {
		const backend = this.targets.backend;
		const checkpoint = this.checkpoints[slot] ??= this.createStorage(0);
		this.pack(checkpoint.write, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows, backend.gxGpuVramTextureRowMask);
		this.targets.stream.submit();
	}

	restoreCheckpoint(slot: number): void {
		this.targets.regions.replace(false);
		this.transfer.writeVram(this.checkpoints[slot].read);
		this.targets.stream.submit();
	}

	releaseCheckpoints(): void {
		for (const checkpoint of this.checkpoints) checkpoint.words.destroy();
		this.checkpoints.length = 0;
	}

	dispose(): void {
		this.releaseCheckpoints();
		this.host.words.destroy();
		this.mapped.destroy();
		this.uniform.destroy();
	}
}
