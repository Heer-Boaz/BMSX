import { Gp0StreamCursor, Gp0WordAdmission, GX_GPU_GP0_INGRESS_COMMAND, GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD, gp0CommandWordCountForOpcode, gxGpuGp0OpcodeIsNop } from './gp0_stream';
import { GxGpuPacket, type GxGpuDrawState, GX_GPU_DRAW_MODE_MASK, GX_GPU_MASK_BIT_MODE_MASK } from './gpu_packet';
export { GX_GPU_DRAW_MODE_MASK, GX_GPU_TEXTURE_WINDOW_MASK, GX_GPU_DRAWING_AREA_MASK, GX_GPU_DRAWING_OFFSET_MASK, GX_GPU_MASK_BIT_MODE_MASK } from './gpu_packet';
import { DmaEndpoint } from '../dma/endpoints';
import type { CPU } from '../../cpu/cpu';
import {
	IO_GX_GPU_GP0,
	IO_GX_GPU_GP1,
	IO_GX_PCRTC_BASE,
	IO_GX_PCRTC_TIMING_BASE,
	IO_GX_PCRTC_WORD_COUNT,
	IRQ_GPU,
	IRQ_GX_PCRTC,
} from 'bmsx-spec/bmsx/io';
import { IoWriteStorage, type Memory } from '../../memory/memory';
import { IO_WORD_SIZE } from 'bmsx-spec/bmsx/memory_map';
import {
	MAPPED_BUS_DMA_BLOCK_END,
	MAPPED_BUS_MASTER_CPU,
	MAPPED_BUS_MASTER_DMA,
	type MappedBusSignals,
} from '../../memory/bus_signals';
import type { DeviceScheduler } from '../../scheduler/device';
import { DEVICE_SERVICE_GPU, DEVICE_SERVICE_SYSTEM } from '../../scheduler/device';
import type { DmaController } from '../dma/controller';
import type { IrqController } from '../irq/controller';
import { WordFifo } from '../word_fifo';
import type { GxGpuDeviceOutput } from './device_output';
import {
	GX_GPU_DRAW_MODE_DRAW_TO_DISPLAYED_FIELD,
	GX_GPU_DRAW_MODE_TEXTURE_PAGE_Y_HIGH,
	gxGpuTransferHeight,
	gxGpuTransferWidth,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_COMMAND_DRAIN_THRESHOLD,
	GX_GPU_COMMAND_DRAW_LINE,
	GX_GPU_COMMAND_DRAW_POLYGON,
	GX_GPU_COMMAND_DRAW_POLYLINE,
	GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM,
	GX_GPU_COMMAND_WORD_DRAIN_THRESHOLD,
	GX_GPU_IMAGE_LOAD_HELD_WORD_COUNT,
	GX_GPU_READBACK_IDLE,
	GX_GPU_READBACK_PENDING,
	GX_GPU_READBACK_READY,
	GX_GPU_READBACK_SUBMITTED,
	GX_GPU_SKIPPED_LINE_NONE,
	GxGpuCommandBuffer,
	GxGpuReadbackContext,
	type GxGpuCommandBufferState,
	type GxGpuCommandBufferView,
} from './gpu_command_buffer';
import {
	GX_GPU_COMMAND_RUN_AHEAD_CYCLES,
	gxGpuPacketTicks, prepareGpuPacket,
} from './gpu_command_timing';
import {
	GX_GPU_DMA_DIRECTION_CPU_TO_GP0,
	GX_GPU_DMA_DIRECTION_FIFO,
	GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU,
	GX_GPU_COMMAND_FIFO_WORD_CAPACITY,
	GX_GPU_DMA_INGRESS_WORD_CAPACITY,
	GX_GPU_GP0_COMMAND_BUFFER_WORDS,
	GX_GPU_GP0_DRAWING_AREA_BOTTOM_RIGHT,
	GX_GPU_GP0_DRAWING_AREA_TOP_LEFT,
	GX_GPU_GP0_DRAWING_OFFSET,
	GX_GPU_GP0_DRAW_MODE,
	GX_GPU_GP0_IRQ_REQUEST,
	GX_GPU_GP0_MASK_BIT,
	GX_GPU_GP0_OPCODE_SHIFT,
	GX_GPU_GP0_RENDER_GOURAUD_BIT,
	GX_GPU_GP0_RENDER_TEXTURE_BIT,
	GX_GPU_GP0_TEXTURE_WINDOW,
	GX_GPU_GP0_VRAM_TO_CPU_FIRST,
	GX_GPU_GP0_VRAM_TO_CPU_LAST,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_DISPLAY_MODE_MASK,
	GX_GPU_DISPLAY_START_MASK,
	GX_GPU_GP1_ACK_INTERRUPT,
	GX_GPU_GP1_CLEAR_FIFO,
	GX_GPU_GP1_DISPLAY_DISABLE,
	GX_GPU_GP1_DISPLAY_MODE,
	GX_GPU_GP1_DISPLAY_START,
	GX_GPU_GP1_DMA_DIRECTION,
	GX_GPU_GP1_GET_GPU_INFO,
	GX_GPU_GP1_GET_GPU_INFO_INDEX_MASK,
	GX_GPU_GP1_GET_GPU_INFO_LAST,
	GX_GPU_GP1_HORIZONTAL_DISPLAY_RANGE,
	GX_GPU_GP1_OPCODE_SHIFT,
	GX_GPU_GP1_RESET,
	GX_GPU_GP1_VERTICAL_DISPLAY_RANGE,
	GX_GPU_GP1_VRAM_Y_ADDRESS_EXTENSION,
	GX_GPU_HORIZONTAL_DISPLAY_RANGE_MASK,
	GX_GPU_INFO_GPU_TYPE_V2,
	GX_GPU_RESET_DISPLAY_MODE_WORD,
	GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD,
	GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD,
	GX_GPU_VERTICAL_DISPLAY_RANGE_MASK,
} from 'bmsx-spec/gx/gp1';
import {
	GX_GPU_PCRTC_COMPOSITION_WORD_COUNT,
	GX_GPU_PCRTC_CONFIG_WORD_COUNT,
	GX_GPU_PCRTC_CSR_FLUSH,
	GX_GPU_PCRTC_CSR_LOW,
	GX_GPU_PCRTC_CSR_RESET,
	GX_GPU_PCRTC_IMR_LOW,
	GX_GPU_PCRTC_WORD_COUNT,
	gxGpuPcrtcRegisterAddress,
} from 'bmsx-spec/gx/pcrtc';
import {
	gxGpuDisplayStartY,
} from './gpu_display';
import { initializeGxGpuVramPowerOn } from './vram_power_on';
import {
	GX_GPU_PCRTC_RUNTIME_EDGE_NONE,
	GX_GPU_PCRTC_RUNTIME_EDGE_VBLANK_BEGIN,
	GX_GPU_PCRTC_SERVICE_IRQ,
	GX_GPU_PCRTC_SERVICE_RUNTIME_EDGE_MASK,
	GxGpuPcrtc,
	type GxGpuPcrtcState,
	type GxGpuPcrtcTiming,
} from './gpu_pcrtc';

let gxGpuNextVramSnapshotSerial = 0n;
let gxGpuNextVramReplacementSerial = 0n;

export const GX_GPU_SERVICE_RUNTIME_EDGE_MASK = 0x3;
export const GX_GPU_SERVICE_TIMING_PUBLISHED = 1 << 2;

export const GX_GPU_DRAW_MODE_GPUSTAT_MASK = 0x000007ff;

export const GX_GPU_STATUS_INTERLACED_FIELD = 1 << 13;
export const GX_GPU_STATUS_REVERSE_FLAG = 1 << 14;
export const GX_GPU_STATUS_TEXTURE_PAGE_Y_HIGH = 1 << 15;
export const GX_GPU_STATUS_HORIZONTAL_RESOLUTION_2 = 1 << 16;
export const GX_GPU_STATUS_HORIZONTAL_RESOLUTION_1_SHIFT = 17;
export const GX_GPU_STATUS_VERTICAL_RESOLUTION = 1 << 19;
export const GX_GPU_STATUS_PAL_MODE = 1 << 20;
export const GX_GPU_STATUS_DISPLAY_AREA_COLOR_DEPTH_24 = 1 << 21;
export const GX_GPU_STATUS_VERTICAL_INTERLACE = 1 << 22;
export const GX_GPU_STATUS_DISPLAY_DISABLE = 1 << 23;
export const GX_GPU_STATUS_INTERRUPT_REQUEST = 1 << 24;
export const GX_GPU_STATUS_DMA_DATA_REQUEST = 1 << 25;
export const GX_GPU_STATUS_GPU_IDLE = 1 << 26;
export const GX_GPU_STATUS_READY_TO_SEND_VRAM = 1 << 27;
export const GX_GPU_STATUS_READY_TO_RECEIVE_DMA = 1 << 28;
export const GX_GPU_STATUS_DMA_DIRECTION_SHIFT = 29;
export const GX_GPU_STATUS_DMA_DIRECTION_MASK = 0x3 << GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
export const GX_GPU_STATUS_DISPLAY_LINE_LSB = 0x80000000;
export const GX_GPU_STATUS_COMMAND_STATE_MASK = GX_GPU_STATUS_GPU_IDLE
	| GX_GPU_STATUS_READY_TO_SEND_VRAM
	| GX_GPU_STATUS_READY_TO_RECEIVE_DMA;
export const GX_GPU_STATUS_RESET_WORD = GX_GPU_STATUS_INTERLACED_FIELD
	| GX_GPU_STATUS_DISPLAY_DISABLE
	| GX_GPU_STATUS_GPU_IDLE
	| GX_GPU_STATUS_READY_TO_RECEIVE_DMA;
export const GX_GPU_STATUS_SCANOUT_MASK = GX_GPU_STATUS_INTERLACED_FIELD | GX_GPU_STATUS_DISPLAY_LINE_LSB;
const GX_GPU_STATUS_SKIP_ACTIVE_FIELD_MASK = GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE | GX_GPU_DRAW_MODE_DRAW_TO_DISPLAYED_FIELD;
const GX_GPU_STATUS_SKIP_ACTIVE_FIELD_WORD = GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE;
export const GX_GPU_STATUS_DISPLAY_MODE_MASK = GX_GPU_STATUS_REVERSE_FLAG
	| GX_GPU_STATUS_HORIZONTAL_RESOLUTION_2
	| (0x3 << GX_GPU_STATUS_HORIZONTAL_RESOLUTION_1_SHIFT)
	| GX_GPU_STATUS_VERTICAL_RESOLUTION
	| GX_GPU_STATUS_PAL_MODE
	| GX_GPU_STATUS_DISPLAY_AREA_COLOR_DEPTH_24
	| GX_GPU_STATUS_VERTICAL_INTERLACE;

export type GxGpuRegisterContextState = {
	gp0Word: number;
	gp1Word: number;
	displayModeWord: number;
	statusWord: number;
	gpuReadWord: number;
	drawModeWord: number;
	textureWindowWord: number;
	drawingAreaTopLeftWord: number;
	drawingAreaBottomRightWord: number;
	drawingOffsetWord: number;
	maskBitModeWord: number;
	displayStartWord: number;
	horizontalDisplayRangeWord: number;
	verticalDisplayRangeWord: number;
	vramYAddressExtensionWord: number;
	presentStatusWord: number;
	presentDisplayModeWord: number;
	presentDisplayStartWord: number;
	presentVramYAddressExtensionWord: number;
	presentHorizontalDisplayRangeWord: number;
	presentVerticalDisplayRangeWord: number;
	pcrtcRegisterWords: number[];
	pcrtcPresentWords: number[];
	vramPresentationPending: boolean;
};

export type GxGpuIngressContextState = {
	gp0CommandTargetWordCount: number;
	gp0CommandWords: number[];
	gp0IngressPhase: number;
	gp0IngressWordsRemaining: number;
	gp0IngressPolylineWordsPerVertex: number;
	gp0IngressPolylinePayloadPhase: number;
	gp0ImageLoadWordsRemaining: number;
	gp0ImageLoadCommandWordStart: number;
	gp0ImageLoadCommandWordCount: number;
	gp0ImageLoadCommandOpcode: number;
	gp0ImageLoadVramYAddressExtensionWord: number;
	gp0PolylinePayloadPhase: number;
	gp0PolylineOpcode: number;
	gp0PolylineColorWord: number;
	gp0PolylinePositionWord: number;
	gp0PolylineNextColorWord: number;
	commandBufferWords: number[];
	gp0FifoWords: number[];
	gp0DmaIngressWords: number[];
	readbackPhase: number;
	readbackFenceCommandCount: number;
	readbackX: number;
	readbackY: number;
	readbackVramYAddressExtensionWord: number;
	readbackWidth: number;
	readbackHeight: number;
	readbackPixelCursor: number;
};

type GxGpuIngressContextBank = {
	gp0CommandTargetWordCount: number;
	gp0CommandWordCount: number;
	gp0CommandWords: Uint32Array;
	gp0IngressPhase: number;
	gp0IngressWordsRemaining: number;
	gp0IngressPolylineWordsPerVertex: number;
	gp0IngressPolylinePayloadPhase: number;
	gp0ImageLoadWordsRemaining: number;
	gp0ImageLoadCommandWordStart: number;
	gp0ImageLoadCommandWordCount: number;
	gp0ImageLoadCommandOpcode: number;
	gp0ImageLoadVramYAddressExtensionWord: number;
	gp0PolylinePayloadPhase: number;
	gp0PolylineOpcode: number;
	gp0PolylineColorWord: number;
	gp0PolylinePositionWord: number;
	gp0PolylineNextColorWord: number;
	commandBufferWordCount: number;
	commandBufferWords: Uint32Array;
	gp0Fifo: WordFifo;
	gp0DmaIngress: WordFifo;
	readback: GxGpuReadbackContext;
};

