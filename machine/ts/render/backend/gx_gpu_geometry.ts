import {
	GX_GPU_CLUT_4BIT_WORDS, GX_GPU_CLUT_8BIT_WORDS,
	GX_GPU_TEXTURE_MODE_PALETTE4, GX_GPU_TEXTURE_MODE_PALETTE8, GX_GPU_TEXTURE_MODE_DIRECT16,
	gxGpuDrawingAreaLeft, gxGpuDrawingAreaRightExclusive, gxGpuDrawingAreaTop, gxGpuDrawingAreaBottomExclusive,
	gxGpuPair16, gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD, GX_GPU_VRAM_Y_ADDRESS_PERIOD, gxGpuVramYAddress } from 'bmsx-spec/gx/vram';
import {
	GX_GPU_COMMAND_CAPACITY, GX_GPU_COMMAND_COPY_VRAM_TO_VRAM,
	GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM, GX_GPU_COMMAND_DRAW_LINE, GX_GPU_COMMAND_DRAW_POLYLINE,
	GX_GPU_COMMAND_DRAW_POLYGON, GX_GPU_COMMAND_DRAW_RECTANGLE, GX_GPU_COMMAND_FILL_RECTANGLE,
	GX_GPU_SKIPPED_LINE_NONE, type GxGpuCommandBufferView,
} from '../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_GP0_COMMANDS, GX_GPU_MAX_PRIMITIVE_WIDTH, GX_GPU_MAX_PRIMITIVE_HEIGHT,
	gxGpuSegmentExceedsPrimitiveSize, gxGpuTriangleExceedsPrimitiveSize,
} from '../../machine/devices/gx/gpu_packet';
import { GxGpuDirtyRegions, GxGpuVramCells } from './gx_gpu_dirty_regions';
import {
	GxGpuVramCopyRect, gxGpuPhysicalDrawBounds, gxGpuPhysicalVramIntersection,
	gxGpuPhysicalVramRectsOverlap, includeGxGpuVramCopyRect,
} from './gx_gpu_vram_rect';
import {
	GX_GPU_TRIANGLE_COLOR_COMPONENTS,
	GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES, GX_GPU_TRIANGLE_UV_COMPONENTS,
	gxGpuCommandGouraud, gxGpuCommandRawTextureEnabled,
	gxGpuCommandSemiTransparencyEnabled, gxGpuCommandTextureEnabled, gxGpuDitheredPolygon,
	gxGpuDrawingOffsetY, gxGpuDrawModeDitherEnabled, gxGpuDrawModeTextureMode,
	gxGpuDrawModeTexturePageBaseX, gxGpuDrawModeTexturePageBaseY, gxGpuDrawModeTextureRectangleXFlip,
	gxGpuDrawModeTextureRectangleYFlip, gxGpuDrawModeTransparencyMode, gxGpuFillHeight, gxGpuFillWidth, gxGpuFillX,
	gxGpuLineColorStep, gxGpuMaskBitCheckBeforeDraw, gxGpuMaskBitSetWhileDrawing,
	gxGpuTextureAxisCells, gxGpuTextureClutBaseX, gxGpuTextureClutBaseY, gxGpuTextureU, gxGpuTextureV, gxGpuTextureWindowAndX,
	gxGpuTextureWindowAndY, gxGpuTextureWindowOrX, gxGpuTextureWindowOrY, gxGpuTextureWordShift,
	gxGpuTransferY, gxGpuTriangleAttributePlane, gxGpuTrianglePlaneAnchor, gxGpuTriangleRasterShift,
	gxGpuVertexY, gxGpuVramWrappedHeight, gxGpuVramWrappedWidth,
} from './gx_gpu_render_rules';

// Shared with the native stream. Solid: f32 x,y and the color word. Textured:
// i16 x,y, color, f32 u,v and u16 pageX,pageY,clutX,clutY.
// Lines reuse the texture lanes for signed dy, unsigned dx and a split
// RGB slope. The opcode byte selects the corner of the conservative quad.
// Interpolated triangles carry a shared anchor, color and page followed
// by two step vectors. Textured Gouraud adds a second pair for U/V.
export const GX_GPU_SOLID_VERTEX_BYTES = 12;
export const GX_GPU_WIDE_VERTEX_BYTES = 24;
export const GX_GPU_POLYGON_VERTEX_BYTES = 36;
export const GX_GPU_SHADED_TEXTURE_VERTEX_BYTES = 48;
// An instanced polygon carries B and C after its single plane record.
export const GX_GPU_TRIANGLE_CORNERS_BYTES = 8;
const GX_PLANE_RGB = 1;
const GX_PLANE_UV = 2;
const GX_PLANE_BOTH = GX_PLANE_RGB | GX_PLANE_UV;
// Flat, line and shaded, each with optional dither. Per texture depth:
// three sprite and three UV-only variants, plus two UV+RGB variants.
export const GX_GPU_RASTER_SOURCES = 6 + 3 * 8;
const CAPACITY = GX_GPU_COMMAND_CAPACITY * 2;
const MAX_SPRITE_QUADS = (1 + GX_GPU_MAX_PRIMITIVE_WIDTH / 256) * (1 + GX_GPU_MAX_PRIMITIVE_HEIGHT / 256);

