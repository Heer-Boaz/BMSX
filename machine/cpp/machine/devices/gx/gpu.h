#pragma once

#include "common/primitives.h"
#include "machine/devices/gx/device_output.h"
#include "spec/gx/gp0.h"
#include "spec/gx/gp1.h"
#include "spec/gx/pcrtc.h"
#include "machine/devices/gx/gpu_command_buffer.h"
#include "machine/devices/gx/gp0_stream.h"
#include "machine/devices/gx/gpu_packet.h"
#include "machine/devices/gx/gpu_display.h"
#include "machine/devices/gx/gpu_pcrtc.h"
#include "machine/devices/word_fifo.h"
#include "machine/memory/bus_signals.h"

#include <array>
#include <span>
#include <vector>

namespace bmsx {

constexpr u32 GX_GPU_SERVICE_RUNTIME_EDGE_MASK = 0x3u;
constexpr u32 GX_GPU_SERVICE_TIMING_PUBLISHED = 1u << 2u;

class Memory;
class CPU;
class DeviceScheduler;
class IrqController;

constexpr u32 GX_GPU_DRAW_MODE_GPUSTAT_MASK = 0x000007ffu;

constexpr u32 GX_GPU_STATUS_INTERLACED_FIELD = 1u << 13u;
constexpr u32 GX_GPU_STATUS_REVERSE_FLAG = 1u << 14u;
constexpr u32 GX_GPU_STATUS_TEXTURE_PAGE_Y_HIGH = 1u << 15u;
constexpr u32 GX_GPU_STATUS_HORIZONTAL_RESOLUTION_2 = 1u << 16u;
constexpr u32 GX_GPU_STATUS_HORIZONTAL_RESOLUTION_1_SHIFT = 17u;
constexpr u32 GX_GPU_STATUS_VERTICAL_RESOLUTION = 1u << 19u;
constexpr u32 GX_GPU_STATUS_PAL_MODE = 1u << 20u;
constexpr u32 GX_GPU_STATUS_DISPLAY_AREA_COLOR_DEPTH_24 = 1u << 21u;
constexpr u32 GX_GPU_STATUS_VERTICAL_INTERLACE = 1u << 22u;
constexpr u32 GX_GPU_STATUS_DISPLAY_DISABLE = 1u << 23u;
constexpr u32 GX_GPU_STATUS_INTERRUPT_REQUEST = 1u << 24u;
constexpr u32 GX_GPU_STATUS_DMA_DATA_REQUEST = 1u << 25u;
constexpr u32 GX_GPU_STATUS_GPU_IDLE = 1u << 26u;
constexpr u32 GX_GPU_STATUS_READY_TO_SEND_VRAM = 1u << 27u;
constexpr u32 GX_GPU_STATUS_READY_TO_RECEIVE_DMA = 1u << 28u;
constexpr u32 GX_GPU_STATUS_DMA_DIRECTION_SHIFT = 29u;
constexpr u32 GX_GPU_STATUS_DMA_DIRECTION_MASK = 0x3u << GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
constexpr u32 GX_GPU_STATUS_DISPLAY_LINE_LSB = 1u << 31u;
constexpr u32 GX_GPU_STATUS_COMMAND_STATE_MASK = GX_GPU_STATUS_GPU_IDLE
	| GX_GPU_STATUS_READY_TO_SEND_VRAM
	| GX_GPU_STATUS_READY_TO_RECEIVE_DMA;
constexpr u32 GX_GPU_STATUS_RESET_WORD = GX_GPU_STATUS_INTERLACED_FIELD
	| GX_GPU_STATUS_DISPLAY_DISABLE
	| GX_GPU_STATUS_GPU_IDLE
	| GX_GPU_STATUS_READY_TO_RECEIVE_DMA;
constexpr u32 GX_GPU_STATUS_SCANOUT_MASK = GX_GPU_STATUS_INTERLACED_FIELD | GX_GPU_STATUS_DISPLAY_LINE_LSB;
constexpr u32 GX_GPU_STATUS_DISPLAY_MODE_MASK = GX_GPU_STATUS_REVERSE_FLAG
	| GX_GPU_STATUS_HORIZONTAL_RESOLUTION_2
	| (0x3u << GX_GPU_STATUS_HORIZONTAL_RESOLUTION_1_SHIFT)
	| GX_GPU_STATUS_VERTICAL_RESOLUTION
	| GX_GPU_STATUS_PAL_MODE
	| GX_GPU_STATUS_DISPLAY_AREA_COLOR_DEPTH_24
	| GX_GPU_STATUS_VERTICAL_INTERLACE;

struct GxGpuRegisterContextState {
	u32 gp0Word = 0;
	u32 gp1Word = 0;
	u32 displayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
	u32 statusWord = GX_GPU_STATUS_RESET_WORD;
	u32 gpuReadWord = 0;
	u32 drawModeWord = 0;
	u32 textureWindowWord = 0;
	u32 drawingAreaTopLeftWord = 0;
	u32 drawingAreaBottomRightWord = 0;
	u32 drawingOffsetWord = 0;
	u32 maskBitModeWord = 0;
	u32 displayStartWord = 0;
	u32 horizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
	u32 verticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
	u32 vramYAddressExtensionWord = 0;
	u32 presentStatusWord = GX_GPU_STATUS_RESET_WORD;
	u32 presentDisplayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
	u32 presentDisplayStartWord = 0;
	u32 presentVramYAddressExtensionWord = 0;
	u32 presentHorizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
	u32 presentVerticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
	std::array<u32, GX_GPU_PCRTC_COMPOSITION_WORD_COUNT> pcrtcRegisterWords{};
	std::array<u32, GX_GPU_PCRTC_COMPOSITION_WORD_COUNT> pcrtcPresentWords{};
	bool vramPresentationPending = false;
};

struct GxGpuIngressContextState {
	u32 gp0CommandTargetWordCount = 0u;
	std::vector<u32> gp0CommandWords;
	u32 gp0IngressPhase = GX_GPU_GP0_INGRESS_COMMAND;
	u32 gp0IngressWordsRemaining = 0u;
	u32 gp0IngressPolylineWordsPerVertex = 0u;
	u32 gp0IngressPolylinePayloadPhase = 0u;
	u32 gp0ImageLoadWordsRemaining = 0u;
	size_t gp0ImageLoadCommandWordStart = 0u;
	u32 gp0ImageLoadCommandWordCount = 0u;
	u8 gp0ImageLoadCommandOpcode = 0u;
	u32 gp0ImageLoadVramYAddressExtensionWord = 0u;
	u32 gp0PolylinePayloadPhase = 0u;
	u8 gp0PolylineOpcode = 0u;
	u32 gp0PolylineColorWord = 0u;
	u32 gp0PolylinePositionWord = 0u;
	u32 gp0PolylineNextColorWord = 0u;
	std::vector<u32> commandBufferWords;
	std::vector<u32> gp0FifoWords;
	std::vector<u32> gp0DmaIngressWords;
	u8 readbackPhase = 0u;
	size_t readbackFenceCommandCount = 0u;
	u32 readbackX = 0u;
	u32 readbackY = 0u;
	u32 readbackVramYAddressExtensionWord = 0u;
	u32 readbackWidth = 0u;
	u32 readbackHeight = 0u;
	u32 readbackPixelCursor = 0u;
};

struct GxGpuIngressContextBank {
	u32 gp0CommandTargetWordCount = 0u;
	u32 gp0CommandWordCount = 0u;
	std::array<u32, GX_GPU_GP0_COMMAND_BUFFER_WORDS> gp0CommandWords{};
	u32 gp0IngressPhase = GX_GPU_GP0_INGRESS_COMMAND;
	u32 gp0IngressWordsRemaining = 0u;
	u32 gp0IngressPolylineWordsPerVertex = 0u;
	u32 gp0IngressPolylinePayloadPhase = 0u;
	u32 gp0ImageLoadWordsRemaining = 0u;
	size_t gp0ImageLoadCommandWordStart = 0u;
	u32 gp0ImageLoadCommandWordCount = 0u;
	u8 gp0ImageLoadCommandOpcode = 0u;
	u32 gp0ImageLoadVramYAddressExtensionWord = 0u;
	u32 gp0PolylinePayloadPhase = 0u;
	u8 gp0PolylineOpcode = 0u;
	u32 gp0PolylineColorWord = 0u;
	u32 gp0PolylinePositionWord = 0u;
	u32 gp0PolylineNextColorWord = 0u;
	// The header and held lines of an image load that has not received all its pixels.
	size_t commandBufferWordCount = 0u;
	std::array<u32, GX_GPU_IMAGE_LOAD_HELD_WORD_COUNT> commandBufferWords{};
	WordFifo<GX_GPU_COMMAND_FIFO_WORD_CAPACITY> gp0Fifo;
	WordFifo<GX_GPU_DMA_INGRESS_WORD_CAPACITY> gp0DmaIngress;
	GxGpuReadbackContext readback;
};

struct GxGpuState {
	u32 gp0Word = 0;
	u32 gp1Word = 0;
	u32 displayModeWord = 0;
	u32 statusWord = 0;
	u32 gp0CommandWordCount = 0;
	u32 gp0CommandTargetWordCount = 0;
	std::vector<u32> gp0CommandWords;
	std::vector<u32> gp0FifoWords;
	std::vector<u32> gp0DmaIngressWords;
	u32 gp0IngressPhase = GX_GPU_GP0_INGRESS_COMMAND;
	u32 gp0IngressWordsRemaining = 0u;
	u32 gp0IngressPolylineWordsPerVertex = 0u;
	u32 gp0IngressPolylinePayloadPhase = 0u;
	// Cycles until the accepted command work is complete.
	i64 pendingCommandCycles = 0;
	u32 gp0ImageLoadWordsRemaining = 0;
	size_t gp0ImageLoadCommandWordStart = 0;
	u32 gp0ImageLoadCommandWordCount = 0;
	u8 gp0ImageLoadCommandOpcode = 0;
	u32 gp0ImageLoadVramYAddressExtensionWord = 0;
	u32 gp0PolylinePayloadPhase = 0;
	u8 gp0PolylineOpcode = 0;
	u32 gp0PolylineColorWord = 0;
	u32 gp0PolylinePositionWord = 0;
	u32 gp0PolylineNextColorWord = 0;
	u32 gpuReadWord = 0;
	u32 drawModeWord = 0;
	u32 textureWindowWord = 0;
	u32 drawingAreaTopLeftWord = 0;
	u32 drawingAreaBottomRightWord = 0;
	u32 drawingOffsetWord = 0;
	u32 maskBitModeWord = 0;
	u32 displayStartWord = 0;
	u32 horizontalDisplayRangeWord = 0;
	u32 verticalDisplayRangeWord = 0;
	u32 vramYAddressExtensionWord = 0;
	u32 presentStatusWord = 0;
	u32 presentDisplayModeWord = 0;
	u32 presentDisplayStartWord = 0;
	u32 presentVramYAddressExtensionWord = 0;
	u32 presentHorizontalDisplayRangeWord = 0;
	u32 presentVerticalDisplayRangeWord = 0;
	GxGpuPcrtcState pcrtc;
	u8 ditherPhase = 0u;
	bool pcrtcPresentationPending = false;
	bool vramPresentationPending = false;
	bool supervisorQuiesceRequested = false;
	bool supervisorIngressQuiesceRequested = false;
	bool supervisorIngressStopped = false;
	GxGpuRegisterContextState userContext;
	GxGpuIngressContextState userIngressContext;
	GxGpuCommandBufferState commandBuffer;
};

// Emitted backend operation, not every GP0 word or completion. The buffer is
// borrowed for the callback only: no mutation, device synchronization, or guest
// execution. The operation words are borrowed from the emitting datapath;
// retained evidence must copy them before the callback returns.
struct GxGpuOperationObserver {
	void (*emitted)(void* context, const GxGpuCommandBuffer& buffer, size_t index, i64 startCycle, std::span<const u32> words) = nullptr;
	void* context = nullptr;
};

// Device latch, not a host presentation. Borrowed decoded scanout: no mutation,
// synchronization or guest execution during the callback.
struct GxGpuPresentationObserver {
	void (*latched)(void* context, u32 statusWord, const GxGpuPcrtcScanout& scanout, bool changed) = nullptr;
	void* context = nullptr;
};

class GxGpu {
public:
	GxGpu(
		Memory& memory,
		CPU& cpu,
		IrqController& irq,
		DeviceScheduler& scheduler,
		DmaController& dmaController,
		u32 vramByteCount);
	void setPresentationObserver(GxGpuPresentationObserver observer) { m_presentationObserver = observer; }
	void setOperationObserver(GxGpuOperationObserver observer);
	void reset();
	GxGpuState captureState();
	void restoreState(const GxGpuState& state);
	void replaceVramSnapshotBytes(std::span<const u8> bytes);
	u64 commitRenderedVramSnapshotBytes(std::span<const u8> bytes, size_t renderedCommandCount);
	std::span<const u8> readVramSnapshotBytes() const { return m_vramSnapshotBytes; }
	u64 readVramSnapshotSerial() const { return m_vramSnapshotSerial; }
	u64 readVramReplacementSerial() const { return m_vramReplacementSerial; }
	u32 readGp0(MappedBusSignals busSignals = MAPPED_BUS_MASTER_CPU);
	void writeGp0(u32 word, MappedBusSignals busSignals = MAPPED_BUS_MASTER_CPU);
	u32 readStatus();
	void synchronizeDmaRequest();
	u32 writeGp1(u32 word);
	u32 onService(i64 nowCycles);
	u32 readDisplayModeWord() const;
	void writeDisplayModeWord(u32 word);
	void setTiming(i64 cpuHz, i64 nowCycles);
	u32 readGpuReadWord() const;
	const GxGpuPcrtcTiming& readPcrtcTiming() const { return m_pcrtc.timing; }
	const GxGpuDeviceOutput& readDeviceOutput();
	// The output for a VRAM capture: it includes the lines an image load has received.
	const GxGpuDeviceOutput& readVramCaptureOutput();
	// Host submission granularity, not guest FIFO capacity or device timing.
	void setBackendSubmissionCommandLimit(size_t commands);
	// Publication transfers command bytes to a backend owner; this outstanding
	// dependency is completed on the machine thread, never by the GL consumer.
	void retirePublishedCommands() {
		m_backendSubmissionPending = true;
		retireExecutedCommands();
	}
	void retirePublishedPresentation() {
		m_backendSubmissionPending = true;
		retirePresentedCommands();
	}
	void completePublishedCommands() {
		m_backendSubmissionPending = false;
		notifySupervisorBoundary();
	}
	bool backendSubmissionFencePending() const {
		return m_backendSubmissionPending && m_supervisorIngressQuiesceRequested;
	}
	bool backendCommandDrainPending() const {
		const u8 phase = m_commandBuffer.readback.phase();
		return m_commandBuffer.commandCount != 0u
			&& ((phase == GX_GPU_READBACK_IDLE && (commandBufferDrainRequired()
					|| m_commandBuffer.commandCount >= m_backendSubmissionCommandLimit))
				|| (m_supervisorIngressQuiesceRequested
					&& (phase == GX_GPU_READBACK_IDLE || phase == GX_GPU_READBACK_READY)));
	}
	bool backendServicePending() const {
		return backendSubmissionFencePending() || backendCommandDrainPending()
			|| m_commandBuffer.readback.phase() == GX_GPU_READBACK_PENDING;
	}
	bool backendServiceBlocksMachine() const {
		const u8 phase = m_commandBuffer.readback.phase();
		return backendSubmissionFencePending() || backendCommandDrainPending()
			|| phase == GX_GPU_READBACK_PENDING || phase == GX_GPU_READBACK_SUBMITTED;
	}
	void presentReadyFrameOnVblankEdge();
	bool lastFrameCommitted() const { return m_lastFrameCommitted; }
	void retirePresentedCommands();
	void retireExecutedCommands();
	u32 readDrawModeWord() const;
	u32 readTextureWindowWord() const;
	u32 readDrawingAreaTopLeftWord() const;
	u32 readDrawingAreaBottomRightWord() const;
	u32 readDrawingOffsetWord() const;
	u32 readMaskBitModeWord() const;
	u32 readDisplayStartWord() const;
	u32 readHorizontalDisplayRangeWord() const;
	u32 readVerticalDisplayRangeWord() const;
	u32 readVramYAddressExtensionWord() const;
	void beginSupervisorControlQuiesce();
	void beginSupervisorQuiesce();
	bool supervisorQuiescent();
	void enterSupervisorContext();
	void leaveSupervisorContext();

private:
	size_t m_backendSubmissionCommandLimit = GX_GPU_COMMAND_CAPACITY;
	bool m_backendSubmissionPending = false;
	GxGpuOperationObserver m_operationObserver;
	GxGpuPresentationObserver m_presentationObserver;
	CPU& m_cpu;
	IrqController& m_irq;
	DeviceScheduler& m_scheduler;
	DmaController& m_dmaController;
	u32 m_gp0Word = 0;
	u32 m_gp1Word = 0;
	u32 m_displayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
	u32 m_statusWord = GX_GPU_STATUS_RESET_WORD;
	WordFifo<GX_GPU_COMMAND_FIFO_WORD_CAPACITY> m_gp0Fifo;
	WordFifo<GX_GPU_DMA_INGRESS_WORD_CAPACITY> m_gp0DmaIngress;
	Gp0StreamCursor m_gp0Ingress;
	GxGpuDrawState m_projectedDrawState;
	GxGpuPacket m_executionPacket;
	// A command executes when it is accepted; its cost extends this cycle.
	// The device is busy until then, and accepts the next command once the
	// remaining work is within the run-ahead window.
	i64 m_busyUntilCycle = 0;
	// The cycle at which the queued command that stopped the pipeline is
	// accepted, or -1 when the pipeline does not wait for time.
	i64 m_gp0ResumeCycle = -1;
	GxGpuCommandBuffer m_commandBuffer;
	GxGpuPcrtc m_pcrtc;
	u32 m_gp0CommandWordCount = 0u;
	u32 m_gp0CommandTargetWordCount = 0u;
	u32 m_gp0ImageLoadWordsRemaining = 0u;
	// Live only between the two synchronous callbacks of one admitted DMA block.
	u32 m_gp0DmaImagePrefixWords = 0u;
	size_t m_gp0ImageLoadCommandWordStart = 0u;
	u32 m_gp0ImageLoadCommandWordCount = 0u;
	u8 m_gp0ImageLoadCommandOpcode = 0u;
	// An image load uses the VRAM Y extension in effect when it starts.
	u32 m_gp0ImageLoadVramYAddressExtensionWord = 0u;
	u32 m_gp0PolylinePayloadPhase = 0u;
	u8 m_gp0PolylineOpcode = 0u;
	u32 m_gp0PolylineColorWord = 0u;
	u32 m_gp0PolylinePositionWord = 0u;
	u32 m_gp0PolylineNextColorWord = 0u;
	u32 m_gpuReadWord = 0u;
	u32 m_drawModeWord = 0u;
	u32 m_textureWindowWord = 0u;
	u32 m_drawingAreaTopLeftWord = 0u;
	u32 m_drawingAreaBottomRightWord = 0u;
	u32 m_drawingOffsetWord = 0u;
	u32 m_maskBitModeWord = 0u;
	u32 m_displayStartWord = 0u;
	u32 m_horizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
	u32 m_verticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
	u32 m_vramYAddressExtensionWord = 0u;
	u32 m_presentStatusWord = GX_GPU_STATUS_RESET_WORD;
	u32 m_presentDisplayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
	u32 m_presentDisplayStartWord = 0u;
	u32 m_presentVramYAddressExtensionWord = 0u;
	u32 m_presentHorizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
	u32 m_presentVerticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
	bool m_lastFrameCommitted = false;
	bool m_vramPresentationPending = false;
	bool m_supervisorQuiesceRequested = false;
	bool m_supervisorIngressQuiesceRequested = false;
	bool m_supervisorIngressStopped = false;
	GxGpuRegisterContextState m_userContext;
	GxGpuIngressContextBank m_userIngressContext;
	u32 m_scanoutInterlacedField = 0u;
	u32 m_scanoutInterlacedDisplayField = 0u;
	u32 m_scanoutActiveLineLsb = 0u;
	u8 m_skippedLineParity = GX_GPU_SKIPPED_LINE_NONE;
	// Counts VBlanks. Neither GP1 nor a supervisor context touches it.
	u8 m_ditherPhase = 0u;
	bool m_pcrtcTimingPublicationPending = false;
	bool m_pcrtcPresentationPending = false;
	std::vector<u8> m_vramSnapshotBytes;
	u64 m_vramSnapshotSerial = 0u;
	u64 m_vramReplacementSerial = 0u;
	mutable GxGpuDeviceOutput m_deviceOutput;
	inline static u64 nextVramSnapshotSerial = 0u;
	inline static u64 nextVramReplacementSerial = 0u;

