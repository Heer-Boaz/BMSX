import { GX_GPU_COMMAND_DRAW_RECTANGLE, type GxGpuPacket } from './gpu_packet';
export { GX_GPU_COMMAND_DRAW_POLYGON, GX_GPU_COMMAND_DRAW_LINE, GX_GPU_COMMAND_DRAW_POLYLINE, GX_GPU_COMMAND_DRAW_RECTANGLE, GX_GPU_COMMAND_FILL_RECTANGLE, GX_GPU_COMMAND_COPY_VRAM_TO_VRAM, GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM, GX_GPU_COMMAND_READ_VRAM_TO_CPU, GX_GPU_SKIPPED_LINE_NONE } from './gpu_packet';
import {
	GX_GPU_TRANSFER_MAX_HEIGHT,
	GX_GPU_TRANSFER_MAX_PIXEL_COUNT,
	GX_GPU_TRANSFER_MAX_WIDTH,
	gxGpuRectangleSize,
} from 'bmsx-spec/gx/gp0';

export const GX_GPU_COMMAND_CAPACITY = 4096;
export const GX_GPU_COMMAND_WORD_CAPACITY = 0x80000;
// An image load reaches VRAM in parts of whole lines. Each part is an upload
// command with its own header; until the next part the load holds a header and
// fewer than two lines.
export const GX_GPU_IMAGE_LOAD_MAX_COMMAND_COUNT = GX_GPU_TRANSFER_MAX_HEIGHT;
export const GX_GPU_IMAGE_LOAD_MAX_WORD_COUNT = 3 * GX_GPU_TRANSFER_MAX_HEIGHT + (GX_GPU_TRANSFER_MAX_PIXEL_COUNT >>> 1);
export const GX_GPU_IMAGE_LOAD_HELD_WORD_COUNT = 3 + GX_GPU_TRANSFER_MAX_WIDTH;
// Below both thresholds a whole image load fits.
export const GX_GPU_COMMAND_DRAIN_THRESHOLD = GX_GPU_COMMAND_CAPACITY - GX_GPU_IMAGE_LOAD_MAX_COMMAND_COUNT;
export const GX_GPU_COMMAND_WORD_DRAIN_THRESHOLD = GX_GPU_COMMAND_WORD_CAPACITY - GX_GPU_IMAGE_LOAD_MAX_WORD_COUNT;

export type GxGpuCommandBufferState = {
	commandCount: number;
	presentCommandCount: number;
	wordCount: number;
	commandKind: number[];
	commandOpcode: number[];
	commandWordStart: number[];
	commandWordCount: number[];
	commandDrawModeWord: number[];
	commandVramYAddressExtensionWord: number[];
	commandTextureWindowWord: number[];
	commandDrawingAreaTopLeftWord: number[];
	commandDrawingAreaBottomRightWord: number[];
	commandDrawingOffsetWord: number[];
	commandMaskBitModeWord: number[];
	commandSkippedLineParity: number[];
	words: number[];
};

export type GxGpuCommandBufferView = {
	readonly serial: number;
	readonly commandHead: number;
	readonly commandCount: number;
	readonly presentCommandCount: number;
	readonly wordCount: number;
	readonly commandKind: ArrayLike<number>;
	readonly commandOpcode: ArrayLike<number>;
	readonly commandWordStart: ArrayLike<number>;
	readonly commandWordCount: ArrayLike<number>;
	readonly commandDrawModeWord: ArrayLike<number>;
	readonly commandVramYAddressExtensionWord: ArrayLike<number>;
	readonly commandTextureWindowWord: ArrayLike<number>;
	readonly commandDrawingAreaTopLeftWord: ArrayLike<number>;
	readonly commandDrawingAreaBottomRightWord: ArrayLike<number>;
	readonly commandDrawingOffsetWord: ArrayLike<number>;
	readonly commandMaskBitModeWord: ArrayLike<number>;
	readonly commandSkippedLineParity: ArrayLike<number>;
	readonly commandRectangleSize: ArrayLike<number>;
	readonly words: Uint32Array;
	readonly wordBytes: Uint8Array;
	readonly wordHalves: Uint16Array;
};