export function gxGpuWriteQuadIndices(indices: Uint16Array, offset: number, base: number): void {
	indices[offset] = base;     indices[offset + 1] = base + 1; indices[offset + 2] = base + 2;
	indices[offset + 3] = base + 2; indices[offset + 4] = base + 1; indices[offset + 5] = base + 3;
}

export const enum GxGpuMaterial { Solid, Textured, Line, Transfer }
export const enum GxGpuRenderMode { Opaque, Hardware, TwoPass, ShaderBlend }

export class GxGpuBatchState {
	topLeft = 0;
	bottomRight = 0;
	yAddressWord = 0;
	maskBitMode = 0;
	textureWindow = 0;
	material = GxGpuMaterial.Solid;
	renderMode = GxGpuRenderMode.Opaque;
	skippedLineParity = 0;
	textureMode = 0;
	blendMode = 0;
	dither = false;
	rawTexture = false;
	planes = 0;

	get vertexStride(): number {
		if (this.planes) return this.planes === GX_PLANE_BOTH ? GX_GPU_SHADED_TEXTURE_VERTEX_BYTES : GX_GPU_POLYGON_VERTEX_BYTES;
		return this.material === GxGpuMaterial.Solid ? GX_GPU_SOLID_VERTEX_BYTES : GX_GPU_WIDE_VERTEX_BYTES;
	}

	get rasterSource(): number {
		if (this.material !== GxGpuMaterial.Textured) {
			return (this.material === GxGpuMaterial.Line ? 2 : this.planes ? 4 : 0) + +this.dither;
		}
		const format = this.planes === GX_PLANE_BOTH ? 6 : this.planes ? 3 : 0;
		return 6 + this.textureMode * 8 + format + (this.rawTexture ? 2 : +this.dither);
	}

	drawingArea(clip: GxGpuVramCopyRect): void {
		clip.left = gxGpuDrawingAreaLeft(this.topLeft, this.bottomRight);
		clip.top = gxGpuDrawingAreaTop(this.topLeft, this.bottomRight, this.yAddressWord);
		clip.right = gxGpuDrawingAreaRightExclusive(this.topLeft, this.bottomRight);
		clip.bottom = gxGpuDrawingAreaBottomExclusive(this.topLeft, this.bottomRight, this.yAddressWord);
	}

	sameDrawingArea(other: GxGpuBatchState): boolean {
		return this.topLeft === other.topLeft && this.bottomRight === other.bottomRight && this.yAddressWord === other.yAddressWord;
	}

	matches(other: GxGpuBatchState): boolean {
		return this.material === other.material && this.planes === other.planes && this.renderMode === other.renderMode
			&& this.blendMode === other.blendMode && this.textureMode === other.textureMode
			&& this.dither === other.dither && this.rawTexture === other.rawTexture
			&& this.textureWindow === other.textureWindow && this.maskBitMode === other.maskBitMode
			&& this.sameDrawingArea(other) && this.skippedLineParity === other.skippedLineParity;
	}
}

export class GxGpuPrimitiveBatch {
	readonly state = new GxGpuBatchState();
	readonly bounds = new GxGpuVramCopyRect();
	firstPrimitive = 0;
	primitiveCount = 0;
	firstIndex = 0;
	indexCount = 0;
	// The opcode keeps a black GP0(02) nonzero. Only the leading
	// same-color indices of a full-coverage run can be replaced.
	clearWord = 0;
	clearIndices = 0;
	transferIndex = 0;
	vertexOffset = 0;
	readBarrier = false;
}

// Desktop half-sum rounding is not specified at ties. Add and quarter-add
// can use STP as the destination coefficient only if mask handling does not
// already require it. Reverse subtraction needs two equations.
function selectRenderMode(mode: number, textured: boolean, mask: number): GxGpuRenderMode {
	if (mode === 0) return GxGpuRenderMode.ShaderBlend;
	if (!textured || ((mode === 1 || mode === 3) && !gxGpuMaskBitSetWhileDrawing(mask)
		&& !gxGpuMaskBitCheckBeforeDraw(mask))) return GxGpuRenderMode.Hardware;
	return GxGpuRenderMode.TwoPass;
}