export type GxGpuState = {
	gp0Word: number;
	gp1Word: number;
	displayModeWord: number;
	statusWord: number;
	gp0CommandWordCount: number;
	gp0CommandTargetWordCount: number;
	gp0CommandWords: number[];
	gp0FifoWords: number[];
	gp0DmaIngressWords: number[];
	gp0IngressPhase: number;
	gp0IngressWordsRemaining: number;
	gp0IngressPolylineWordsPerVertex: number;
	gp0IngressPolylinePayloadPhase: number;
	pendingCommandCycles: number;
	gp0ImageLoadWordsRemaining: number;
	gp0ImageLoadCommandWordStart: number;
	gp0ImageLoadCommandWordCount: number;
	gp0ImageLoadCommandOpcode: number;
	gp0ImageLoadVramYAddressExtensionWord: number;
	gp0PolylinePayloadPhase: number;
	gp0PolylineOpcode: number;
	gp0PolylineColorWord: number;
	gp0PolylinePositionWord: number;
	gp0PolylineNextColorWord: number;
	gpuReadWord: number;
	drawModeWord: number;
	textureWindowWord: number;
	drawingAreaTopLeftWord: number;
	drawingAreaBottomRightWord: number;
	drawingOffsetWord: number;
	maskBitModeWord: number;
	displayStartWord: number;
	horizontalDisplayRangeWord: number;
	verticalDisplayRangeWord: number;
	vramYAddressExtensionWord: number;
	presentStatusWord: number;
	presentDisplayModeWord: number;
	presentDisplayStartWord: number;
	presentVramYAddressExtensionWord: number;
	presentHorizontalDisplayRangeWord: number;
	presentVerticalDisplayRangeWord: number;
	pcrtc: GxGpuPcrtcState;
	pcrtcPresentationPending: boolean;
	vramPresentationPending: boolean;
	supervisorQuiesceRequested: boolean;
	supervisorIngressQuiesceRequested: boolean;
	supervisorIngressStopped: boolean;
	userContext: GxGpuRegisterContextState;
	userIngressContext: GxGpuIngressContextState;
	commandBuffer: GxGpuCommandBufferState;
};

/**
 * Observes an emitted backend operation, not every GP0 word or its completion.
 * The buffer is borrowed for this callback only; do not mutate it, synchronize
 * devices, or execute guest code. Operation words are borrowed from the emitter;
 * retained evidence must copy that range before the callback returns.
 */
export type GxGpuOperationObserver = {
	emitted(buffer: GxGpuCommandBufferView, index: number, startCycle: number, words: Uint32Array, wordStart: number): void;
};

/** Device VBlank latch, before any host presentation. Borrowed decoded
 * scanout; observers must not mutate state, synchronize or execute the guest. */
export type GxGpuPresentationObserver = {
	latched(statusWord: number, scanout: Readonly<GxGpuDeviceOutput['pcrtcScanout']>, changed: boolean): void;
};

export class GxGpu {
	private presentationObserver: GxGpuPresentationObserver | null = null;
	private operationObserver: GxGpuOperationObserver | null = null;
	private gp0Word = 0;
	private gp1Word = 0;
	private displayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
	private statusWord = GX_GPU_STATUS_RESET_WORD;
	private readonly commandBuffer: GxGpuCommandBuffer;
	private readonly pcrtc: GxGpuPcrtc;
	private readonly executionPacket = new GxGpuPacket();
	private readonly projectedDrawState: GxGpuDrawState = {
		drawModeWord: 0, vramYAddressExtensionWord: 0, textureWindowWord: 0,
		drawingAreaTopLeftWord: 0, drawingAreaBottomRightWord: 0, drawingOffsetWord: 0,
		maskBitModeWord: 0, skippedLineParity: GX_GPU_SKIPPED_LINE_NONE,
	};

	private gp0Fifo = new WordFifo(GX_GPU_COMMAND_FIFO_WORD_CAPACITY);
	private gp0DmaIngress = new WordFifo(GX_GPU_DMA_INGRESS_WORD_CAPACITY);
	private readonly gp0Ingress = new Gp0StreamCursor();
	private gp0CommandWordCount = 0;
	private gp0CommandTargetWordCount = 0;
	// A command executes when it is accepted; its cost extends this cycle.
	// The device is busy until then, and accepts the next command once the
	// remaining work is within the run-ahead window.
	private busyUntilCycle = 0;
	// The cycle at which the queued command that stopped the pipeline is
	// accepted, or -1 when the pipeline does not wait for time.
	private gp0ResumeCycle = -1;
	private gp0ImageLoadWordsRemaining = 0;
	// Live only between the two synchronous callbacks of one admitted DMA block.
	private gp0DmaImagePrefixWords = 0;
	private gp0ImageLoadCommandWordStart = 0;
	private gp0ImageLoadCommandWordCount = 0;
	private gp0ImageLoadCommandOpcode = 0;
	// An image load uses the VRAM Y extension in effect when it starts.
	private gp0ImageLoadVramYAddressExtensionWord = 0;
	private gp0PolylinePayloadPhase = 0;
	private gp0PolylineOpcode = 0;
	private gp0PolylineColorWord = 0;
	private gp0PolylinePositionWord = 0;
	private gp0PolylineNextColorWord = 0;
	private gpuReadWord = 0;
	private drawModeWord = 0;
	private textureWindowWord = 0;
	private drawingAreaTopLeftWord = 0;
	private drawingAreaBottomRightWord = 0;
	private drawingOffsetWord = 0;
	private maskBitModeWord = 0;
	private displayStartWord = 0;
	private horizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
	private verticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
	private vramYAddressExtensionWord = 0;
	private presentStatusWord = GX_GPU_STATUS_RESET_WORD;
	private presentDisplayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
	private presentDisplayStartWord = 0;
	private presentVramYAddressExtensionWord = 0;
	private presentHorizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
	private presentVerticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
	private scanoutInterlacedField = 0;
	private scanoutInterlacedDisplayField = 0;
	private scanoutActiveLineLsb = 0;
	private skippedLineParity = GX_GPU_SKIPPED_LINE_NONE;
	private pcrtcTimingPublicationPending = false;
	private pcrtcPresentationPending = false;
	private m_lastFrameCommitted = false;
	private vramPresentationPending = false;
	private supervisorQuiesceRequested = false;
	private supervisorIngressQuiesceRequested = false;
	private supervisorIngressStopped = false;
	private readonly userContext: GxGpuRegisterContextState = {
		gp0Word: 0,
		gp1Word: 0,
		displayModeWord: GX_GPU_RESET_DISPLAY_MODE_WORD,
		statusWord: GX_GPU_STATUS_RESET_WORD,
		gpuReadWord: 0,
		drawModeWord: 0,
		textureWindowWord: 0,
		drawingAreaTopLeftWord: 0,
		drawingAreaBottomRightWord: 0,
		drawingOffsetWord: 0,
		maskBitModeWord: 0,
		displayStartWord: 0,
		horizontalDisplayRangeWord: GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD,
		verticalDisplayRangeWord: GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD,
		vramYAddressExtensionWord: 0,
		presentStatusWord: GX_GPU_STATUS_RESET_WORD,
		presentDisplayModeWord: GX_GPU_RESET_DISPLAY_MODE_WORD,
		presentDisplayStartWord: 0,
		presentVramYAddressExtensionWord: 0,
		presentHorizontalDisplayRangeWord: GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD,
		presentVerticalDisplayRangeWord: GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD,
		pcrtcRegisterWords: new Array<number>(GX_GPU_PCRTC_COMPOSITION_WORD_COUNT).fill(0),
		pcrtcPresentWords: new Array<number>(GX_GPU_PCRTC_COMPOSITION_WORD_COUNT).fill(0),
		vramPresentationPending: false,
	};
	private readonly userIngressContext: GxGpuIngressContextBank = {
		gp0CommandTargetWordCount: 0,
		gp0CommandWordCount: 0,
		gp0CommandWords: new Uint32Array(GX_GPU_GP0_COMMAND_BUFFER_WORDS),
		gp0IngressPhase: GX_GPU_GP0_INGRESS_COMMAND,
		gp0IngressWordsRemaining: 0,
		gp0IngressPolylineWordsPerVertex: 0,
		gp0IngressPolylinePayloadPhase: 0,
		gp0ImageLoadWordsRemaining: 0,
		gp0ImageLoadCommandWordStart: 0,
		gp0ImageLoadCommandWordCount: 0,
		gp0ImageLoadCommandOpcode: 0,
		gp0ImageLoadVramYAddressExtensionWord: 0,
		gp0PolylinePayloadPhase: 0,
		gp0PolylineOpcode: 0,
		gp0PolylineColorWord: 0,
		gp0PolylinePositionWord: 0,
		gp0PolylineNextColorWord: 0,
		commandBufferWordCount: 0,
		commandBufferWords: new Uint32Array(GX_GPU_IMAGE_LOAD_HELD_WORD_COUNT),
		gp0Fifo: new WordFifo(GX_GPU_COMMAND_FIFO_WORD_CAPACITY),
		gp0DmaIngress: new WordFifo(GX_GPU_DMA_INGRESS_WORD_CAPACITY),
		readback: new GxGpuReadbackContext(),
	};
	private readonly vramSnapshotBytes: Uint8Array;
	private vramSnapshotSerial = 0n;
	private vramReplacementSerial = 0n;
	private readonly deviceOutput: { -readonly [Key in keyof GxGpuDeviceOutput]: GxGpuDeviceOutput[Key] };

	public constructor(
		memory: Memory,
		private readonly cpu: CPU,
		private readonly irq: IrqController,
		private readonly scheduler: DeviceScheduler,
		private readonly dmaController: DmaController,
		gxGpuVramBytes: number,
	) {
		this.dmaController.connectGpu(this);
		this.commandBuffer = new GxGpuCommandBuffer(dmaController);
		this.pcrtc = new GxGpuPcrtc();
		this.vramSnapshotBytes = new Uint8Array(gxGpuVramBytes);
		this.deviceOutput = {
			commandBuffer: this.commandBuffer,
			readbackPort: this.commandBuffer.readback,
			statusWord: GX_GPU_STATUS_RESET_WORD,
			displayModeWord: GX_GPU_RESET_DISPLAY_MODE_WORD,
			displayStartWord: 0,
			vramYAddressExtensionWord: 0,
			horizontalDisplayRangeWord: GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD,
			verticalDisplayRangeWord: GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD,
			pcrtcWords: this.pcrtc.presentWords,
			pcrtcTiming: this.pcrtc.timing,
			pcrtcScanout: this.pcrtc.scanout,
			vramSnapshotBytes: this.vramSnapshotBytes,
			vramSnapshotSerial: 0n,
			vramReplacementSerial: 0n,
		};
		memory.mapIoRead(IO_GX_GPU_GP0, this, GxGpu.readGp0Thunk);
		memory.mapIoWrite(IO_GX_GPU_GP0, this, GxGpu.writeGp0Thunk, IoWriteStorage.Device);
		memory.mapIoWriteReady(IO_GX_GPU_GP0, GxGpu.gp0WriteReadyThunk);
		memory.mapIoDmaWritePrefix(IO_GX_GPU_GP0, GxGpu.writeGp0PrefixThunk);
		memory.mapIoRead(IO_GX_GPU_GP1, this, GxGpu.readStatusThunk);
		memory.mapIoWrite(IO_GX_GPU_GP1, this, GxGpu.writeGp1Thunk, IoWriteStorage.Device);
		memory.mapIoWriteReady(IO_GX_GPU_GP1, GxGpu.gp1WriteReadyThunk);
		for (let index = 0; index < GX_GPU_PCRTC_WORD_COUNT; index += 1) {
			const address = gxGpuPcrtcRegisterAddress(index);
			memory.mapIoRead(address, this, GxGpu.readPcrtcThunk);
			memory.mapIoWrite(address, this, GxGpu.writePcrtcThunk);
		}
	}

	public setPresentationObserver(observer: GxGpuPresentationObserver | null): void { this.presentationObserver = observer; }

	public setOperationObserver(observer: GxGpuOperationObserver | null): void { this.operationObserver = observer; }

	public reset(): void {
		this.pcrtc.reset(this.scheduler.currentNowCycles());
		this.pcrtcTimingPublicationPending = true;
		this.vramYAddressExtensionWord = 0;
		this.gpuReadWord = 0;
		this.commandBuffer.reset();
		initializeGxGpuVramPowerOn(this.vramSnapshotBytes);
		this.publishVramSnapshotRevision();
		this.publishVramReplacementRevision();
		this.clearGp0CommandState();
		this.scanoutInterlacedField = 0;
		this.scanoutInterlacedDisplayField = 0;
		this.scanoutActiveLineLsb = 0;
		this.resetGpuRegisters();
		this.latchPresentationRegisters();
		this.pcrtcPresentationPending = true;
		this.m_lastFrameCommitted = false;
		this.vramPresentationPending = false;
		this.supervisorQuiesceRequested = false;
		this.supervisorIngressQuiesceRequested = false;
		this.supervisorIngressStopped = false;
		this.clearRegisterContext(this.userContext);
		this.clearIngressContext(this.userIngressContext);
		this.rescheduleDeviceService();
	}

