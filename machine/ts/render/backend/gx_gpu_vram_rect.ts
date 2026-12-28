import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import { gxGpuVramWrappedHeight, gxGpuVramWrappedWidth } from './gx_gpu_render_rules';

export class GxGpuVramCopyRect {
	left = 0;
	top = 0;
	right = 0;
	bottom = 0;
}

// Both bands of a draw crossing the installed seam must stay on one
// attachment: a switch could publish the first band to the second.
export function gxGpuPhysicalDrawBounds(out: GxGpuVramCopyRect, draw: GxGpuVramCopyRect, rows: number): boolean {
	const band = draw.top & ~(rows - 1);
	const wrapped = draw.bottom > band + rows;
	out.left = draw.left;
	out.top = wrapped ? 0 : draw.top - band;
	out.right = draw.right;
	out.bottom = wrapped ? rows : draw.bottom - band;
	return wrapped;
}

// Both web readback shaders exchange adjacent GX words in one 32-bit lane.
// Align at both ends so the lanes can be placed straight into physical VRAM.
export class GxGpuVramReadLayout {
	left = 0;
	top = 0;
	pairs = 0;
	firstPairs = 0;

	set(x: number, y: number, width: number, height: number, yMask: number): void {
		const pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1;
		this.pairs = Math.min(pitch, ((x & 1) + width + 1) >> 1);
		// Once a dimension spans the whole period its origin is immaterial.
		this.left = this.pairs === pitch ? 0 : x & ~1;
		this.top = height === yMask + 1 ? 0 : y & yMask;
		this.firstPairs = Math.min(this.pairs, pitch - (this.left >> 1));
	}
}

export function includeGxGpuVramCopyRect(target: GxGpuVramCopyRect, source: GxGpuVramCopyRect): void {
	if (target.right <= target.left || target.bottom <= target.top) {
		target.left = source.left;
		target.top = source.top;
		target.right = source.right;
		target.bottom = source.bottom;
		return;
	}
	if (source.right <= source.left || source.bottom <= source.top) return;
	target.left = Math.min(target.left, source.left);
	target.top = Math.min(target.top, source.top);
	target.right = Math.max(target.right, source.right);
	target.bottom = Math.max(target.bottom, source.bottom);
}

export function gxGpuPhysicalVramRectContains(outer: GxGpuVramCopyRect, inner: GxGpuVramCopyRect): boolean {
	return outer.left <= inner.left && outer.right >= inner.right
		&& outer.top <= inner.top && outer.bottom >= inner.bottom;
}

export function gxGpuPhysicalVramIntersection(out: GxGpuVramCopyRect, a: GxGpuVramCopyRect, b: GxGpuVramCopyRect): GxGpuVramCopyRect {
	out.left = Math.max(a.left, b.left);
	out.top = Math.max(a.top, b.top);
	out.right = Math.min(a.right, b.right);
	out.bottom = Math.min(a.bottom, b.bottom);
	return out;
}

export function gxGpuPhysicalVramRectsOverlap(a: GxGpuVramCopyRect, b: GxGpuVramCopyRect): boolean {
	return a.right > a.left && a.bottom > a.top && b.right > b.left && b.bottom > b.top
		&& a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

// Transfer rectangles wrap in X, through the guest Y gate and through the
// physical rows. Every participant must see exactly the same fragments.
export function visitGxGpuVramRects(x: number, y: number, width: number, height: number, yAddressWord: number,
	physicalRows: number, visit: (left: number, top: number, right: number, bottom: number) => void): void {
	const rowMask = physicalRows - 1;
	let row = y & gxGpuVramYAddressMask(yAddressWord) & rowMask;
	while (height !== 0) {
		const rows = gxGpuVramWrappedHeight(row, height, yAddressWord, rowMask);
		let column = x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1), remaining = width;
		while (remaining !== 0) {
			const columns = gxGpuVramWrappedWidth(column, remaining);
			visit(column, row, column + columns, row + rows);
			column = 0;
			remaining -= columns;
		}
		row = 0;
		height -= rows;
	}
}