let gxGpuCommandBufferNextSerial = 0;

export class GxGpuCommandBuffer implements GxGpuCommandBufferView {
	private publishRevision(): void {
		gxGpuCommandBufferNextSerial = (gxGpuCommandBufferNextSerial + 1) >>> 0;
		this.serial = gxGpuCommandBufferNextSerial;
	}

	public serial = 0;
	// Command and word counts describe the live suffix.
	public commandHead = 0;
	public commandCount = 0;
	public get commandEnd(): number { return this.commandHead + this.commandCount; }
	public presentCommandCount = 0;
	public wordHead = 0;
	public wordCount = 0;
	public get wordEnd(): number { return this.wordHead + this.wordCount; }
	public readonly commandKind = new Uint8Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandOpcode = new Uint8Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandWordStart = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandWordCount = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandDrawModeWord = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandVramYAddressExtensionWord = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandTextureWindowWord = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandDrawingAreaTopLeftWord = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandDrawingAreaBottomRightWord = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandDrawingOffsetWord = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandMaskBitModeWord = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandSkippedLineParity = new Uint8Array(GX_GPU_COMMAND_CAPACITY);
	public readonly commandRectangleSize = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly words = new Uint32Array(GX_GPU_COMMAND_WORD_CAPACITY);
	public readonly wordBytes = new Uint8Array(this.words.buffer);
	public readonly wordHalves = new Uint16Array(this.words.buffer);

	public reset(): void {
		this.publishRevision();
		this.commandHead = 0;
		this.commandCount = 0;
		this.presentCommandCount = 0;
		this.wordHead = 0;
		this.wordCount = 0;
	}

	public captureState(): GxGpuCommandBufferState {
		const { commandHead, commandCount, commandEnd } = this;
		const wordCount = this.wordCount;
		return {
			commandCount,
			presentCommandCount: this.presentCommandCount,
			wordCount,
			commandKind: Array.from(this.commandKind.subarray(commandHead, commandEnd)),
			commandOpcode: Array.from(this.commandOpcode.subarray(commandHead, commandEnd)),
			commandWordStart: Array.from(this.commandWordStart.subarray(commandHead, commandEnd), (start) => start - this.wordHead),
			commandWordCount: Array.from(this.commandWordCount.subarray(commandHead, commandEnd)),
			commandDrawModeWord: Array.from(this.commandDrawModeWord.subarray(commandHead, commandEnd)),
			commandVramYAddressExtensionWord: Array.from(this.commandVramYAddressExtensionWord.subarray(commandHead, commandEnd)),
			commandTextureWindowWord: Array.from(this.commandTextureWindowWord.subarray(commandHead, commandEnd)),
			commandDrawingAreaTopLeftWord: Array.from(this.commandDrawingAreaTopLeftWord.subarray(commandHead, commandEnd)),
			commandDrawingAreaBottomRightWord: Array.from(this.commandDrawingAreaBottomRightWord.subarray(commandHead, commandEnd)),
			commandDrawingOffsetWord: Array.from(this.commandDrawingOffsetWord.subarray(commandHead, commandEnd)),
			commandMaskBitModeWord: Array.from(this.commandMaskBitModeWord.subarray(commandHead, commandEnd)),
			commandSkippedLineParity: Array.from(this.commandSkippedLineParity.subarray(commandHead, commandEnd)),
			words: Array.from(this.words.subarray(this.wordHead, this.wordEnd)),
		};
	}

