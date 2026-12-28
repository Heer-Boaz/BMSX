import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';

// One WebGL2/WebGPU draw reads one frozen source. A transfer covers at most
// two physical bands, each split once at X wrap, plus a partial upload row.
// Each instance is a destination rectangle, not a separate synchronization.
export const GX_GPU_TRANSFER_BOUNDS = 8;
export const GX_GPU_TRANSFER_WORDS = GX_GPU_TRANSFER_BOUNDS + 6 * 4;

export function prepareGxGpuTransfer(words: Uint32Array, sourceX: number, sourceY: number, targetX: number, targetY: number,
	width: number, rows: number, tail: number, mask: number, ext: number, textureRowMask: number): number {
	const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	const yMask = gxGpuVramYAddressMask(ext) & textureRowMask;
	words[0] = sourceX;
	words[1] = sourceY;
	words[2] = targetX;
	words[3] = targetY;
	words[4] = xMask;
	words[5] = yMask;
	words[6] = width;
	words[7] = mask;

	let count = GX_GPU_TRANSFER_BOUNDS;
	let top = targetY & yMask;
	while (rows !== 0 || tail !== 0) {
		const height = rows !== 0 ? Math.min(rows, yMask + 1 - top) : 1;
		let columns = rows !== 0 ? width : tail;
		let left = targetX;
		while (columns !== 0) {
			const run = Math.min(columns, GX_GPU_VRAM_X_ADDRESS_PERIOD - left);
			words[count++] = left;
			words[count++] = top;
			words[count++] = left + run;
			words[count++] = top + height;
			columns -= run;
			left = 0;
		}
		if (rows === 0) break;
		rows -= height;
		top = (top + height) & yMask;
	}
	return count;
}