function classifyDraw(state: GxGpuBatchState, commands: GxGpuCommandBufferView, index: number, triangleInstances: boolean): void {
	const kind = commands.commandKind[index], opcode = commands.commandOpcode[index];
	const mode = commands.commandDrawModeWord[index];
	const fill = kind === GX_GPU_COMMAND_FILL_RECTANGLE;
	const line = kind === GX_GPU_COMMAND_DRAW_LINE || kind === GX_GPU_COMMAND_DRAW_POLYLINE;
	const polygon = kind === GX_GPU_COMMAND_DRAW_POLYGON;
	const textured = !line && !fill && gxGpuCommandTextureEnabled(opcode);
	const blend = !fill && gxGpuCommandSemiTransparencyEnabled(opcode);
	state.topLeft = fill ? 0 : commands.commandDrawingAreaTopLeftWord[index];
	state.bottomRight = fill ? (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1) | ((GX_GPU_VRAM_Y_ADDRESS_PERIOD - 1) << 10)
		: commands.commandDrawingAreaBottomRightWord[index];
	state.yAddressWord = commands.commandVramYAddressExtensionWord[index];
	state.maskBitMode = fill ? 0 : commands.commandMaskBitModeWord[index];
	state.skippedLineParity = commands.commandSkippedLineParity[index];
	state.textureWindow = textured ? commands.commandTextureWindowWord[index] : 0;
	state.textureMode = textured ? Math.min(gxGpuDrawModeTextureMode(mode), GX_GPU_TEXTURE_MODE_DIRECT16) : 0;
	state.material = textured ? GxGpuMaterial.Textured : line ? GxGpuMaterial.Line : GxGpuMaterial.Solid;
	state.blendMode = blend ? gxGpuDrawModeTransparencyMode(mode) : 0;
	state.renderMode = blend ? selectRenderMode(state.blendMode, textured, state.maskBitMode) : GxGpuRenderMode.Opaque;
	// Unit gain cannot cross a five-bit boundary even with dithering.
	const gouraud = polygon && gxGpuCommandGouraud(opcode);
	state.rawTexture = textured && (gxGpuCommandRawTextureEnabled(opcode) || (!gouraud
		&& (commands.words[commands.commandWordStart[index]] & 0x00ffffff) === 0x00808080));
	// On a bounded viewport even flat triangles need the three original corners.
	const rgb = (gouraud && !state.rawTexture) || (triangleInstances && polygon && !textured);
	state.planes = (polygon && textured ? GX_PLANE_UV : 0) | (rgb ? GX_PLANE_RGB : 0);
	state.dither = line ? gxGpuDrawModeDitherEnabled(mode) : polygon && !state.rawTexture && gxGpuDitheredPolygon(mode, opcode);
}

class DrawVertex {
	x = 0;
	y = 0;
	color = 0;
	uv = 0;

	read(words: Uint32Array, start: number, positionStride: number, colorStride: number,
		n: number, dx: number, dy: number, textured: boolean): void {
		const pos = start + n * positionStride;
		const xy = words[pos + 1];
		this.x = dx + gxGpuSigned11(xy);
		this.y = dy + gxGpuVertexY(xy);
		this.color = words[start + n * colorStride];
		if (textured) this.uv = words[pos + 2];
	}
}

// A cell overlap alone need not mean a sampled blend reads previously
// written pixels. Project word columns and physical rows lazily on a hit.
class SampledDestination {
	private readonly columns = new Int32Array(GX_GPU_VRAM_X_ADDRESS_PERIOD / 32);
	private readonly rows = new Int32Array(GX_GPU_VRAM_Y_ADDRESS_PERIOD / 32);
	private first = 0;
	private next = 0;

	private visit(axis: Int32Array, low: number, end: number, addressMask: number, write: boolean): boolean {
		for (let base = low & ~31; base < end; base += 32) {
			const span = (-1 << Math.max(low - base, 0)) & (-1 >>> Math.max(base + 32 - end, 0));
			const index = (base & addressMask) >>> 5;
			if (write) axis[index] |= span;
			else if (axis[index] & span) return true;
		}
		return false;
	}

	overlaps(geometry: GxGpuGeometry, draw: GxGpuVramCopyRect, rowMask: number): boolean {
		if (gxGpuPhysicalVramRectsOverlap(geometry.bounds[geometry.primitiveCount - 1], draw)) return true;
		const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
		for (; this.next < geometry.primitiveCount; ++this.next) {
			const bounds = geometry.bounds[this.next];
			this.visit(this.columns, bounds.left, bounds.right, xMask, true);
			this.visit(this.rows, bounds.top, bounds.bottom, rowMask, true);
		}
		return this.visit(this.rows, draw.top, draw.bottom, rowMask, false)
			&& this.visit(this.columns, draw.left, draw.right, xMask, false);
	}

	clear(start: number): void {
		if (this.first !== this.next) {
			this.columns.fill(0);
			this.rows.fill(0);
		}
		this.first = this.next = start;
	}
}

// A page spans at most 16 cells on either axis and a CLUT only one row.
// Keep the compact projection per primitive until its group is submitted.
class TextureReads {
	readonly columns = new Uint16Array(CAPACITY);
	readonly rows = new Uint16Array(CAPACITY);
	readonly firstColumn = new Uint8Array(CAPACITY);
	readonly firstRow = new Uint8Array(CAPACITY);
	readonly clutColumn = new Uint8Array(CAPACITY);
	readonly clutRow = new Uint8Array(CAPACITY);
	readonly clutCount = new Uint8Array(CAPACITY);
	readonly texels = new GxGpuVramCells();
	readonly palette = new GxGpuVramCells();

	project(i: number): void {
		this.texels.texture(this.columns[i], this.firstColumn[i], this.rows[i], this.firstRow[i]);
		if (this.clutCount[i]) this.palette.texture((1 << this.clutCount[i]) - 1, this.clutColumn[i], 1, this.clutRow[i]);
	}
}

class DrawArea {
	first = 0;
	columns = 0;
	rows = 0;
}

// Each bit covers one 64-word allocation unit. Stop at the first
// untouched column or row on either side, leaving sparse islands apart.
function allocationStart(mask: number, coord: number): number {
	return (32 - Math.clz32(~mask & ((1 << (coord >> 6)) - 1))) << 6;
}

function allocationEnd(mask: number, coord: number): number {
	const gap = ~mask & (-1 << (coord >> 6));
	return (31 - Math.clz32(gap & -gap)) << 6;
}

