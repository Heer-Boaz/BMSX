import { GxGpuSoftwareTextureCache } from './gx_gpu_texture_cache';
import { GxGpuBlockBuffer } from './gx_gpu_blocks';
import { GxGpuSprite } from './gx_gpu_sprite';
import { GxGpuTriangleSpans } from './gx_gpu_triangle';

export class GxGpuSoftwareState {
	public readonly vram: Uint16Array;
	public readonly vramPairs: Uint32Array;
	public readonly vramWordMask: number;
	public readonly vramBytes: Uint8Array;
	public readonly vramCheckpoints: Uint16Array[] = [];
	public readonly textureCache: GxGpuSoftwareTextureCache;
	public processedCommandCount = 0;
	public processedCommandSerial = 0;
	public vramSnapshotSerial = 0n;
	public readonly blocks = new GxGpuBlockBuffer();
	public readonly sprite = new GxGpuSprite();
	public readonly triangle = new GxGpuTriangleSpans();

	constructor(vramByteCount: number) {
		this.vram = new Uint16Array(vramByteCount >>> 1);
		this.vramPairs = new Uint32Array(this.vram.buffer);
		this.vramWordMask = this.vram.length - 1;
		this.vramBytes = new Uint8Array(this.vram.buffer);
		this.textureCache = new GxGpuSoftwareTextureCache(vramByteCount);
	}
}