	private clearRegisterContext(context: GxGpuRegisterContextState): void {
		context.gp0Word = 0;
		context.gp1Word = 0;
		context.displayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
		context.statusWord = GX_GPU_STATUS_RESET_WORD;
		context.gpuReadWord = 0;
		context.drawModeWord = 0;
		context.textureWindowWord = 0;
		context.drawingAreaTopLeftWord = 0;
		context.drawingAreaBottomRightWord = 0;
		context.drawingOffsetWord = 0;
		context.maskBitModeWord = 0;
		context.displayStartWord = 0;
		context.horizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
		context.verticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
		context.vramYAddressExtensionWord = 0;
		context.presentStatusWord = GX_GPU_STATUS_RESET_WORD;
		context.presentDisplayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
		context.presentDisplayStartWord = 0;
		context.presentVramYAddressExtensionWord = 0;
		context.presentHorizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
		context.presentVerticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
		context.pcrtcRegisterWords.fill(0);
		context.pcrtcPresentWords.fill(0);
		context.vramPresentationPending = false;
	}

	private copyRegisterContext(target: GxGpuRegisterContextState, source: GxGpuRegisterContextState): void {
		target.gp0Word = source.gp0Word >>> 0;
		target.gp1Word = source.gp1Word >>> 0;
		target.displayModeWord = source.displayModeWord >>> 0;
		target.statusWord = source.statusWord >>> 0;
		target.gpuReadWord = source.gpuReadWord >>> 0;
		target.drawModeWord = source.drawModeWord >>> 0;
		target.textureWindowWord = source.textureWindowWord >>> 0;
		target.drawingAreaTopLeftWord = source.drawingAreaTopLeftWord >>> 0;
		target.drawingAreaBottomRightWord = source.drawingAreaBottomRightWord >>> 0;
		target.drawingOffsetWord = source.drawingOffsetWord >>> 0;
		target.maskBitModeWord = source.maskBitModeWord >>> 0;
		target.displayStartWord = source.displayStartWord >>> 0;
		target.horizontalDisplayRangeWord = source.horizontalDisplayRangeWord >>> 0;
		target.verticalDisplayRangeWord = source.verticalDisplayRangeWord >>> 0;
		target.vramYAddressExtensionWord = source.vramYAddressExtensionWord >>> 0;
		target.presentStatusWord = source.presentStatusWord >>> 0;
		target.presentDisplayModeWord = source.presentDisplayModeWord >>> 0;
		target.presentDisplayStartWord = source.presentDisplayStartWord >>> 0;
		target.presentVramYAddressExtensionWord = source.presentVramYAddressExtensionWord >>> 0;
		target.presentHorizontalDisplayRangeWord = source.presentHorizontalDisplayRangeWord >>> 0;
		target.presentVerticalDisplayRangeWord = source.presentVerticalDisplayRangeWord >>> 0;
		for (let index = 0; index < target.pcrtcRegisterWords.length; index += 1) {
			target.pcrtcRegisterWords[index] = source.pcrtcRegisterWords[index]! >>> 0;
			target.pcrtcPresentWords[index] = source.pcrtcPresentWords[index]! >>> 0;
		}
		target.vramPresentationPending = source.vramPresentationPending;
	}

	private clearIngressContext(context: GxGpuIngressContextBank): void {
		context.gp0CommandTargetWordCount = 0;
		context.gp0CommandWordCount = 0;
		context.gp0IngressPhase = GX_GPU_GP0_INGRESS_COMMAND;
		context.gp0IngressWordsRemaining = 0;
		context.gp0IngressPolylineWordsPerVertex = 0;
		context.gp0IngressPolylinePayloadPhase = 0;
		context.gp0ImageLoadWordsRemaining = 0;
		context.gp0ImageLoadCommandWordStart = 0;
		context.gp0ImageLoadCommandWordCount = 0;
		context.gp0ImageLoadCommandOpcode = 0;
		context.gp0ImageLoadVramYAddressExtensionWord = 0;
		context.gp0PolylinePayloadPhase = 0;
		context.gp0PolylineOpcode = 0;
		context.gp0PolylineColorWord = 0;
		context.gp0PolylinePositionWord = 0;
		context.gp0PolylineNextColorWord = 0;
		context.commandBufferWordCount = 0;
		context.gp0Fifo.reset();
		context.gp0DmaIngress.reset();
		context.readback.clear();
	}

	private storeLiveIngressContext(context: GxGpuIngressContextBank): void {
		context.gp0CommandTargetWordCount = this.gp0CommandTargetWordCount;
		context.gp0CommandWordCount = this.gp0CommandWordCount;
		for (let index = 0; index < this.gp0CommandWordCount; index += 1) {
			context.gp0CommandWords[index] = this.executionPacket.words[index];
		}
		context.gp0IngressPhase = this.gp0Ingress.phase;
		context.gp0IngressWordsRemaining = this.gp0Ingress.wordsRemaining;
		context.gp0IngressPolylineWordsPerVertex = this.gp0Ingress.polylineWordsPerVertex;
		context.gp0IngressPolylinePayloadPhase = this.gp0Ingress.polylinePayloadPhase;
		context.gp0ImageLoadWordsRemaining = this.gp0ImageLoadWordsRemaining;
		context.gp0ImageLoadCommandWordStart = this.gp0ImageLoadCommandWordCount !== 0
			? this.gp0ImageLoadCommandWordStart - this.commandBuffer.wordHead : 0;
		context.gp0ImageLoadCommandWordCount = this.gp0ImageLoadCommandWordCount;
		context.gp0ImageLoadCommandOpcode = this.gp0ImageLoadCommandOpcode;
		context.gp0ImageLoadVramYAddressExtensionWord = this.gp0ImageLoadVramYAddressExtensionWord;
		context.gp0PolylinePayloadPhase = this.gp0PolylinePayloadPhase;
		context.gp0PolylineOpcode = this.gp0PolylineOpcode;
		context.gp0PolylineColorWord = this.gp0PolylineColorWord;
		context.gp0PolylinePositionWord = this.gp0PolylinePositionWord;
		context.gp0PolylineNextColorWord = this.gp0PolylineNextColorWord;
		context.commandBufferWordCount = this.commandBuffer.wordCount;
		for (let index = 0; index < this.commandBuffer.wordCount; index += 1) {
			context.commandBufferWords[index] = this.commandBuffer.words[this.commandBuffer.wordHead + index];
		}
		const fifo = this.gp0Fifo;
		this.gp0Fifo = context.gp0Fifo;
		context.gp0Fifo = fifo;
		const ingress = this.gp0DmaIngress;
		this.gp0DmaIngress = context.gp0DmaIngress;
		context.gp0DmaIngress = ingress;
		this.commandBuffer.readback.swapContext(context.readback);
	}

	private loadLiveIngressContext(context: GxGpuIngressContextBank): void {
		this.gp0CommandWordCount = context.gp0CommandWordCount;
		this.gp0CommandTargetWordCount = context.gp0CommandTargetWordCount;
		for (let index = 0; index < context.gp0CommandWordCount; index += 1) {
			this.executionPacket.words[index] = context.gp0CommandWords[index];
		}
		this.gp0Ingress.phase = context.gp0IngressPhase;
		this.gp0Ingress.wordsRemaining = context.gp0IngressWordsRemaining;
		this.gp0Ingress.polylineWordsPerVertex = context.gp0IngressPolylineWordsPerVertex;
		this.gp0Ingress.polylinePayloadPhase = context.gp0IngressPolylinePayloadPhase;
		this.gp0ImageLoadWordsRemaining = context.gp0ImageLoadWordsRemaining;
		this.gp0ImageLoadCommandWordStart = context.gp0ImageLoadCommandWordStart;
		this.gp0ImageLoadCommandWordCount = context.gp0ImageLoadCommandWordCount;
		this.gp0ImageLoadCommandOpcode = context.gp0ImageLoadCommandOpcode;
		this.gp0ImageLoadVramYAddressExtensionWord = context.gp0ImageLoadVramYAddressExtensionWord;
		this.gp0PolylinePayloadPhase = context.gp0PolylinePayloadPhase;
		this.gp0PolylineOpcode = context.gp0PolylineOpcode;
		this.gp0PolylineColorWord = context.gp0PolylineColorWord;
		this.gp0PolylinePositionWord = context.gp0PolylinePositionWord;
		this.gp0PolylineNextColorWord = context.gp0PolylineNextColorWord;
		this.commandBuffer.wordHead = 0;
		this.commandBuffer.wordCount = context.commandBufferWordCount;
		for (let index = 0; index < context.commandBufferWordCount; index += 1) {
			this.commandBuffer.words[index] = context.commandBufferWords[index];
		}
		const fifo = this.gp0Fifo;
		this.gp0Fifo = context.gp0Fifo;
		context.gp0Fifo = fifo;
		const ingress = this.gp0DmaIngress;
		this.gp0DmaIngress = context.gp0DmaIngress;
		context.gp0DmaIngress = ingress;
		this.commandBuffer.readback.swapContext(context.readback);
	}

	private captureIngressContext(context: GxGpuIngressContextBank): GxGpuIngressContextState {
		return {
			gp0CommandTargetWordCount: context.gp0CommandTargetWordCount,
			gp0CommandWords: Array.from(context.gp0CommandWords.subarray(0, context.gp0CommandWordCount)),
			gp0IngressPhase: context.gp0IngressPhase,
			gp0IngressWordsRemaining: context.gp0IngressWordsRemaining,
			gp0IngressPolylineWordsPerVertex: context.gp0IngressPolylineWordsPerVertex,
			gp0IngressPolylinePayloadPhase: context.gp0IngressPolylinePayloadPhase,
			gp0ImageLoadWordsRemaining: context.gp0ImageLoadWordsRemaining,
			gp0ImageLoadCommandWordStart: context.gp0ImageLoadCommandWordStart,
			gp0ImageLoadCommandWordCount: context.gp0ImageLoadCommandWordCount,
			gp0ImageLoadCommandOpcode: context.gp0ImageLoadCommandOpcode,
			gp0ImageLoadVramYAddressExtensionWord: context.gp0ImageLoadVramYAddressExtensionWord,
			gp0PolylinePayloadPhase: context.gp0PolylinePayloadPhase,
			gp0PolylineOpcode: context.gp0PolylineOpcode,
			gp0PolylineColorWord: context.gp0PolylineColorWord,
			gp0PolylinePositionWord: context.gp0PolylinePositionWord,
			gp0PolylineNextColorWord: context.gp0PolylineNextColorWord,
			commandBufferWords: Array.from(context.commandBufferWords.subarray(0, context.commandBufferWordCount)),
			gp0FifoWords: context.gp0Fifo.captureWords(),
			gp0DmaIngressWords: context.gp0DmaIngress.captureWords(),
			readbackPhase: context.readback.phase,
			readbackFenceCommandCount: context.readback.fenceCommandCount,
			readbackX: context.readback.x,
			readbackY: context.readback.y,
			readbackVramYAddressExtensionWord: context.readback.vramYAddressExtensionWord,
			readbackWidth: context.readback.width,
			readbackHeight: context.readback.height,
			readbackPixelCursor: context.readback.pixelCursor,
		};
	}

	private restoreIngressContext(context: GxGpuIngressContextBank, state: GxGpuIngressContextState): void {
		context.gp0CommandTargetWordCount = state.gp0CommandTargetWordCount;
		context.gp0CommandWordCount = state.gp0CommandWords.length;
		context.gp0CommandWords.set(state.gp0CommandWords);
		context.gp0IngressPhase = state.gp0IngressPhase;
		context.gp0IngressWordsRemaining = state.gp0IngressWordsRemaining;
		context.gp0IngressPolylineWordsPerVertex = state.gp0IngressPolylineWordsPerVertex;
		context.gp0IngressPolylinePayloadPhase = state.gp0IngressPolylinePayloadPhase;
		context.gp0ImageLoadWordsRemaining = state.gp0ImageLoadWordsRemaining;
		context.gp0ImageLoadCommandWordStart = state.gp0ImageLoadCommandWordStart;
		context.gp0ImageLoadCommandWordCount = state.gp0ImageLoadCommandWordCount;
		context.gp0ImageLoadCommandOpcode = state.gp0ImageLoadCommandOpcode;
		context.gp0ImageLoadVramYAddressExtensionWord = state.gp0ImageLoadVramYAddressExtensionWord;
		context.gp0PolylinePayloadPhase = state.gp0PolylinePayloadPhase;
		context.gp0PolylineOpcode = state.gp0PolylineOpcode;
		context.gp0PolylineColorWord = state.gp0PolylineColorWord;
		context.gp0PolylinePositionWord = state.gp0PolylinePositionWord;
		context.gp0PolylineNextColorWord = state.gp0PolylineNextColorWord;
		context.commandBufferWordCount = state.commandBufferWords.length;
		context.commandBufferWords.set(state.commandBufferWords);
		context.gp0Fifo.restoreWords(state.gp0FifoWords);
		context.gp0DmaIngress.restoreWords(state.gp0DmaIngressWords);
		context.readback.phase = state.readbackPhase;
		context.readback.fenceCommandCount = state.readbackFenceCommandCount;
		context.readback.x = state.readbackX;
		context.readback.y = state.readbackY;
		context.readback.vramYAddressExtensionWord = state.readbackVramYAddressExtensionWord;
		context.readback.width = state.readbackWidth;
		context.readback.height = state.readbackHeight;
		context.readback.pixelCursor = state.readbackPixelCursor;
	}