// One stream across all batches. Arrays and packet scratch live for the lifetime of the GPU.
export class GxGpuGeometry {
	readonly vertices = new Uint8Array(CAPACITY * 4 * GX_GPU_WIDE_VERTEX_BYTES);
	readonly indices = new Uint16Array(CAPACITY * 6);
	readonly bounds = Array.from({ length: CAPACITY }, () => new GxGpuVramCopyRect());
	readonly batches = Array.from({ length: CAPACITY }, () => new GxGpuPrimitiveBatch());
	vertexBytes = 0;
	indexCount = 0;
	primitiveCount = 0;
	batchCount = 0;
	commandIndex = 0;

	private readonly positions = new Float32Array(this.vertices.buffer);
	private readonly words = new Uint32Array(this.vertices.buffer);
	private readonly packet = [new DrawVertex(), new DrawVertex(), new DrawVertex(), new DrawVertex()];
	private readonly uv = new Uint32Array(GX_GPU_TRIANGLE_UV_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES);
	private readonly rgb = new Uint32Array(GX_GPU_TRIANGLE_COLOR_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES);
	private readonly reads = new TextureReads();
	private readonly writes = new GxGpuDirtyRegions();
	private readonly damage = new GxGpuVramCells();
	private readonly destination = new SampledDestination();
	private state: GxGpuBatchState;
	private readonly clip = new GxGpuVramCopyRect();
	private page = 0;
	private clut = 0;
	private rowMask = 0;
	private coherentFetch = false;
	private primitiveLimit = CAPACITY;
	private readonly primaryArea = new DrawArea();
	private readonly secondaryArea = new DrawArea();
	private projectedEnd = 0;

	constructor(private readonly triangleInstances: boolean) {}

	// Project the actual destinations of this draw run, not the entire scissor.
	// The two E3/E4 areas can alternate. Only a miss requests a projection;
	// even on repeated evictions each batch contributes to the masks once.
	projectDrawRegion(region: GxGpuVramCopyRect, index: number, draw: GxGpuVramCopyRect): void {
		const state = this.batches[index].state, rows = this.rowMask + 1;
		const primary = this.primaryArea, secondary = this.secondaryArea;
		if (index >= this.projectedEnd) {
			primary.first = index;
			primary.columns = primary.rows = secondary.columns = secondary.rows = 0;
			for (this.projectedEnd = index; this.projectedEnd < this.batchCount; ++this.projectedEnd) {
				const batch = this.batches[this.projectedEnd];
				if (batch.state.material === GxGpuMaterial.Transfer || batch.clearWord) break;
				let area = primary;
				if (!batch.state.sameDrawingArea(state)) {
					area = secondary;
					if (!area.columns) area.first = this.projectedEnd;
					else if (!batch.state.sameDrawingArea(this.batches[area.first].state)) break;
				}
				gxGpuPhysicalDrawBounds(region, batch.bounds, rows);
				area.columns |= (1 << ((region.right + 63) >> 6)) - (1 << (region.left >> 6));
				area.rows |= (1 << ((region.bottom + 63) >> 6)) - (1 << (region.top >> 6));
			}
		}
		const area = state.sameDrawingArea(this.batches[primary.first].state) ? primary : secondary;
		region.left = allocationStart(area.columns, draw.left);
		region.top = allocationStart(area.rows, draw.top);
		region.right = allocationEnd(area.columns, draw.left);
		region.bottom = allocationEnd(area.rows, draw.top);
		const clip = this.clip;
		state.drawingArea(clip);
		gxGpuPhysicalDrawBounds(clip, clip, rows);
		// Dirty columns are published whole; adjacent Y owners can share a cell.
		const cellMask = (1 << GxGpuVramCells.shift) - 1;
		clip.left &= ~cellMask;
		clip.right = (clip.right + cellMask) & ~cellMask;
		gxGpuPhysicalVramIntersection(region, region, clip);
	}

