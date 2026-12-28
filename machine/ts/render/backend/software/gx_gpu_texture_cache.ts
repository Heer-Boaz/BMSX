import { GX_GPU_TEXTURE_MODE_DIRECT16, GX_GPU_TEXTURE_MODE_PALETTE4 } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT, GX_GPU_VRAM_X_ADDRESS_PERIOD, GX_GPU_VRAM_Y_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import {
	GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK,
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTexturePageBaseX,
	gxGpuDrawModeTexturePageBaseY,
	gxGpuTextureAxisCells,
	gxGpuTextureClutBaseX,
	gxGpuTextureClutBaseY,
	gxGpuTextureWindowAndX,
	gxGpuTextureWindowAndY,
	gxGpuTextureWindowOrX,
	gxGpuTextureWindowOrY,
	gxGpuTextureWordShift,
	gxGpuTriangleAttributeSignedStep,
	gxGpuVramRunsOverlap,
	gxGpuVramWrappedWidth,
} from '../gx_gpu_render_rules';
import type { GxGpuSoftwareState } from './gx_gpu_state';

const PAGE_BYTES = 256 * 256;
const TILE_BYTES = 16 * 16;

// E2 preserves at least the low three bits. Each replaced bit folds two
// cells together: at most 16 distinct cells, one split by the UV seam.
class TextureAxis {
	readonly runs = new Uint16Array(17 * 2);
	count = 0;

