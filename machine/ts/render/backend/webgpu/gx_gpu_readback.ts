import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import type { GxGpu } from '../../../machine/devices/gx/gpu';
import { GX_GPU_READBACK_SUBMITTED, type GxGpuReadbackPortView } from '../../../machine/devices/gx/gpu_readback';
import { GxGpuVramCopyRect, GxGpuVramReadLayout } from '../gx_gpu_vram_rect';
import type { WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import type { WebGpuGxGpuTransfer } from './gx_gpu_transfer';
import readback from './shaders/gx_gpu_readback.wgsl';
import vramRead from './shaders/gx_gpu_vram_read.wgsl';
import words from './shaders/gx_gpu_words.wgsl';

type VramStorage = { words: GPUBuffer; read: GPUBindGroup; write: GPUBindGroup };

export function compileGxGpuReadbackPipeline(device: GPUDevice, readLayout: GPUBindGroupLayout): Promise<GPUComputePipeline> {
	const destination = device.createBindGroupLayout({ entries: [
		{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: {} },
		{ binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
	] });
	const module = device.createShaderModule({ label: 'gx_gpu_readback', code: words + vramRead + readback });
	return device.createComputePipelineAsync({
		label: 'gx_gpu_readback', layout: device.createPipelineLayout({ bindGroupLayouts: [readLayout, destination] }),
		compute: { module, entryPoint: 'pack' },
	});
}

export class GxGpuReadback {
	private vramPairs: Uint32Array;
	private readonly layout = new GxGpuVramReadLayout();
	private readonly damage = new GxGpuVramCopyRect();
	private readonly params = new Uint32Array(8);
	private readonly uniform: GPUBuffer;
	private readonly destinationLayout: GPUBindGroupLayout;
	private readonly host: VramStorage;
	private readonly mapped: GPUBuffer;
	private readonly checkpoints: VramStorage[] = [];

	constructor(private readonly targets: WebGpuGxGpuDrawTargets, private readonly transfer: WebGpuGxGpuTransfer) {
		const backend = targets.backend, device = backend.device;
		const size = GX_GPU_VRAM_X_ADDRESS_PERIOD * backend.gxGpuVramTextureRows * 2;
		this.uniform = device.createBuffer({ size: this.params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.mapped = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
		this.destinationLayout = backend.gxPrograms.readback.getBindGroupLayout(1);
		this.host = this.createStorage(GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
	}

	private createStorage(usage: GPUBufferUsageFlags): VramStorage {
		const device = this.targets.backend.device;
		const words = device.createBuffer({ size: this.mapped.size, usage: GPUBufferUsage.STORAGE | usage });
		const write = device.createBindGroup({ layout: this.destinationLayout, entries: [
			{ binding: 0, resource: { buffer: this.uniform } },
			{ binding: 1, resource: { buffer: words } },
		] });
		return { words, read: this.transfer.bindWords(words), write };
	}

	// GPUREAD maps a separate staging buffer. Restoring from the same
	// packed exchange storage leaves the GP0 upload page free for this frame.
	replace(vram: Uint16Array): void {
		if (this.vramPairs?.buffer !== vram.buffer) this.vramPairs = new Uint32Array(vram.buffer);
		this.targets.backend.device.queue.writeBuffer(this.host.words, 0, vram);
		this.targets.regions.replace();
		this.transfer.writeVram(this.host.read);
	}

	private pack(destination: GPUBindGroup, x: number, y: number, width: number, height: number, yMask: number,
		pitch = width >> 1, offset = 0): void {
		const targets = this.targets, params = this.params;
		params[0] = x;
		params[1] = y;
		params[2] = width;
		params[3] = height;
		params[4] = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
		params[5] = yMask;
		params[6] = pitch;
		params[7] = offset;
		targets.backend.device.queue.writeBuffer(this.uniform, 0, params);
		const pass = targets.stream.outsidePass().beginComputePass();
		pass.setPipeline(targets.backend.gxPrograms.readback);
		pass.setBindGroup(0, targets.read());
		pass.setBindGroup(1, destination);
		pass.dispatchWorkgroups((width + 15) >> 4, (height + 7) >> 3);
		pass.end();
	}

	private async read(x: number, y: number, width: number, height: number, yMask: number,
		port?: GxGpuReadbackPortView, gpu?: GxGpu): Promise<void> {
		// Another machine can bind its own VRAM before this map resolves.
		const stream = this.targets.stream, layout = this.layout, token = port?.token, vram = this.vramPairs;
		layout.set(x, y, width, height, yMask);
		this.pack(this.host.write, layout.left, layout.top, layout.pairs * 2, height, yMask);
		const bytes = layout.pairs * height * 4;
		stream.outsidePass().copyBufferToBuffer(this.host.words, 0, this.mapped, 0, bytes);
		stream.submit();
		await this.mapped.mapAsync(GPUMapMode.READ, 0, bytes);
		// A supervisor switch or reset may have revoked the read while mapping.
		if (!port || (port.state.phase === GX_GPU_READBACK_SUBMITTED && port.token === token)) {
			const contents = new Uint32Array(this.mapped.getMappedRange(0, bytes));
			const pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1, left = layout.left >> 1;
			if ((layout.pairs === pitch && layout.top + height <= yMask + 1) || (height === 1 && layout.firstPairs === layout.pairs)) {
				vram.set(contents, layout.top * pitch + left);
			} else {
				let src = 0;
				for (let row = 0; row < height; ++row) {
					const dst = ((layout.top + row) & yMask) * pitch;
					for (let i = 0; i < layout.firstPairs; ++i) vram[dst + left + i] = contents[src++];
					for (let i = 0; i < layout.pairs - layout.firstPairs; ++i) vram[dst + i] = contents[src++];
				}
			}
			if (port) {
				port.completeReadback();
				gpu.retireExecutedCommands();
			}
		}
		this.mapped.unmap();
	}

	complete(gpu: GxGpu, port: GxGpuReadbackPortView): Promise<void> {
		const state = port.state;
		const mask = gxGpuVramYAddressMask(state.vramYAddressExtensionWord) & this.targets.backend.gxGpuVramTextureRowMask;
		return this.read(state.x, state.y, port.readWidth, state.height, mask, port, gpu);
	}

	captureSnapshot(): Promise<void> | void {
		const dirty = this.targets.regions.takeSnapshotDamage(this.damage);
		if (dirty.left >= dirty.right || dirty.top >= dirty.bottom) {
			this.targets.stream.submit();
			return;
		}
		return this.read(dirty.left, dirty.top, dirty.right - dirty.left, dirty.bottom - dirty.top, this.targets.backend.gxGpuVramTextureRowMask);
	}

	private readonly includeCheckpoint = (left: number, top: number, right: number, bottom: number): void => {
		const b = this.damage;
		b.left = Math.min(b.left, left);
		b.top = Math.min(b.top, top);
		b.right = Math.max(b.right, right);
		b.bottom = Math.max(b.bottom, bottom);
	};

	// RGBA8 owners cannot be blitted to packed VRAM. Keep one compute
	// dispatch, writing only the changed extent at the slot's native pitch.
	captureCheckpoint(slot: number): void {
		const damage = this.targets.regions.takeCheckpointDamage(slot);
		if (damage.empty()) return;
		const backend = this.targets.backend, b = this.damage;
		b.left = GX_GPU_VRAM_X_ADDRESS_PERIOD;
		b.top = backend.gxGpuVramTextureRows;
		b.right = b.bottom = 0;
		damage.consume(null, this.includeCheckpoint);
		const checkpoint = this.checkpoints[slot] ??= this.createStorage(0);
		this.pack(checkpoint.write, b.left, b.top, b.right - b.left, b.bottom - b.top, backend.gxGpuVramTextureRowMask,
			GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1, (b.top * GX_GPU_VRAM_X_ADDRESS_PERIOD + b.left) >> 1);
		this.targets.stream.submit();
	}

	restoreCheckpoint(slot: number): void {
		this.targets.regions.replace(slot);
		this.transfer.writeVram(this.checkpoints[slot].read);
		this.targets.stream.submit();
	}

	releaseCheckpoints(): void {
		for (const checkpoint of this.checkpoints) checkpoint.words.destroy();
		this.checkpoints.length = this.targets.regions.checkpointDamage.length = 0;
	}

	dispose(): void {
		this.releaseCheckpoints();
		this.host.words.destroy();
		this.mapped.destroy();
		this.uniform.destroy();
	}
}