	private storeLiveRegisterContext(context: GxGpuRegisterContextState): void {
		context.gp0Word = this.gp0Word;
		context.gp1Word = this.gp1Word;
		context.displayModeWord = this.displayModeWord;
		context.statusWord = this.gpuStat();
		context.gpuReadWord = this.gpuReadWord;
		context.drawModeWord = this.drawModeWord;
		context.textureWindowWord = this.textureWindowWord;
		context.drawingAreaTopLeftWord = this.drawingAreaTopLeftWord;
		context.drawingAreaBottomRightWord = this.drawingAreaBottomRightWord;
		context.drawingOffsetWord = this.drawingOffsetWord;
		context.maskBitModeWord = this.maskBitModeWord;
		context.displayStartWord = this.displayStartWord;
		context.horizontalDisplayRangeWord = this.horizontalDisplayRangeWord;
		context.verticalDisplayRangeWord = this.verticalDisplayRangeWord;
		context.vramYAddressExtensionWord = this.vramYAddressExtensionWord;
		context.presentStatusWord = this.presentStatusWord;
		context.presentDisplayModeWord = this.presentDisplayModeWord;
		context.presentDisplayStartWord = this.presentDisplayStartWord;
		context.presentVramYAddressExtensionWord = this.presentVramYAddressExtensionWord;
		context.presentHorizontalDisplayRangeWord = this.presentHorizontalDisplayRangeWord;
		context.presentVerticalDisplayRangeWord = this.presentVerticalDisplayRangeWord;
		this.pcrtc.captureContext(context.pcrtcRegisterWords, context.pcrtcPresentWords);
		context.vramPresentationPending = this.vramPresentationPending;
	}

	private loadLiveRegisterContext(context: GxGpuRegisterContextState): void {
		this.commandBuffer.readback.setDmaReadEnabled(false);
		this.gp0Word = context.gp0Word;
		this.gp1Word = context.gp1Word;
		this.displayModeWord = context.displayModeWord;
		this.statusWord = context.statusWord;
		this.gpuReadWord = context.gpuReadWord;
		this.drawModeWord = context.drawModeWord;
		this.textureWindowWord = context.textureWindowWord;
		this.drawingAreaTopLeftWord = context.drawingAreaTopLeftWord;
		this.drawingAreaBottomRightWord = context.drawingAreaBottomRightWord;
		this.drawingOffsetWord = context.drawingOffsetWord;
		this.maskBitModeWord = context.maskBitModeWord;
		this.displayStartWord = context.displayStartWord;
		this.horizontalDisplayRangeWord = context.horizontalDisplayRangeWord;
		this.verticalDisplayRangeWord = context.verticalDisplayRangeWord;
		this.vramYAddressExtensionWord = context.vramYAddressExtensionWord;
		this.presentStatusWord = context.presentStatusWord;
		this.presentDisplayModeWord = context.presentDisplayModeWord;
		this.presentDisplayStartWord = context.presentDisplayStartWord;
		this.presentVramYAddressExtensionWord = context.presentVramYAddressExtensionWord;
		this.presentHorizontalDisplayRangeWord = context.presentHorizontalDisplayRangeWord;
		this.presentVerticalDisplayRangeWord = context.presentVerticalDisplayRangeWord;
		this.pcrtc.restoreContext(
			context.pcrtcRegisterWords,
			context.pcrtcPresentWords,
		);
		this.vramPresentationPending = context.vramPresentationPending;
		this.restoreDeviceSignals();
	}

	private resetTransientContext(): void {
		this.gp0Fifo.reset();
		this.gp0DmaIngress.reset();
		this.commandBuffer.reset();
		this.clearGp0CommandState();
		this.gpuReadWord = 0;
		this.vramYAddressExtensionWord = 0;
		this.scanoutInterlacedField = 0;
		this.scanoutInterlacedDisplayField = 0;
		this.scanoutActiveLineLsb = 0;
		this.resetGpuRegisters();
		this.latchPresentationRegisters();
		this.m_lastFrameCommitted = false;
		this.vramPresentationPending = false;
	}

	private latchPresentationRegisters(): void {
		this.presentStatusWord = this.gpuStat();
		this.presentDisplayModeWord = this.displayModeWord;
		this.presentDisplayStartWord = this.displayStartWord;
		this.presentVramYAddressExtensionWord = this.vramYAddressExtensionWord;
		this.presentHorizontalDisplayRangeWord = this.horizontalDisplayRangeWord;
		this.presentVerticalDisplayRangeWord = this.verticalDisplayRangeWord;
	}

	private resetGpuRegisters(): void {
		this.gp0Word = 0;
		this.gp1Word = 0;
		this.displayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
		this.statusWord = GX_GPU_STATUS_RESET_WORD;
		this.commandBuffer.readback.setDmaReadEnabled(false);
		this.drawModeWord = 0;
		this.textureWindowWord = 0;
		this.drawingAreaTopLeftWord = 0;
		this.drawingAreaBottomRightWord = 0;
		this.drawingOffsetWord = 0;
		this.maskBitModeWord = 0;
		this.displayStartWord = 0;
		this.horizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
		this.verticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
		this.updateDisplayModeStatusBits();
		this.resumeGp0Write();
		this.publishGp0DmaRequest();
	}

	public captureState(): GxGpuState {
		const nowCycles = this.scheduler.currentNowCycles();
		this.synchronizeCommandExecution(nowCycles);
		return {
			gp0Word: this.gp0Word,
			gp1Word: this.gp1Word,
			displayModeWord: this.displayModeWord,
			statusWord: this.gpuStat(),
			gp0CommandWordCount: this.gp0CommandWordCount,
			gp0CommandTargetWordCount: this.gp0CommandTargetWordCount,
			gp0CommandWords: Array.from(this.executionPacket.words.subarray(0, this.gp0CommandWordCount)),
			gp0FifoWords: this.gp0Fifo.captureWords(),
			gp0DmaIngressWords: this.gp0DmaIngress.captureWords(),
			gp0IngressPhase: this.gp0Ingress.phase,
			gp0IngressWordsRemaining: this.gp0Ingress.wordsRemaining,
			gp0IngressPolylineWordsPerVertex: this.gp0Ingress.polylineWordsPerVertex,
			gp0IngressPolylinePayloadPhase: this.gp0Ingress.polylinePayloadPhase,
			pendingCommandCycles: Math.max(this.busyUntilCycle - nowCycles, 0),
			gp0ImageLoadWordsRemaining: this.gp0ImageLoadWordsRemaining,
			gp0ImageLoadCommandWordStart: this.gp0ImageLoadCommandWordCount !== 0
				? this.gp0ImageLoadCommandWordStart - this.commandBuffer.wordHead : 0,
			gp0ImageLoadCommandWordCount: this.gp0ImageLoadCommandWordCount,
			gp0ImageLoadCommandOpcode: this.gp0ImageLoadCommandOpcode,
			gp0ImageLoadVramYAddressExtensionWord: this.gp0ImageLoadVramYAddressExtensionWord,
			gp0PolylinePayloadPhase: this.gp0PolylinePayloadPhase,
			gp0PolylineOpcode: this.gp0PolylineOpcode,
			gp0PolylineColorWord: this.gp0PolylineColorWord,
			gp0PolylinePositionWord: this.gp0PolylinePositionWord,
			gp0PolylineNextColorWord: this.gp0PolylineNextColorWord,
			gpuReadWord: this.gpuReadWord,
			drawModeWord: this.drawModeWord,
			textureWindowWord: this.textureWindowWord,
			drawingAreaTopLeftWord: this.drawingAreaTopLeftWord,
			drawingAreaBottomRightWord: this.drawingAreaBottomRightWord,
			drawingOffsetWord: this.drawingOffsetWord,
			maskBitModeWord: this.maskBitModeWord,
			displayStartWord: this.displayStartWord,
			horizontalDisplayRangeWord: this.horizontalDisplayRangeWord,
			verticalDisplayRangeWord: this.verticalDisplayRangeWord,
			vramYAddressExtensionWord: this.vramYAddressExtensionWord,
			presentStatusWord: this.presentStatusWord,
			presentDisplayModeWord: this.presentDisplayModeWord,
			presentDisplayStartWord: this.presentDisplayStartWord,
			presentVramYAddressExtensionWord: this.presentVramYAddressExtensionWord,
			presentHorizontalDisplayRangeWord: this.presentHorizontalDisplayRangeWord,
			presentVerticalDisplayRangeWord: this.presentVerticalDisplayRangeWord,
			pcrtc: this.pcrtc.captureState(nowCycles),
			pcrtcPresentationPending: this.pcrtcPresentationPending,
			vramPresentationPending: this.vramPresentationPending,
			supervisorQuiesceRequested: this.supervisorQuiesceRequested,
			supervisorIngressQuiesceRequested: this.supervisorIngressQuiesceRequested,
			supervisorIngressStopped: this.supervisorIngressStopped,
			userContext: {
				...this.userContext,
				pcrtcRegisterWords: this.userContext.pcrtcRegisterWords.slice(),
				pcrtcPresentWords: this.userContext.pcrtcPresentWords.slice(),
			},
			userIngressContext: this.captureIngressContext(this.userIngressContext),
			commandBuffer: this.commandBuffer.captureState(),
		};
	}

	public restoreState(state: GxGpuState): void {
		this.commandBuffer.readback.setDmaReadEnabled(false);
		this.gp0Word = state.gp0Word >>> 0;
		this.gp1Word = state.gp1Word >>> 0;
		this.displayModeWord = state.displayModeWord >>> 0;
		this.statusWord = state.statusWord >>> 0;
		this.gp0CommandWordCount = state.gp0CommandWordCount >>> 0;
		this.gp0CommandTargetWordCount = state.gp0CommandTargetWordCount >>> 0;
		this.executionPacket.words.set(state.gp0CommandWords, 0);
		this.gp0Fifo.restoreWords(state.gp0FifoWords);
		this.gp0DmaIngress.restoreWords(state.gp0DmaIngressWords);
		this.gp0Ingress.phase = state.gp0IngressPhase >>> 0;
		this.gp0Ingress.wordsRemaining = state.gp0IngressWordsRemaining >>> 0;
		this.gp0Ingress.polylineWordsPerVertex = state.gp0IngressPolylineWordsPerVertex >>> 0;
		this.gp0Ingress.polylinePayloadPhase = state.gp0IngressPolylinePayloadPhase >>> 0;
		this.busyUntilCycle = this.scheduler.currentNowCycles() + state.pendingCommandCycles;
		this.gp0ImageLoadWordsRemaining = state.gp0ImageLoadWordsRemaining >>> 0;
		this.gp0ImageLoadCommandWordStart = state.gp0ImageLoadCommandWordStart >>> 0;
		this.gp0ImageLoadCommandWordCount = state.gp0ImageLoadCommandWordCount >>> 0;
		this.gp0ImageLoadCommandOpcode = state.gp0ImageLoadCommandOpcode >>> 0;
		this.gp0ImageLoadVramYAddressExtensionWord = state.gp0ImageLoadVramYAddressExtensionWord >>> 0;
		this.gp0PolylinePayloadPhase = state.gp0PolylinePayloadPhase >>> 0;
		this.gp0PolylineOpcode = state.gp0PolylineOpcode >>> 0;
		this.gp0PolylineColorWord = state.gp0PolylineColorWord >>> 0;
		this.gp0PolylinePositionWord = state.gp0PolylinePositionWord >>> 0;
		this.gp0PolylineNextColorWord = state.gp0PolylineNextColorWord >>> 0;
		this.gpuReadWord = state.gpuReadWord >>> 0;
		this.drawModeWord = state.drawModeWord >>> 0;
		this.textureWindowWord = state.textureWindowWord >>> 0;
		this.drawingAreaTopLeftWord = state.drawingAreaTopLeftWord >>> 0;
		this.drawingAreaBottomRightWord = state.drawingAreaBottomRightWord >>> 0;
		this.drawingOffsetWord = state.drawingOffsetWord >>> 0;
		this.maskBitModeWord = state.maskBitModeWord >>> 0;
		this.displayStartWord = state.displayStartWord >>> 0;
		this.horizontalDisplayRangeWord = state.horizontalDisplayRangeWord >>> 0;
		this.verticalDisplayRangeWord = state.verticalDisplayRangeWord >>> 0;
		this.vramYAddressExtensionWord = state.vramYAddressExtensionWord >>> 0;
		this.presentStatusWord = state.presentStatusWord >>> 0;
		this.presentDisplayModeWord = state.presentDisplayModeWord >>> 0;
		this.presentDisplayStartWord = state.presentDisplayStartWord >>> 0;
		this.presentVramYAddressExtensionWord = state.presentVramYAddressExtensionWord >>> 0;
		this.presentHorizontalDisplayRangeWord = state.presentHorizontalDisplayRangeWord >>> 0;
		this.presentVerticalDisplayRangeWord = state.presentVerticalDisplayRangeWord >>> 0;
		this.pcrtc.restoreState(state.pcrtc, this.scheduler.currentNowCycles());
		this.pcrtcPresentationPending = state.pcrtcPresentationPending;
		this.vramPresentationPending = state.vramPresentationPending;
		this.supervisorQuiesceRequested = state.supervisorQuiesceRequested;
		this.supervisorIngressQuiesceRequested = state.supervisorIngressQuiesceRequested;
		this.supervisorIngressStopped = state.supervisorIngressStopped;
		this.copyRegisterContext(this.userContext, state.userContext);
		this.restoreIngressContext(this.userIngressContext, state.userIngressContext);
		this.commandBuffer.restoreState(state.commandBuffer);
		this.resumeGp0PipelineAfterLoad();
		this.rescheduleDeviceService();
		this.m_lastFrameCommitted = false;
		this.restoreDeviceSignals();
	}

