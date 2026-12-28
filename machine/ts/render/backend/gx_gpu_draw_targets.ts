import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1, type GxGpuPcrtcScanout } from '../../machine/devices/gx/gpu_pcrtc';
import { GxGpuDirtyRegions, GxGpuVramCells } from './gx_gpu_dirty_regions';
import type { GxGpuGeometry, GxGpuPrimitiveBatch } from './gx_gpu_geometry';
import type { GxGpuTransfer } from './gx_gpu_transfer';
import {
	GxGpuVramCopyRect, gxGpuPhysicalDrawBounds, gxGpuPhysicalVramRectContains, gxGpuPhysicalVramIntersection, gxGpuPhysicalVramRectsOverlap,
	includeGxGpuVramCopyRect, visitGxGpuVramRects,
} from './gx_gpu_vram_rect';

// Slots 0 and 1 own disjoint physical rectangles. The base follows them
// in the backend's attachment table and is the only texture sampled by draws.
export const GX_GPU_DRAW_TARGET_COUNT = 2;
// Spare backing, not a third VRAM owner. The first write to a borrowed
// texture exchanges its backing with this slot for the rest of the hold.
export const GX_GPU_DISPLAY_TARGET = GX_GPU_DRAW_TARGET_COUNT + 1;

type Copy = (source: number, target: number, sourceX: number, sourceY: number,
	targetX: number, targetY: number, width: number, height: number) => void;
type EmitRegion = (bounds: GxGpuVramCopyRect, offset: number) => void;

function allocationRegion(region: GxGpuVramCopyRect, bounds: GxGpuVramCopyRect): GxGpuVramCopyRect {
	region.left = bounds.left & ~63;
	region.top = bounds.top & ~63;
	region.right = (bounds.right + 63) & ~63;
	region.bottom = (bounds.bottom + 63) & ~63;
	return region;
}

class Entry {
	readonly bounds = new GxGpuVramCopyRect();
	readonly dirty = new GxGpuDirtyRegions();
	width = 0;
	height = 0;
	used = 0;
	valid = false;

	constructor(private readonly index: number, private readonly copy: Copy) {}

	readonly materialize = (left: number, top: number, right: number, bottom: number): void => {
		// GP0(02) aligns X and width to cells, but two owners (or the
		// base) can share the same cell row. Publish only our scanlines.
		top = Math.max(top, this.bounds.top);
		bottom = Math.min(bottom, this.bounds.bottom);
		this.copy(this.index, GX_GPU_DRAW_TARGET_COUNT, left - this.bounds.left, top - this.bounds.top,
			left, top, right - left, bottom - top);
	};
}

export class GxGpuDrawTargets {
	readonly entries: Entry[];
	current = 0;
	revision = 1;
	pinnedDisplay = -1;
	displayX = 0;
	displayY = 0;
	private spareWidth = 0;
	private spareHeight = 0;
	private clock = 0;
	// Only a capture distributes the accumulated draws and transfers to
	// individual history slots and to the CPU-visible snapshot.
	private readonly pendingDamage = Array.from({ length: GX_GPU_DRAW_TARGET_COUNT + 1 }, () => new GxGpuVramCopyRect());
	private readonly cells = new GxGpuVramCells();
	readonly checkpointDamage: GxGpuDirtyRegions[] = [];
	private readonly snapshotDirty = new GxGpuVramCopyRect();
	private readonly region = new GxGpuVramCopyRect();
	private readonly physical = new GxGpuVramCopyRect();
	private readonly damage = new GxGpuVramCopyRect();
	// Two horizontal and two vertical spans, plus a partial upload row.
	private readonly pieces = Array.from({ length: 6 }, () => new GxGpuVramCopyRect());
	private pieceCount = 0;

	constructor(private readonly physicalRows: number,
		private readonly allocate: (index: number, width: number, height: number) => void,
		private readonly copy: Copy,
		private readonly clear: (index: number, word: number) => void,
		private readonly swapDisplay: (index: number) => void) {
		this.entries = [new Entry(0, copy), new Entry(1, copy)];
	}

