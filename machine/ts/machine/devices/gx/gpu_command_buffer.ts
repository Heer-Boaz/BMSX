import {
	GX_GPU_COMMAND_DRAW_POLYGON, GX_GPU_COMMAND_DRAW_LINE, GX_GPU_COMMAND_DRAW_POLYLINE,
	GX_GPU_COMMAND_DRAW_RECTANGLE, GX_GPU_COMMAND_READ_VRAM_TO_CPU, type GxGpuPacket,
} from './gpu_packet';
export { GX_GPU_COMMAND_DRAW_POLYGON, GX_GPU_COMMAND_DRAW_LINE, GX_GPU_COMMAND_DRAW_POLYLINE, GX_GPU_COMMAND_DRAW_RECTANGLE, GX_GPU_COMMAND_FILL_RECTANGLE, GX_GPU_COMMAND_COPY_VRAM_TO_VRAM, GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM, GX_GPU_COMMAND_READ_VRAM_TO_CPU, GX_GPU_SKIPPED_LINE_NONE } from './gpu_packet';
import { DmaEndpoint } from '../dma/endpoints';
import type { DmaController } from '../dma/controller';
import {
	GX_GPU_TRANSFER_MAX_HEIGHT,
	GX_GPU_TRANSFER_MAX_PIXEL_COUNT,
	GX_GPU_TRANSFER_MAX_WIDTH,
	gxGpuRectangleSize,
	gxGpuTransferHeight,
	gxGpuTransferWidth,
} from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddress, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';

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
export const GX_GPU_READBACK_IDLE = 0;
export const GX_GPU_READBACK_PENDING = 1;
export const GX_GPU_READBACK_SUBMITTED = 2;
export const GX_GPU_READBACK_READY = 3;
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
	readbackPhase: number;
	readbackFenceCommandCount: number;
	readbackX: number;
	readbackY: number;
	readbackVramYAddressExtensionWord: number;
	readbackWidth: number;
	readbackHeight: number;
	readbackPixelCursor: number;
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
	readonly commandDrawIndex: ArrayLike<number>;
	readonly drawVertexCount: ArrayLike<number>;
	readonly drawPositionStride: ArrayLike<number>;
	readonly drawColorStride: ArrayLike<number>;
	readonly drawRectangleSize: ArrayLike<number>;
	readonly words: Uint32Array;
	readonly wordBytes: Uint8Array;
	readonly wordHalves: Uint16Array;
};

export type GxGpuReadbackView = {
	readonly phase: number;
	readonly fenceCommandCount: number;
	readonly x: number;
	readonly y: number;
	readonly vramYAddressExtensionWord: number;
	readonly width: number;
	readonly height: number;
	readonly pixelCursor: number;
	readonly readWidth: number;
	readonly token: number;
};

export type GxGpuReadbackPortView = GxGpuReadbackView & {
	claimReadback(commandCount: number): boolean;
	completeReadback(token: number): void;
};

export class GxGpuReadbackContext {
	public phase = GX_GPU_READBACK_IDLE;
	public fenceCommandCount = 0;
	public x = 0;
	public y = 0;
	public vramYAddressExtensionWord = 0;
	public width = 0;
	public height = 0;
	public pixelCursor = 0;

	public clear(): void {
		this.phase = GX_GPU_READBACK_IDLE;
		this.fenceCommandCount = 0;
		this.x = 0;
		this.y = 0;
		this.vramYAddressExtensionWord = 0;
		this.width = 0;
		this.height = 0;
		this.pixelCursor = 0;
	}
}

class GxGpuReadbackPort extends GxGpuReadbackContext implements GxGpuReadbackPortView {
	public token = 0;
	private row = 0;
	private column = 0;
	private dmaReadEnabled = false;

	public constructor(private readonly dmaController: DmaController) {
		super();
	}