	private restoreDeviceSignals(): void {
		this.updateScanoutStatusBits();
		this.resumeGp0Write();
		this.publishGp0DmaRequest();
		if (((this.statusWord & GX_GPU_STATUS_DMA_DIRECTION_MASK) >>> GX_GPU_STATUS_DMA_DIRECTION_SHIFT)
			=== GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU) {
			this.commandBuffer.readback.setDmaReadEnabled(true);
		}
	}

	public beginSupervisorControlQuiesce(): void {
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		this.supervisorQuiesceRequested = true;
		this.rescheduleDeviceService();
	}

	public beginSupervisorQuiesce(): void {
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		this.supervisorQuiesceRequested = true;
		this.supervisorIngressQuiesceRequested = true;
		this.rescheduleDeviceService();
		if (!this.dmaController.hasAdmittedWriteBlock(DmaEndpoint.GpuWrite)) {
			this.supervisorIngressStopped = true;
		}
		this.publishGp0DmaRequest();
		this.notifySupervisorBoundary();
	}

	public supervisorQuiescent(): boolean {
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		if (this.supervisorIngressQuiesceRequested
			&& !this.supervisorIngressStopped
			&& !this.dmaController.hasAdmittedWriteBlock(DmaEndpoint.GpuWrite)) {
			this.supervisorIngressStopped = true;
			this.publishGp0DmaRequest();
		}
		return this.reachSupervisorFence();
	}

	// The supervisor sets the program's GP0 stream aside. The lines an image load
	// has received go to VRAM first, so the stream holds fewer than two of them.
	private reachSupervisorFence(): boolean {
		if (!this.supervisorIngressQuiesceRequested || !this.supervisorIngressStopped) return false;
		const nowCycles = this.scheduler.currentNowCycles();
		this.emitImageLoadLines(nowCycles);
		return nowCycles >= this.busyUntilCycle
			&& (this.commandBuffer.readback.phase === GX_GPU_READBACK_IDLE
				|| this.commandBuffer.readback.phase === GX_GPU_READBACK_READY)
			&& this.commandBuffer.commandCount === 0;
	}

	// USER ingress and unread pixels retain ownership while the transient supervisor runs.
	public enterSupervisorContext(): void {
		this.updateScanoutStatusBits();
		this.storeLiveRegisterContext(this.userContext);
		this.storeLiveIngressContext(this.userIngressContext);
		this.supervisorQuiesceRequested = false;
		this.supervisorIngressQuiesceRequested = false;
		this.supervisorIngressStopped = false;
		this.resetTransientContext();
		this.pcrtc.enterSupervisorContext(this.userContext.pcrtcPresentWords);
		this.pcrtcPresentationPending = true;
	}

	// LEAVE tears down supervisor scratch, including its unread readback, then resumes USER.
	public leaveSupervisorContext(): void {
		this.supervisorQuiesceRequested = false;
		this.supervisorIngressQuiesceRequested = false;
		this.supervisorIngressStopped = false;
		this.resetTransientContext();
		this.loadLiveIngressContext(this.userIngressContext);
		this.resumeGp0PipelineAfterLoad();
		this.loadLiveRegisterContext(this.userContext);
		this.pcrtcPresentationPending = true;
		this.clearRegisterContext(this.userContext);
		this.clearIngressContext(this.userIngressContext);
		this.rescheduleDeviceService();
	}

	public replaceVramSnapshotBytes(bytes: Uint8Array): void {
		this.vramSnapshotBytes.set(bytes);
		this.publishVramSnapshotRevision();
		this.publishVramReplacementRevision();
		this.vramPresentationPending = true;
	}

	public commitRenderedVramSnapshotBytes(bytes: Uint8Array, renderedCommandCount: number): bigint {
		this.vramSnapshotBytes.set(bytes);
		this.publishVramSnapshotRevision();
		if (renderedCommandCount !== 0) {
			this.retireCommandPrefix(renderedCommandCount);
			this.vramPresentationPending = true;
		}
		this.notifySupervisorBoundary();
		return this.vramSnapshotSerial;
	}

	private publishVramSnapshotRevision(): void {
		gxGpuNextVramSnapshotSerial = BigInt.asUintN(64, gxGpuNextVramSnapshotSerial + 1n);
		this.vramSnapshotSerial = gxGpuNextVramSnapshotSerial;
	}

	private publishVramReplacementRevision(): void {
		gxGpuNextVramReplacementSerial = BigInt.asUintN(64, gxGpuNextVramReplacementSerial + 1n);
		this.vramReplacementSerial = gxGpuNextVramReplacementSerial;
	}

	public readVramSnapshotBytes(): Uint8Array {
		return this.vramSnapshotBytes;
	}

	public readVramSnapshotSerial(): bigint {
		return this.vramSnapshotSerial;
	}

	public readVramReplacementSerial(): bigint {
		return this.vramReplacementSerial;
	}

	public readGp0(busSignals: MappedBusSignals = MAPPED_BUS_MASTER_CPU): number {
		const nowCycles = this.scheduler.currentNowCycles();
		this.synchronizeCommandExecution(nowCycles);
		const dmaRead = (busSignals & MAPPED_BUS_MASTER_DMA) !== 0;
		if ((dmaRead || !this.dmaController.ownsEndpoint(DmaEndpoint.GpuRead))
			&& this.commandBuffer.readback.phase === GX_GPU_READBACK_READY) {
			this.gpuReadWord = this.commandBuffer.readback.readWord();
			this.drainGp0Pipeline(nowCycles);
			this.rescheduleDeviceService();
		}
		this.notifySupervisorBoundary();
		return this.gpuReadWord;
	}

	public writeGp0(word: number, busSignals: MappedBusSignals = MAPPED_BUS_MASTER_CPU): void {
		const dmaWrite = (busSignals & MAPPED_BUS_MASTER_DMA) !== 0;
		const nowCycles = this.scheduler.currentNowCycles();
		this.synchronizeCommandExecution(nowCycles);
		const previousResume = this.gp0ResumeCycle;
		this.gp0Word = word >>> 0;
		if (dmaWrite) {
			let directImageWords = 0;
			if (this.gp0DmaImagePrefixWords !== 0) {
				this.commandBuffer.words[this.commandBuffer.wordEnd + this.gp0DmaImagePrefixWords] = this.gp0Word;
				directImageWords = this.gp0DmaImagePrefixWords + 1;
				this.gp0DmaImagePrefixWords = 0;
			} else if (!this.gp0DmaIngress.full()) {
				this.gp0DmaIngress.writeWord(this.gp0Word);
			}
			if ((busSignals & MAPPED_BUS_DMA_BLOCK_END) === 0) {
				return;
			}
			this.consumeDmaIngress(nowCycles, directImageWords);
		} else if (this.gp0CommandTargetWordCount !== 0 && this.gp0Fifo.empty()) {
			// The decoder has already admitted this packet. With no older word
			// queued, the port feeds the packet latch directly.
			this.gp0Ingress.advance(this.gp0Word);
			this.executionPacket.words[this.gp0CommandWordCount++] = this.gp0Word;
			if (this.gp0CommandWordCount !== this.gp0CommandTargetWordCount) return;
			this.executeGp0Command(nowCycles);
		} else {
			this.acceptGp0Word(this.gp0Word);
			// Appending behind a timed head cannot change its admission cycle.
			if (previousResume < 0) this.consumeGp0Fifo(nowCycles);
		}
		if (this.gp0ResumeCycle !== previousResume || this.supervisorQuiesceRequested) this.rescheduleDeviceService();
		if (this.supervisorIngressQuiesceRequested
			&& this.gp0Ingress.phase === GX_GPU_GP0_INGRESS_COMMAND
			&& !this.dmaController.hasAdmittedWriteBlock(DmaEndpoint.GpuWrite)) {
			this.supervisorIngressStopped = true;
		}
		if ((dmaWrite && !this.gp0DmaIngress.empty()) || this.supervisorIngressQuiesceRequested) this.publishGp0DmaRequest();
		this.notifySupervisorBoundary();
		// A backend fence raised by a CPU store ends the slice at that store.
		if (this.backendServiceBlocksMachine()) this.scheduler.requestYieldForEarlierDeadline(nowCycles);
	}

	// Queued words are examined again by the next service after a load.
	private resumeGp0PipelineAfterLoad(): void {
		this.gp0ResumeCycle = this.gp0Fifo.empty() && this.gp0DmaIngress.empty() ? -1 : this.scheduler.currentNowCycles();
	}

	private acceptGp0Word(word: number): Gp0WordAdmission {
		const phase = this.gp0Ingress.phase;
		const opcode = word >>> GX_GPU_GP0_OPCODE_SHIFT;
		if (phase === GX_GPU_GP0_INGRESS_COMMAND) {
			if (gxGpuGp0OpcodeIsNop(opcode)) {
				return Gp0WordAdmission.Filtered;
			}
		}
		if (this.gp0Fifo.full()) {
			return Gp0WordAdmission.Blocked;
		}
		this.gp0Fifo.writeWord(word);
		this.gp0Ingress.advance(word);
		return Gp0WordAdmission.Queued;
	}

	// A CPU-only FIFO drain cannot change DMA capacity. A buffered DMA
	// block can request the next burst only after its last word drains.
	private drainGp0Pipeline(nowCycles: number): void {
		if (this.gp0DmaIngress.empty()) {
			this.consumeGp0Fifo(nowCycles);
		} else {
			this.consumeDmaIngress(nowCycles, 0);
			if (this.gp0DmaIngress.empty()) this.publishGp0DmaRequest();
		}
		this.resumeGp0Write();
	}

	private consumeDmaIngress(nowCycles: number, directImageWords: number): void {
		if (directImageWords !== 0) {
			this.gp0Ingress.skipPayloadWords(directImageWords);
			this.commitImageLoadWords(directImageWords, nowCycles);
		}
		while (true) {
			this.consumeGp0Fifo(nowCycles);
			let ingressAdvanced = false;
			while (!this.gp0DmaIngress.empty()) {
				if (this.gp0Ingress.phase === GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD) {
					// An empty, runnable execution FIFO consumes payload at this same
					// edge. Keep the counted stream, without copying through each slot.
					const consumingImage = this.gp0Fifo.empty() && this.gp0ImageLoadWordsRemaining !== 0
						&& this.commandBuffer.readback.phase === GX_GPU_READBACK_IDLE;
					const words = Math.min(this.gp0DmaIngress.count(),
						consumingImage ? this.gp0ImageLoadWordsRemaining : this.gp0Fifo.free(), this.gp0Ingress.wordsRemaining);
					if (words === 0) break;
					this.gp0Ingress.skipPayloadWords(words);
					if (consumingImage) this.consumeImageLoadWords(this.gp0DmaIngress, words, nowCycles);
					else this.gp0DmaIngress.transferWords(this.gp0Fifo, words);
				} else {
					if (this.acceptGp0Word(this.gp0DmaIngress.peek()) === Gp0WordAdmission.Blocked) break;
					this.gp0DmaIngress.pop();
				}
				ingressAdvanced = true;
			}
			if (!ingressAdvanced) break;
		}
	}

	private commandBufferDrainRequired(): boolean {
		return this.commandBuffer.commandCount >= GX_GPU_COMMAND_DRAIN_THRESHOLD
			|| (this.gp0ImageLoadWordsRemaining === 0
				&& this.commandBuffer.wordCount > GX_GPU_COMMAND_WORD_DRAIN_THRESHOLD);
	}

	private admitGp0Command(nowCycles: number, barrier: boolean): boolean {
		const admitCycle = barrier ? this.busyUntilCycle : this.busyUntilCycle - GX_GPU_COMMAND_RUN_AHEAD_CYCLES;
		if (nowCycles >= admitCycle) return true;
		this.gp0ResumeCycle = admitCycle;
		return false;
	}