	// Find the texture containing the entire display (or the current
	// interlaced field). A wrapped or split source needs PCRTC composition.
	findDisplay(scanout: GxGpuPcrtcScanout): number {
		if (scanout.compositionPath !== GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1) return -1;
		const circuit = scanout.circuits[0], rect = this.physical;
		const address = circuit.linearFieldSourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + circuit.framebufferX;
		rect.left = address & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		rect.top = ((address / GX_GPU_VRAM_X_ADDRESS_PERIOD) | 0) & (this.physicalRows - 1);
		rect.right = rect.left + scanout.outputWidth;
		rect.bottom = rect.top + (circuit.fieldDisplayLineCount - 1) * circuit.linearFieldSourceRowStep + 1;
		if (rect.right > GX_GPU_VRAM_X_ADDRESS_PERIOD || rect.bottom > this.physicalRows) return -1;
		for (let i = 0; i < this.entries.length; ++i) {
			const entry = this.entries[i];
			if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(entry.bounds, rect)) continue;
			if (!gxGpuPhysicalVramRectContains(entry.bounds, rect)) return -1;
			this.displayX = rect.left - entry.bounds.left;
			this.displayY = rect.top - entry.bounds.top;
			return i;
		}
		this.displayX = rect.left;
		this.displayY = rect.top;
		return GX_GPU_DRAW_TARGET_COUNT;
	}

	// The base cannot be pinned: draw and transfer barriers update it
	// independently of presentation. Retain its visible field in the same
	// spare used for VFB exchanges. Strided fields use a draw, not a blit.
	prepareDisplay(width: number, height: number, copyBase: boolean): void {
		if (width > this.spareWidth || height > this.spareHeight) {
			this.spareWidth = Math.max(width, this.spareWidth);
			this.spareHeight = Math.max(height, this.spareHeight);
			this.allocate(GX_GPU_DISPLAY_TARGET, this.spareWidth, this.spareHeight);
		}
		if (copyBase) this.copy(GX_GPU_DRAW_TARGET_COUNT, GX_GPU_DISPLAY_TARGET, this.displayX, this.displayY, 0, 0, width, height);
	}

	private acquire(index: number, width: number, height: number, preserve: boolean): void {
		const entry = this.entries[index];
		if (this.pinnedDisplay === index) {
			this.swapDisplay(index);
			const w = this.spareWidth, h = this.spareHeight;
			this.spareWidth = entry.width;
			this.spareHeight = entry.height;
			entry.width = w;
			entry.height = h;
			this.pinnedDisplay = -1;
		}
		// Storage only grows. On the first partial write after a hold copy
		// the active rectangle, never the padding or the entire VRAM.
		if (entry.width < width || entry.height < height) {
			entry.width = Math.max((width + 63) & ~63, entry.width);
			entry.height = Math.max((height + 63) & ~63, entry.height);
			this.allocate(index, entry.width, entry.height);
		}
		if (preserve) this.copy(GX_GPU_DISPLAY_TARGET, index, 0, 0, 0, 0, width, height);
	}

	select(bounds: GxGpuVramCopyRect, clearWord = 0, geometry: GxGpuGeometry = null, index = 0): boolean {
		const entries = this.entries;
		const overwrite = clearWord !== 0;
		for (let i = 0; i < entries.length; ++i) {
			const entry = entries[i];
			if (entry.valid && gxGpuPhysicalVramRectContains(entry.bounds, bounds)) {
				this.current = i;
				entry.used = ++this.clock;
				const full = overwrite && gxGpuPhysicalVramRectContains(bounds, entry.bounds);
				const pinned = this.pinnedDisplay === i;
				if (pinned) {
					const b = entry.bounds;
					this.acquire(i, b.right - b.left, b.bottom - b.top, !overwrite);
				}
				if (!overwrite || (!full && !pinned)) return false;
				this.clear(i, clearWord);
				if (!full) this.restoreDisplayMargins(entry.bounds, bounds);
				return true;
			}
		}

		// A proven clear owns exactly the written rectangle. The padding
		// of its backing is neither imported nor part of the VRAM mapping.
		let region = bounds;
		if (geometry && !geometry.batches[index].clearWord) {
			region = this.region;
			geometry.projectDrawRegion(region, index, bounds);
			// Keep the extent already in use when a later run grows the same
			// target. Neither growth nor rounding can take a neighbour's words.
			for (let i = 0; i < entries.length; ++i) {
				const entry = entries[i];
				if (entry.valid && gxGpuPhysicalVramRectsOverlap(bounds, entry.bounds))
					includeGxGpuVramCopyRect(region, entry.bounds);
			}
			for (let i = 0; i < entries.length; ++i) {
				const entry = entries[i], b = entry.bounds;
				if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(region, b)) continue;
				if (bounds.right <= b.left) region.right = b.left;
				else if (bounds.left >= b.right) region.left = b.right;
				else if (bounds.bottom <= b.top) region.bottom = b.top;
				else if (bounds.top >= b.bottom) region.top = b.bottom;
			}
		} else if (!overwrite) region = allocationRegion(this.region, bounds);
		for (let i = 0; i < entries.length; ++i) {
			const entry = entries[i];
			if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(entry.bounds, region)) continue;
			if (overwrite && gxGpuPhysicalVramRectContains(region, entry.bounds)) entry.dirty.clear();
			else entry.dirty.consume(null, entry.materialize);
			entry.valid = false;
			++this.revision;
		}
		this.current = !entries[0].valid ? 0 : !entries[1].valid ? 1 : entries[0].used <= entries[1].used ? 0 : 1;
		const entry = entries[this.current];
		if (entry.valid) entry.dirty.consume(null, entry.materialize);
		const width = region.right - region.left, height = region.bottom - region.top;
		this.acquire(this.current, width, height, false);
		entry.bounds.left = region.left;
		entry.bounds.top = region.top;
		entry.bounds.right = region.right;
		entry.bounds.bottom = region.bottom;
		entry.valid = true;
		entry.used = ++this.clock;
		if (overwrite) this.clear(this.current, clearWord);
		else this.copy(GX_GPU_DRAW_TARGET_COUNT, this.current, region.left, region.top, 0, 0, width, height);
		++this.revision;
		return overwrite;
	}

	// Keep the owner's extent when a smaller clear starts the next frame.
	// Both textures use the same local coordinates. Copy each corner once.
	private restoreDisplayMargins(bounds: GxGpuVramCopyRect, cut: GxGpuVramCopyRect): void {
		const w = bounds.right - bounds.left, h = bounds.bottom - bounds.top;
		const x = cut.left - bounds.left, y = cut.top - bounds.top;
		const right = cut.right - bounds.left, bottom = cut.bottom - bounds.top;
		if (y) this.copy(GX_GPU_DISPLAY_TARGET, this.current, 0, 0, 0, 0, w, y);
		if (bottom < h) this.copy(GX_GPU_DISPLAY_TARGET, this.current, 0, bottom, 0, bottom, w, h - bottom);
		if (x) this.copy(GX_GPU_DISPLAY_TARGET, this.current, 0, y, 0, y, x, bottom - y);
		if (right < w) this.copy(GX_GPU_DISPLAY_TARGET, this.current, right, y, right, y, w - right, bottom - y);
	}

	private readonly collectPiece = (left: number, top: number, right: number, bottom: number): void => {
		const piece = this.pieces[this.pieceCount++];
		piece.left = left;
		piece.top = top;
		piece.right = right;
		piece.bottom = bottom;
	};

	selectCopy(x: number, y: number, width: number, height: number, yAddressWord: number): void {
		// Both owners must be resident before latching a source. If both
		// axes wrap, cover the four corners without allocating the larger gap.
		this.pieceCount = 0;
		visitGxGpuVramRects(x, y, width, height, yAddressWord, this.physicalRows, this.collectPiece);
		const first = this.pieces[0], last = this.pieces[this.pieceCount - 1];
		const gapX = (first.left & ~63) - ((last.right + 63) & ~63);
		const gapY = (first.top & ~63) - ((last.bottom + 63) & ~63);
		let a = this.physical, b = this.damage;
		a.left = Math.min(first.left, last.left);
		a.top = Math.min(first.top, last.top);
		a.right = Math.max(first.right, last.right);
		a.bottom = Math.max(first.bottom, last.bottom);
		if (gapX <= 0 && gapY <= 0) {
			this.select(a);
			return;
		}
		b.left = a.left;
		b.top = a.top;
		b.right = a.right;
		b.bottom = a.bottom;
		if (gapX * (a.bottom - a.top) > gapY * (a.right - a.left)) {
			a.left = first.left;
			b.right = last.right;
		} else {
			a.top = first.top;
			b.bottom = last.bottom;
		}
		// Even the padding in b's allocation could evict a smaller
		// resident covering a. Replace it before either strip is written.
		const region = allocationRegion(this.region, b);
		for (let i = 0; i < this.entries.length; ++i) {
			const entry = this.entries[i];
			if (entry.valid && gxGpuPhysicalVramRectContains(entry.bounds, a)
				&& gxGpuPhysicalVramRectsOverlap(entry.bounds, region)) {
				const swap = a; a = b; b = swap;
				break;
			}
		}
		this.select(a);
		if (!gxGpuPhysicalVramRectContains(this.entries[this.current].bounds, b)) this.select(b);
	}

	markDrawn(bounds: GxGpuVramCopyRect): void {
		includeGxGpuVramCopyRect(this.pendingDamage[this.current], bounds);
		this.entries[this.current].dirty.markRectangle(bounds.left, bounds.top, bounds.right, bounds.bottom, this.physicalRows - 1);
	}

	drawBatch(geometry: GxGpuGeometry, index: number,
		draw: (batch: GxGpuPrimitiveBatch, target: number, band: number, physical: GxGpuVramCopyRect, skip: number) => void): void {
		const batch = geometry.batches[index];
		const rect = batch.bounds, rows = this.physicalRows;
		const firstBand = rect.top & ~(rows - 1);
		const physical = this.physical;
		const wrapped = gxGpuPhysicalDrawBounds(physical, rect, rows);
		if (this.select(physical, !wrapped && batch.clearIndices ? batch.clearWord : 0, geometry, index)) {
			if (batch.clearIndices < batch.indexCount) draw(batch, this.current, firstBand, physical, batch.clearIndices);
			this.markDrawn(physical);
			return;
		}
		const end = batch.firstPrimitive + batch.primitiveCount;
		for (let band = firstBand; band < rect.bottom; band += rows) {
			physical.top = Math.max(rect.top, band) - band;
			physical.bottom = Math.min(rect.bottom, band + rows) - band;
			draw(batch, this.current, band, physical, 0);
			const damage = this.damage;
			for (let i = batch.firstPrimitive; i < end; ++i) {
				const b = geometry.bounds[i];
				damage.left = b.left;
				damage.top = Math.max(b.top, band) - band;
				damage.right = b.right;
				damage.bottom = Math.min(b.bottom, band + rows) - band;
				if (damage.top < damage.bottom) this.markDrawn(damage);
			}
		}
	}

	hasDirtyTargets(): boolean {
		return !this.entries[0].dirty.empty() || !this.entries[1].dirty.empty();
	}

	synchronizeSource(demand: GxGpuDirtyRegions): void {
		for (let i = 0; i < this.entries.length; ++i) {
			const entry = this.entries[i];
			if (entry.valid) entry.dirty.consume(demand, entry.materialize);
		}
		demand.clear();
	}

	private publishDamage(): void {
		for (let i = 0; i < this.pendingDamage.length; ++i) {
			const bounds = this.pendingDamage[i];
			if (!bounds.right) continue;
			includeGxGpuVramCopyRect(this.snapshotDirty, bounds);
			this.cells.rectangle(bounds.left, bounds.top, bounds.right, bounds.bottom, this.physicalRows - 1);
			for (let j = 0; j < this.checkpointDamage.length; ++j) this.checkpointDamage[j].mark(this.cells);
			bounds.right = 0;
		}
	}

	takeCheckpointDamage(slot: number): GxGpuDirtyRegions {
		this.publishDamage();
		while (this.checkpointDamage.length <= slot) {
			const damage = new GxGpuDirtyRegions();
			damage.markRectangle(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, this.physicalRows, this.physicalRows - 1);
			this.checkpointDamage.push(damage);
		}
		return this.checkpointDamage[slot];
	}

	replace(restoredSlot = -1): void {
		for (let i = 0; i < this.entries.length; ++i) {
			const entry = this.entries[i];
			entry.valid = false;
			entry.dirty.clear();
		}
		for (let i = 0; i < this.pendingDamage.length; ++i) this.pendingDamage[i].right = 0;
		this.cells.rectangle(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, this.physicalRows, this.physicalRows - 1);
		for (let i = 0; i < this.checkpointDamage.length; ++i) {
			if (i === restoredSlot) this.checkpointDamage[i].clear();
			else this.checkpointDamage[i].mark(this.cells);
		}
		const dirty = this.snapshotDirty;
		dirty.left = dirty.top = 0;
		dirty.right = restoredSlot < 0 ? 0 : GX_GPU_VRAM_X_ADDRESS_PERIOD;
		dirty.bottom = restoredSlot < 0 ? 0 : this.physicalRows;
		++this.revision;
	}

	takeSnapshotDamage(out: GxGpuVramCopyRect): GxGpuVramCopyRect {
		this.publishDamage();
		const dirty = this.snapshotDirty;
		out.left = dirty.left;
		out.top = dirty.top;
		out.right = dirty.right;
		out.bottom = dirty.bottom;
		dirty.left = dirty.top = dirty.right = dirty.bottom = 0;
		return out;
	}

	prepareUpload(transfer: GxGpuTransfer, sourceOffset: number, x: number, y: number,
		width: number, rows: number, tail: number, yAddressWord: number): void {
		transfer.begin(x, y, width, yAddressWord, this.physicalRows);
		this.prepareTransfer(transfer, rows, tail, sourceOffset);
	}

	prepareCopy(transfer: GxGpuTransfer, demand: GxGpuDirtyRegions, sourceX: number, sourceY: number,
		x: number, y: number, width: number, height: number, yAddressWord: number, feedbackX: number): void {
		transfer.begin(x, y, width, yAddressWord, this.physicalRows);
		const dirty = this.hasDirtyTargets();
		transfer.projectCopy(sourceX, sourceY, height, feedbackX, dirty ? demand : null);
		if (dirty) this.synchronizeSource(demand);
		this.prepareTransfer(transfer, height, 0, null);
	}

	// Split physical writes once. Each attachment receives a single draw,
	// with no quad replayed through another owner's scissor.
	private prepareTransfer(transfer: GxGpuTransfer, rows: number, tail: number, sourceOffset: number | null): void {
		this.pieceCount = 0;
		const x = transfer.x, y = transfer.y, ext = transfer.yAddressWord;
		visitGxGpuVramRects(x, y, transfer.width, rows, ext, this.physicalRows, this.collectPiece);
		if (tail) visitGxGpuVramRects(x, y + rows, tail, 1, ext, this.physicalRows, this.collectPiece);
		// Only uploads can write the base. VRAM copies already own every
		// destination and sample the base throughout the transfer.
		for (let i = 0; i < this.pieceCount; ++i) {
			const b = this.pieces[i];
			includeGxGpuVramCopyRect(this.pendingDamage[GX_GPU_DRAW_TARGET_COUNT], b);
			if (sourceOffset !== null) this.visitBase(b.left, b.top, b.right, b.bottom, transfer.emitUpload, sourceOffset);
		}
		if (sourceOffset !== null) transfer.endDraw(GX_GPU_DRAW_TARGET_COUNT, 0, 0, 0);
		for (let i = 0; i < this.entries.length; ++i) {
			const entry = this.entries[i];
			if (!entry.valid) continue;
			const first = transfer.quadCount;
			for (let j = 0; j < this.pieceCount; ++j) {
				const b = this.pieces[j];
				if (!gxGpuPhysicalVramRectsOverlap(entry.bounds, b)) continue;
				if (this.pinnedDisplay === i) {
					const e = entry.bounds;
					this.acquire(i, e.right - e.left, e.bottom - e.top, true);
				}
				const damage = gxGpuPhysicalVramIntersection(this.damage, entry.bounds, b);
				entry.dirty.markRectangle(damage.left, damage.top, damage.right, damage.bottom, this.physicalRows - 1);
				if (sourceOffset === null) transfer.emitCopy(damage);
				else transfer.emitUpload(damage, sourceOffset);
			}
			transfer.endDraw(i, entry.bounds.left, entry.bounds.top, first);
		}
	}

	// Uploads and history copies see the exact complement of the resident
	// owners, even where an edge divides a dirty cell between two surfaces.
	visitBase(left: number, top: number, right: number, bottom: number, emit: EmitRegion, offset = 0, index = 0): void {
		while (index < this.entries.length) {
			const entry = this.entries[index++];
			if (!entry.valid) continue;
			const b = entry.bounds;
			const cutLeft = Math.max(b.left, left), cutTop = Math.max(b.top, top);
			const cutRight = Math.min(b.right, right), cutBottom = Math.min(b.bottom, bottom);
			if (cutLeft >= cutRight || cutTop >= cutBottom) continue;
			if (top < cutTop) this.visitBase(left, top, right, cutTop, emit, offset, index);
			if (bottom > cutBottom) this.visitBase(left, cutBottom, right, bottom, emit, offset, index);
			if (left < cutLeft) this.visitBase(left, cutTop, cutLeft, cutBottom, emit, offset, index);
			if (right > cutRight) this.visitBase(cutRight, cutTop, right, cutBottom, emit, offset, index);
			return;
		}
		const area = this.damage;
		area.left = left;
		area.top = top;
		area.right = right;
		area.bottom = bottom;
		emit(area, offset);
	}
}