	project(base: number, stepX: number, stepY: number, width: number, height: number, andBits: number, orBits: number): void {
		// Take the affine extrema before wrapping the 20-bit accumulator.
		// These cover diagonal gradients as well as a sprite's +/-1 steps.
		const start = base & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const dx = gxGpuTriangleAttributeSignedStep(stepX & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (width - 1);
		const dy = gxGpuTriangleAttributeSignedStep(stepY & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (height - 1);
		const low = (start + Math.min(0, dx) + Math.min(0, dy)) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
		const high = (start + Math.max(0, dx) + Math.max(0, dy)) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
		const mask = andBits & ~(andBits + 1);
		const first = (low & andBits) | orBits;
		const runs = this.runs;
		if (high <= (low | mask)) {
			runs[0] = first;
			runs[1] = high - low + 1;
			this.count = 1;
			return;
		}

		// Project whole cells once. Keep the two exposed fragments exact,
		// unless a whole cell or their union already covers both.
		const shift = 31 - Math.clz32(mask + 1);
		const begin = (low | mask) + 1, end = high & ~mask;
		let cells = begin < end ? gxGpuTextureAxisCells(begin, end - 1, shift, andBits, orBits) : 0;
		const last = (high & andBits) | orBits;
		const firstBit = 1 << (first >>> shift), lastBit = 1 << (last >>> shift);
		if (firstBit === lastBit && first <= last + 1) cells |= firstBit;
		let count = 0;
		if (!(cells & firstBit)) {
			runs[count * 2] = first;
			runs[count * 2 + 1] = begin - low;
			++count;
		}
		if (!(cells & lastBit)) {
			runs[count * 2] = last & ~mask;
			runs[count * 2 + 1] = high - end + 1;
			++count;
		}
		for (; cells; cells &= cells - 1) {
			runs[count * 2] = (31 - Math.clz32(cells & -cells)) << shift;
			runs[count * 2 + 1] = 1 << shift;
			++count;
		}
		this.count = count;
	}

	overlaps(origin: number, start: number, size: number, addressMask: number): boolean {
		for (let i = 0; i < this.count; ++i) {
			if (gxGpuVramRunsOverlap(origin + this.runs[i * 2], this.runs[i * 2 + 1], start, size, addressMask)) return true;
		}
		return false;
	}
}

// Indexed pages are 16 x 16 tiles of 16 x 16 byte indices. The low byte
// addresses a texel within the tile, the high byte addresses the tile.
export function gxGpuSoftwareTextureOffset(u: number, v: number): number {
	return (u & 15) | ((v & 15) << 4) | ((u & 240) << 4) | ((v & 240) << 8);
}

// V occupies bits 4..7 and 12..15. Fill the intervening X bits for
// carry on positive steps; leave them clear for borrow on reverse steps.
export function gxGpuSoftwareTextureRowStep(dv: number): number {
	return dv * 16 + (dv > 0 ? 0xf00 : 0);
}

// An X wrap stays in the same 256-row band, even for an 8-bit page at X=960.
function columns(left: number, right: number): number {
	const first = left >>> 6;
	const count = ((right + 63) >>> 6) - first;
	const bits = ((1 << count) - 1) << first;
	return (bits | (bits >>> 16)) & 0xffff;
}

function decodeTile4(vram: Uint16Array, source: number, indices: Uint8Array, target: number): void {
	for (let line = 0; line < 16; ++line) {
		const words = source + line * GX_GPU_VRAM_X_ADDRESS_PERIOD;
		const dst = target + line * 16;
		for (let i = 0; i < 4; ++i) {
			const word = vram[words + i];
			indices[dst + 4 * i] = word & 15;
			indices[dst + 4 * i + 1] = (word >>> 4) & 15;
			indices[dst + 4 * i + 2] = (word >>> 8) & 15;
			indices[dst + 4 * i + 3] = word >>> 12;
		}
	}
}

function decodeSlice(fourBit: boolean, software: GxGpuSoftwareState, source: number, indices: Uint8Array, target: number): void {
	const tiles = fourBit ? 16 : 8;
	for (let y = 0; y < 16; ++y) {
		for (let x = 0; x < tiles; ++x) {
			const words = source + y * 16 * GX_GPU_VRAM_X_ADDRESS_PERIOD + x * (64 / tiles);
			const tile = target + (y * 16 + x) * TILE_BYTES;
			if (fourBit) {
				decodeTile4(software.vram, words, indices, tile);
			} else {
				for (let line = 0; line < 16; ++line) {
					const src = (words + line * GX_GPU_VRAM_X_ADDRESS_PERIOD) * 2;
					const dst = tile + line * 16;
					for (let i = 0; i < 16; ++i) indices[dst + i] = software.vramBytes[src + i];
				}
			}
		}
	}
}

export class GxGpuSoftwareTextureCache {
	// One bit per physical 64-word x 256-row slice. An 8-bit slice can
	// belong to two pages, one starting at each parity of the column.
	private readonly dirty4 = new Uint16Array(GX_GPU_VRAM_Y_ADDRESS_PERIOD / 256);
	private readonly dirty8 = [new Uint16Array(GX_GPU_VRAM_Y_ADDRESS_PERIOD / 256), new Uint16Array(GX_GPU_VRAM_Y_ADDRESS_PERIOD / 256)];
	private readonly bankSize: number;
	private readonly rowMask: number;
	private active = false;
	private mode = 0;
	private page = 0;
	private pageMask = 0;
	private clutIndex = 0;
	private clutMask = 0;
	private window = 0;
	private readonly directLatch = new Uint16Array(256 * 256);
	private readonly clutLatch = new Uint16Array(256);
	private readonly u = new TextureAxis();
	private readonly v = new TextureAxis();

	public readonly indices: Uint8Array;
	public indicesBase = 0;
	public clut: Uint16Array = this.clutLatch;
	public clutBase = 0;
	public direct: Uint16Array = this.directLatch;
	public directBase = 0;
	public directX = 0;
	public directStride = 0;
	public andX = 0;
	public andY = 0;

	// Two VRAM sizes for 4-bit indices, one for each parity of 8-bit pages.
	constructor(vramByteCount: number) {
		this.indices = new Uint8Array(vramByteCount * 4);
		this.bankSize = vramByteCount;
		this.rowMask = vramByteCount / GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT - 1;
		this.clear();
	}

	public clear(): void {
		this.active = false;
		this.dirty4.fill(0xffff);
		for (const parity of this.dirty8) parity.fill(0xffff);
	}

	private dirtySources(band: number, mask: number): boolean {
		this.dirty8[0][band] |= mask;
		this.dirty8[1][band] |= mask;
		if (band === (this.clutIndex >>> 18) && (mask & this.clutMask)) {
			this.active = false;
			return this.clut !== this.clutLatch;
		}
		if (band === (this.page >>> 4) && (mask & this.pageMask)) {
			this.active = false;
			return this.mode >= GX_GPU_TEXTURE_MODE_DIRECT16;
		}
		return false;
	}

	public invalidateWord(index: number): void {
		const band = index >>> 18;
		const bit = 1 << (index >>> 6 & 15);
		this.dirty4[band] |= bit;
		this.dirtySources(band, bit);
	}

	// Returns whether a texture or CLUT still sampled from VRAM may alias.
	public invalidate(left: number, top: number, right: number, bottom: number, vramYAddressExtensionWord: number): boolean {
		const mask = columns(left, right);
		const bandMask = (gxGpuVramYAddressMask(vramYAddressExtensionWord) & this.rowMask) >>> 8;
		let overlap = false;
		for (let y = top & ~255; y < bottom; y += 256) {
			const band = (y >>> 8) & bandMask;
			this.dirty4[band] |= mask;
			if (this.dirtySources(band, mask)) overlap = true;
		}
		return overlap;
	}

	public update(vram: Uint16Array, x: number, y: number, width: number, height: number, vramYAddressExtensionWord: number): void {
		// A small aligned transfer into a resident 4-bit page needs only one tile.
		if ((x & 3) === 0 && (y & 15) === 0 && width <= 4 && height <= 16) {
			y &= this.rowMask;
			const band = y >>> 8;
			const column = x >>> 6;
			const bit = 1 << column;
			this.dirtySources(band, bit);
			if ((this.dirty4[band] & bit) === 0) {
				const dst = (band * 16 + column) * PAGE_BYTES + gxGpuSoftwareTextureOffset(x * 4, y);
				decodeTile4(vram, y * GX_GPU_VRAM_X_ADDRESS_PERIOD + x, this.indices, dst);
			}
		} else {
			this.invalidate(x, y, x + width, y + height, vramYAddressExtensionWord);
		}
	}

	public select(software: GxGpuSoftwareState, drawModeWord: number, textureWord: number, textureWindowWord: number, vramYAddressExtensionWord: number): void {
		const nextMode = gxGpuDrawModeTextureMode(drawModeWord);
		const x = gxGpuDrawModeTexturePageBaseX(drawModeWord);
		const y = gxGpuDrawModeTexturePageBaseY(drawModeWord, vramYAddressExtensionWord) & this.rowMask;
		const band = y >>> 8;
		const column = x >>> 6;
		const nextPage = band * 16 + column;
		const clutX = gxGpuTextureClutBaseX(textureWord);
		const clutY = gxGpuTextureClutBaseY(textureWord, vramYAddressExtensionWord) & this.rowMask;
		const nextClut = nextMode >= GX_GPU_TEXTURE_MODE_DIRECT16 ? 0 : clutY * GX_GPU_VRAM_X_ADDRESS_PERIOD + clutX;
		if (this.active && this.mode === nextMode && this.page === nextPage && this.clutIndex === nextClut && this.window === textureWindowWord) return;

		// Binding barrier: writes to either source also end the previous binding.
		software.blocks.flush(software);
		this.active = true;
		this.mode = nextMode;
		this.page = nextPage;
		this.pageMask = columns(x, x + (256 >>> gxGpuTextureWordShift(this.mode)));
		this.clutIndex = nextClut;
		this.window = textureWindowWord;
		this.andX = gxGpuTextureWindowAndX(this.window);
		this.andY = gxGpuTextureWindowAndY(this.window);
		const orX = gxGpuTextureWindowOrX(this.window);
		const orY = gxGpuTextureWindowOrY(this.window);
		const vram = software.vram;
		const row = y * GX_GPU_VRAM_X_ADDRESS_PERIOD;
		if (this.mode >= GX_GPU_TEXTURE_MODE_DIRECT16) {
			this.clutMask = 0;
			this.direct = vram;
			this.directBase = row + orY * GX_GPU_VRAM_X_ADDRESS_PERIOD;
			this.directStride = GX_GPU_VRAM_X_ADDRESS_PERIOD;
			this.directX = x + orX;
			return;
		}

		const count = this.mode === GX_GPU_TEXTURE_MODE_PALETTE4 ? 16 : 256;
		this.clutMask = columns(clutX, clutX + count);
		this.clut = vram;
		this.clutBase = this.clutIndex;
		if (clutX + count > GX_GPU_VRAM_X_ADDRESS_PERIOD) {
			const first = GX_GPU_VRAM_X_ADDRESS_PERIOD - clutX;
			for (let i = 0; i < first; ++i) this.clutLatch[i] = vram[this.clutIndex + i];
			for (let i = 0; i < count - first; ++i) this.clutLatch[first + i] = vram[this.clutIndex - clutX + i];
			this.clut = this.clutLatch;
			this.clutBase = 0;
		}

		let base: number;
		if (this.mode === GX_GPU_TEXTURE_MODE_PALETTE4) {
			base = this.page * PAGE_BYTES;
			if (this.dirty4[band] & this.pageMask) {
				decodeSlice(true, software, row + x, this.indices, base);
				this.dirty4[band] &= ~this.pageMask;
			}
		} else {
			const parity = column & 1;
			base = (2 + parity) * this.bankSize + (this.page >>> 1) * PAGE_BYTES;
			const dirty = this.dirty8[parity][band] & this.pageMask;
			if (dirty) {
				const first = 1 << column;
				if (dirty & first) decodeSlice(false, software, row + x, this.indices, base);
				if (dirty & ~first) decodeSlice(false, software, row + ((x + 64) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1)), this.indices, base + 8 * TILE_BYTES);
				this.dirty8[parity][band] &= ~this.pageMask;
			}
		}
		this.indicesBase = base + gxGpuSoftwareTextureOffset(orX, orY);
	}

	public latch(software: GxGpuSoftwareState, left: number, top: number, right: number, bottom: number,
		ext: number, rowU: number, rowV: number, uStepX: number, uStepY: number, vStepX: number, vStepY: number): void {
		// Indexed texels are already stable. Direct and CLUT reads that alias this
		// primitive must also see the words at its start, independent of span size.
		if (this.mode < GX_GPU_TEXTURE_MODE_DIRECT16) {
			const count = this.mode === GX_GPU_TEXTURE_MODE_PALETTE4 ? 16 : 256;
			if (gxGpuVramRunsOverlap(this.clutIndex, count, left, right - left, GX_GPU_VRAM_X_ADDRESS_PERIOD - 1)
				&& gxGpuVramRunsOverlap(this.clutIndex >>> 10, 1, top, bottom - top, gxGpuVramYAddressMask(ext) & this.rowMask)) {
				software.blocks.flush(software);
				for (let i = 0; i < count; ++i) this.clutLatch[i] = this.clut[this.clutBase + i];
				this.clut = this.clutLatch;
				this.clutBase = 0;
			}
			return;
		}
		const x = (this.page & 15) << 6;
		const y = (this.page >>> 4) << 8;
		const orX = gxGpuTextureWindowOrX(this.window);
		const u = this.u, v = this.v;
		u.project(rowU, uStepX, uStepY, right - left, bottom - top, this.andX, orX);
		if (!u.overlaps(x, left, right - left, GX_GPU_VRAM_X_ADDRESS_PERIOD - 1)) return;
		const orY = gxGpuTextureWindowOrY(this.window);
		v.project(rowV, vStepX, vStepY, right - left, bottom - top, this.andY, orY);
		if (!v.overlaps(y, top, bottom - top, gxGpuVramYAddressMask(ext) & this.rowMask)) return;

		// All reads of this primitive use the same snapshot. Copy its projected
		// texels, not just the portion that intersects the destination.
		software.blocks.flush(software);
		for (let i = 0; i < u.count; ++i) {
			const column = u.runs[i * 2], width = u.runs[i * 2 + 1];
			const sourceX = (x + column) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			const first = gxGpuVramWrappedWidth(sourceX, width);
			for (let j = 0; j < v.count; ++j) {
				const line = v.runs[j * 2], height = v.runs[j * 2 + 1];
				for (let row = line; row < line + height; ++row) {
					const src = (y + row) * GX_GPU_VRAM_X_ADDRESS_PERIOD;
					const dst = row * 256 + column;
					for (let k = 0; k < first; ++k) this.directLatch[dst + k] = software.vram[src + sourceX + k];
					for (let k = 0; k < width - first; ++k) this.directLatch[dst + first + k] = software.vram[src + k];
				}
			}
		}
		this.direct = this.directLatch;
		this.directBase = orY * 256;
		this.directStride = 256;
		this.directX = orX;
	}
}
