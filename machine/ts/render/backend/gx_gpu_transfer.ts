import { GX_GPU_TRANSFER_MAX_HEIGHT, GX_GPU_VRAM_COPY_LATCH_WIDTH } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import type { GxGpuDirtyRegions } from './gx_gpu_dirty_regions';
import { GX_GPU_DRAW_TARGET_COUNT } from './gx_gpu_draw_targets';
import { gxGpuVramWrappedWidth, visitGxGpuVramCopyStrips } from './gx_gpu_render_rules';
import { type GxGpuVramCopyRect, visitGxGpuVramRects } from './gx_gpu_vram_rect';

const X_MASK = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
const PIECES = GX_GPU_VRAM_X_ADDRESS_PERIOD / GX_GPU_VRAM_COPY_LATCH_WIDTH;
// Piece p can point at p earlier pieces and at itself.
const MAX_STRIPS = PIECES * (PIECES + 1) / 2;

class TransferDraw {
	target = 0;
	left = 0;
	top = 0;
	firstQuad = 0;
	quadCount = 0;
}

export class GxGpuTransfer {
	// One source wrap, one destination wrap and both edges of each owner.
	static readonly quadCapacity = GX_GPU_TRANSFER_MAX_HEIGHT * (3 + 2 * GX_GPU_DRAW_TARGET_COUNT);
	readonly vertices: Uint16Array;
	// Draw indices stay relative to one command. A deferred queue can pack
	// consecutive commands into one vertex upload and supply a base vertex.
	baseQuad = 0;
	readonly draws = Array.from({ length: GX_GPU_DRAW_TARGET_COUNT + 1 }, () => new TransferDraw());
	quadCount = 0;
	drawCount = 0;
	x = 0;
	y = 0;
	width = 0;
	yAddressWord = 0;
	private physicalRows = 0;
	private yMask = 0;
	private sourceX = 0;
	private sourceY = 0;
	private height = 0;
	private demand: GxGpuDirtyRegions | null;
	private readonly strips = new Uint16Array(MAX_STRIPS * 3);
	private stripWords = 0;
	private destinationX = 0;
	private destinationY = 0;
	private u = 0;
	private v = 0;

	constructor(quadCapacity = GxGpuTransfer.quadCapacity) {
		this.vertices = new Uint16Array(quadCapacity * 16);
	}

	begin(x: number, y: number, width: number, yAddressWord: number, physicalRows: number): void {
		this.quadCount = this.drawCount = 0;
		this.x = x;
		this.y = y;
		this.width = width;
		this.yAddressWord = yAddressWord;
		this.physicalRows = physicalRows;
		this.yMask = gxGpuVramYAddressMask(yAddressWord) & (physicalRows - 1);
	}

	endDraw(target: number, left: number, top: number, first: number): void {
		if (this.quadCount === first) return;
		const draw = this.draws[this.drawCount++];
		draw.target = target;
		draw.left = left;
		draw.top = top;
		draw.firstQuad = first;
		draw.quadCount = this.quadCount - first;
	}

	private append(x: number, y: number, width: number, height: number, u: number, v: number): void {
		const i = (this.baseQuad + this.quadCount++) * 16, out = this.vertices;
		out[i] = x;              out[i + 1] = y;           out[i + 2] = u;          out[i + 3] = v;
		out[i + 4] = x + width;  out[i + 5] = y;           out[i + 6] = u + width;  out[i + 7] = v;
		out[i + 8] = x;          out[i + 9] = y + height;  out[i + 10] = u;         out[i + 11] = v + height;
		out[i + 12] = x + width; out[i + 13] = y + height; out[i + 14] = u + width; out[i + 15] = v + height;
	}

	readonly emitUpload = (rect: GxGpuVramCopyRect, sourceOffset: number): void => {
		const start = sourceOffset + ((rect.top - this.y) & this.yMask) * this.width + ((rect.left - this.x) & X_MASK);
		const height = rect.bottom - rect.top;
		// A full-pitch payload has the same source span on every row.
		const runHeight = this.width === GX_GPU_VRAM_X_ADDRESS_PERIOD ? height : 1;
		for (let row = 0; row < height; row += runHeight) {
			let pixel = start + row * this.width;
			let targetX = rect.left, remaining = rect.right - rect.left;
			while (remaining !== 0) {
				const sourceX = pixel & X_MASK;
				const columns = gxGpuVramWrappedWidth(sourceX, remaining);
				this.append(targetX, rect.top + row, columns, runHeight, sourceX, (pixel / GX_GPU_VRAM_X_ADDRESS_PERIOD) | 0);
				remaining -= columns;
				pixel += columns;
				targetX += columns;
			}
		}
	};

	// Project once for all rows, before any destination seam or owner splits
	// the row. Materialization of these sources precedes all target writes.
	projectCopy(sourceX: number, sourceY: number, height: number, feedbackX: number, demand: GxGpuDirtyRegions | null): void {
		this.sourceX = sourceX;
		this.sourceY = sourceY;
		this.height = height;
		this.demand = demand;
		this.stripWords = 0;
		visitGxGpuVramCopyStrips(this.width, feedbackX, this.collectStrip);
	}

	private readonly collectStrip = (dst: number, src: number, columns: number): void => {
		const u = (this.sourceX + src) & X_MASK;
		this.strips[this.stripWords++] = dst;
		this.strips[this.stripWords++] = dst + columns;
		this.strips[this.stripWords++] = u;
		if (this.demand !== null) visitGxGpuVramRects(u, this.sourceY, columns, this.height, this.yAddressWord,
			this.physicalRows, this.markSource);
	};

	private readonly markSource = (left: number, top: number, right: number, bottom: number): void => {
		this.demand.markRectangle(left, top, right, bottom, this.physicalRows - 1);
	};

	emitCopy(rect: GxGpuVramCopyRect): void {
		const first = (rect.left - this.x) & X_MASK, end = first + rect.right - rect.left;
		this.v = (this.sourceY + rect.top - this.y) & this.yMask;
		this.destinationY = rect.top;
		for (let i = 0; i < this.stripWords; i += 3) {
			const stripFirst = this.strips[i], stripEnd = this.strips[i + 1];
			if (stripFirst >= end) break;
			if (stripEnd <= first) continue;
			const start = Math.max(first, stripFirst);
			this.u = (this.strips[i + 2] + start - stripFirst) & X_MASK;
			this.destinationX = rect.left + start - first;
			const columns = Math.min(end, stripEnd) - start;
			visitGxGpuVramRects(this.u, this.v, columns, rect.bottom - rect.top, this.yAddressWord, this.physicalRows, this.emitSource);
		}
	}

	private readonly emitSource = (left: number, top: number, right: number, bottom: number): void => {
		this.append(this.destinationX + ((left - this.u) & X_MASK), this.destinationY + ((top - this.v) & this.yMask),
			right - left, bottom - top, left, top);
	};
}