	private consumeGp0Fifo(nowCycles: number): void {
		this.gp0ResumeCycle = -1;
		while (this.commandBuffer.readback.phase === GX_GPU_READBACK_IDLE && !this.gp0Fifo.empty()) {
			if (this.gp0ImageLoadWordsRemaining !== 0) {
				this.consumeImageLoadWords(this.gp0Fifo, Math.min(this.gp0Fifo.count(), this.gp0ImageLoadWordsRemaining), nowCycles);
				continue;
			}
			if (this.gp0PolylineOpcode !== 0) {
				if (this.gp0PolylinePayloadPhase === 0 && (this.gp0Fifo.peek() & 0xf000f000) === 0x50005000) {
					this.gp0Fifo.pop();
					this.clearPolylineState();
					continue;
				}
				// Only the word that completes a vertex emits a line.
				if (((this.gp0PolylineOpcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) === 0 || this.gp0PolylinePayloadPhase !== 0)
					&& (this.commandBufferDrainRequired() || !this.admitGp0Command(nowCycles, false))) return;
				this.consumeGp0PolylinePayloadWord(this.gp0Fifo.pop(), nowCycles);
				continue;
			}
			if (this.gp0CommandTargetWordCount === 0) {
				if (this.commandBufferDrainRequired()) return;
				const opcode = this.gp0Fifo.peek() >>> GX_GPU_GP0_OPCODE_SHIFT;
				if (!this.admitGp0Command(nowCycles, opcode === GX_GPU_GP0_IRQ_REQUEST
					|| (opcode >= GX_GPU_GP0_VRAM_TO_CPU_FIRST && opcode <= GX_GPU_GP0_VRAM_TO_CPU_LAST))) return;
				this.gp0CommandTargetWordCount = gp0CommandWordCountForOpcode(opcode);
			}
			while (this.gp0CommandWordCount < this.gp0CommandTargetWordCount && !this.gp0Fifo.empty()) {
				this.executionPacket.words[this.gp0CommandWordCount] = this.gp0Fifo.pop();
				this.gp0CommandWordCount += 1;
			}
			if (this.gp0CommandWordCount !== this.gp0CommandTargetWordCount) {
				return;
			}
			this.executeGp0Command(nowCycles);
		}
	}

	private executeGp0Command(nowCycles: number): void {
		const packet = this.executionPacket;
		this.copyDrawState(this.projectedDrawState);
		prepareGpuPacket(packet, this.gp0CommandWordCount, this.projectedDrawState);
		const opcode = packet.opcode;
		this.gp0CommandWordCount = this.gp0CommandTargetWordCount = 0;
		switch (opcode) {
			case GX_GPU_GP0_IRQ_REQUEST:
				if ((this.statusWord & GX_GPU_STATUS_INTERRUPT_REQUEST) === 0) {
					this.statusWord = (this.statusWord | GX_GPU_STATUS_INTERRUPT_REQUEST) >>> 0;
					this.irq.raise(IRQ_GPU);
				}
				this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
			case GX_GPU_GP0_DRAW_MODE:
				this.writeDrawModeWord(packet.controlWord);
				this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
			case GX_GPU_GP0_TEXTURE_WINDOW:
				this.textureWindowWord = packet.controlWord;
				this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
			case GX_GPU_GP0_DRAWING_AREA_TOP_LEFT:
				this.drawingAreaTopLeftWord = packet.controlWord;
				this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
			case GX_GPU_GP0_DRAWING_AREA_BOTTOM_RIGHT:
				this.drawingAreaBottomRightWord = packet.controlWord;
				this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
			case GX_GPU_GP0_DRAWING_OFFSET:
				this.drawingOffsetWord = packet.controlWord;
				this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
			case GX_GPU_GP0_MASK_BIT:
				this.writeMaskBitModeWord(packet.controlWord);
				this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
			default:
				if (packet.kind === GX_GPU_COMMAND_DRAW_POLYGON && (opcode & GX_GPU_GP0_RENDER_TEXTURE_BIT) !== 0) this.writeDrawModeWord(packet.drawState.drawModeWord);
				if (packet.kind === GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) this.beginImageLoadToVram(packet);
				else if (packet.kind === GX_GPU_COMMAND_DRAW_POLYLINE) this.beginPolylinePayload(packet, nowCycles);
				else if (packet.kind !== 0) this.emitPreparedGp0Command(packet, nowCycles);
				else this.chargeCommand(packet.ticks, Math.max(this.busyUntilCycle, nowCycles));
				break;
		}
	}

	private chargeCommand(commandTicks: number, commandStartCycle: number): void {
		if (commandTicks !== 0) this.busyUntilCycle = commandStartCycle + ((commandTicks + 1) >> 1);
	}

	// A port access can arrive at the cycle of a pending service; the queued
	// command it waits for is accepted first.
	private synchronizeCommandExecution(nowCycles: number): void {
		if (this.gp0ResumeCycle < 0 || nowCycles < this.gp0ResumeCycle) return;
		this.drainGp0Pipeline(nowCycles);
		this.rescheduleDeviceService();
		this.notifySupervisorBoundary();
	}

	private copyDrawState(state: GxGpuDrawState): void {
		state.drawModeWord = this.drawModeWord;
		state.vramYAddressExtensionWord = this.vramYAddressExtensionWord;
		state.textureWindowWord = this.textureWindowWord;
		state.drawingAreaTopLeftWord = this.drawingAreaTopLeftWord;
		state.drawingAreaBottomRightWord = this.drawingAreaBottomRightWord;
		state.drawingOffsetWord = this.drawingOffsetWord;
		state.maskBitModeWord = this.maskBitModeWord;
		const interlace = GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE;
		state.skippedLineParity = (this.statusWord & interlace) === interlace
			? this.scanoutActiveLineLsb : GX_GPU_SKIPPED_LINE_NONE;
	}

	private rescheduleDeviceService(): void {
		let deadline = this.gp0ResumeCycle;
		// The supervisor fence waits for the accepted work itself.
		if (this.supervisorQuiesceRequested && this.busyUntilCycle > this.scheduler.currentNowCycles()
			&& (deadline < 0 || this.busyUntilCycle < deadline)) {
			deadline = this.busyUntilCycle;
		}
		if (this.pcrtcTimingPublicationPending) {
			deadline = this.scheduler.currentNowCycles();
		} else {
			const pcrtcDeadline = this.pcrtc.nextDeadlineCycle();
			if (pcrtcDeadline >= 0 && (deadline < 0 || pcrtcDeadline < deadline)) {
				deadline = pcrtcDeadline;
			}
		}
		if (deadline >= 0) this.scheduler.scheduleDeviceService(DEVICE_SERVICE_GPU, deadline);
		else this.scheduler.cancelDeviceService(DEVICE_SERVICE_GPU);
	}

	public onService(nowCycles: number): number {
		let timingPublished = this.pcrtcTimingPublicationPending;
		this.pcrtcTimingPublicationPending = false;
		const resume = this.gp0ResumeCycle >= 0 && nowCycles >= this.gp0ResumeCycle;
		if (resume) this.drainGp0Pipeline(nowCycles);
		let runtimeEdge = GX_GPU_PCRTC_RUNTIME_EDGE_NONE;
		const pcrtcDeadline = this.pcrtc.nextDeadlineCycle();
		if (pcrtcDeadline >= 0 && pcrtcDeadline <= nowCycles) {
			const serviceResult = this.pcrtc.service(nowCycles);
			this.updateScanoutStatusBits();
			if ((serviceResult & GX_GPU_PCRTC_SERVICE_IRQ) !== 0) this.irq.raise(IRQ_GX_PCRTC);
			runtimeEdge = serviceResult & GX_GPU_PCRTC_SERVICE_RUNTIME_EDGE_MASK;
		}
		this.rescheduleDeviceService();
		this.notifySupervisorBoundary();
		if (runtimeEdge === GX_GPU_PCRTC_RUNTIME_EDGE_VBLANK_BEGIN) timingPublished = true;
		return runtimeEdge | (timingPublished ? GX_GPU_SERVICE_TIMING_PUBLISHED : 0);
	}

	public readStatus(): number {
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		this.updateScanoutStatusBits();
		return this.gpuStat();
	}

	public synchronizeDmaRequest(): void {
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		this.resumeGp0Write();
	}

	public writeGp1(word: number): number {
		const nowCycles = this.scheduler.currentNowCycles();
		this.synchronizeCommandExecution(nowCycles);
		const command = word >>> 0;
		this.gp1Word = command;
		const opcode = command >>> GX_GPU_GP1_OPCODE_SHIFT;
		switch (opcode) {
			case GX_GPU_GP1_RESET:
				this.clearGp0Fifo(nowCycles);
				this.resetGpuRegisters();
				break;
			case GX_GPU_GP1_CLEAR_FIFO:
				this.clearGp0Fifo(nowCycles);
				this.resumeGp0Write();
				this.publishGp0DmaRequest();
				break;
			case GX_GPU_GP1_ACK_INTERRUPT:
				this.statusWord = (this.statusWord & ~GX_GPU_STATUS_INTERRUPT_REQUEST) >>> 0;
				break;
			case GX_GPU_GP1_DISPLAY_DISABLE:
				this.writeDisplayDisableWord(command);
				break;
			case GX_GPU_GP1_DMA_DIRECTION:
				this.writeDmaDirectionWord(command);
				break;
			case GX_GPU_GP1_DISPLAY_START:
				this.displayStartWord = command & GX_GPU_DISPLAY_START_MASK;
				this.updateScanoutStatusBits();
				break;
			case GX_GPU_GP1_HORIZONTAL_DISPLAY_RANGE:
				this.horizontalDisplayRangeWord = command & GX_GPU_HORIZONTAL_DISPLAY_RANGE_MASK;
				break;
			case GX_GPU_GP1_VERTICAL_DISPLAY_RANGE:
				this.verticalDisplayRangeWord = command & GX_GPU_VERTICAL_DISPLAY_RANGE_MASK;
				break;
			case GX_GPU_GP1_DISPLAY_MODE:
				this.writeDisplayModeWord(command & GX_GPU_DISPLAY_MODE_MASK);
				break;
			case GX_GPU_GP1_VRAM_Y_ADDRESS_EXTENSION:
				this.vramYAddressExtensionWord = command & 0x1;
				this.updateScanoutStatusBits();
				break;
			case GX_GPU_GP1_GET_GPU_INFO:
				this.writeGpuInfoQuery(command);
				break;
			default:
				if (opcode >= GX_GPU_GP1_GET_GPU_INFO && opcode <= GX_GPU_GP1_GET_GPU_INFO_LAST) {
					this.writeGpuInfoQuery(command);
				}
				break;
		}
		return opcode;
	}

	private writePcrtcRegister(index: number, word: number): void {
		const nowCycles = this.scheduler.currentNowCycles();
		if (index < GX_GPU_PCRTC_CONFIG_WORD_COUNT) {
			if (this.pcrtc.writeConfigWord(index, word, nowCycles)) {
				this.pcrtcTimingPublicationPending = true;
				this.rescheduleDeviceService();
			}
			return;
		}
		if (index === GX_GPU_PCRTC_CSR_LOW) {
			this.synchronizeCommandExecution(nowCycles);
			const actions = this.pcrtc.writeCsr(word, nowCycles);
			if ((actions & GX_GPU_PCRTC_CSR_RESET) !== 0) {
				this.clearGp0Fifo(nowCycles);
				this.resetGpuRegisters();
				this.pcrtc.reset(nowCycles);
				this.pcrtcTimingPublicationPending = true;
				this.latchPresentationRegisters();
				this.pcrtcPresentationPending = true;
			} else if ((actions & GX_GPU_PCRTC_CSR_FLUSH) !== 0) {
				this.clearGp0Fifo(nowCycles);
				this.resumeGp0Write();
				this.publishGp0DmaRequest();
			}
			this.rescheduleDeviceService();
			return;
		}
		if (index === GX_GPU_PCRTC_IMR_LOW && this.pcrtc.writeImr(word)) {
			this.irq.raise(IRQ_GX_PCRTC);
		}
	}

	public readDisplayModeWord(): number {
		return this.displayModeWord;
	}

	public writeDisplayModeWord(word: number): void {
		this.displayModeWord = word >>> 0;
		this.updateDisplayModeStatusBits();
	}

	public setTiming(cpuHz: number, nowCycles: number): void {
		if (!this.pcrtc.setCpuHz(cpuHz, nowCycles)) return;
		this.pcrtcTimingPublicationPending = true;
		this.updateScanoutStatusBits();
		this.rescheduleDeviceService();
	}

	public readGpuReadWord(): number {
		return this.gpuReadWord;
	}

	public readPcrtcTiming(): GxGpuPcrtcTiming {
		return this.pcrtc.timing;
	}

	public readDeviceOutput(): GxGpuDeviceOutput {
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		this.updateScanoutStatusBits();
		this.deviceOutput.statusWord = this.presentStatusWord;
		this.deviceOutput.displayModeWord = this.presentDisplayModeWord;
		this.deviceOutput.displayStartWord = this.presentDisplayStartWord;
		this.deviceOutput.vramYAddressExtensionWord = this.presentVramYAddressExtensionWord;
		this.deviceOutput.horizontalDisplayRangeWord = this.presentHorizontalDisplayRangeWord;
		this.deviceOutput.verticalDisplayRangeWord = this.presentVerticalDisplayRangeWord;
		this.deviceOutput.vramSnapshotSerial = this.vramSnapshotSerial;
		this.deviceOutput.vramReplacementSerial = this.vramReplacementSerial;
		return this.deviceOutput;
	}

	/** The output for a VRAM capture: it includes the lines an image load has received. */
	public readVramCaptureOutput(): GxGpuDeviceOutput {
		const output = this.readDeviceOutput();
		this.emitImageLoadLines(this.scheduler.currentNowCycles());
		return output;
	}

	public backendCommandDrainPending(): boolean {
		const phase = this.commandBuffer.readback.phase;
		return this.commandBuffer.commandCount !== 0
			&& ((phase === GX_GPU_READBACK_IDLE && this.commandBufferDrainRequired())
				|| (this.supervisorIngressQuiesceRequested
					&& (phase === GX_GPU_READBACK_IDLE || phase === GX_GPU_READBACK_READY)));
	}

