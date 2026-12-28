import { GX_GPU_VRAM_Y_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';

// One bit per 16x16 physical cell. Keep the two halves of each native
// 64-bit mask in signed words, so intersection and equality stay bitwise.
export class GxGpuVramCells {
	static readonly shift = 4;
	static readonly count = GX_GPU_VRAM_Y_ADDRESS_PERIOD >> GxGpuVramCells.shift;
	columnsLo = 0;
	columnsHi = 0;
	rowsLo = 0;
	rowsHi = 0;

	// Draw bounds have already passed the command's Y gate. Fold only
	// physical aliases, not the extension setting of a later reader.
	rectangle(left: number, top: number, right: number, bottom: number, rowMask: number): void {
		const x0 = left >> GxGpuVramCells.shift, x1 = ((right - 1) >> GxGpuVramCells.shift) + 1;
		const y0 = top >> GxGpuVramCells.shift, y1 = ((bottom - 1) >> GxGpuVramCells.shift) + 1;
		this.columnsLo = span(x0, x1, 0);
		this.columnsHi = span(x0, x1, 32);
		this.rowsLo = span(y0, y1, 0);
		this.rowsHi = span(y0, y1, 32);
		if (rowMask !== GX_GPU_VRAM_Y_ADDRESS_PERIOD - 1) {
			this.rowsLo |= this.rowsHi;
			this.rowsHi = 0;
		}
	}

	// Pages and palettes span at most sixteen cells. Their column masks can
	// wrap past the last column; page rows always start on a 256-line band.
	texture(columns: number, firstColumn: number, rows: number, firstRow: number): void {
		const shift = firstColumn & 31;
		const a = columns << shift, b = shift === 0 ? 0 : columns >>> (32 - shift);
		this.columnsLo = firstColumn < 32 ? a : b;
		this.columnsHi = firstColumn < 32 ? b : a;
		this.rowsLo = firstRow < 32 ? rows << firstRow : 0;
		this.rowsHi = firstRow < 32 ? 0 : rows << (firstRow - 32);
	}
}

function span(first: number, end: number, base: number): number {
	const begin = Math.max(first - base, 0);
	const limit = Math.min(end - base, 32);
	return limit <= begin ? 0 : (-1 << begin) & (-1 >>> (32 - limit));
}

function trailingOnes(word: number): number {
	return ~word === 0 ? 32 : 31 - Math.clz32(~word & (word + 1));
}

// Cells track damage, not ownership. A draw target clips the emitted
// runs to its own physical rectangle before publishing them.
export class GxGpuDirtyRegions {
	private readonly rows = new Int32Array(GxGpuVramCells.count * 2);
	private readonly active = new Int32Array(2);
	private readonly area = new GxGpuVramCells();

	empty(): boolean { return (this.active[0] | this.active[1]) === 0; }

	clear(): void {
		for (let half = 0; half < 2; ++half) {
			for (let bits = this.active[half]; bits; bits &= bits - 1) {
				const i = (half * 32 + 31 - Math.clz32(bits & -bits)) * 2;
				this.rows[i] = this.rows[i + 1] = 0;
			}
			this.active[half] = 0;
		}
	}

	markRectangle(left: number, top: number, right: number, bottom: number, rowMask: number): void {
		this.area.rectangle(left, top, right, bottom, rowMask);
		this.mark(this.area);
	}

	mark(cells: GxGpuVramCells): void {
		for (let half = 0; half < 2; ++half) {
			let bits = half === 0 ? cells.rowsLo : cells.rowsHi;
			this.active[half] |= bits;
			for (; bits; bits &= bits - 1) {
				const i = (half * 32 + 31 - Math.clz32(bits & -bits)) * 2;
				this.rows[i] |= cells.columnsLo;
				this.rows[i + 1] |= cells.columnsHi;
			}
		}
	}

	overlaps(cells: GxGpuVramCells): boolean {
		for (let half = 0; half < 2; ++half) {
			let bits = this.active[half] & (half === 0 ? cells.rowsLo : cells.rowsHi);
			for (; bits; bits &= bits - 1) {
				const i = (half * 32 + 31 - Math.clz32(bits & -bits)) * 2;
				if ((this.rows[i] & cells.columnsLo) | (this.rows[i + 1] & cells.columnsHi)) return true;
			}
		}
		return false;
	}

	// Intersect the actual cell sets before forming horizontal runs and
	// merging vertically. On eviction the entire dirty set is required.
	consume(demand: GxGpuDirtyRegions | null,
		copy: (left: number, top: number, right: number, bottom: number) => void): void {
		const filter = demand === null ? this : demand;
		for (let half = 0; half < 2; ++half) {
			for (let bits = this.active[half] & filter.active[half]; bits; bits &= bits - 1) {
				const row = half * 32 + 31 - Math.clz32(bits & -bits);
				const i = row * 2;
				let low = this.rows[i] & filter.rows[i], high = this.rows[i + 1] & filter.rows[i + 1];
				while (low | high) {
					const start = low !== 0 ? 31 - Math.clz32(low & -low) : 63 - Math.clz32(high & -high);
					let end = start + trailingOnes((low !== 0 ? low : high) >>> (start & 31));
					if (end === 32) end += trailingOnes(high);
					const runLo = span(start, end, 0), runHi = span(start, end, 32);
					let next = row;
					do {
						const j = next * 2;
						this.rows[j] &= ~runLo;
						this.rows[j + 1] &= ~runHi;
						if ((this.rows[j] | this.rows[j + 1]) === 0) this.active[next >>> 5] &= ~(1 << (next & 31));
						++next;
					} while (next < GxGpuVramCells.count
						&& (this.rows[next * 2] & filter.rows[next * 2] & runLo) === runLo
						&& (this.rows[next * 2 + 1] & filter.rows[next * 2 + 1] & runHi) === runHi);
					copy(start << GxGpuVramCells.shift, row << GxGpuVramCells.shift,
						end << GxGpuVramCells.shift, next << GxGpuVramCells.shift);
					low &= ~runLo;
					high &= ~runHi;
				}
			}
		}
	}
}