	private admit(count: number, fillWord = 0): number {
		const draw = this.bounds[this.primitiveCount], state = this.state;
		const textured = state.material === GxGpuMaterial.Textured;
		const writes = this.writes, damage = this.damage;
		damage.rectangle(draw.left, draw.top, draw.right, draw.bottom, this.rowMask);
		let barrier = false;
		if (textured) {
			const reads = this.reads;
			reads.project(this.primitiveCount);
			barrier = writes.overlaps(reads.texels)
				|| (reads.clutCount[this.primitiveCount] !== 0 && writes.overlaps(reads.palette));
		}
		if (!barrier && state.renderMode === GxGpuRenderMode.ShaderBlend && !this.coherentFetch) {
			barrier = writes.overlaps(damage) && this.destination.overlaps(this, draw, this.rowMask);
		}
		if (barrier) {
			writes.clear();
			this.destination.clear(this.primitiveCount);
		}
		writes.mark(damage);

		let batch = this.batchCount === 0 ? null : this.batches[this.batchCount - 1];
		if (!batch || barrier || batch.state.material === GxGpuMaterial.Transfer || !state.matches(batch.state)
			|| batch.bounds.bottom - draw.top > this.rowMask + 1
			|| (state.renderMode === GxGpuRenderMode.TwoPass && gxGpuPhysicalVramRectsOverlap(batch.bounds, draw))) {
			batch = this.batches[this.batchCount++];
			// Classification writes the next slot directly. Only a second
			// barrier within one packet needs to repeat its state.
			if (batch.state !== state) Object.assign(batch.state, state);
			batch.bounds.left = draw.left;
			batch.bounds.top = draw.top;
			batch.bounds.right = draw.right;
			batch.bounds.bottom = draw.bottom;
			batch.firstPrimitive = this.primitiveCount;
			batch.primitiveCount = 0;
			batch.firstIndex = this.indexCount;
			batch.indexCount = 0;
			batch.clearWord = fillWord;
			batch.clearIndices = fillWord ? count : 0;
			// Indexed draws use the stride remainder. Instances start at the record itself.
			batch.vertexOffset = count ? this.vertexBytes % state.vertexStride : this.vertexBytes;
			batch.readBarrier = barrier;
		} else {
			// A GP0(02) run may consist of several strips. Require a filled
			// rectangle after every join, then clear the same-color prefix.
			if (batch.clearIndices) {
				const b = batch.bounds;
				const vertical = b.left === draw.left && b.right === draw.right && b.top <= draw.bottom && draw.top <= b.bottom;
				const horizontal = b.top === draw.top && b.bottom === draw.bottom && b.left <= draw.right && draw.left <= b.right;
				if (!fillWord || !(vertical || horizontal)) batch.clearIndices = 0;
				else if (batch.clearIndices === batch.indexCount && batch.clearWord === fillWord)
					batch.clearIndices += count;
			}
			includeGxGpuVramCopyRect(batch.bounds, draw);
		}
		++this.primitiveCount;
		++batch.primitiveCount;
		batch.indexCount += count;
		const first = this.indexCount;
		this.indexCount += count;
		return first;
	}

	private textureRead(u0: number, v0: number, u1: number, v1: number): void {
		const shift = GxGpuVramCells.shift, mode = this.state.textureMode, window = this.state.textureWindow;
		const i = this.primitiveCount, reads = this.reads;
		reads.columns[i] = gxGpuTextureAxisCells(u0, u1, shift + gxGpuTextureWordShift(mode),
			gxGpuTextureWindowAndX(window), gxGpuTextureWindowOrX(window));
		reads.rows[i] = gxGpuTextureAxisCells(v0, v1, shift, gxGpuTextureWindowAndY(window), gxGpuTextureWindowOrY(window));
		reads.firstColumn[i] = (this.page & 0xffff) >>> shift;
		reads.firstRow[i] = ((this.page >>> 16) & this.rowMask) >>> shift;
		reads.clutColumn[i] = (this.clut & 0xffff) >>> shift;
		reads.clutRow[i] = ((this.clut >>> 16) & this.rowMask) >>> shift;
		reads.clutCount[i] = mode === GX_GPU_TEXTURE_MODE_PALETTE4 ? GX_GPU_CLUT_4BIT_WORDS >>> shift
			: mode === GX_GPU_TEXTURE_MODE_PALETTE8 ? GX_GPU_CLUT_8BIT_WORDS >>> shift : 0;
	}

	// Collect all independent reads before the first target is bound. A
	// change of material by itself must not break a tile pass.
	collectReads(demand: GxGpuDirtyRegions | null, firstBatch: number): number {
		let next = firstBatch;
		do {
			const batch = this.batches[next++];
			if (demand === null) continue;
			const end = batch.firstPrimitive + batch.primitiveCount;
			if (batch.state.renderMode === GxGpuRenderMode.ShaderBlend && !this.coherentFetch) {
				for (let i = batch.firstPrimitive; i < end; ++i) {
					const b = this.bounds[i];
					demand.markRectangle(b.left, b.top, b.right, b.bottom, this.rowMask);
				}
			}
			if (batch.state.material === GxGpuMaterial.Textured) {
				const reads = this.reads;
				for (let i = batch.firstPrimitive; i < end; ++i) {
					reads.project(i);
					demand.mark(reads.texels);
					if (reads.clutCount[i]) demand.mark(reads.palette);
				}
			}
		} while (next < this.batchCount && this.batches[next].state.material !== GxGpuMaterial.Transfer
			&& !this.batches[next].readBarrier);
		return next;
	}

	private solidVertex(i: number, x: number, y: number, color: number): void {
		this.positions[i] = x;
		this.positions[i + 1] = y;
		this.words[i + 2] = color;
	}

	private texturedVertex(i: number, x: number, y: number, color: number, u: number, v: number): void {
		this.words[i] = gxGpuPair16(x, y);
		this.words[i + 1] = color;
		this.positions[i + 2] = u;
		this.positions[i + 3] = v;
		this.words[i + 4] = this.page;
		this.words[i + 5] = this.clut;
	}

	private solidRectangle(draw: GxGpuVramCopyRect, color: number, fill = false): void {
		const i = this.vertexBytes >>> 2;
		gxGpuWriteQuadIndices(this.indices, this.admit(6, fill ? color : 0), this.vertexBytes / GX_GPU_SOLID_VERTEX_BYTES);
		this.solidVertex(i, draw.left, draw.top, color);
		this.solidVertex(i + 3, draw.right, draw.top, color);
		this.solidVertex(i + 6, draw.left, draw.bottom, color);
		this.solidVertex(i + 9, draw.right, draw.bottom, color);
		this.vertexBytes += 4 * GX_GPU_SOLID_VERTEX_BYTES;
	}

