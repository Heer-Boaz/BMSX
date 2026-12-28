import { GxGpuSoftwareTextureCache } from './gx_gpu_texture_cache';
import { GxGpuBlockBuffer } from './gx_gpu_blocks';
import { GxGpuSprite } from './gx_gpu_sprite';
import { GxGpuTriangleSpans } from './gx_gpu_triangle';

export class GxGpuSoftwareState {
	public vram: Uint16Array;
	public vramPairs: Uint32Array;
	public readonly vramWordMask: number;
	public vramBytes: Uint8Array;
	public readonly vramCheckpoints: Uint16Array[] = [];
	public readonly textureCache: GxGpuSoftwareTextureCache;
	public processedCommandCount = 0;
	public processedCommandSerial = 0;
	public vramSerial = 0n;
	public readonly blocks = new GxGpuBlockBuffer();
	public readonly sprite = new GxGpuSprite();
	public readonly triangle = new GxGpuTriangleSpans();

	constructor(vramByteCount: number) {
		this.vramWordMask = (vramByteCount >>> 1) - 1;
		this.textureCache = new GxGpuSoftwareTextureCache(vramByteCount);
	}
}