	/**
	 * The supervisor boundary switches the read-back registers. The image stays in
	 * VRAM: an unread one is fetched again when its context is live.
	 */
	public swapContext(context: GxGpuReadbackContext): void {
		if (this.phase === GX_GPU_READBACK_READY) this.phase = GX_GPU_READBACK_PENDING;
		let word = this.phase;
		this.phase = context.phase;
		context.phase = word;
		word = this.fenceCommandCount;
		this.fenceCommandCount = context.fenceCommandCount;
		context.fenceCommandCount = word;
		word = this.x;
		this.x = context.x;
		context.x = word;
		word = this.y;
		this.y = context.y;
		context.y = word;
		word = this.vramYAddressExtensionWord;
		this.vramYAddressExtensionWord = context.vramYAddressExtensionWord;
		context.vramYAddressExtensionWord = word;
		word = this.width;
		this.width = context.width;
		context.width = word;
		word = this.height;
		this.height = context.height;
		context.height = word;
		word = this.pixelCursor;
		this.pixelCursor = context.pixelCursor;
		context.pixelCursor = word;
		this.token = (this.token + 1) >>> 0;
		this.updateDmaRequest();
	}

	public setDmaReadEnabled(enabled: boolean): void {
		this.dmaReadEnabled = enabled;
		this.updateDmaRequest();
	}

	/** @internal Command-buffer owner transition; excluded from GxGpuReadbackPortView. */
	public activate(positionWord: number, sizeWord: number, fenceCommandCount: number, vramYAddressExtensionWord: number): void {
		this.x = positionWord & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		this.vramYAddressExtensionWord = vramYAddressExtensionWord;
		this.y = gxGpuVramYAddress(positionWord >>> 16, vramYAddressExtensionWord);
		this.width = gxGpuTransferWidth(sizeWord);
		this.height = gxGpuTransferHeight(sizeWord);
		this.pixelCursor = 0;
		this.fenceCommandCount = fenceCommandCount;
		this.token = (this.token + 1) >>> 0;
		this.phase = GX_GPU_READBACK_PENDING;
		this.updateDmaRequest();
	}

	/** @internal Command-buffer owner transition; excluded from GxGpuReadbackPortView. */
	public reset(): void {
		this.clear();
		this.token = (this.token + 1) >>> 0;
		this.updateDmaRequest();
	}

	public get readWidth(): number {
		// The last GPUREAD word also fetches the next column of an odd transfer.
		return this.width + (this.width & this.height & 1);
	}

	public claimReadback(commandCount: number): boolean {
		if (this.phase !== GX_GPU_READBACK_PENDING || commandCount !== this.fenceCommandCount) {
			return false;
		}
		this.phase = GX_GPU_READBACK_SUBMITTED;
		return true;
	}

	public completeReadback(token: number): void {
		if (this.phase === GX_GPU_READBACK_SUBMITTED && this.token === token) {
			// Only a restored transfer can resume in the middle of a row.
			this.row = this.pixelCursor ? (this.pixelCursor / this.width) >>> 0 : 0;
			this.column = this.pixelCursor - this.row * this.width;
			this.phase = GX_GPU_READBACK_READY;
			this.updateDmaRequest();
		}
	}

	/** @internal GPU-device consume datapath; excluded from GxGpuReadbackPortView. */
	public readWord(vram: Uint16Array): number {
		const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
		const yMask = gxGpuVramYAddressMask(this.vramYAddressExtensionWord)
			& (vram.length / GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		let word = 0;
		for (let shift = 0; shift < 32; shift += 16) {
			const x = (this.x + this.column) & xMask;
			const row = ((this.y + this.row) & yMask) * GX_GPU_VRAM_X_ADDRESS_PERIOD;
			word |= vram[row + x] << shift;
			++this.pixelCursor;
			if (++this.column !== this.width) continue;
			this.column = 0;
			if (++this.row !== this.height) continue;
			// A partial pair still drives both halves, wrapping X on the same line.
			if (!shift) word |= vram[row + ((x + 1) & xMask)] << 16;
			this.reset();
			return word >>> 0;
		}
		if (this.dmaReadEnabled) this.updateDmaRequest();
		return word >>> 0;
	}

	private updateDmaRequest(): void {
		const words = this.dmaReadEnabled && this.phase === GX_GPU_READBACK_READY
			? (this.width * this.height - this.pixelCursor + 1) >>> 1 : 0;
		this.dmaController.setEndpointCapacity(DmaEndpoint.GpuRead, words);
	}
}

let gxGpuCommandBufferNextSerial = 0;

export class GxGpuCommandBuffer implements GxGpuCommandBufferView {
	private publishRevision(): void {
		gxGpuCommandBufferNextSerial = (gxGpuCommandBufferNextSerial + 1) >>> 0;
		this.serial = gxGpuCommandBufferNextSerial;
	}