	private fill(color: number, xy: number, size: number): void {
		const width = gxGpuFillWidth(size), ext = this.state.yAddressWord;
		let y = gxGpuTransferY(xy, ext);
		for (let height = gxGpuFillHeight(size); height;) {
			const rows = gxGpuVramWrappedHeight(y, height, ext, this.rowMask);
			let x = gxGpuFillX(xy);
			for (let remaining = width; remaining;) {
				const columns = gxGpuVramWrappedWidth(x, remaining);
				const draw = this.bounds[this.primitiveCount];
				draw.left = x;
				draw.top = y;
				draw.right = x + columns;
				draw.bottom = y + rows;
				this.solidRectangle(draw, color, this.state.skippedLineParity === GX_GPU_SKIPPED_LINE_NONE);
				x = 0;
				remaining -= columns;
			}
			y = gxGpuVramYAddress(y + rows, ext);
			height -= rows;
		}
	}

	private rectangle(a: DrawVertex, width: number, height: number, mode: number): void {
		const x = gxGpuSigned11(a.x), y = gxGpuSigned11(a.y);
		const draw = this.bounds[this.primitiveCount], clip = this.clip;
		draw.left = Math.max(clip.left, x);
		draw.top = Math.max(clip.top, y);
		draw.right = Math.min(clip.right, x + width);
		draw.bottom = Math.min(clip.bottom, y + height);
		if (draw.left >= draw.right || draw.top >= draw.bottom) return;
		if (this.state.material === GxGpuMaterial.Solid) {
			this.solidRectangle(draw, a.color);
			return;
		}
		const sx = gxGpuDrawModeTextureRectangleXFlip(mode) ? -1 : 1;
		const sy = gxGpuDrawModeTextureRectangleYFlip(mode) ? -1 : 1;
		const u = (gxGpuTextureU(a.uv) + sx * (draw.left - x)) & 255;
		const v = (gxGpuTextureV(a.uv) + sy * (draw.top - y)) & 255;
		width = draw.right - draw.left;
		height = draw.bottom - draw.top;
		const lastU = u + sx * (width - 1), lastV = v + sy * (height - 1);

		// Split UV interpolation at page seams, but admit the entire sprite
		// at once: no tile may sample the sprite's own earlier writes.
		const columns = 1 + (((sx > 0 ? u : 255 - u) + width - 1) >>> 8);
		const rows = 1 + (((sy > 0 ? v : 255 - v) + height - 1) >>> 8);
		const quads = columns * rows;
		this.primitiveLimit -= quads - 1;
		this.textureRead(Math.min(u, lastU), Math.min(v, lastV), Math.max(u, lastU), Math.max(v, lastV));
		let indices = this.admit(quads * 6);
		for (let top = draw.top, v0 = v; top < draw.bottom;) {
			const bottom = Math.min(draw.bottom, top + (sy > 0 ? 256 - v0 : v0 + 1));
			const v1 = v0 + sy * (bottom - top);
			for (let left = draw.left, u0 = u; left < draw.right;) {
				const right = Math.min(draw.right, left + (sx > 0 ? 256 - u0 : u0 + 1));
				const u1 = u0 + sx * (right - left);
				const i = this.vertexBytes >>> 2;
				gxGpuWriteQuadIndices(this.indices, indices, (this.vertexBytes / GX_GPU_WIDE_VERTEX_BYTES) | 0);
				this.texturedVertex(i, left, top, a.color, u0, v0);
				this.texturedVertex(i + 6, right, top, a.color, u1, v0);
				this.texturedVertex(i + 12, left, bottom, a.color, u0, v1);
				this.texturedVertex(i + 18, right, bottom, a.color, u1, v1);
				this.vertexBytes += 4 * GX_GPU_WIDE_VERTEX_BYTES;
				indices += 6;
				left = right;
				u0 = u1 & 255;
			}
			top = bottom;
			v0 = v1 & 255;
		}
	}

	private line(a: DrawVertex, b: DrawVertex): void {
		if (gxGpuSegmentExceedsPrimitiveSize(a.x, a.y, b.x, b.y)) return;
		const dx = gxGpuTriangleRasterShift(a.x, b.x, b.x);
		const dy = gxGpuTriangleRasterShift(a.y, b.y, b.y);
		const draw = this.bounds[this.primitiveCount], clip = this.clip;
		draw.left = Math.max(clip.left, Math.min(a.x, b.x) + dx);
		draw.top = Math.max(clip.top, Math.min(a.y, b.y) + dy);
		draw.right = Math.min(clip.right, Math.max(a.x, b.x) + dx + 1);
		draw.bottom = Math.min(clip.bottom, Math.max(a.y, b.y) + dy + 1);
		if (draw.left >= draw.right || draw.top >= draw.bottom) return;
		// Native line coverage and colour planes, as in Beetle PSX RHI.
		// Order non-points from the left (vertical: second endpoint).
		const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
		if (a.x >= b.x && steps !== 0) { const other = a; a = b; b = other; }
		let dr = 0, dg = 0, db = 0;
		if (steps !== 0 && ((a.color ^ b.color) & 0x00ffffff)) {
			dr = gxGpuLineColorStep(a.color & 255, b.color & 255, steps);
			dg = gxGpuLineColorStep((a.color >>> 8) & 255, (b.color >>> 8) & 255, steps);
			db = gxGpuLineColorStep((a.color >>> 16) & 255, (b.color >>> 16) & 255, steps);
		}
		gxGpuWriteQuadIndices(this.indices, this.admit(6), (this.vertexBytes / GX_GPU_WIDE_VERTEX_BYTES) | 0);
		const xy = gxGpuPair16(a.x + dx, a.y + dy);
		const dyR = gxGpuPair16(b.y - a.y, dr >> 10), gb = gxGpuPair16(dg >> 10, db >> 10);
		const dxR = gxGpuPair16(b.x - a.x, dr & 1023), lowGB = gxGpuPair16(dg & 1023, db & 1023);
		for (let corner = 0, i = this.vertexBytes >>> 2; corner < 4; ++corner, i += 6) {
			this.words[i] = xy;
			this.words[i + 1] = (a.color & 0x00ffffff) | (corner << 24);
			this.words[i + 2] = dyR;
			this.words[i + 3] = gb;
			this.words[i + 4] = dxR;
			this.words[i + 5] = lowGB;
		}
		this.vertexBytes += 4 * GX_GPU_WIDE_VERTEX_BYTES;
	}

