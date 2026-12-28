import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import {
	GX_GPU_COMMAND_CAPACITY, GX_GPU_COMMAND_WORD_CAPACITY, GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM,
	type GxGpuCommandBufferView,
} from '../../machine/devices/gx/gpu_command_buffer';

// An R16UI page can hold all GP0 payload words admitted to the command
// arena. Only the immutable input moves ahead of the actual GP0 draws.
export const GX_GPU_UPLOAD_ROWS = GX_GPU_COMMAND_WORD_CAPACITY * 2 / GX_GPU_VRAM_X_ADDRESS_PERIOD;

export class GxGpuUploads {
	private readonly packed = new Uint32Array(GX_GPU_COMMAND_WORD_CAPACITY);
	private readonly halves = new Uint16Array(this.packed.buffer);
	readonly offsets = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	pixels: Uint16Array;
	start = 0;
	count = 0;

	prepare(commands: GxGpuCommandBufferView, first: number, limit: number): void {
		this.count = 0;
		const kinds = commands.commandKind;
		while (first < limit && kinds[first] !== GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) ++first;
		if (first === limit) return;
		const starts = commands.commandWordStart, counts = commands.commandWordCount;
		this.offsets[first] = 0;
		let next = first + 1;
		while (next < limit && kinds[next] !== GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) ++next;
		if (next === limit) {
			this.pixels = commands.wordHalves;
			this.start = (starts[first] + 3) * 2;
			this.count = (counts[first] - 3) * 2;
			return;
		}

		// Copy whole words, not pixels. This excludes intervening draw
		// packets and keeps every writeBuffer range 4-byte aligned even
		// for odd pixel counts. Draws consume only the emitted pixels.
		const dst = this.packed, src = commands.words;
		let written = 0;
		for (let i = first; i < limit; i = next++) {
			if (kinds[i] !== GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) continue;
			this.offsets[i] = written * 2;
			const end = starts[i] + counts[i];
			for (let j = starts[i] + 3; j < end; ++j) dst[written++] = src[j];
		}
		this.pixels = this.halves;
		this.start = 0;
		this.count = written * 2;
	}
}