	public backendServicePending(): boolean {
		return this.backendCommandDrainPending() || this.commandBuffer.readback.phase === GX_GPU_READBACK_PENDING;
	}

	public backendServiceBlocksMachine(): boolean {
		const phase = this.commandBuffer.readback.phase;
		return this.backendCommandDrainPending() || phase === GX_GPU_READBACK_PENDING || phase === GX_GPU_READBACK_SUBMITTED;
	}

	public presentReadyFrameOnVblankEdge(): void {
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		this.updateScanoutStatusBits();
		// A field edge exposes the other retained scanout field even when no GP0 work completed.
		const visibleStatusMask = GX_GPU_STATUS_DISPLAY_DISABLE | GX_GPU_STATUS_INTERLACED_FIELD;
		const visibleStatusWord = this.statusWord & visibleStatusMask;
		const pcrtcChanged = this.pcrtc.latchPresentationWords();
		const scanoutStateChanged = (this.presentStatusWord & visibleStatusMask) !== visibleStatusWord
			|| this.presentDisplayModeWord !== this.displayModeWord
			|| this.presentDisplayStartWord !== this.displayStartWord
			|| this.presentVramYAddressExtensionWord !== this.vramYAddressExtensionWord
			|| this.presentHorizontalDisplayRangeWord !== this.horizontalDisplayRangeWord
			|| this.presentVerticalDisplayRangeWord !== this.verticalDisplayRangeWord
			|| pcrtcChanged
			|| this.pcrtcPresentationPending;
		this.latchPresentationRegisters();
		// The picture shows the lines of an image load that is still being received.
		this.emitImageLoadLines(this.scheduler.currentNowCycles());
		this.commandBuffer.sealCommandsForPresentation();
		this.m_lastFrameCommitted = this.vramPresentationPending
			|| this.commandBuffer.hasUnretiredPresentCommands()
			|| scanoutStateChanged;
		this.pcrtcPresentationPending = false;
		this.presentationObserver?.latched(this.presentStatusWord, this.pcrtc.scanout, this.m_lastFrameCommitted);
	}

	public lastFrameCommitted(): boolean {
		return this.m_lastFrameCommitted;
	}

	public retirePresentedCommands(): void {
		const retiredCommands = this.commandBuffer.presentCommandCount;
		this.retireCommandPrefix(retiredCommands);
		this.vramPresentationPending = false;
		this.notifySupervisorBoundary();
	}

	public retireExecutedCommands(): void {
		this.retireCommandPrefix(this.commandBuffer.commandCount);
		this.vramPresentationPending = true;
		this.notifySupervisorBoundary();
	}

	private retireCommandPrefix(retiredCommands: number): void {
		this.commandBuffer.retireCommandsPreservingVram(retiredCommands);
		this.drainGp0Pipeline(this.scheduler.currentNowCycles());
		this.rescheduleDeviceService();
	}

	public readDrawModeWord(): number {
		return this.drawModeWord;
	}

	public readTextureWindowWord(): number {
		return this.textureWindowWord;
	}

	public readDrawingAreaTopLeftWord(): number {
		return this.drawingAreaTopLeftWord;
	}

	public readDrawingAreaBottomRightWord(): number {
		return this.drawingAreaBottomRightWord;
	}

	public readDrawingOffsetWord(): number {
		return this.drawingOffsetWord;
	}

	public readMaskBitModeWord(): number {
		return this.maskBitModeWord;
	}

	public readDisplayStartWord(): number {
		return this.displayStartWord;
	}

	public readHorizontalDisplayRangeWord(): number {
		return this.horizontalDisplayRangeWord;
	}

	public readVerticalDisplayRangeWord(): number {
		return this.verticalDisplayRangeWord;
	}

	public readVramYAddressExtensionWord(): number {
		return this.vramYAddressExtensionWord;
	}

	private writeDisplayDisableWord(word: number): void {
		if ((word & 0x1) !== 0) {
			this.statusWord = (this.statusWord | GX_GPU_STATUS_DISPLAY_DISABLE) >>> 0;
		} else {
			this.statusWord = (this.statusWord & ~GX_GPU_STATUS_DISPLAY_DISABLE) >>> 0;
		}
	}

	private clearGp0CommandState(): void {
		this.gp0DmaIngress.reset();
		this.gp0Fifo.reset();
		this.clearGp0IngressState();
		this.busyUntilCycle = 0;
		this.gp0ResumeCycle = -1;
		this.executionPacket.words.fill(0);
		this.gp0CommandWordCount = 0;
		this.gp0CommandTargetWordCount = 0;
		this.clearImageLoadState();
		this.clearPolylineState();
		this.rescheduleDeviceService();
	}

	private clearGp0Fifo(nowCycles: number): void {
		this.gp0DmaIngress.reset();
		this.gp0Fifo.reset();
		this.clearGp0IngressState();
		this.flushImageLoadToVram(nowCycles);
		this.commandBuffer.abortReadbackAndQueuedCommands();
		// Accepted work keeps its time; only the queue is dropped.
		this.gp0ResumeCycle = -1;
		this.executionPacket.words.fill(0);
		this.gp0CommandWordCount = 0;
		this.gp0CommandTargetWordCount = 0;
		this.clearImageLoadState();
		this.clearPolylineState();
		this.rescheduleDeviceService();
	}

	private clearGp0IngressState(): void {
		this.gp0Ingress.phase = GX_GPU_GP0_INGRESS_COMMAND;
		this.gp0Ingress.wordsRemaining = 0;
		this.gp0Ingress.polylineWordsPerVertex = 0;
		this.gp0Ingress.polylinePayloadPhase = 0;
	}

	private clearPolylineState(): void {
		this.gp0PolylinePayloadPhase = 0;
		this.gp0PolylineOpcode = 0;
		this.gp0PolylineColorWord = 0;
		this.gp0PolylinePositionWord = 0;
		this.gp0PolylineNextColorWord = 0;
	}

	private clearImageLoadState(): void {
		this.gp0ImageLoadWordsRemaining = 0;
		this.gp0ImageLoadCommandWordStart = 0;
		this.gp0ImageLoadCommandWordCount = 0;
		this.gp0ImageLoadCommandOpcode = 0;
		this.gp0ImageLoadVramYAddressExtensionWord = 0;
	}

	// The last part of an image load carries the price of the whole command.
	private finishImageLoadToVram(nowCycles: number): void {
		const commandStartCycle = Math.max(this.busyUntilCycle, nowCycles);
		this.pushImageLoadCommand(this.gp0ImageLoadCommandWordCount, commandStartCycle);
		this.copyDrawState(this.projectedDrawState);
		this.chargeCommand(
			gxGpuPacketTicks(GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM, this.gp0ImageLoadCommandOpcode, this.commandBuffer.words,
				this.gp0ImageLoadCommandWordStart, 0, 1, 0, this.projectedDrawState),
			commandStartCycle,
		);
		this.clearImageLoadState();
	}

	// The complete lines an image load has received become an upload of their own
	// rectangle, and the load continues with the rectangle below it. A part of an
	// odd width ends after an even line, where a data word ends too.
	private emitImageLoadLines(nowCycles: number): void {
		if (this.gp0ImageLoadCommandWordCount <= 3) return;
		const words = this.commandBuffer.words;
		const wordStart = this.gp0ImageLoadCommandWordStart;
		const positionWord = words[wordStart + 1];
		const sizeWord = words[wordStart + 2];
		const width = gxGpuTransferWidth(sizeWord);
		const pixels = (this.gp0ImageLoadCommandWordCount - 3) << 1;
		let lines = (pixels - pixels % width) / width;
		lines -= lines & width & 1;
		if (lines === 0) return;
		const partWordCount = 3 + ((lines * width) >>> 1);
		const heldWords = this.gp0ImageLoadCommandWordCount - partWordCount;
		const nextWordStart = wordStart + partWordCount;
		words.copyWithin(nextWordStart + 3, nextWordStart, nextWordStart + heldWords);
		words[wordStart + 2] = ((sizeWord & 0xffff) | (lines << 16)) >>> 0;
		this.pushImageLoadCommand(partWordCount, Math.max(this.busyUntilCycle, nowCycles));
		words[nextWordStart] = words[wordStart];
		words[nextWordStart + 1] = ((positionWord & 0xffff) | (((positionWord >>> 16) + lines) << 16)) >>> 0;
		words[nextWordStart + 2] = ((sizeWord & 0xffff) | ((gxGpuTransferHeight(sizeWord) - lines) << 16)) >>> 0;
		this.commandBuffer.wordCount += 3;
		this.gp0ImageLoadCommandWordStart = nextWordStart;
		this.gp0ImageLoadCommandWordCount = 3 + heldWords;
	}

	private pushImageLoadCommand(commandWordCount: number, commandStartCycle: number): void {
		const wordStart = this.gp0ImageLoadCommandWordStart;
		this.commandBuffer.pushCommand(
			GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM,
			this.gp0ImageLoadCommandOpcode,
			wordStart,
			commandWordCount,
			this.drawModeWord,
			this.gp0ImageLoadVramYAddressExtensionWord,
			this.textureWindowWord,
			this.drawingAreaTopLeftWord,
			this.drawingAreaBottomRightWord,
			this.drawingOffsetWord,
			this.maskBitModeWord,
			this.skippedLineParity,
		);
		if (this.operationObserver !== null) {
			this.operationObserver.emitted(this.commandBuffer, this.commandBuffer.commandCount - 1, commandStartCycle, this.commandBuffer.words, wordStart);
		}
	}

	private flushImageLoadToVram(nowCycles: number): void {
		if (this.gp0ImageLoadCommandWordCount === 0) {
			return;
		}
		if (this.gp0ImageLoadCommandWordCount > 3) {
			this.finishImageLoadToVram(nowCycles);
		} else {
			this.commandBuffer.truncateWords(this.gp0ImageLoadCommandWordStart);
			this.clearImageLoadState();
		}
	}

	private consumeImageLoadWords(source: WordFifo, words: number, nowCycles: number): void {
		source.readWords(this.commandBuffer.words, this.commandBuffer.wordEnd, words);
		this.commitImageLoadWords(words, nowCycles);
	}

	private commitImageLoadWords(words: number, nowCycles: number): void {
		this.commandBuffer.wordCount += words;
		this.gp0ImageLoadCommandWordCount += words;
		this.gp0ImageLoadWordsRemaining -= words;
		if (this.gp0ImageLoadWordsRemaining === 0) {
			this.finishImageLoadToVram(nowCycles);
		}
	}

	private consumeGp0PolylinePayloadWord(word: number, nowCycles: number): void {
		if ((this.gp0PolylineOpcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) !== 0) {
			if (this.gp0PolylinePayloadPhase === 0) {
				this.gp0PolylineNextColorWord = word;
				this.gp0PolylinePayloadPhase = 1;
				return;
			}
			this.executionPacket.words[0] = this.gp0PolylineColorWord;
			this.executionPacket.words[1] = this.gp0PolylinePositionWord;
			this.executionPacket.words[2] = this.gp0PolylineNextColorWord;
			this.executionPacket.words[3] = word;
			this.emitFixedGp0Command(GX_GPU_COMMAND_DRAW_LINE, this.gp0PolylineOpcode, 4, nowCycles);
			this.gp0PolylineColorWord = this.gp0PolylineNextColorWord;
			this.gp0PolylinePositionWord = word;
			this.gp0PolylineNextColorWord = 0;
			this.gp0PolylinePayloadPhase = 0;
			return;
		}
		this.executionPacket.words[0] = this.gp0PolylineColorWord;
		this.executionPacket.words[1] = this.gp0PolylinePositionWord;
		this.executionPacket.words[2] = word;
		this.emitFixedGp0Command(GX_GPU_COMMAND_DRAW_LINE, this.gp0PolylineOpcode, 3, nowCycles);
		this.gp0PolylinePositionWord = word;
	}

	private beginPolylinePayload(packet: GxGpuPacket, nowCycles: number): void {
		this.emitPreparedGp0Command(packet, nowCycles);
		this.gp0PolylineOpcode = packet.opcode;
		this.gp0PolylinePayloadPhase = 0;
		if ((packet.opcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) !== 0) {
			this.gp0PolylineColorWord = packet.words[2];
			this.gp0PolylinePositionWord = packet.words[3];
		} else {
			this.gp0PolylineColorWord = packet.words[0];
			this.gp0PolylinePositionWord = packet.words[2];
		}
		this.gp0PolylineNextColorWord = 0;
	}

	private emitPreparedGp0Command(packet: GxGpuPacket, nowCycles: number): void {
		const commandStartCycle = Math.max(this.busyUntilCycle, nowCycles);
		const wordStart = this.commandBuffer.appendWords(packet.words, packet.wordCount);
		this.commandBuffer.pushPreparedCommand(packet, wordStart);
		if (this.operationObserver !== null) this.operationObserver.emitted(this.commandBuffer,
			this.commandBuffer.commandCount - 1, commandStartCycle, packet.words, 0);
		this.chargeCommand(packet.ticks, commandStartCycle);
	}

	private emitFixedGp0Command(kind: number, opcode: number, commandWordCount: number, nowCycles: number): void {
		this.copyDrawState(this.projectedDrawState);
		prepareGpuPacket(this.executionPacket, commandWordCount, this.projectedDrawState, kind, opcode);
		this.emitPreparedGp0Command(this.executionPacket, nowCycles);
	}

