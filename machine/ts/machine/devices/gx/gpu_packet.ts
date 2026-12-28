import {
	GX_GPU_GP0_COMMAND_BUFFER_WORDS, GX_GPU_GP0_IRQ_REQUEST, GX_GPU_GP0_FILL_RECTANGLE,
	GX_GPU_GP0_POLYGON_FIRST, GX_GPU_GP0_POLYGON_LAST, GX_GPU_GP0_LINE_LAST, GX_GPU_GP0_RECTANGLE_LAST,
	GX_GPU_GP0_VRAM_TO_VRAM_FIRST, GX_GPU_GP0_VRAM_TO_VRAM_LAST, GX_GPU_GP0_CPU_TO_VRAM_FIRST,
	GX_GPU_GP0_CPU_TO_VRAM_LAST, GX_GPU_GP0_VRAM_TO_CPU_FIRST, GX_GPU_GP0_VRAM_TO_CPU_LAST,
	GX_GPU_GP0_RENDER_TEXTURE_BIT, GX_GPU_GP0_RENDER_GOURAUD_BIT, GX_GPU_GP0_RENDER_QUAD_OR_POLYLINE_BIT,
	GX_GPU_GP0_RECTANGLE_SIZE_MASK, gxGpuPolygonTexturePageWordIndex,
} from 'bmsx-spec/gx/gp0';

export const GX_GPU_COMMAND_DRAW_POLYGON = 1;
export const GX_GPU_COMMAND_DRAW_LINE = 2;
export const GX_GPU_COMMAND_DRAW_POLYLINE = 3;
export const GX_GPU_COMMAND_DRAW_RECTANGLE = 4;
export const GX_GPU_COMMAND_FILL_RECTANGLE = 5;
export const GX_GPU_COMMAND_COPY_VRAM_TO_VRAM = 6;
export const GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM = 7;
export const GX_GPU_COMMAND_READ_VRAM_TO_CPU = 8;
export const GX_GPU_SKIPPED_LINE_NONE = 2;
export const GX_GPU_DRAW_MODE_MASK = 0x00003fff;
export const GX_GPU_TEXTURE_WINDOW_MASK = 0x000fffff;
export const GX_GPU_DRAWING_AREA_MASK = 0x000fffff;
export const GX_GPU_DRAWING_OFFSET_MASK = 0x003fffff;
export const GX_GPU_MASK_BIT_MODE_MASK = 0x3;

export const GX_GPU_MAX_PRIMITIVE_WIDTH = 1024;
export const GX_GPU_MAX_PRIMITIVE_HEIGHT = 512;