	// One step vector: three low halfwords followed by their high nibbles.
	private polygonStep(i: number, x: number, y: number, z: number): void {
		this.words[i] = gxGpuPair16(x, y);
		this.words[i + 1] = gxGpuPair16(z, (x >>> 16) | ((y >>> 16) << 4) | ((z >>> 16) << 8));
	}

	private triangle(a: DrawVertex, b: DrawVertex, c: DrawVertex, secondHalf: boolean): boolean {
		if (gxGpuTriangleExceedsPrimitiveSize(a.x, a.y, b.x, b.y, c.x, c.y)) return false;
		const dx = gxGpuTriangleRasterShift(a.x, b.x, c.x);
		const dy = gxGpuTriangleRasterShift(a.y, b.y, c.y);
		const ax = a.x + dx, bx = b.x + dx, cx = c.x + dx;
		const ay = a.y + dy, by = b.y + dy, cy = c.y + dy;
		const draw = this.bounds[this.primitiveCount], clip = this.clip;
		draw.left = Math.max(clip.left, Math.min(ax, bx, cx));
		draw.top = Math.max(clip.top, Math.min(ay, by, cy));
		draw.right = Math.min(clip.right, Math.max(ax, bx, cx));
		draw.bottom = Math.min(clip.bottom, Math.max(ay, by, cy));
		if (draw.left >= draw.right || draw.top >= draw.bottom) return false;
		const determinant = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
		if (!determinant) return false;

		const planes = this.state.planes, stride = this.state.vertexStride;
		const i = this.vertexBytes >>> 2, n = stride >>> 2, words = this.words;
		if (!planes) {
			this.solidVertex(i, ax + 0.5, ay + 0.5, a.color);
		} else {
			const uv = this.uv, rgb = this.rgb;
			const anchor = gxGpuTrianglePlaneAnchor(ax, bx, cx);
			const point = anchor === 0 ? a : anchor === 1 ? b : c;
			words[i] = gxGpuPair16(ax, ay);
			words[i + 1] = gxGpuPair16(point.x + dx, point.y + dy);
			words[i + 2] = point.color;
			if (planes & GX_PLANE_UV) {
				uv[0] = gxGpuTextureU(a.uv); uv[1] = gxGpuTextureV(a.uv);
				uv[2] = gxGpuTextureU(b.uv); uv[3] = gxGpuTextureV(b.uv);
				uv[4] = gxGpuTextureU(c.uv); uv[5] = gxGpuTextureV(c.uv);
				this.textureRead(Math.min(uv[0], uv[2], uv[4]), Math.min(uv[1], uv[3], uv[5]),
					Math.max(uv[0], uv[2], uv[4]), Math.max(uv[1], uv[3], uv[5]));
				gxGpuTriangleAttributePlane(uv, 0, GX_GPU_TRIANGLE_UV_COMPONENTS, determinant, ax, ay, bx, by, cx, cy);
				// Pages begin on a 64 by 256 grid. Put the anchor texel
				// in the low eight bits of the two page coordinates.
				words[i + 3] = gxGpuPair16((this.page << 2) | gxGpuTextureU(point.uv), (this.page >>> 16) | gxGpuTextureV(point.uv));
				words[i + 4] = this.clut;
			} else {
				words[i + 3] = words[i + 4] = 0;
			}
			if (planes & GX_PLANE_RGB) {
				rgb[0] = a.color & 255; rgb[1] = (a.color >>> 8) & 255; rgb[2] = (a.color >>> 16) & 255;
				rgb[3] = b.color & 255; rgb[4] = (b.color >>> 8) & 255; rgb[5] = (b.color >>> 16) & 255;
				rgb[6] = c.color & 255; rgb[7] = (c.color >>> 8) & 255; rgb[8] = (c.color >>> 16) & 255;
				gxGpuTriangleAttributePlane(rgb, 0, GX_GPU_TRIANGLE_COLOR_COMPONENTS, determinant, ax, ay, bx, by, cx, cy);
				this.polygonStep(i + 5, rgb[3], rgb[4], rgb[5]);
				this.polygonStep(i + 7, rgb[6], rgb[7], rgb[8]);
			} else {
				this.polygonStep(i + 5, uv[2], uv[3], 0);
				this.polygonStep(i + 7, uv[4], uv[5], 0);
			}
			if (planes === GX_PLANE_BOTH) {
				words[i + 9] = gxGpuPair16(uv[2], uv[3]);
				words[i + 10] = gxGpuPair16(uv[4], uv[5]);
				words[i + 11] = gxGpuPair16((uv[2] >>> 16) | ((uv[3] >>> 16) << 4), (uv[4] >>> 16) | ((uv[5] >>> 16) << 4));
			}
		}

		if (this.triangleInstances) {
			// Keep clockwise winding for the GX top-left test. Planes are already
			// anchored, so exchanging the last two corners leaves them unchanged.
			this.admit(0);
			words[i + n + +(determinant < 0)] = gxGpuPair16(bx, by);
			words[i + n + +(determinant > 0)] = gxGpuPair16(cx, cy);
			this.vertexBytes += stride + GX_GPU_TRIANGLE_CORNERS_BYTES;
			return true;
		}

		// A quad's diagonal can be reused only when both the raster
		// shift and the anchor/planes agree across the two triangles.
		let shared = secondHalf;
		for (let j = 0; shared && j < n; ++j) shared = words[i + j] === words[i - n + j];
		const first = this.admit(3);
		const base = (this.vertexBytes / stride) | 0;
		this.indices[first] = shared ? base - 1 : base;
		this.indices[first + 1] = shared ? base - 2 : base + 1;
		this.indices[first + 2] = shared ? base : base + 2;
		if (planes) {
			if (!shared) {
				words[i + n] = gxGpuPair16(bx, by);
				words.copyWithin(i + n + 1, i + 1, i + n);
				words.copyWithin(i + 2 * n + 1, i + 1, i + n);
			}
			words[shared ? i : i + 2 * n] = gxGpuPair16(cx, cy);
		} else {
			if (!shared) this.solidVertex(i + 3, bx + 0.5, by + 0.5, b.color);
			this.solidVertex(shared ? i : i + 6, cx + 0.5, cy + 0.5, c.color);
		}
		this.vertexBytes += shared ? stride : 3 * stride;
		return true;
	}