	private activateReadback(commandIndex: number): void {
		const wordStart = this.commandWordStart[commandIndex];
		this.readback.activate(this.words[wordStart + 1], this.words[wordStart + 2], this.commandCount, this.commandVramYAddressExtensionWord[commandIndex]);
	}

	private clearCommandState(): void {
		this.commandHead = 0;
		this.commandCount = 0;
		this.presentCommandCount = 0;
		this.wordHead = 0;
		this.wordCount = 0;
		this.drawCount = 0;
		this.readback.reset();
	}

	public serial = 0;
	// Command and word counts describe the live suffix; draw indices stay absolute.
	public commandHead = 0;
	public commandCount = 0;
	public get commandEnd(): number { return this.commandHead + this.commandCount; }
	public presentCommandCount = 0;
	public wordHead = 0;
	public wordCount = 0;
	public get wordEnd(): number { return this.wordHead + this.wordCount; }
	public drawCount = 0;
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
	// A dense layout record refers to the raw command span, not another packet.
	public readonly commandDrawIndex = new Uint16Array(GX_GPU_COMMAND_CAPACITY);
	public readonly drawVertexCount = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly drawPositionStride = new Uint8Array(GX_GPU_COMMAND_CAPACITY);
	public readonly drawColorStride = new Uint8Array(GX_GPU_COMMAND_CAPACITY);
	public readonly drawRectangleSize = new Uint32Array(GX_GPU_COMMAND_CAPACITY);
	public readonly words = new Uint32Array(GX_GPU_COMMAND_WORD_CAPACITY);
	public readonly wordBytes = new Uint8Array(this.words.buffer);
	public readonly wordHalves = new Uint16Array(this.words.buffer);
	public readonly readback: GxGpuReadbackPort;

	public constructor(dmaController: DmaController) {
		this.readback = new GxGpuReadbackPort(dmaController);
	}

	public reset(): void {
		this.publishRevision();
		this.clearCommandState();
	}

	public abortReadbackAndQueuedCommands(): void {
		if (this.readback.phase === GX_GPU_READBACK_IDLE) {
			return;
		}
		if (this.readback.phase === GX_GPU_READBACK_PENDING && this.readback.fenceCommandCount !== 0) {
			this.commandCount = this.readback.fenceCommandCount - 1;
			this.drawCount = this.commandDrawIndex[this.commandEnd];
			this.truncateWords(this.commandWordStart[this.commandEnd]);
			if (this.presentCommandCount > this.commandCount) {
				this.presentCommandCount = this.commandCount;
			}
			this.readback.reset();
			return;
		}
		this.publishRevision();
		this.clearCommandState();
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
			// The image is VRAM, not state: a restored read-back fetches it again.
			readbackPhase: this.readback.phase === GX_GPU_READBACK_IDLE ? GX_GPU_READBACK_IDLE : GX_GPU_READBACK_PENDING,
			readbackFenceCommandCount: this.readback.fenceCommandCount,
			readbackX: this.readback.x,
			readbackY: this.readback.y,
			readbackVramYAddressExtensionWord: this.readback.vramYAddressExtensionWord,
			readbackWidth: this.readback.width,
			readbackHeight: this.readback.height,
			readbackPixelCursor: this.readback.pixelCursor,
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
		this.drawCount = 0;
		for (let index = 0; index < this.commandCount; index += 1) this.appendDrawLayout(index);
		this.readback.phase = state.readbackPhase;
		this.readback.fenceCommandCount = state.readbackFenceCommandCount;
		this.readback.x = state.readbackX;
		this.readback.y = state.readbackY;
		this.readback.vramYAddressExtensionWord = state.readbackVramYAddressExtensionWord;
		this.readback.width = state.readbackWidth;
		this.readback.height = state.readbackHeight;
		this.readback.pixelCursor = state.readbackPixelCursor;
		this.readback.token = (this.readback.token + 1) >>> 0;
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
		this.readback.fenceCommandCount = retiredCommands < this.readback.fenceCommandCount
			? this.readback.fenceCommandCount - retiredCommands
			: 0;
		// The browser backends consume the command bytes before returning.
		if (this.commandCount !== 0) return;
		this.commandHead = 0;
		this.drawCount = 0;
		if (this.wordCount === 0) this.wordHead = 0;
		this.publishRevision();
	}