export function gxGpuSegmentExceedsPrimitiveSize(x0: number, y0: number, x1: number, y1: number): boolean {
	const left = x0 < x1 ? x0 : x1;
	const right = x0 > x1 ? x0 : x1;
	const top = y0 < y1 ? y0 : y1;
	const bottom = y0 > y1 ? y0 : y1;
	return right - left >= GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top >= GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

export function gxGpuTriangleExceedsPrimitiveSize(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): boolean {
	const min12x = x1 < x2 ? x1 : x2;
	const max12x = x1 > x2 ? x1 : x2;
	const min12y = y1 < y2 ? y1 : y2;
	const max12y = y1 > y2 ? y1 : y2;
	const left = x0 < min12x ? x0 : min12x;
	const right = x0 > max12x ? x0 : max12x;
	const top = y0 < min12y ? y0 : min12y;
	const bottom = y0 > max12y ? y0 : max12y;
	return right - left >= GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top >= GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

// Shared by the ingress decoder, execution latch and renderers. Only the
// rectangle size and image payload length depend on words after the opcode.
export class Gp0Command {
	public vertexCount = 0;
	public positionStride = 1;
	public colorStride = 0;
	public texturePageWord = 0;
	public barrier = false;
	public filtered = false;

	public constructor(public wordCount = 1, public kind = 0) {}
}

export const GX_GPU_GP0_COMMANDS: readonly Readonly<Gp0Command>[] = (() => {
	const table = new Array<Gp0Command>(256).fill(new Gp0Command());
	const nop = new Gp0Command();
	nop.filtered = true;
	table[0x00] = nop;
	table.fill(nop, 0x04, 0x1f);
	table[0xe0] = nop;
	table.fill(nop, 0xe7, 0xf0);
	const irq = new Gp0Command();
	irq.barrier = true;
	table[GX_GPU_GP0_IRQ_REQUEST] = irq;
	table[GX_GPU_GP0_FILL_RECTANGLE] = new Gp0Command(3, GX_GPU_COMMAND_FILL_RECTANGLE);
	// Raw texture and semi-transparency bits do not affect packet layout.
	for (let op = GX_GPU_GP0_POLYGON_FIRST; op <= GX_GPU_GP0_RECTANGLE_LAST; op += 4) {
		const textured = (op & GX_GPU_GP0_RENDER_TEXTURE_BIT) >>> 2;
		const shaded = (op & GX_GPU_GP0_RENDER_GOURAUD_BIT) >>> 4;
		const extra = (op & GX_GPU_GP0_RENDER_QUAD_OR_POLYLINE_BIT) !== 0;
		const command = new Gp0Command();
		if (op <= GX_GPU_GP0_POLYGON_LAST) {
			command.kind = GX_GPU_COMMAND_DRAW_POLYGON;
			command.vertexCount = extra ? 4 : 3;
			command.positionStride = 1 + textured + shaded;
			command.colorStride = shaded ? command.positionStride : 0;
			command.wordCount = command.vertexCount * command.positionStride + (shaded ^ 1);
			if (textured) command.texturePageWord = gxGpuPolygonTexturePageWordIndex(op);
		} else if (op <= GX_GPU_GP0_LINE_LAST) {
			// A polyline starts with two vertices. Each following vertex
			// completes a new two-vertex line, with the original opcode.
			command.kind = extra ? GX_GPU_COMMAND_DRAW_POLYLINE : GX_GPU_COMMAND_DRAW_LINE;
			command.vertexCount = 2;
			command.positionStride = 1 + shaded;
			command.colorStride = shaded ? command.positionStride : 0;
			command.wordCount = 3 + shaded;
		} else {
			command.kind = GX_GPU_COMMAND_DRAW_RECTANGLE;
			command.vertexCount = 1;
			command.wordCount = 2 + textured + ((op & GX_GPU_GP0_RECTANGLE_SIZE_MASK) === 0 ? 1 : 0);
		}
		table.fill(command, op, op + 4);
	}
	table.fill(new Gp0Command(4, GX_GPU_COMMAND_COPY_VRAM_TO_VRAM), GX_GPU_GP0_VRAM_TO_VRAM_FIRST, GX_GPU_GP0_VRAM_TO_VRAM_LAST + 1);
	table.fill(new Gp0Command(3, GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM), GX_GPU_GP0_CPU_TO_VRAM_FIRST, GX_GPU_GP0_CPU_TO_VRAM_LAST + 1);
	const read = new Gp0Command(3, GX_GPU_COMMAND_READ_VRAM_TO_CPU);
	read.barrier = true;
	table.fill(read, GX_GPU_GP0_VRAM_TO_CPU_FIRST, GX_GPU_GP0_VRAM_TO_CPU_LAST + 1);
	return table;
})();

export type GxGpuDrawState = {
	drawModeWord: number;
	vramYAddressExtensionWord: number;
	textureWindowWord: number;
	drawingAreaTopLeftWord: number;
	drawingAreaBottomRightWord: number;
	drawingOffsetWord: number;
	maskBitModeWord: number;
	/** Effective skipped field at admission, or GX_GPU_SKIPPED_LINE_NONE. */
	skippedLineParity: number;
};

export class GxGpuPacket {
	public readonly words = new Uint32Array(GX_GPU_GP0_COMMAND_BUFFER_WORDS);
	public kind = 0;
	public opcode = 0;
	public wordCount = 0;
	public rectangleSize = 0;
	public readonly drawState: GxGpuDrawState = {
		drawModeWord: 0, vramYAddressExtensionWord: 0, textureWindowWord: 0,
		drawingAreaTopLeftWord: 0, drawingAreaBottomRightWord: 0,
		drawingOffsetWord: 0, maskBitModeWord: 0, skippedLineParity: GX_GPU_SKIPPED_LINE_NONE,
	};
}