	void publishVramSnapshotRevision();
	void publishVramReplacementRevision();
	void clearRegisterContext(GxGpuRegisterContextState& context);
	void storeLiveRegisterContext(GxGpuRegisterContextState& context) const;
	void loadLiveRegisterContext(const GxGpuRegisterContextState& context);
	void clearIngressContext(GxGpuIngressContextBank& context);
	void storeLiveIngressContext(GxGpuIngressContextBank& context);
	void loadLiveIngressContext(GxGpuIngressContextBank& context);
	GxGpuIngressContextState captureIngressContext(const GxGpuIngressContextBank& context) const;
	void restoreIngressContext(GxGpuIngressContextBank& context, const GxGpuIngressContextState& state);
	void resetTransientContext();
	bool reachSupervisorFence();
	void notifySupervisorBoundary();
	void retireCommandPrefix(size_t retiredCommands);
	void resetGpuRegisters();
	void latchPresentationRegisters();
	void writeDisplayDisableWord(u32 word);
	void writePcrtcRegister(u32 index, u32 word);
	void clearGp0CommandState();
	void clearGp0Fifo(i64 nowCycles);
	void clearGp0IngressState();
	void clearPolylineState();
	void clearImageLoadState();
	void finishImageLoadToVram(i64 nowCycles);
	void emitImageLoadLines(i64 nowCycles);
	void pushImageLoadCommand(u32 commandWordCount, i64 commandStartCycle);
	void flushImageLoadToVram(i64 nowCycles);
	template <size_t Capacity>
	void consumeImageLoadWords(WordFifo<Capacity>& source, size_t words, i64 nowCycles);
	void commitImageLoadWords(size_t words, i64 nowCycles);
	void consumeGp0PolylinePayloadWord(u32 word, i64 nowCycles);
	void beginPolylinePayload(const GxGpuPacket& packet, i64 nowCycles);
	Gp0WordAdmission acceptGp0Word(u32 word);
	void drainGp0Pipeline(i64 nowCycles);
	void consumeDmaIngress(i64 nowCycles, u32 directImageWords);
	void consumeGp0Fifo(i64 nowCycles);
	bool admitGp0Command(i64 nowCycles, bool barrier);
	void resumeGp0PipelineAfterLoad();
	void synchronizeCommandExecution(i64 nowCycles);
	void copyDrawState(GxGpuDrawState& state) const;
	void rescheduleDeviceService();
	void chargeCommand(i64 commandTicks, i64 commandStartCycle);
	void executeGp0Command(i64 nowCycles);
	void emitPreparedGp0Command(const GxGpuPacket& packet, i64 nowCycles);
	void emitFixedGp0Command(u8 kind, u32 opcode, u32 commandWordCount, i64 nowCycles);
	void beginImageLoadToVram(const GxGpuPacket& packet);
	bool commandBufferDrainRequired() const;
	void writeDrawModeWord(u32 word);
	void updateDrawModeStatusBits();
	void writeMaskBitModeWord(u32 word);
	void writeGpuInfoQuery(u32 word);
	void writeDmaDirectionWord(u32 word);
	u32 gpuStat() const;
	bool gp0IngressOpen() const;
	bool cpuCanWriteGp0() const;
	bool gp0DmaWriteRequested() const;
	void restoreDeviceSignals();
	void resumeGp0Write();
	void publishGp0DmaRequest();
	bool gpuStatInInterleaved480iMode() const;
	int scanoutLine() const;
	void updateScanoutStatusBits();
	void updateSkippedLineParity();
	void updateDisplayModeStatusBits();
	bool gp0WriteReady(MappedBusSignals busSignals);
	static u32 readGp0Thunk(void* context, u32 addr, MappedBusSignals busSignals);
	static void writeGp0PrefixThunk(void*, const u32* words, u32 count);
	static void writeGp0Thunk(void* context, u32 addr, u32 value, MappedBusSignals busSignals);
	static bool gp0WriteReadyThunk(void* context, u32 addr, MappedBusSignals busSignals);
	static bool gp1WriteReadyThunk(void* context, u32 addr, MappedBusSignals busSignals);
	static u32 readStatusThunk(void* context, u32 addr, MappedBusSignals busSignals);
	static void writeGp1Thunk(void* context, u32 addr, u32 value, MappedBusSignals busSignals);
	static u32 readPcrtcThunk(void* context, u32 addr, MappedBusSignals busSignals);
	static void writePcrtcThunk(void* context, u32 addr, u32 value, MappedBusSignals busSignals);
};

} // namespace bmsx