	public sealCommandsForPresentation(): void {
		if (this.readback.phase !== GX_GPU_READBACK_IDLE) {
			this.presentCommandCount = this.readback.fenceCommandCount;
		} else {
			this.presentCommandCount = this.commandCount;
		}
	}

	public hasUnretiredPresentCommands(): boolean {
		return this.presentCommandCount !== 0;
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

	public pushCommand(
		kind: number,
		opcode: number,
		wordStart: number,
		wordCount: number,
		drawModeWord: number,
		vramYAddressExtensionWord: number,
		textureWindowWord: number,
		drawingAreaTopLeftWord: number,
		drawingAreaBottomRightWord: number,
		drawingOffsetWord: number,
		maskBitModeWord: number,
		skippedLineParity: number,
	): void {
		const commandIndex = this.commandEnd;
		this.commandKind[commandIndex] = kind;
		this.commandOpcode[commandIndex] = opcode;
		this.commandWordStart[commandIndex] = wordStart;
		this.commandWordCount[commandIndex] = wordCount;
		this.commandDrawModeWord[commandIndex] = drawModeWord >>> 0;
		this.commandVramYAddressExtensionWord[commandIndex] = vramYAddressExtensionWord;
		this.commandTextureWindowWord[commandIndex] = textureWindowWord >>> 0;
		this.commandDrawingAreaTopLeftWord[commandIndex] = drawingAreaTopLeftWord >>> 0;
		this.commandDrawingAreaBottomRightWord[commandIndex] = drawingAreaBottomRightWord >>> 0;
		this.commandDrawingOffsetWord[commandIndex] = drawingOffsetWord >>> 0;
		this.commandMaskBitModeWord[commandIndex] = maskBitModeWord >>> 0;
		this.commandSkippedLineParity[commandIndex] = skippedLineParity;
		this.appendDrawLayout(commandIndex);
		this.commandCount += 1;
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
		this.commandDrawIndex[index] = this.drawCount;
		if (packet.kind >= GX_GPU_COMMAND_DRAW_POLYGON && packet.kind <= GX_GPU_COMMAND_DRAW_RECTANGLE) {
			const draw = this.drawCount++;
			this.drawVertexCount[draw] = packet.vertexCount;
			this.drawPositionStride[draw] = packet.positionStride;
			this.drawColorStride[draw] = packet.colorStride;
			this.drawRectangleSize[draw] = packet.rectangleSize;
		}
		this.commandCount += 1;
		// A readback owns the port from the command that starts it.
		if (packet.kind === GX_GPU_COMMAND_READ_VRAM_TO_CPU) this.activateReadback(index);
	}

	private appendDrawLayout(index: number): void {
		this.commandDrawIndex[index] = this.drawCount;
		const kind = this.commandKind[index];
		if (kind < GX_GPU_COMMAND_DRAW_POLYGON || kind > GX_GPU_COMMAND_DRAW_RECTANGLE) return;
		const opcode = this.commandOpcode[index];
		const gouraud = (opcode >>> 4) & 1;
		let stride = 1;
		let vertices = 1;
		if (kind === GX_GPU_COMMAND_DRAW_POLYGON) {
			stride += ((opcode >>> 2) & 1) + gouraud;
			vertices = 3 + ((opcode >>> 3) & 1);
		} else if (kind === GX_GPU_COMMAND_DRAW_LINE || kind === GX_GPU_COMMAND_DRAW_POLYLINE) {
			stride += gouraud;
			vertices = kind === GX_GPU_COMMAND_DRAW_LINE ? 2 : 1 + (((this.commandWordCount[index] - 2) / stride) | 0);
		}
		const record = this.drawCount++;
		this.drawVertexCount[record] = vertices;
		this.drawPositionStride[record] = stride;
		this.drawColorStride[record] = kind !== GX_GPU_COMMAND_DRAW_RECTANGLE && gouraud !== 0 ? stride : 0;
		this.drawRectangleSize[record] = kind === GX_GPU_COMMAND_DRAW_RECTANGLE
			? gxGpuRectangleSize(opcode, this.words[this.commandWordStart[index] + this.commandWordCount[index] - 1]) : 0;
	}
}