	public restoreState(state: GxGpuCommandBufferState): void {
		this.publishRevision();
		this.commandHead = 0;
		this.commandCount = state.commandCount;
		this.presentCommandCount = state.presentCommandCount;
		this.wordHead = 0;
		this.wordCount = state.wordCount;
		this.commandKind.set(state.commandKind, 0);
		this.commandOpcode.set(state.commandOpcode, 0);
		this.commandWordStart.set(state.commandWordStart, 0);
		this.commandWordCount.set(state.commandWordCount, 0);
		this.commandDrawModeWord.set(state.commandDrawModeWord, 0);
		this.commandVramYAddressExtensionWord.set(state.commandVramYAddressExtensionWord, 0);
		this.commandTextureWindowWord.set(state.commandTextureWindowWord, 0);
		this.commandDrawingAreaTopLeftWord.set(state.commandDrawingAreaTopLeftWord, 0);
		this.commandDrawingAreaBottomRightWord.set(state.commandDrawingAreaBottomRightWord, 0);
		this.commandDrawingOffsetWord.set(state.commandDrawingOffsetWord, 0);
		this.commandMaskBitModeWord.set(state.commandMaskBitModeWord, 0);
		this.commandSkippedLineParity.set(state.commandSkippedLineParity, 0);
		this.words.set(state.words, 0);
		for (let index = 0; index < this.commandCount; ++index) {
			if (this.commandKind[index] === GX_GPU_COMMAND_DRAW_RECTANGLE) {
				this.commandRectangleSize[index] = gxGpuRectangleSize(this.commandOpcode[index],
					this.words[this.commandWordStart[index] + this.commandWordCount[index] - 1]);
			}
		}
	}

	public retireCommandsPreservingVram(retiredCommands: number): void {
		if (retiredCommands === 0) return;
		this.commandHead += retiredCommands;
		this.commandCount -= retiredCommands;
		// The word tail can contain an image load still receiving its payload.
		const end = this.wordEnd;
		this.wordHead = this.commandWordStart[this.commandHead - 1] + this.commandWordCount[this.commandHead - 1];
		this.wordCount = end - this.wordHead;
		this.presentCommandCount = retiredCommands < this.presentCommandCount
			? this.presentCommandCount - retiredCommands
			: 0;
		// The browser backends consume the command bytes before returning.
		if (this.commandCount !== 0) return;
		this.commandHead = 0;
		if (this.wordCount === 0) this.wordHead = 0;
		this.publishRevision();
	}

	public truncateWords(end: number): void {
		this.wordCount = end - this.wordHead;
		if (this.wordCount === 0) this.wordHead = 0;
	}

	public appendWords(words: Uint32Array, wordCount: number): number {
		const wordStart = this.wordEnd;
		for (let index = 0; index < wordCount; ++index) this.words[wordStart + index] = words[index];
		this.wordCount += wordCount;
		return wordStart;
	}

	public pushPreparedCommand(packet: GxGpuPacket, wordStart: number): void {
		const index = this.commandEnd, state = packet.drawState;
		this.commandKind[index] = packet.kind;
		this.commandOpcode[index] = packet.opcode;
		this.commandWordStart[index] = wordStart;
		this.commandWordCount[index] = packet.wordCount;
		this.commandDrawModeWord[index] = state.drawModeWord;
		this.commandVramYAddressExtensionWord[index] = state.vramYAddressExtensionWord;
		this.commandTextureWindowWord[index] = state.textureWindowWord;
		this.commandDrawingAreaTopLeftWord[index] = state.drawingAreaTopLeftWord;
		this.commandDrawingAreaBottomRightWord[index] = state.drawingAreaBottomRightWord;
		this.commandDrawingOffsetWord[index] = state.drawingOffsetWord;
		this.commandMaskBitModeWord[index] = state.maskBitModeWord;
		this.commandSkippedLineParity[index] = state.skippedLineParity;
		if (packet.kind === GX_GPU_COMMAND_DRAW_RECTANGLE) this.commandRectangleSize[index] = packet.rectangleSize;
		this.commandCount += 1;
	}
}