	private beginImageLoadToVram(packet: GxGpuPacket): void {
		const sizeWord = packet.words[2];
		const width = gxGpuTransferWidth(sizeWord);
		const height = gxGpuTransferHeight(sizeWord);
		this.gp0ImageLoadWordsRemaining = ((width * height) + 1) >>> 1;
		// Every later part adds a header of its own.
		this.gp0ImageLoadCommandWordStart = this.commandBuffer.appendWords(packet.words, packet.wordCount,
			this.gp0ImageLoadWordsRemaining + 3 * (height - 1));
		this.gp0ImageLoadCommandWordCount = packet.wordCount;
		this.gp0ImageLoadCommandOpcode = packet.opcode;
		this.gp0ImageLoadVramYAddressExtensionWord = this.vramYAddressExtensionWord;
	}

	private writeDrawModeWord(word: number): void {
		this.drawModeWord = word & GX_GPU_DRAW_MODE_MASK;
		this.updateDrawModeStatusBits();
	}

	private updateDrawModeStatusBits(): void {
		const texturePageYHigh = (this.drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_PAGE_Y_HIGH) !== 0
			? GX_GPU_STATUS_TEXTURE_PAGE_Y_HIGH
			: 0;
		this.statusWord = ((this.statusWord & ~(GX_GPU_DRAW_MODE_GPUSTAT_MASK | GX_GPU_STATUS_TEXTURE_PAGE_Y_HIGH))
			| (this.drawModeWord & GX_GPU_DRAW_MODE_GPUSTAT_MASK)
			| texturePageYHigh) >>> 0;
		this.updateSkippedLineParity();
	}

	private writeMaskBitModeWord(word: number): void {
		this.maskBitModeWord = word & GX_GPU_MASK_BIT_MODE_MASK;
		this.statusWord = ((this.statusWord & ~((1 << 11) | (1 << 12))) | (this.maskBitModeWord << 11)) >>> 0;
	}

	private writeGpuInfoQuery(word: number): void {
		switch (word & GX_GPU_GP1_GET_GPU_INFO_INDEX_MASK) {
			case 0x02:
				this.gpuReadWord = this.textureWindowWord;
				break;
			case 0x03:
				this.gpuReadWord = this.drawingAreaTopLeftWord;
				break;
			case 0x04:
				this.gpuReadWord = this.drawingAreaBottomRightWord;
				break;
			case 0x05:
				this.gpuReadWord = this.drawingOffsetWord;
				break;
			case 0x07:
				this.gpuReadWord = GX_GPU_INFO_GPU_TYPE_V2;
				break;
			case 0x08:
				this.gpuReadWord = 0;
				break;
		}
	}

	private writeDmaDirectionWord(word: number): void {
		const previousDmaDirection = (this.statusWord & GX_GPU_STATUS_DMA_DIRECTION_MASK) >>> GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
		const dmaDirection = word & 0x3;
		if (previousDmaDirection === GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU
			&& dmaDirection !== GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU) {
			this.commandBuffer.readback.setDmaReadEnabled(false);
		}
		const dmaDirectionBits = dmaDirection << GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
		this.statusWord = ((this.statusWord & ~GX_GPU_STATUS_DMA_DIRECTION_MASK) | dmaDirectionBits) >>> 0;
		this.publishGp0DmaRequest();
		if (previousDmaDirection !== GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU
			&& dmaDirection === GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU) {
			this.commandBuffer.readback.setDmaReadEnabled(true);
		}
	}

	// Sample idle, ready and DREQ at the read edge, not on every GP0 write.
	private gpuStat(): number {
		let status = this.statusWord & ~(GX_GPU_STATUS_COMMAND_STATE_MASK | GX_GPU_STATUS_DMA_DATA_REQUEST);
		const phase = this.commandBuffer.readback.phase;
		if (this.gp0IngressOpen()) status |= GX_GPU_STATUS_READY_TO_RECEIVE_DMA;
		if (phase === GX_GPU_READBACK_READY) status |= GX_GPU_STATUS_READY_TO_SEND_VRAM;
		const direction = (status & GX_GPU_STATUS_DMA_DIRECTION_MASK) >>> GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
		if (this.gp0DmaWriteRequested() || (direction === GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU && phase === GX_GPU_READBACK_READY)) {
			status |= GX_GPU_STATUS_DMA_DATA_REQUEST;
		}
		if (phase === GX_GPU_READBACK_IDLE
			&& this.scheduler.currentNowCycles() >= this.busyUntilCycle
			&& this.gp0DmaIngress.empty() && this.gp0Fifo.empty()
			&& this.gp0CommandWordCount === 0 && this.gp0ImageLoadWordsRemaining === 0 && this.gp0PolylineOpcode === 0) {
			status |= GX_GPU_STATUS_GPU_IDLE;
		}
		return status >>> 0;
	}

	private gp0IngressOpen(): boolean {
		return !this.supervisorIngressStopped && this.gp0DmaIngress.empty();
	}

	private cpuCanWriteGp0(): boolean {
		return this.gp0IngressOpen() && !this.gp0Fifo.full() && !this.dmaController.ownsEndpoint(DmaEndpoint.GpuWrite);
	}

	private gp0DmaWriteRequested(): boolean {
		const direction = (this.statusWord & GX_GPU_STATUS_DMA_DIRECTION_MASK) >>> GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
		return (direction === GX_GPU_DMA_DIRECTION_FIFO || direction === GX_GPU_DMA_DIRECTION_CPU_TO_GP0) && this.gp0IngressOpen();
	}

	private resumeGp0Write(): void {
		if (this.cpu.isMemoryWriteBlocked() && this.cpuCanWriteGp0()) this.cpu.resumeMemoryWrite(IO_GX_GPU_GP0);
	}

	private publishGp0DmaRequest(): void {
		// DMA reserves a whole ingress buffer, never the free tail of a pending burst.
		const words = this.gp0DmaWriteRequested() ? GX_GPU_DMA_INGRESS_WORD_CAPACITY : 0;
		this.dmaController.setEndpointCapacity(DmaEndpoint.GpuWrite, words);
	}

	private gpuStatInInterleaved480iMode(): boolean {
		return (this.statusWord & (GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE)) === (GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE);
	}

	private scanoutLine(): number {
		const halfLine = this.pcrtc.currentHalfLine(this.scheduler.currentNowCycles());
		return (halfLine - halfLine % 2) / 2;
	}

	private updateScanoutStatusBits(): void {
		if (!this.pcrtc.timing.running) {
			this.updateSkippedLineParity();
			return;
		}
		this.scanoutInterlacedField = this.pcrtc.field();
		this.scanoutInterlacedDisplayField = this.scanoutInterlacedField;
		let scanoutBits = 0;
		const displayStartY = gxGpuDisplayStartY(this.displayStartWord, this.vramYAddressExtensionWord);
		if (this.gpuStatInInterleaved480iMode()) {
			this.scanoutActiveLineLsb = (displayStartY + this.scanoutInterlacedDisplayField) & 1;
			const displayedField = this.pcrtc.vblankActive() ? 0 : this.scanoutInterlacedDisplayField;
			if (((displayStartY + displayedField) & 1) !== 0) {
				scanoutBits |= GX_GPU_STATUS_DISPLAY_LINE_LSB;
			}
		} else {
			this.scanoutActiveLineLsb = 0;
			if (((displayStartY + this.scanoutLine()) & 1) !== 0) {
				scanoutBits |= GX_GPU_STATUS_DISPLAY_LINE_LSB;
			}
		}
		if ((this.statusWord & GX_GPU_STATUS_VERTICAL_INTERLACE) === 0 || this.scanoutInterlacedField === 0) {
			scanoutBits |= GX_GPU_STATUS_INTERLACED_FIELD;
		}
		this.statusWord = ((this.statusWord & ~GX_GPU_STATUS_SCANOUT_MASK) | scanoutBits) >>> 0;
		this.updateSkippedLineParity();
	}

	private updateSkippedLineParity(): void {
		this.skippedLineParity = (this.statusWord & GX_GPU_STATUS_SKIP_ACTIVE_FIELD_MASK) === GX_GPU_STATUS_SKIP_ACTIVE_FIELD_WORD
			? this.scanoutActiveLineLsb
			: GX_GPU_SKIPPED_LINE_NONE;
	}

	private updateDisplayModeStatusBits(): void {
		const displayMode = this.displayModeWord;
		const statusDisplayModeBits = ((displayMode & 0x03) << GX_GPU_STATUS_HORIZONTAL_RESOLUTION_1_SHIFT)
			| ((displayMode & 0x04) << 17)
			| ((displayMode & 0x08) << 17)
			| ((displayMode & 0x10) << 17)
			| ((displayMode & 0x20) << 17)
			| ((displayMode & 0x40) << 10);
		this.statusWord = ((this.statusWord & ~GX_GPU_STATUS_DISPLAY_MODE_MASK) | statusDisplayModeBits) >>> 0;
		this.updateScanoutStatusBits();
	}

	private gp0WriteReady(busSignals: MappedBusSignals): boolean {
		if ((busSignals & MAPPED_BUS_MASTER_DMA) !== 0) {
			return !this.supervisorIngressStopped;
		}
		this.synchronizeCommandExecution(this.scheduler.currentNowCycles());
		return this.cpuCanWriteGp0();
	}

	private notifySupervisorBoundary(): void {
		if (this.reachSupervisorFence()) {
			this.scheduler.scheduleDeviceService(DEVICE_SERVICE_SYSTEM, this.scheduler.currentNowCycles());
		}
	}

	// disable-next-line single_line_method_pattern -- MMIO read thunk is the Memory-owned device callback ABI for GP0.
	// TODO: `_addr` is unused and should be removed from the thunk signature for performance reasons..
	private static readGp0Thunk(context: GxGpu, _addr: number, busSignals: MappedBusSignals): number {
		return context.readGp0(busSignals);
	}

	// disable-next-line single_line_method_pattern -- MMIO write thunk is the Memory-owned device callback ABI for GP0.
	private static writeGp0PrefixThunk(context: GxGpu, words: Uint32Array, first: number, count: number): void {
		if (context.supervisorIngressStopped) return;
		context.synchronizeCommandExecution(context.scheduler.currentNowCycles());
		// If both FIFOs are empty and the whole burst continues the runnable
		// image, its final packet can own the payload immediately. Publish it
		// at block end, after the source device has processed the terminal word.
		if (context.gp0DmaIngress.empty() && context.gp0Fifo.empty()
			&& context.gp0Ingress.phase === GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD
			&& context.gp0Ingress.wordsRemaining > count
			&& context.gp0ImageLoadWordsRemaining > count
			&& context.commandBuffer.readback.phase === GX_GPU_READBACK_IDLE) {
			const destination = context.commandBuffer.words;
			const start = context.commandBuffer.wordEnd;
			for (let index = 0; index < count; ++index) destination[start + index] = words[first + index];
			context.gp0DmaImagePrefixWords = count;
		} else {
			context.gp0DmaIngress.writeWords(words, first, Math.min(count, context.gp0DmaIngress.free()));
		}
		context.gp0Word = words[first + count - 1];
	}

	// TODO: `_addr` is unused and should be removed from the thunk signature for performance reasons..
	private static writeGp0Thunk(context: GxGpu, _addr: number, value: number, busSignals: MappedBusSignals): void {
		context.writeGp0(value, busSignals);
	}

	// TODO: `_addr` is unused and should be removed from the thunk signature for performance reasons..
	private static gp0WriteReadyThunk(context: GxGpu, _addr: number, busSignals: MappedBusSignals): boolean {
		return context.gp0WriteReady(busSignals);
	}

	// TODO: `_addr` is unused and should be removed from the thunk signature for performance reasons..
	private static gp1WriteReadyThunk(context: GxGpu, _addr: number): boolean {
		return !context.supervisorQuiesceRequested;
	}

	// disable-next-line single_line_method_pattern -- MMIO read thunk is the Memory-owned device callback ABI for GPUSTAT.
	// TODO: `_addr` is unused and should be removed from the thunk signature for performance reasons..
	private static readStatusThunk(context: GxGpu, _addr: number): number {
		return context.readStatus();
	}

	// disable-next-line single_line_method_pattern -- MMIO write thunk is the Memory-owned device callback ABI for GP1.
	// TODO: `_addr` is unused and should be removed from the thunk signature for performance reasons..
	private static writeGp1Thunk(context: GxGpu, _addr: number, value: number): void {
		context.writeGp1(value);
	}

	private static readPcrtcThunk(context: GxGpu, address: number): number {
		const index = address < IO_GX_PCRTC_TIMING_BASE
			? ((address - IO_GX_PCRTC_BASE) / IO_WORD_SIZE) >>> 0
			: IO_GX_PCRTC_WORD_COUNT + (((address - IO_GX_PCRTC_TIMING_BASE) / IO_WORD_SIZE) >>> 0);
		return context.pcrtc.readRegisterWord(index);
	}

	private static writePcrtcThunk(context: GxGpu, address: number, value: number): void {
		const index = address < IO_GX_PCRTC_TIMING_BASE
			? ((address - IO_GX_PCRTC_BASE) / IO_WORD_SIZE) >>> 0
			: IO_GX_PCRTC_WORD_COUNT + (((address - IO_GX_PCRTC_TIMING_BASE) / IO_WORD_SIZE) >>> 0);
		context.writePcrtcRegister(index, value);
	}
}