	build(commands: GxGpuCommandBufferView, limit: number, rowMask: number, coherentFetch: boolean): void {
		this.vertexBytes = this.indexCount = this.primitiveCount = this.batchCount = this.projectedEnd = 0;
		this.writes.clear();
		this.destination.clear(0);
		this.rowMask = rowMask;
		this.coherentFetch = coherentFetch;
		this.primitiveLimit = CAPACITY;
		const packet = this.packet, words = commands.words;
		// At most 5x3 page pieces per sprite or four wrapped fill bands.
		for (; this.commandIndex < limit && this.primitiveCount + MAX_SPRITE_QUADS <= this.primitiveLimit
			&& this.batchCount <= CAPACITY - 4
			&& this.vertexBytes + MAX_SPRITE_QUADS * 4 * GX_GPU_WIDE_VERTEX_BYTES <= this.vertices.byteLength; ++this.commandIndex) {
			const index = this.commandIndex, kind = commands.commandKind[index];
			if (kind === GX_GPU_COMMAND_COPY_VRAM_TO_VRAM || kind === GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
				const batch = this.batches[this.batchCount++];
				batch.state.material = GxGpuMaterial.Transfer;
				batch.transferIndex = index;
				this.writes.clear();
				this.destination.clear(this.primitiveCount);
				continue;
			}
			const start = commands.commandWordStart[index];
			const state = this.state = this.batches[this.batchCount].state;
			classifyDraw(state, commands, index, this.triangleInstances);
			if (kind === GX_GPU_COMMAND_FILL_RECTANGLE) {
				this.fill(words[start], words[start + 1], words[start + 2]);
				continue;
			}
			const ext = state.yAddressWord;
			state.drawingArea(this.clip);
			const mode = commands.commandDrawModeWord[index];
			const textured = state.material === GxGpuMaterial.Textured;
			if (textured) {
				this.page = gxGpuPair16(gxGpuDrawModeTexturePageBaseX(mode), gxGpuDrawModeTexturePageBaseY(mode, ext));
				this.clut = gxGpuPair16(gxGpuTextureClutBaseX(words[start + 2]), gxGpuTextureClutBaseY(words[start + 2], ext));
			}
			const command = GX_GPU_GP0_COMMANDS[commands.commandOpcode[index]];
			const offset = commands.commandDrawingOffsetWord[index];
			const dx = gxGpuSigned11(offset), dy = gxGpuDrawingOffsetY(offset);
			for (let n = 0; n < command.vertexCount; ++n) {
				packet[n].read(words, start, command.positionStride, command.colorStride, n, dx, dy, textured);
			}
			if (kind === GX_GPU_COMMAND_DRAW_LINE || kind === GX_GPU_COMMAND_DRAW_POLYLINE) {
				this.line(packet[0], packet[1]);
			} else if (kind === GX_GPU_COMMAND_DRAW_RECTANGLE) {
				const size = commands.commandRectangleSize[index];
				this.rectangle(packet[0], size & 0xffff, size >>> 16, mode);
			} else {
				const first = this.triangle(packet[0], packet[1], packet[2], false);
				if (command.vertexCount === 4) this.triangle(packet[2], packet[1], packet[3], first);
			}
		}
	}
}
