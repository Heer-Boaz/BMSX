#include "machine/devices/gx/gpu.h"

#include "common/compiler.h"

#include "spec/bmsx/io.h"
#include "spec/gx/gp1.h"
#include "spec/gx/pcrtc.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/devices/gx/gpu_command_timing.h"
#include "machine/devices/gx/vram_power_on.h"
#include "machine/memory/memory.h"
#include "machine/scheduler/device.h"

#include <algorithm>

namespace bmsx {

namespace {

constexpr u32 GX_GPU_STATUS_SKIP_ACTIVE_FIELD_MASK = GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE | GX_GPU_DRAW_MODE_DRAW_TO_DISPLAYED_FIELD;
constexpr u32 GX_GPU_STATUS_SKIP_ACTIVE_FIELD_WORD = GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE;

} // namespace

GxGpu::GxGpu(
	Memory& memory,
	CPU& cpu,
	IrqController& irq,
	DeviceScheduler& scheduler,
	DmaController& dmaController,
	u32 vramByteCount)
	: m_cpu(cpu)
	, m_irq(irq)
	, m_scheduler(scheduler)
	, m_dmaController(dmaController)
	, m_commandBuffer(dmaController)
	, m_vramSnapshotBytes(vramByteCount)
	, m_deviceOutput(
		m_commandBuffer,
		m_commandBuffer.readback,
		m_pcrtc.presentWords(),
		m_pcrtc.timing,
		m_pcrtc.scanout,
		m_vramSnapshotBytes) {
	m_dmaController.connectGpu(*this);
	memory.mapIoRead(IO_GX_GPU_GP0, this, &GxGpu::readGp0Thunk);
	memory.mapIoWrite(IO_GX_GPU_GP0, this, &GxGpu::writeGp0Thunk, IoWriteStorage::Device);
	memory.mapIoWriteReady(IO_GX_GPU_GP0, &GxGpu::gp0WriteReadyThunk);
	memory.mapIoDmaWritePrefix(IO_GX_GPU_GP0, &GxGpu::writeGp0PrefixThunk);
	memory.mapIoRead(IO_GX_GPU_GP1, this, &GxGpu::readStatusThunk);
	memory.mapIoWrite(IO_GX_GPU_GP1, this, &GxGpu::writeGp1Thunk, IoWriteStorage::Device);
	memory.mapIoWriteReady(IO_GX_GPU_GP1, &GxGpu::gp1WriteReadyThunk);
	for (u32 index = 0u; index < GX_GPU_PCRTC_WORD_COUNT; index += 1u) {
		const u32 address = gxGpuPcrtcRegisterAddress(index);
		memory.mapIoRead(address, this, &GxGpu::readPcrtcThunk);
		memory.mapIoWrite(address, this, &GxGpu::writePcrtcThunk);
	}
}

void GxGpu::reset() {
	m_pcrtc.reset(m_scheduler.currentNowCycles());
	m_pcrtcTimingPublicationPending = true;
	m_vramYAddressExtensionWord = 0u;
	m_gpuReadWord = 0u;
	m_commandBuffer.reset(m_backendSubmissionPending);
	// A system reset discards ingress now, but the renderer still owns
	// previously submitted VRAM accesses until it acknowledges the fence.
	m_vramPowerOnPending = m_backendSubmissionPending;
	if (!m_vramPowerOnPending) powerOnVram();
	clearGp0CommandState();
	m_scanoutInterlacedField = 0u;
	m_scanoutInterlacedDisplayField = 0u;
	m_scanoutActiveLineLsb = 0u;
	resetGpuRegisters();
	latchPresentationRegisters();
	m_pcrtcPresentationPending = true;
	m_lastFrameCommitted = false;
	m_vramPresentationPending = false;
	m_supervisorQuiesceRequested = false;
	m_supervisorIngressQuiesceRequested = false;
	m_supervisorIngressStopped = false;
	clearRegisterContext(m_userContext);
	clearIngressContext(m_userIngressContext);
	rescheduleDeviceService();
}

void GxGpu::clearRegisterContext(GxGpuRegisterContextState& context) {
	context = GxGpuRegisterContextState{};
}

void GxGpu::storeLiveRegisterContext(GxGpuRegisterContextState& context) const {
	context.gp0Word = m_gp0Word;
	context.gp1Word = m_gp1Word;
	context.displayModeWord = m_displayModeWord;
	context.statusWord = gpuStat();
	context.gpuReadWord = m_gpuReadWord;
	context.drawModeWord = m_drawModeWord;
	context.textureWindowWord = m_textureWindowWord;
	context.drawingAreaTopLeftWord = m_drawingAreaTopLeftWord;
	context.drawingAreaBottomRightWord = m_drawingAreaBottomRightWord;
	context.drawingOffsetWord = m_drawingOffsetWord;
	context.maskBitModeWord = m_maskBitModeWord;
	context.displayStartWord = m_displayStartWord;
	context.horizontalDisplayRangeWord = m_horizontalDisplayRangeWord;
	context.verticalDisplayRangeWord = m_verticalDisplayRangeWord;
	context.vramYAddressExtensionWord = m_vramYAddressExtensionWord;
	context.presentStatusWord = m_presentStatusWord;
	context.presentDisplayModeWord = m_presentDisplayModeWord;
	context.presentDisplayStartWord = m_presentDisplayStartWord;
	context.presentVramYAddressExtensionWord = m_presentVramYAddressExtensionWord;
	context.presentHorizontalDisplayRangeWord = m_presentHorizontalDisplayRangeWord;
	context.presentVerticalDisplayRangeWord = m_presentVerticalDisplayRangeWord;
	m_pcrtc.captureContext(context.pcrtcRegisterWords, context.pcrtcPresentWords);
	context.vramPresentationPending = m_vramPresentationPending;
}

void GxGpu::loadLiveRegisterContext(const GxGpuRegisterContextState& context) {
	m_commandBuffer.readback.setDmaReadEnabled(false);
	m_gp0Word = context.gp0Word;
	m_gp1Word = context.gp1Word;
	m_displayModeWord = context.displayModeWord;
	m_statusWord = context.statusWord;
	m_gpuReadWord = context.gpuReadWord;
	m_drawModeWord = context.drawModeWord;
	m_textureWindowWord = context.textureWindowWord;
	m_drawingAreaTopLeftWord = context.drawingAreaTopLeftWord;
	m_drawingAreaBottomRightWord = context.drawingAreaBottomRightWord;
	m_drawingOffsetWord = context.drawingOffsetWord;
	m_maskBitModeWord = context.maskBitModeWord;
	m_displayStartWord = context.displayStartWord;
	m_horizontalDisplayRangeWord = context.horizontalDisplayRangeWord;
	m_verticalDisplayRangeWord = context.verticalDisplayRangeWord;
	m_vramYAddressExtensionWord = context.vramYAddressExtensionWord;
	m_presentStatusWord = context.presentStatusWord;
	m_presentDisplayModeWord = context.presentDisplayModeWord;
	m_presentDisplayStartWord = context.presentDisplayStartWord;
	m_presentVramYAddressExtensionWord = context.presentVramYAddressExtensionWord;
	m_presentHorizontalDisplayRangeWord = context.presentHorizontalDisplayRangeWord;
	m_presentVerticalDisplayRangeWord = context.presentVerticalDisplayRangeWord;
	m_pcrtc.restoreContext(
		context.pcrtcRegisterWords,
		context.pcrtcPresentWords);
	m_vramPresentationPending = context.vramPresentationPending;
	restoreDeviceSignals();
}

void GxGpu::clearIngressContext(GxGpuIngressContextBank& context) {
	context.gp0CommandTargetWordCount = 0u;
	context.gp0CommandWordCount = 0u;
	context.gp0IngressPhase = GX_GPU_GP0_INGRESS_COMMAND;
	context.gp0IngressWordsRemaining = 0u;
	context.gp0IngressPolylineWordsPerVertex = 0u;
	context.gp0IngressPolylinePayloadPhase = 0u;
	context.gp0ImageLoadWordsRemaining = 0u;
	context.gp0ImageLoadCommandWordStart = 0u;
	context.gp0ImageLoadCommandWordCount = 0u;
	context.gp0ImageLoadCommandOpcode = 0u;
	context.gp0ImageLoadVramYAddressExtensionWord = 0u;
	context.gp0PolylinePayloadPhase = 0u;
	context.gp0PolylineOpcode = 0u;
	context.gp0PolylineColorWord = 0u;
	context.gp0PolylinePositionWord = 0u;
	context.gp0PolylineNextColorWord = 0u;
	context.commandBufferWordCount = 0u;
	context.gp0Fifo.reset();
	context.gp0DmaIngress.reset();
	context.readback.clear();
}

void GxGpu::storeLiveIngressContext(GxGpuIngressContextBank& context) {
	context.gp0CommandTargetWordCount = m_gp0CommandTargetWordCount;
	context.gp0CommandWordCount = m_gp0CommandWordCount;
	std::copy(m_executionPacket.words.begin(), m_executionPacket.words.begin() + static_cast<std::ptrdiff_t>(m_gp0CommandWordCount), context.gp0CommandWords.begin());
	context.gp0IngressPhase = m_gp0Ingress.phase;
	context.gp0IngressWordsRemaining = m_gp0Ingress.wordsRemaining;
	context.gp0IngressPolylineWordsPerVertex = m_gp0Ingress.polylineWordsPerVertex;
	context.gp0IngressPolylinePayloadPhase = m_gp0Ingress.polylinePayloadPhase;
	context.gp0ImageLoadWordsRemaining = m_gp0ImageLoadWordsRemaining;
	context.gp0ImageLoadCommandWordStart = m_gp0ImageLoadCommandWordCount != 0u
		? m_gp0ImageLoadCommandWordStart - m_commandBuffer.wordHead : 0u;
	context.gp0ImageLoadCommandWordCount = m_gp0ImageLoadCommandWordCount;
	context.gp0ImageLoadCommandOpcode = m_gp0ImageLoadCommandOpcode;
	context.gp0ImageLoadVramYAddressExtensionWord = m_gp0ImageLoadVramYAddressExtensionWord;
	context.gp0PolylinePayloadPhase = m_gp0PolylinePayloadPhase;
	context.gp0PolylineOpcode = m_gp0PolylineOpcode;
	context.gp0PolylineColorWord = m_gp0PolylineColorWord;
	context.gp0PolylinePositionWord = m_gp0PolylinePositionWord;
	context.gp0PolylineNextColorWord = m_gp0PolylineNextColorWord;
	context.commandBufferWordCount = m_commandBuffer.wordCount;
	std::copy_n(m_commandBuffer.words.begin() + static_cast<std::ptrdiff_t>(m_commandBuffer.wordHead),
		m_commandBuffer.wordCount, context.commandBufferWords.begin());
	std::swap(m_gp0Fifo, context.gp0Fifo);
	std::swap(m_gp0DmaIngress, context.gp0DmaIngress);
	m_commandBuffer.readback.swapContext(context.readback);
}

void GxGpu::loadLiveIngressContext(GxGpuIngressContextBank& context) {
	m_gp0CommandWordCount = context.gp0CommandWordCount;
	m_gp0CommandTargetWordCount = context.gp0CommandTargetWordCount;
	std::copy(context.gp0CommandWords.begin(), context.gp0CommandWords.begin() + static_cast<std::ptrdiff_t>(context.gp0CommandWordCount), m_executionPacket.words.begin());
	m_gp0Ingress.phase = context.gp0IngressPhase;
	m_gp0Ingress.wordsRemaining = context.gp0IngressWordsRemaining;
	m_gp0Ingress.polylineWordsPerVertex = context.gp0IngressPolylineWordsPerVertex;
	m_gp0Ingress.polylinePayloadPhase = context.gp0IngressPolylinePayloadPhase;
	m_gp0ImageLoadWordsRemaining = context.gp0ImageLoadWordsRemaining;
	m_gp0ImageLoadCommandWordStart = context.gp0ImageLoadCommandWordStart;
	m_gp0ImageLoadCommandWordCount = context.gp0ImageLoadCommandWordCount;
	m_gp0ImageLoadCommandOpcode = context.gp0ImageLoadCommandOpcode;
	m_gp0ImageLoadVramYAddressExtensionWord = context.gp0ImageLoadVramYAddressExtensionWord;
	m_gp0PolylinePayloadPhase = context.gp0PolylinePayloadPhase;
	m_gp0PolylineOpcode = context.gp0PolylineOpcode;
	m_gp0PolylineColorWord = context.gp0PolylineColorWord;
	m_gp0PolylinePositionWord = context.gp0PolylinePositionWord;
	m_gp0PolylineNextColorWord = context.gp0PolylineNextColorWord;
	m_commandBuffer.wordHead = 0u;
	m_commandBuffer.wordCount = context.commandBufferWordCount;
	std::copy(context.commandBufferWords.begin(), context.commandBufferWords.begin() + static_cast<std::ptrdiff_t>(context.commandBufferWordCount), m_commandBuffer.words.begin());
	std::swap(m_gp0Fifo, context.gp0Fifo);
	std::swap(m_gp0DmaIngress, context.gp0DmaIngress);
	m_commandBuffer.readback.swapContext(context.readback);
}

GxGpuIngressContextState GxGpu::captureIngressContext(const GxGpuIngressContextBank& context) const {
	GxGpuIngressContextState state;
	state.gp0CommandTargetWordCount = context.gp0CommandTargetWordCount;
	state.gp0CommandWords.assign(context.gp0CommandWords.begin(), context.gp0CommandWords.begin() + static_cast<std::ptrdiff_t>(context.gp0CommandWordCount));
	state.gp0IngressPhase = context.gp0IngressPhase;
	state.gp0IngressWordsRemaining = context.gp0IngressWordsRemaining;
	state.gp0IngressPolylineWordsPerVertex = context.gp0IngressPolylineWordsPerVertex;
	state.gp0IngressPolylinePayloadPhase = context.gp0IngressPolylinePayloadPhase;
	state.gp0ImageLoadWordsRemaining = context.gp0ImageLoadWordsRemaining;
	state.gp0ImageLoadCommandWordStart = context.gp0ImageLoadCommandWordStart;
	state.gp0ImageLoadCommandWordCount = context.gp0ImageLoadCommandWordCount;
	state.gp0ImageLoadCommandOpcode = context.gp0ImageLoadCommandOpcode;
	state.gp0ImageLoadVramYAddressExtensionWord = context.gp0ImageLoadVramYAddressExtensionWord;
	state.gp0PolylinePayloadPhase = context.gp0PolylinePayloadPhase;
	state.gp0PolylineOpcode = context.gp0PolylineOpcode;
	state.gp0PolylineColorWord = context.gp0PolylineColorWord;
	state.gp0PolylinePositionWord = context.gp0PolylinePositionWord;
	state.gp0PolylineNextColorWord = context.gp0PolylineNextColorWord;
	state.commandBufferWords.assign(context.commandBufferWords.begin(), context.commandBufferWords.begin() + static_cast<std::ptrdiff_t>(context.commandBufferWordCount));
	state.gp0FifoWords = context.gp0Fifo.captureWords();
	state.gp0DmaIngressWords = context.gp0DmaIngress.captureWords();
	state.readbackPhase = context.readback.phase;
	state.readbackFenceCommandCount = context.readback.fenceCommandCount;
	state.readbackX = context.readback.x;
	state.readbackY = context.readback.y;
	state.readbackVramYAddressExtensionWord = context.readback.vramYAddressExtensionWord;
	state.readbackWidth = context.readback.width;
	state.readbackHeight = context.readback.height;
	state.readbackPixelCursor = context.readback.pixelCursor;
	return state;
}

void GxGpu::restoreIngressContext(GxGpuIngressContextBank& context, const GxGpuIngressContextState& state) {
	context.gp0CommandTargetWordCount = state.gp0CommandTargetWordCount;
	context.gp0CommandWordCount = state.gp0CommandWords.size();
	std::copy(state.gp0CommandWords.begin(), state.gp0CommandWords.end(), context.gp0CommandWords.begin());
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
	context.commandBufferWordCount = state.commandBufferWords.size();
	std::copy(state.commandBufferWords.begin(), state.commandBufferWords.end(), context.commandBufferWords.begin());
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

void GxGpu::resetTransientContext() {
	m_gp0Fifo.reset();
	m_gp0DmaIngress.reset();
	m_commandBuffer.reset(m_backendSubmissionPending);
	clearGp0CommandState();
	m_gpuReadWord = 0u;
	m_vramYAddressExtensionWord = 0u;
	m_scanoutInterlacedField = 0u;
	m_scanoutInterlacedDisplayField = 0u;
	m_scanoutActiveLineLsb = 0u;
	resetGpuRegisters();
	latchPresentationRegisters();
	m_lastFrameCommitted = false;
	m_vramPresentationPending = false;
}

void GxGpu::latchPresentationRegisters() {
	m_presentStatusWord = gpuStat();
	m_presentDisplayModeWord = m_displayModeWord;
	m_presentDisplayStartWord = m_displayStartWord;
	m_presentVramYAddressExtensionWord = m_vramYAddressExtensionWord;
	m_presentHorizontalDisplayRangeWord = m_horizontalDisplayRangeWord;
	m_presentVerticalDisplayRangeWord = m_verticalDisplayRangeWord;
}

void GxGpu::resetGpuRegisters() {
	m_gp0Word = 0u;
	m_gp1Word = 0u;
	m_displayModeWord = GX_GPU_RESET_DISPLAY_MODE_WORD;
	m_statusWord = GX_GPU_STATUS_RESET_WORD;
	m_commandBuffer.readback.setDmaReadEnabled(false);
	m_drawModeWord = 0u;
	m_textureWindowWord = 0u;
	m_drawingAreaTopLeftWord = 0u;
	m_drawingAreaBottomRightWord = 0u;
	m_drawingOffsetWord = 0u;
	m_maskBitModeWord = 0u;
	m_displayStartWord = 0u;
	m_horizontalDisplayRangeWord = GX_GPU_RESET_HORIZONTAL_DISPLAY_RANGE_WORD;
	m_verticalDisplayRangeWord = GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD;
	updateDisplayModeStatusBits();
	resumeGp0Write();
	publishGp0DmaRequest();
}

GxGpuState GxGpu::captureState() {
	const i64 nowCycles = m_scheduler.currentNowCycles();
	synchronizeCommandExecution(nowCycles);
	GxGpuState state;
	state.gp0Word = m_gp0Word;
	state.gp1Word = m_gp1Word;
	state.displayModeWord = m_displayModeWord;
	state.statusWord = gpuStat();
	state.gp0CommandWordCount = m_gp0CommandWordCount;
	state.gp0CommandTargetWordCount = m_gp0CommandTargetWordCount;
	state.gp0CommandWords.assign(m_executionPacket.words.begin(), m_executionPacket.words.begin() + static_cast<std::ptrdiff_t>(m_gp0CommandWordCount));
	state.gp0FifoWords = m_gp0Fifo.captureWords();
	state.gp0DmaIngressWords = m_gp0DmaIngress.captureWords();
	state.gp0IngressPhase = m_gp0Ingress.phase;
	state.gp0IngressWordsRemaining = m_gp0Ingress.wordsRemaining;
	state.gp0IngressPolylineWordsPerVertex = m_gp0Ingress.polylineWordsPerVertex;
	state.gp0IngressPolylinePayloadPhase = m_gp0Ingress.polylinePayloadPhase;
	state.pendingCommandCycles = std::max<i64>(m_busyUntilCycle - nowCycles, 0);
	state.gp0ImageLoadWordsRemaining = m_gp0ImageLoadWordsRemaining;
	state.gp0ImageLoadCommandWordStart = m_gp0ImageLoadCommandWordCount != 0u
		? m_gp0ImageLoadCommandWordStart - m_commandBuffer.wordHead : 0u;
	state.gp0ImageLoadCommandWordCount = m_gp0ImageLoadCommandWordCount;
	state.gp0ImageLoadCommandOpcode = m_gp0ImageLoadCommandOpcode;
	state.gp0ImageLoadVramYAddressExtensionWord = m_gp0ImageLoadVramYAddressExtensionWord;
	state.gp0PolylinePayloadPhase = m_gp0PolylinePayloadPhase;
	state.gp0PolylineOpcode = m_gp0PolylineOpcode;
	state.gp0PolylineColorWord = m_gp0PolylineColorWord;
	state.gp0PolylinePositionWord = m_gp0PolylinePositionWord;
	state.gp0PolylineNextColorWord = m_gp0PolylineNextColorWord;
	state.gpuReadWord = m_gpuReadWord;
	state.drawModeWord = m_drawModeWord;
	state.textureWindowWord = m_textureWindowWord;
	state.drawingAreaTopLeftWord = m_drawingAreaTopLeftWord;
	state.drawingAreaBottomRightWord = m_drawingAreaBottomRightWord;
	state.drawingOffsetWord = m_drawingOffsetWord;
	state.maskBitModeWord = m_maskBitModeWord;
	state.displayStartWord = m_displayStartWord;
	state.horizontalDisplayRangeWord = m_horizontalDisplayRangeWord;
	state.verticalDisplayRangeWord = m_verticalDisplayRangeWord;
	state.vramYAddressExtensionWord = m_vramYAddressExtensionWord;
	state.presentStatusWord = m_presentStatusWord;
	state.presentDisplayModeWord = m_presentDisplayModeWord;
	state.presentDisplayStartWord = m_presentDisplayStartWord;
	state.presentVramYAddressExtensionWord = m_presentVramYAddressExtensionWord;
	state.presentHorizontalDisplayRangeWord = m_presentHorizontalDisplayRangeWord;
	state.presentVerticalDisplayRangeWord = m_presentVerticalDisplayRangeWord;
	state.pcrtc = m_pcrtc.captureState(nowCycles);
	state.pcrtcPresentationPending = m_pcrtcPresentationPending;
	state.vramPresentationPending = m_vramPresentationPending;
	state.supervisorQuiesceRequested = m_supervisorQuiesceRequested;
	state.supervisorIngressQuiesceRequested = m_supervisorIngressQuiesceRequested;
	state.supervisorIngressStopped = m_supervisorIngressStopped;
	state.userContext = m_userContext;
	state.userIngressContext = captureIngressContext(m_userIngressContext);
	state.commandBuffer = m_commandBuffer.captureState();
	return state;
}

void GxGpu::restoreState(const GxGpuState& state) {
	m_commandBuffer.readback.setDmaReadEnabled(false);
	m_gp0Word = state.gp0Word;
	m_gp1Word = state.gp1Word;
	m_displayModeWord = state.displayModeWord;
	m_statusWord = state.statusWord;
	m_gp0Fifo.restoreWords(state.gp0FifoWords);
	m_gp0DmaIngress.restoreWords(state.gp0DmaIngressWords);
	m_gp0Ingress.phase = state.gp0IngressPhase;
	m_gp0Ingress.wordsRemaining = state.gp0IngressWordsRemaining;
	m_gp0Ingress.polylineWordsPerVertex = state.gp0IngressPolylineWordsPerVertex;
	m_gp0Ingress.polylinePayloadPhase = state.gp0IngressPolylinePayloadPhase;
	m_gp0CommandWordCount = state.gp0CommandWordCount;
	m_gp0CommandTargetWordCount = state.gp0CommandTargetWordCount;
	for (size_t index = 0u; index < m_gp0CommandWordCount; index += 1u) {
		m_executionPacket.words[index] = state.gp0CommandWords[index];
	}
	m_gp0ImageLoadWordsRemaining = state.gp0ImageLoadWordsRemaining;
	m_gp0ImageLoadCommandWordStart = state.gp0ImageLoadCommandWordStart;
	m_gp0ImageLoadCommandWordCount = state.gp0ImageLoadCommandWordCount;
	m_gp0ImageLoadCommandOpcode = state.gp0ImageLoadCommandOpcode;
	m_gp0ImageLoadVramYAddressExtensionWord = state.gp0ImageLoadVramYAddressExtensionWord;
	m_gp0PolylinePayloadPhase = state.gp0PolylinePayloadPhase;
	m_gp0PolylineOpcode = state.gp0PolylineOpcode;
	m_gp0PolylineColorWord = state.gp0PolylineColorWord;
	m_gp0PolylinePositionWord = state.gp0PolylinePositionWord;
	m_gp0PolylineNextColorWord = state.gp0PolylineNextColorWord;
	m_gpuReadWord = state.gpuReadWord;
	m_drawModeWord = state.drawModeWord;
	m_textureWindowWord = state.textureWindowWord;
	m_drawingAreaTopLeftWord = state.drawingAreaTopLeftWord;
	m_drawingAreaBottomRightWord = state.drawingAreaBottomRightWord;
	m_drawingOffsetWord = state.drawingOffsetWord;
	m_maskBitModeWord = state.maskBitModeWord;
	m_displayStartWord = state.displayStartWord;
	m_horizontalDisplayRangeWord = state.horizontalDisplayRangeWord;
	m_verticalDisplayRangeWord = state.verticalDisplayRangeWord;
	m_vramYAddressExtensionWord = state.vramYAddressExtensionWord;
	m_presentStatusWord = state.presentStatusWord;
	m_presentDisplayModeWord = state.presentDisplayModeWord;
	m_presentDisplayStartWord = state.presentDisplayStartWord;
	m_presentVramYAddressExtensionWord = state.presentVramYAddressExtensionWord;
	m_presentHorizontalDisplayRangeWord = state.presentHorizontalDisplayRangeWord;
	m_presentVerticalDisplayRangeWord = state.presentVerticalDisplayRangeWord;
	m_pcrtc.restoreState(state.pcrtc, m_scheduler.currentNowCycles());
	m_pcrtcPresentationPending = state.pcrtcPresentationPending;
	m_vramPresentationPending = state.vramPresentationPending;
	m_supervisorQuiesceRequested = state.supervisorQuiesceRequested;
	m_supervisorIngressQuiesceRequested = state.supervisorIngressQuiesceRequested;
	m_supervisorIngressStopped = state.supervisorIngressStopped;
	m_userContext = state.userContext;
	restoreIngressContext(m_userIngressContext, state.userIngressContext);
	m_commandBuffer.restoreState(state.commandBuffer);
	m_busyUntilCycle = m_scheduler.currentNowCycles() + state.pendingCommandCycles;
	resumeGp0PipelineAfterLoad();
	rescheduleDeviceService();
	m_lastFrameCommitted = false;
	restoreDeviceSignals();
}

void GxGpu::restoreDeviceSignals() {
	updateScanoutStatusBits();
	resumeGp0Write();
	publishGp0DmaRequest();
	if (((m_statusWord & GX_GPU_STATUS_DMA_DIRECTION_MASK) >> GX_GPU_STATUS_DMA_DIRECTION_SHIFT)
		== GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU) {
		m_commandBuffer.readback.setDmaReadEnabled(true);
	}
}

void GxGpu::beginSupervisorControlQuiesce() {
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	m_supervisorQuiesceRequested = true;
	rescheduleDeviceService();
}

void GxGpu::beginSupervisorQuiesce() {
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	m_supervisorQuiesceRequested = true;
	m_supervisorIngressQuiesceRequested = true;
	rescheduleDeviceService();
	if (!m_dmaController.hasAdmittedWriteBlock(DmaEndpoint::GpuWrite)) {
		m_supervisorIngressStopped = true;
	}
	publishGp0DmaRequest();
	notifySupervisorBoundary();
}

bool GxGpu::supervisorQuiescent() {
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	if (m_supervisorIngressQuiesceRequested
		&& !m_supervisorIngressStopped
		&& !m_dmaController.hasAdmittedWriteBlock(DmaEndpoint::GpuWrite)) {
		m_supervisorIngressStopped = true;
		publishGp0DmaRequest();
	}
	return reachSupervisorFence();
}

// The supervisor sets the program's GP0 stream aside. The lines an image load
// has received go to VRAM first, so the stream holds fewer than two of them.
bool GxGpu::reachSupervisorFence() {
	if (!m_supervisorIngressQuiesceRequested || !m_supervisorIngressStopped) return false;
	const i64 nowCycles = m_scheduler.currentNowCycles();
	emitImageLoadLines(nowCycles);
	return nowCycles >= m_busyUntilCycle
		&& (m_commandBuffer.readback.phase() == GX_GPU_READBACK_IDLE
			|| m_commandBuffer.readback.phase() == GX_GPU_READBACK_READY)
		&& m_commandBuffer.commandCount == 0u
		&& !m_backendSubmissionPending;
}

// USER ingress and unread pixels retain ownership while the transient supervisor runs.
void GxGpu::enterSupervisorContext() {
	updateScanoutStatusBits();
	storeLiveRegisterContext(m_userContext);
	storeLiveIngressContext(m_userIngressContext);
	m_supervisorQuiesceRequested = false;
	m_supervisorIngressQuiesceRequested = false;
	m_supervisorIngressStopped = false;
	resetTransientContext();
	m_pcrtc.enterSupervisorContext(m_userContext.pcrtcPresentWords);
	m_pcrtcPresentationPending = true;
}

// LEAVE tears down supervisor scratch, including its unread readback, then resumes USER.
void GxGpu::leaveSupervisorContext() {
	m_supervisorQuiesceRequested = false;
	m_supervisorIngressQuiesceRequested = false;
	m_supervisorIngressStopped = false;
	resetTransientContext();
	loadLiveIngressContext(m_userIngressContext);
	resumeGp0PipelineAfterLoad();
	loadLiveRegisterContext(m_userContext);
	m_pcrtcPresentationPending = true;
	clearRegisterContext(m_userContext);
	clearIngressContext(m_userIngressContext);
	rescheduleDeviceService();
}

void GxGpu::powerOnVram() {
	initializeGxGpuVramPowerOn(m_vramSnapshotBytes);
	publishVramSnapshotRevision();
	m_vramPowerOnPending = false;
}

void GxGpu::replaceVramSnapshotBytes(std::span<const u8> bytes) {
	std::copy_n(bytes.begin(), m_vramSnapshotBytes.size(), m_vramSnapshotBytes.begin());
	publishVramSnapshotRevision();
	m_vramPresentationPending = true;
}

u64 GxGpu::commitRenderedVramSnapshotBytes(std::span<const u8> bytes, size_t renderedCommandCount) {
	std::copy_n(bytes.begin(), m_vramSnapshotBytes.size(), m_vramSnapshotBytes.begin());
	publishVramSnapshotRevision();
	if (renderedCommandCount != 0u) {
		retireCommandPrefix(renderedCommandCount);
		m_vramPresentationPending = true;
	}
	notifySupervisorBoundary();
	return m_vramSnapshotSerial;
}

void GxGpu::publishVramSnapshotRevision() {
	nextVramSnapshotSerial += 1u;
	m_vramSnapshotSerial = nextVramSnapshotSerial;
}

u32 GxGpu::readGp0(MappedBusSignals busSignals) {
	const i64 nowCycles = m_scheduler.currentNowCycles();
	synchronizeCommandExecution(nowCycles);
	const bool dmaRead = (busSignals & MAPPED_BUS_MASTER_DMA) != 0u;
	if ((dmaRead || !m_dmaController.ownsEndpoint(DmaEndpoint::GpuRead))
		&& m_commandBuffer.readback.phase() == GX_GPU_READBACK_READY) {
		m_gpuReadWord = m_commandBuffer.readback.readWord();
		// Queued words wait for the last word of the transfer.
		if (m_commandBuffer.readback.phase() == GX_GPU_READBACK_IDLE) {
			drainGp0Pipeline(nowCycles);
			rescheduleDeviceService();
		}
	}
	notifySupervisorBoundary();
	return m_gpuReadWord;
}

void GxGpu::writeGp0(u32 word, MappedBusSignals busSignals) {
	const bool dmaWrite = (busSignals & MAPPED_BUS_MASTER_DMA) != 0u;
	const i64 nowCycles = m_scheduler.currentNowCycles();
	synchronizeCommandExecution(nowCycles);
	const i64 previousResume = m_gp0ResumeCycle;
	m_gp0Word = word;
	if (dmaWrite) {
		u32 directImageWords = 0u;
		if (m_gp0DmaImagePrefixWords != 0u) {
			m_commandBuffer.words[m_commandBuffer.wordEnd() + m_gp0DmaImagePrefixWords] = word;
			directImageWords = m_gp0DmaImagePrefixWords + 1u;
			m_gp0DmaImagePrefixWords = 0u;
		} else if (!m_gp0DmaIngress.full()) {
			m_gp0DmaIngress.writeWord(word);
		}
		if ((busSignals & MAPPED_BUS_DMA_BLOCK_END) == 0u) {
			return;
		}
		consumeDmaIngress(nowCycles, directImageWords);
	} else if (m_gp0CommandTargetWordCount != 0u && m_gp0Fifo.empty()) {
		// The decoder has already admitted this packet. With no older word
		// queued, the port feeds the packet latch directly.
		m_gp0Ingress.advance(word);
		m_executionPacket.words[m_gp0CommandWordCount++] = word;
		if (m_gp0CommandWordCount != m_gp0CommandTargetWordCount) return;
		executeGp0Command(nowCycles);
	} else {
		acceptGp0Word(word);
		// Appending behind a timed head cannot change its admission cycle.
		if (previousResume < 0) consumeGp0Fifo(nowCycles);
	}
	if (m_gp0ResumeCycle != previousResume || m_supervisorQuiesceRequested) rescheduleDeviceService();
	if (m_supervisorIngressQuiesceRequested
		&& m_gp0Ingress.phase == GX_GPU_GP0_INGRESS_COMMAND
		&& !m_dmaController.hasAdmittedWriteBlock(DmaEndpoint::GpuWrite)) {
		m_supervisorIngressStopped = true;
	}
	if ((dmaWrite && !m_gp0DmaIngress.empty()) || m_supervisorIngressQuiesceRequested) publishGp0DmaRequest();
	notifySupervisorBoundary();
	// A backend fence raised by a CPU store ends the slice at that store.
	if (backendServiceBlocksMachine()) m_scheduler.requestYieldForEarlierDeadline(nowCycles);
}

// Queued words are examined again by the next service after a load.
void GxGpu::resumeGp0PipelineAfterLoad() {
	m_gp0ResumeCycle = m_gp0Fifo.empty() && m_gp0DmaIngress.empty() ? -1 : m_scheduler.currentNowCycles();
}

Gp0WordAdmission GxGpu::acceptGp0Word(u32 word) {
	const u32 phase = m_gp0Ingress.phase;
	const u32 opcode = word >> GX_GPU_GP0_OPCODE_SHIFT;
	if (phase == GX_GPU_GP0_INGRESS_COMMAND) {
		if (gxGpuGp0OpcodeIsNop(opcode)) {
			return Gp0WordAdmission::Filtered;
		}
	}
	if (m_gp0Fifo.full()) {
		return Gp0WordAdmission::Blocked;
	}
	m_gp0Fifo.writeWord(word);
	m_gp0Ingress.advance(word);
	return Gp0WordAdmission::Queued;
}

// A CPU-only FIFO drain cannot change DMA capacity. A buffered DMA
// block can request the next burst only after its last word drains.
void GxGpu::drainGp0Pipeline(i64 nowCycles) {
	if (m_gp0DmaIngress.empty()) {
		consumeGp0Fifo(nowCycles);
	} else {
		consumeDmaIngress(nowCycles, 0u);
		if (m_gp0DmaIngress.empty()) publishGp0DmaRequest();
	}
	resumeGp0Write();
}

void GxGpu::consumeDmaIngress(i64 nowCycles, u32 directImageWords) {
	if (directImageWords != 0u) {
		m_gp0Ingress.skipPayloadWords(directImageWords);
		commitImageLoadWords(directImageWords, nowCycles);
	}
	while (true) {
		consumeGp0Fifo(nowCycles);
		bool ingressAdvanced = false;
		while (!m_gp0DmaIngress.empty()) {
			if (m_gp0Ingress.phase == GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD) {
				// An empty, runnable execution FIFO consumes payload at this same
				// edge. Keep the counted stream, without copying through each slot.
				const bool consumingImage = m_gp0Fifo.empty() && m_gp0ImageLoadWordsRemaining != 0u
					&& m_commandBuffer.readback.phase() == GX_GPU_READBACK_IDLE;
				const size_t words = std::min({m_gp0DmaIngress.count(),
					consumingImage ? static_cast<size_t>(m_gp0ImageLoadWordsRemaining) : m_gp0Fifo.free(),
					static_cast<size_t>(m_gp0Ingress.wordsRemaining)});
				if (words == 0u) break;
				m_gp0Ingress.skipPayloadWords(static_cast<u32>(words));
				if (consumingImage) consumeImageLoadWords(m_gp0DmaIngress, words, nowCycles);
				else m_gp0DmaIngress.transferWords(m_gp0Fifo, words);
			} else {
				if (acceptGp0Word(m_gp0DmaIngress.peek()) == Gp0WordAdmission::Blocked) break;
				m_gp0DmaIngress.pop();
			}
			ingressAdvanced = true;
		}
		if (!ingressAdvanced) break;
	}
}

u32 GxGpu::onService(i64 nowCycles) {
	bool timingPublished = m_pcrtcTimingPublicationPending;
	m_pcrtcTimingPublicationPending = false;
	const bool resume = m_gp0ResumeCycle >= 0 && nowCycles >= m_gp0ResumeCycle;
	if (resume) drainGp0Pipeline(nowCycles);
	u32 runtimeEdge = GX_GPU_PCRTC_RUNTIME_EDGE_NONE;
	const i64 pcrtcDeadline = m_pcrtc.nextDeadlineCycle();
	if (pcrtcDeadline >= 0 && pcrtcDeadline <= nowCycles) {
		const u32 serviceResult = m_pcrtc.service(nowCycles);
		if ((serviceResult & GX_GPU_PCRTC_SERVICE_IRQ) != 0u) m_irq.raise(IRQ_GX_PCRTC);
		runtimeEdge = serviceResult & GX_GPU_PCRTC_SERVICE_RUNTIME_EDGE_MASK;
		updateScanoutStatusBits();
	}
	rescheduleDeviceService();
	notifySupervisorBoundary();
	if (runtimeEdge == GX_GPU_PCRTC_RUNTIME_EDGE_VBLANK_BEGIN) timingPublished = true;
	return runtimeEdge | (timingPublished ? GX_GPU_SERVICE_TIMING_PUBLISHED : 0u);
}

// A port access can arrive at the cycle of a pending service; the queued
// command it waits for is accepted first.
void GxGpu::synchronizeCommandExecution(i64 nowCycles) {
	if (m_gp0ResumeCycle < 0 || nowCycles < m_gp0ResumeCycle) return;
	drainGp0Pipeline(nowCycles);
	rescheduleDeviceService();
	notifySupervisorBoundary();
}

void GxGpu::copyDrawState(GxGpuDrawState& state) const {
	state.drawModeWord = m_drawModeWord;
	state.vramYAddressExtensionWord = m_vramYAddressExtensionWord;
	state.textureWindowWord = m_textureWindowWord;
	state.drawingAreaTopLeftWord = m_drawingAreaTopLeftWord;
	state.drawingAreaBottomRightWord = m_drawingAreaBottomRightWord;
	state.drawingOffsetWord = m_drawingOffsetWord;
	state.maskBitModeWord = m_maskBitModeWord;
	const u32 interlace = GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE;
	state.skippedLineParity = (m_statusWord & interlace) == interlace
		? static_cast<u8>(m_scanoutActiveLineLsb) : GX_GPU_SKIPPED_LINE_NONE;
}

void GxGpu::rescheduleDeviceService() {
	i64 deadline = m_gp0ResumeCycle;
	// The supervisor fence waits for the accepted work itself.
	if (m_supervisorQuiesceRequested && m_busyUntilCycle > m_scheduler.currentNowCycles()
		&& (deadline < 0 || m_busyUntilCycle < deadline)) {
		deadline = m_busyUntilCycle;
	}
	if (m_pcrtcTimingPublicationPending) {
		deadline = m_scheduler.currentNowCycles();
	} else {
		const i64 pcrtcDeadline = m_pcrtc.nextDeadlineCycle();
		if (pcrtcDeadline >= 0 && (deadline < 0 || pcrtcDeadline < deadline)) {
			deadline = pcrtcDeadline;
		}
	}
	if (deadline >= 0) m_scheduler.scheduleDeviceService(DEVICE_SERVICE_GPU, deadline);
	else m_scheduler.cancelDeviceService(DEVICE_SERVICE_GPU);
}

void GxGpu::setBackendSubmissionCommandLimit(size_t commands) {
	m_backendSubmissionCommandLimit = commands;
}

bool GxGpu::admitGp0Command(i64 nowCycles, bool barrier) {
	const i64 admitCycle = barrier ? m_busyUntilCycle : m_busyUntilCycle - GX_GPU_COMMAND_RUN_AHEAD_CYCLES;
	if (nowCycles >= admitCycle) return true;
	m_gp0ResumeCycle = admitCycle;
	return false;
}

void GxGpu::consumeGp0Fifo(i64 nowCycles) {
	m_gp0ResumeCycle = -1;
	while (m_commandBuffer.readback.phase() == GX_GPU_READBACK_IDLE && !m_gp0Fifo.empty()) {
		if (m_gp0ImageLoadWordsRemaining != 0u) {
			consumeImageLoadWords(m_gp0Fifo, std::min(m_gp0Fifo.count(), static_cast<size_t>(m_gp0ImageLoadWordsRemaining)), nowCycles);
			continue;
		}
		if (m_gp0PolylineOpcode != 0u) {
			if (m_gp0PolylinePayloadPhase == 0u && (m_gp0Fifo.peek() & 0xf000f000u) == 0x50005000u) {
				m_gp0Fifo.pop();
				clearPolylineState();
				continue;
			}
			// Only the word that completes a vertex emits a line.
			if (((m_gp0PolylineOpcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) == 0u || m_gp0PolylinePayloadPhase != 0u)
				&& (commandBufferDrainRequired() || !admitGp0Command(nowCycles, false))) return;
			consumeGp0PolylinePayloadWord(m_gp0Fifo.pop(), nowCycles);
			continue;
		}
		if (m_gp0CommandTargetWordCount == 0u) {
			if (commandBufferDrainRequired()) return;
			const u32 opcode = m_gp0Fifo.peek() >> GX_GPU_GP0_OPCODE_SHIFT;
			if (!admitGp0Command(nowCycles, opcode == GX_GPU_GP0_IRQ_REQUEST
				|| (opcode >= GX_GPU_GP0_VRAM_TO_CPU_FIRST && opcode <= GX_GPU_GP0_VRAM_TO_CPU_LAST))) return;
			m_gp0CommandTargetWordCount = gp0CommandWordCountForOpcode(opcode);
		}
		while (m_gp0CommandWordCount < m_gp0CommandTargetWordCount && !m_gp0Fifo.empty()) {
			m_executionPacket.words[m_gp0CommandWordCount] = m_gp0Fifo.pop();
			m_gp0CommandWordCount += 1u;
		}
		if (m_gp0CommandWordCount != m_gp0CommandTargetWordCount) {
			return;
		}
		executeGp0Command(nowCycles);
	}
}

void GxGpu::chargeCommand(i64 commandTicks, i64 commandStartCycle) {
	if (commandTicks != 0) m_busyUntilCycle = commandStartCycle + ((commandTicks + 1) >> 1u);
}

void GxGpu::executeGp0Command(i64 nowCycles) {
	GxGpuPacket& packet = m_executionPacket;
	copyDrawState(m_projectedDrawState);
	prepareGpuPacket(packet, m_gp0CommandWordCount, m_projectedDrawState);
	const u32 opcode = packet.opcode;
	m_gp0CommandWordCount = 0u;
	m_gp0CommandTargetWordCount = 0u;

	switch (opcode) {
	case GX_GPU_GP0_IRQ_REQUEST:
		if ((m_statusWord & GX_GPU_STATUS_INTERRUPT_REQUEST) == 0u) {
			m_statusWord |= GX_GPU_STATUS_INTERRUPT_REQUEST;
			m_irq.raise(IRQ_GPU);
		}
		chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		break;
	case GX_GPU_GP0_DRAW_MODE:
		writeDrawModeWord(packet.controlWord);
		chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		break;
	case GX_GPU_GP0_TEXTURE_WINDOW:
		m_textureWindowWord = packet.controlWord;
		chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		break;
	case GX_GPU_GP0_DRAWING_AREA_TOP_LEFT:
		m_drawingAreaTopLeftWord = packet.controlWord;
		chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		break;
	case GX_GPU_GP0_DRAWING_AREA_BOTTOM_RIGHT:
		m_drawingAreaBottomRightWord = packet.controlWord;
		chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		break;
	case GX_GPU_GP0_DRAWING_OFFSET:
		m_drawingOffsetWord = packet.controlWord;
		chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		break;
	case GX_GPU_GP0_MASK_BIT:
		writeMaskBitModeWord(packet.controlWord);
		chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		break;
	default:
		if (packet.kind == GX_GPU_COMMAND_DRAW_POLYGON && (opcode & GX_GPU_GP0_RENDER_TEXTURE_BIT) != 0u) {
			writeDrawModeWord(packet.drawState.drawModeWord);
		}
		if (packet.kind == GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
			beginImageLoadToVram(packet);
		} else if (packet.kind == GX_GPU_COMMAND_DRAW_POLYLINE) {
			beginPolylinePayload(packet, nowCycles);
		} else if (packet.kind != 0u) {
			emitPreparedGp0Command(packet, nowCycles);
		} else {
			chargeCommand(packet.ticks, std::max(m_busyUntilCycle, nowCycles));
		}
		break;
	}
}

u32 GxGpu::readStatus() {
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	updateScanoutStatusBits();
	return gpuStat();
}

u32 GxGpu::writeGp1(u32 word) {
	const i64 nowCycles = m_scheduler.currentNowCycles();
	synchronizeCommandExecution(nowCycles);
	m_gp1Word = word;
	const u32 opcode = word >> GX_GPU_GP1_OPCODE_SHIFT;
	switch (opcode) {
	case GX_GPU_GP1_RESET:
		clearGp0Fifo(nowCycles);
		resetGpuRegisters();
		break;
	case GX_GPU_GP1_CLEAR_FIFO:
		clearGp0Fifo(nowCycles);
		resumeGp0Write();
		publishGp0DmaRequest();
		break;
	case GX_GPU_GP1_ACK_INTERRUPT:
		m_statusWord &= ~GX_GPU_STATUS_INTERRUPT_REQUEST;
		break;
	case GX_GPU_GP1_DISPLAY_DISABLE:
		writeDisplayDisableWord(word);
		break;
	case GX_GPU_GP1_DMA_DIRECTION:
		writeDmaDirectionWord(word);
		break;
	case GX_GPU_GP1_DISPLAY_START:
		m_displayStartWord = word & GX_GPU_DISPLAY_START_MASK;
		updateScanoutStatusBits();
		break;
	case GX_GPU_GP1_HORIZONTAL_DISPLAY_RANGE:
		m_horizontalDisplayRangeWord = word & GX_GPU_HORIZONTAL_DISPLAY_RANGE_MASK;
		break;
	case GX_GPU_GP1_VERTICAL_DISPLAY_RANGE:
		m_verticalDisplayRangeWord = word & GX_GPU_VERTICAL_DISPLAY_RANGE_MASK;
		break;
	case GX_GPU_GP1_DISPLAY_MODE:
		writeDisplayModeWord(word & GX_GPU_DISPLAY_MODE_MASK);
		break;
	case GX_GPU_GP1_VRAM_Y_ADDRESS_EXTENSION:
		m_vramYAddressExtensionWord = word & 0x1u;
		updateScanoutStatusBits();
		break;
	case GX_GPU_GP1_GET_GPU_INFO:
		writeGpuInfoQuery(word);
		break;
	default:
		if (opcode >= GX_GPU_GP1_GET_GPU_INFO && opcode <= GX_GPU_GP1_GET_GPU_INFO_LAST) {
			writeGpuInfoQuery(word);
		}
		break;
	}
	return opcode;
}

void GxGpu::writePcrtcRegister(u32 index, u32 word) {
	const i64 nowCycles = m_scheduler.currentNowCycles();
	if (index < GX_GPU_PCRTC_CONFIG_WORD_COUNT) {
		if (m_pcrtc.writeConfigWord(index, word, nowCycles)) {
			m_pcrtcTimingPublicationPending = true;
			rescheduleDeviceService();
		}
		return;
	}
	if (index == GX_GPU_PCRTC_CSR_LOW) {
		synchronizeCommandExecution(nowCycles);
		const u32 actions = m_pcrtc.writeCsr(word, nowCycles);
		if ((actions & GX_GPU_PCRTC_CSR_RESET) != 0u) {
			clearGp0Fifo(nowCycles);
			resetGpuRegisters();
			m_pcrtc.reset(nowCycles);
			m_pcrtcTimingPublicationPending = true;
			latchPresentationRegisters();
			m_pcrtcPresentationPending = true;
		} else if ((actions & GX_GPU_PCRTC_CSR_FLUSH) != 0u) {
			clearGp0Fifo(nowCycles);
			resumeGp0Write();
			publishGp0DmaRequest();
		}
		rescheduleDeviceService();
		return;
	}
	if (index == GX_GPU_PCRTC_IMR_LOW && m_pcrtc.writeImr(word)) {
		m_irq.raise(IRQ_GX_PCRTC);
	}
}

u32 GxGpu::readDisplayModeWord() const {
	return m_displayModeWord;
}

void GxGpu::writeDisplayModeWord(u32 word) {
	m_displayModeWord = word;
	updateDisplayModeStatusBits();
}

void GxGpu::setTiming(i64 cpuHz, i64 nowCycles) {
	if (!m_pcrtc.setCpuHz(cpuHz, nowCycles)) return;
	m_pcrtcTimingPublicationPending = true;
	updateScanoutStatusBits();
	rescheduleDeviceService();
}

u32 GxGpu::readGpuReadWord() const {
	return m_gpuReadWord;
}

const GxGpuDeviceOutput& GxGpu::readDeviceOutput() {
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	updateScanoutStatusBits();
	m_deviceOutput.statusWord = m_presentStatusWord;
	m_deviceOutput.displayModeWord = m_presentDisplayModeWord;
	m_deviceOutput.displayStartWord = m_presentDisplayStartWord;
	m_deviceOutput.vramYAddressExtensionWord = m_presentVramYAddressExtensionWord;
	m_deviceOutput.horizontalDisplayRangeWord = m_presentHorizontalDisplayRangeWord;
	m_deviceOutput.verticalDisplayRangeWord = m_presentVerticalDisplayRangeWord;
	m_deviceOutput.vramSnapshotSerial = m_vramSnapshotSerial;
	return m_deviceOutput;
}

const GxGpuDeviceOutput& GxGpu::readVramCaptureOutput() {
	const GxGpuDeviceOutput& output = readDeviceOutput();
	emitImageLoadLines(m_scheduler.currentNowCycles());
	return output;
}

void GxGpu::presentReadyFrameOnVblankEdge() {
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	updateScanoutStatusBits();
	// A field edge exposes the other retained scanout field even when no GP0 work completed.
	constexpr u32 visibleStatusMask = GX_GPU_STATUS_DISPLAY_DISABLE | GX_GPU_STATUS_INTERLACED_FIELD;
	const u32 visibleStatusWord = m_statusWord & visibleStatusMask;
	const bool pcrtcChanged = m_pcrtc.latchPresentationWords();
	const bool scanoutStateChanged = (m_presentStatusWord & visibleStatusMask) != visibleStatusWord
		|| m_presentDisplayModeWord != m_displayModeWord
		|| m_presentDisplayStartWord != m_displayStartWord
		|| m_presentVramYAddressExtensionWord != m_vramYAddressExtensionWord
		|| m_presentHorizontalDisplayRangeWord != m_horizontalDisplayRangeWord
		|| m_presentVerticalDisplayRangeWord != m_verticalDisplayRangeWord
		|| pcrtcChanged
		|| m_pcrtcPresentationPending;
	latchPresentationRegisters();
	// The picture shows the lines of an image load that is still being received.
	emitImageLoadLines(m_scheduler.currentNowCycles());
	m_commandBuffer.sealCommandsForPresentation();
	m_lastFrameCommitted = m_vramPresentationPending
		|| m_commandBuffer.hasUnretiredPresentCommands()
		|| scanoutStateChanged;
	m_pcrtcPresentationPending = false;
	if (m_presentationObserver.latched != nullptr) {
		m_presentationObserver.latched(m_presentationObserver.context, m_presentStatusWord, m_pcrtc.scanout, m_lastFrameCommitted);
	}
}

void GxGpu::retirePresentedCommands() {
	const size_t retiredCommands = m_commandBuffer.presentCommandCount;
	retireCommandPrefix(retiredCommands);
	m_vramPresentationPending = false;
	notifySupervisorBoundary();
}

void GxGpu::retireExecutedCommands() {
	retireCommandPrefix(m_commandBuffer.commandCount);
	m_vramPresentationPending = true;
	notifySupervisorBoundary();
}

void GxGpu::retireCommandPrefix(size_t retiredCommands) {
	m_commandBuffer.retireCommandsPreservingVram(retiredCommands);
	if (!m_backendSubmissionPending) m_commandBuffer.releaseConsumedSpace();
	drainGp0Pipeline(m_scheduler.currentNowCycles());
	rescheduleDeviceService();
}

void GxGpu::completePublishedCommands() {
	const bool restart = commandBufferDrainRequired() && m_commandBuffer.commandCount == 0u;
	m_backendSubmissionPending = false;
	m_commandBuffer.releaseConsumedSpace();
	if (m_vramPowerOnPending) powerOnVram();
	if (restart) {
		drainGp0Pipeline(m_scheduler.currentNowCycles());
		rescheduleDeviceService();
	}
	notifySupervisorBoundary();
}

u32 GxGpu::readDrawModeWord() const {
	return m_drawModeWord;
}

u32 GxGpu::readTextureWindowWord() const {
	return m_textureWindowWord;
}

u32 GxGpu::readDrawingAreaTopLeftWord() const {
	return m_drawingAreaTopLeftWord;
}

u32 GxGpu::readDrawingAreaBottomRightWord() const {
	return m_drawingAreaBottomRightWord;
}

u32 GxGpu::readDrawingOffsetWord() const {
	return m_drawingOffsetWord;
}

u32 GxGpu::readMaskBitModeWord() const {
	return m_maskBitModeWord;
}

u32 GxGpu::readDisplayStartWord() const {
	return m_displayStartWord;
}

u32 GxGpu::readHorizontalDisplayRangeWord() const {
	return m_horizontalDisplayRangeWord;
}

u32 GxGpu::readVerticalDisplayRangeWord() const {
	return m_verticalDisplayRangeWord;
}

u32 GxGpu::readVramYAddressExtensionWord() const {
	return m_vramYAddressExtensionWord;
}

void GxGpu::writeDisplayDisableWord(u32 word) {
	if ((word & 0x1u) != 0u) {
		m_statusWord |= GX_GPU_STATUS_DISPLAY_DISABLE;
	} else {
		m_statusWord &= ~GX_GPU_STATUS_DISPLAY_DISABLE;
	}
}

void GxGpu::clearGp0CommandState() {
	m_gp0DmaIngress.reset();
	m_gp0Fifo.reset();
	clearGp0IngressState();
	m_busyUntilCycle = 0;
	m_gp0ResumeCycle = -1;
	m_executionPacket.words.fill(0u);
	m_gp0CommandWordCount = 0u;
	m_gp0CommandTargetWordCount = 0u;
	clearImageLoadState();
	clearPolylineState();
	rescheduleDeviceService();
}

void GxGpu::clearGp0Fifo(i64 nowCycles) {
	m_gp0DmaIngress.reset();
	m_gp0Fifo.reset();
	clearGp0IngressState();
	flushImageLoadToVram(nowCycles);
	m_commandBuffer.abortReadbackAndQueuedCommands(m_backendSubmissionPending);
	// Accepted work keeps its time; only the queue is dropped.
	m_gp0ResumeCycle = -1;
	m_executionPacket.words.fill(0u);
	m_gp0CommandWordCount = 0u;
	m_gp0CommandTargetWordCount = 0u;
	clearImageLoadState();
	clearPolylineState();
	rescheduleDeviceService();
}

void GxGpu::clearGp0IngressState() {
	m_gp0Ingress.phase = GX_GPU_GP0_INGRESS_COMMAND;
	m_gp0Ingress.wordsRemaining = 0u;
	m_gp0Ingress.polylineWordsPerVertex = 0u;
	m_gp0Ingress.polylinePayloadPhase = 0u;
}

void GxGpu::clearPolylineState() {
	m_gp0PolylinePayloadPhase = 0u;
	m_gp0PolylineOpcode = 0u;
	m_gp0PolylineColorWord = 0u;
	m_gp0PolylinePositionWord = 0u;
	m_gp0PolylineNextColorWord = 0u;
}

void GxGpu::clearImageLoadState() {
	m_gp0ImageLoadWordsRemaining = 0u;
	m_gp0ImageLoadCommandWordStart = 0u;
	m_gp0ImageLoadCommandWordCount = 0u;
	m_gp0ImageLoadCommandOpcode = 0u;
	m_gp0ImageLoadVramYAddressExtensionWord = 0u;
}

// The last part of an image load carries the price of the whole command.
void GxGpu::finishImageLoadToVram(i64 nowCycles) {
	const i64 commandStartCycle = std::max(m_busyUntilCycle, nowCycles);
	pushImageLoadCommand(m_gp0ImageLoadCommandWordCount, commandStartCycle);
	copyDrawState(m_projectedDrawState);
	chargeCommand(
		gxGpuPacketTicks(GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM, m_gp0ImageLoadCommandOpcode, m_commandBuffer.words.data(),
			m_gp0ImageLoadCommandWordStart, 0u, 1u, 0u, m_projectedDrawState),
		commandStartCycle);
	clearImageLoadState();
}

// The complete lines an image load has received become an upload of their own
// rectangle, and the load continues with the rectangle below it. A part of an
// odd width ends after an even line, where a data word ends too.
void GxGpu::emitImageLoadLines(i64 nowCycles) {
	if (m_gp0ImageLoadCommandWordCount <= 3u) return;
	u32* words = m_commandBuffer.words.data();
	const size_t wordStart = m_gp0ImageLoadCommandWordStart;
	const u32 positionWord = words[wordStart + 1u];
	const u32 sizeWord = words[wordStart + 2u];
	const u32 width = gxGpuTransferWidth(sizeWord);
	u32 lines = ((m_gp0ImageLoadCommandWordCount - 3u) << 1u) / width;
	lines -= lines & width & 1u;
	if (lines == 0u) return;
	const u32 partWordCount = 3u + ((lines * width) >> 1u);
	const u32 heldWords = m_gp0ImageLoadCommandWordCount - partWordCount;
	const size_t nextWordStart = wordStart + partWordCount;
	std::copy_backward(words + nextWordStart, words + nextWordStart + heldWords, words + nextWordStart + 3u + heldWords);
	words[wordStart + 2u] = (sizeWord & 0xffffu) | (lines << 16u);
	pushImageLoadCommand(partWordCount, std::max(m_busyUntilCycle, nowCycles));
	words[nextWordStart] = words[wordStart];
	words[nextWordStart + 1u] = (positionWord & 0xffffu) | (((positionWord >> 16u) + lines) << 16u);
	words[nextWordStart + 2u] = (sizeWord & 0xffffu) | ((gxGpuTransferHeight(sizeWord) - lines) << 16u);
	m_commandBuffer.wordCount += 3u;
	m_gp0ImageLoadCommandWordStart = nextWordStart;
	m_gp0ImageLoadCommandWordCount = 3u + heldWords;
}

void GxGpu::pushImageLoadCommand(u32 commandWordCount, i64 commandStartCycle) {
	const size_t wordStart = m_gp0ImageLoadCommandWordStart;
	m_commandBuffer.pushCommand(
		GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM,
		m_gp0ImageLoadCommandOpcode,
		wordStart,
		commandWordCount,
		m_drawModeWord,
		m_gp0ImageLoadVramYAddressExtensionWord,
		m_textureWindowWord,
		m_drawingAreaTopLeftWord,
		m_drawingAreaBottomRightWord,
		m_drawingOffsetWord,
		m_maskBitModeWord,
		m_skippedLineParity);
	if (m_operationObserver.emitted != nullptr) {
		m_operationObserver.emitted(m_operationObserver.context, m_commandBuffer, m_commandBuffer.commandEnd() - 1u, commandStartCycle,
			std::span<const u32>(m_commandBuffer.words.data() + wordStart, commandWordCount));
	}
}

void GxGpu::flushImageLoadToVram(i64 nowCycles) {
	if (m_gp0ImageLoadCommandWordCount == 0u) {
		return;
	}
	if (m_gp0ImageLoadCommandWordCount > 3u) {
		finishImageLoadToVram(nowCycles);
	} else {
		m_commandBuffer.truncateWords(m_gp0ImageLoadCommandWordStart);
		clearImageLoadState();
	}
}

template <size_t Capacity>
void GxGpu::consumeImageLoadWords(WordFifo<Capacity>& source, size_t words, i64 nowCycles) {
	source.readWords(m_commandBuffer.words.data() + m_commandBuffer.wordEnd(), words);
	commitImageLoadWords(words, nowCycles);
}

void GxGpu::commitImageLoadWords(size_t words, i64 nowCycles) {
	m_commandBuffer.wordCount += words;
	m_gp0ImageLoadCommandWordCount += static_cast<u32>(words);
	m_gp0ImageLoadWordsRemaining -= static_cast<u32>(words);
	if (m_gp0ImageLoadWordsRemaining == 0u) {
		finishImageLoadToVram(nowCycles);
	}
}

void GxGpu::consumeGp0PolylinePayloadWord(u32 word, i64 nowCycles) {
	if ((m_gp0PolylineOpcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) != 0u) {
		if (m_gp0PolylinePayloadPhase == 0u) {
			m_gp0PolylineNextColorWord = word;
			m_gp0PolylinePayloadPhase = 1u;
			return;
		}
		m_executionPacket.words[0] = m_gp0PolylineColorWord;
		m_executionPacket.words[1] = m_gp0PolylinePositionWord;
		m_executionPacket.words[2] = m_gp0PolylineNextColorWord;
		m_executionPacket.words[3] = word;
		emitFixedGp0Command(GX_GPU_COMMAND_DRAW_LINE, m_gp0PolylineOpcode, 4u, nowCycles);
		m_gp0PolylineColorWord = m_gp0PolylineNextColorWord;
		m_gp0PolylinePositionWord = word;
		m_gp0PolylineNextColorWord = 0u;
		m_gp0PolylinePayloadPhase = 0u;
		return;
	}
	m_executionPacket.words[0] = m_gp0PolylineColorWord;
	m_executionPacket.words[1] = m_gp0PolylinePositionWord;
	m_executionPacket.words[2] = word;
	emitFixedGp0Command(GX_GPU_COMMAND_DRAW_LINE, m_gp0PolylineOpcode, 3u, nowCycles);
	m_gp0PolylinePositionWord = word;
}

void GxGpu::beginPolylinePayload(const GxGpuPacket& packet, i64 nowCycles) {
	emitPreparedGp0Command(packet, nowCycles);
	m_gp0PolylineOpcode = packet.opcode;
	m_gp0PolylinePayloadPhase = 0u;
	if ((packet.opcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) != 0u) {
		m_gp0PolylineColorWord = packet.words[2];
		m_gp0PolylinePositionWord = packet.words[3];
	} else {
		m_gp0PolylineColorWord = packet.words[0];
		m_gp0PolylinePositionWord = packet.words[2];
	}
	m_gp0PolylineNextColorWord = 0u;
}

bool GxGpu::commandBufferDrainRequired() const {
	return m_commandBuffer.commandEnd() >= GX_GPU_COMMAND_DRAIN_THRESHOLD
		|| (m_gp0ImageLoadWordsRemaining == 0u
			&& m_commandBuffer.wordEnd() > GX_GPU_COMMAND_WORD_DRAIN_THRESHOLD);
}

void GxGpu::emitPreparedGp0Command(const GxGpuPacket& packet, i64 nowCycles) {
	const i64 commandStartCycle = std::max(m_busyUntilCycle, nowCycles);
	const size_t wordStart = m_commandBuffer.appendWords(packet.words.data(), packet.wordCount);
	m_commandBuffer.pushPreparedCommand(packet, wordStart);
	if (m_operationObserver.emitted != nullptr) {
		m_operationObserver.emitted(m_operationObserver.context, m_commandBuffer, m_commandBuffer.commandEnd() - 1u,
			commandStartCycle, std::span<const u32>(packet.words.data(), packet.wordCount));
	}
	chargeCommand(packet.ticks, commandStartCycle);
}

void GxGpu::emitFixedGp0Command(u8 kind, u32 opcode, u32 commandWordCount, i64 nowCycles) {
	copyDrawState(m_projectedDrawState);
	prepareGpuPacket(m_executionPacket, commandWordCount, m_projectedDrawState, kind, static_cast<u8>(opcode));
	emitPreparedGp0Command(m_executionPacket, nowCycles);
}

void GxGpu::setOperationObserver(GxGpuOperationObserver observer) {
	m_operationObserver = observer;
}

void GxGpu::beginImageLoadToVram(const GxGpuPacket& packet) {
	const u32 sizeWord = packet.words[2];
	const u32 width = gxGpuTransferWidth(sizeWord);
	const u32 height = gxGpuTransferHeight(sizeWord);
	m_gp0ImageLoadWordsRemaining = ((width * height) + 1u) >> 1u;
	m_gp0ImageLoadCommandWordStart = m_commandBuffer.appendWords(packet.words.data(), packet.wordCount);
	m_gp0ImageLoadCommandWordCount = packet.wordCount;
	m_gp0ImageLoadCommandOpcode = packet.opcode;
	m_gp0ImageLoadVramYAddressExtensionWord = m_vramYAddressExtensionWord;
}

void GxGpu::writeDrawModeWord(u32 word) {
	m_drawModeWord = word & GX_GPU_DRAW_MODE_MASK;
	updateDrawModeStatusBits();
}

void GxGpu::updateDrawModeStatusBits() {
	const u32 texturePageYHigh = (m_drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_PAGE_Y_HIGH) != 0u
		? GX_GPU_STATUS_TEXTURE_PAGE_Y_HIGH
		: 0u;
	m_statusWord = (m_statusWord & ~(GX_GPU_DRAW_MODE_GPUSTAT_MASK | GX_GPU_STATUS_TEXTURE_PAGE_Y_HIGH))
		| (m_drawModeWord & GX_GPU_DRAW_MODE_GPUSTAT_MASK)
		| texturePageYHigh;
	updateSkippedLineParity();
}

void GxGpu::writeMaskBitModeWord(u32 word) {
	m_maskBitModeWord = word & GX_GPU_MASK_BIT_MODE_MASK;
	m_statusWord = (m_statusWord & ~((1u << 11u) | (1u << 12u))) | (m_maskBitModeWord << 11u);
}

void GxGpu::writeGpuInfoQuery(u32 word) {
	switch (word & GX_GPU_GP1_GET_GPU_INFO_INDEX_MASK) {
	case 0x02u:
		m_gpuReadWord = m_textureWindowWord;
		break;
	case 0x03u:
		m_gpuReadWord = m_drawingAreaTopLeftWord;
		break;
	case 0x04u:
		m_gpuReadWord = m_drawingAreaBottomRightWord;
		break;
	case 0x05u:
		m_gpuReadWord = m_drawingOffsetWord;
		break;
	case 0x07u:
		m_gpuReadWord = GX_GPU_INFO_GPU_TYPE_V2;
		break;
	case 0x08u:
		m_gpuReadWord = 0u;
		break;
	}
}

void GxGpu::writeDmaDirectionWord(u32 word) {
	const u32 previousDmaDirection = (m_statusWord & GX_GPU_STATUS_DMA_DIRECTION_MASK) >> GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
	const u32 dmaDirection = word & 0x3u;
	if (previousDmaDirection == GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU
		&& dmaDirection != GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU) {
		m_commandBuffer.readback.setDmaReadEnabled(false);
	}
	const u32 dmaDirectionBits = dmaDirection << GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
	m_statusWord = (m_statusWord & ~GX_GPU_STATUS_DMA_DIRECTION_MASK) | dmaDirectionBits;
	publishGp0DmaRequest();
	if (previousDmaDirection != GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU
		&& dmaDirection == GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU) {
		m_commandBuffer.readback.setDmaReadEnabled(true);
	}
}

// Sample idle, ready and DREQ at the read edge, not on every GP0 write.
u32 GxGpu::gpuStat() const {
	u32 status = m_statusWord & ~(GX_GPU_STATUS_COMMAND_STATE_MASK | GX_GPU_STATUS_DMA_DATA_REQUEST);
	const u8 phase = m_commandBuffer.readback.phase();
	if (gp0IngressOpen()) status |= GX_GPU_STATUS_READY_TO_RECEIVE_DMA;
	if (phase == GX_GPU_READBACK_READY) status |= GX_GPU_STATUS_READY_TO_SEND_VRAM;
	const u32 direction = (status & GX_GPU_STATUS_DMA_DIRECTION_MASK) >> GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
	if (gp0DmaWriteRequested() || (direction == GX_GPU_DMA_DIRECTION_GPUREAD_TO_CPU && phase == GX_GPU_READBACK_READY)) {
		status |= GX_GPU_STATUS_DMA_DATA_REQUEST;
	}
	if (phase == GX_GPU_READBACK_IDLE
		&& m_scheduler.currentNowCycles() >= m_busyUntilCycle
		&& m_gp0DmaIngress.empty() && m_gp0Fifo.empty()
		&& m_gp0CommandWordCount == 0u && m_gp0ImageLoadWordsRemaining == 0u && m_gp0PolylineOpcode == 0u) {
		status |= GX_GPU_STATUS_GPU_IDLE;
	}
	return status;
}

bool GxGpu::gp0IngressOpen() const {
	return !m_supervisorIngressStopped && m_gp0DmaIngress.empty();
}

bool GxGpu::cpuCanWriteGp0() const {
	return gp0IngressOpen() && !m_gp0Fifo.full() && !m_dmaController.ownsEndpoint(DmaEndpoint::GpuWrite);
}

bool GxGpu::gp0DmaWriteRequested() const {
	const u32 direction = (m_statusWord & GX_GPU_STATUS_DMA_DIRECTION_MASK) >> GX_GPU_STATUS_DMA_DIRECTION_SHIFT;
	return (direction == GX_GPU_DMA_DIRECTION_FIFO || direction == GX_GPU_DMA_DIRECTION_CPU_TO_GP0) && gp0IngressOpen();
}

void GxGpu::resumeGp0Write() {
	if (m_cpu.isMemoryWriteBlocked() && cpuCanWriteGp0()) m_cpu.resumeMemoryWrite(IO_GX_GPU_GP0);
}

void GxGpu::publishGp0DmaRequest() {
	// DMA reserves a whole ingress buffer, never the free tail of a pending burst.
	const u32 words = gp0DmaWriteRequested() ? GX_GPU_DMA_INGRESS_WORD_CAPACITY : 0u;
	m_dmaController.setEndpointCapacity(DmaEndpoint::GpuWrite, words);
}

bool GxGpu::gpuStatInInterleaved480iMode() const {
	return (m_statusWord & (GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE)) == (GX_GPU_STATUS_VERTICAL_RESOLUTION | GX_GPU_STATUS_VERTICAL_INTERLACE);
}

int GxGpu::scanoutLine() const {
	return static_cast<int>(m_pcrtc.currentHalfLine(m_scheduler.currentNowCycles()) / 2u);
}

void GxGpu::updateScanoutStatusBits() {
	if (!m_pcrtc.timing.running) {
		updateSkippedLineParity();
		return;
	}
	m_scanoutInterlacedField = m_pcrtc.field();
	m_scanoutInterlacedDisplayField = m_scanoutInterlacedField;
	u32 scanoutBits = 0u;
	const u32 displayStartY = gxGpuDisplayStartY(m_displayStartWord, m_vramYAddressExtensionWord);
	if (gpuStatInInterleaved480iMode()) {
		m_scanoutActiveLineLsb = (displayStartY + m_scanoutInterlacedDisplayField) & 1u;
		const u32 displayedField = m_pcrtc.vblankActive() ? 0u : m_scanoutInterlacedDisplayField;
		if (((displayStartY + displayedField) & 1u) != 0u) {
			scanoutBits |= GX_GPU_STATUS_DISPLAY_LINE_LSB;
		}
	} else {
		m_scanoutActiveLineLsb = 0u;
		if (((displayStartY + static_cast<u32>(scanoutLine())) & 1u) != 0u) {
			scanoutBits |= GX_GPU_STATUS_DISPLAY_LINE_LSB;
		}
	}
	if ((m_statusWord & GX_GPU_STATUS_VERTICAL_INTERLACE) == 0u || m_scanoutInterlacedField == 0u) {
		scanoutBits |= GX_GPU_STATUS_INTERLACED_FIELD;
	}
	m_statusWord = (m_statusWord & ~GX_GPU_STATUS_SCANOUT_MASK) | scanoutBits;
	updateSkippedLineParity();
}

void GxGpu::updateSkippedLineParity() {
	m_skippedLineParity = (m_statusWord & GX_GPU_STATUS_SKIP_ACTIVE_FIELD_MASK) == GX_GPU_STATUS_SKIP_ACTIVE_FIELD_WORD
		? static_cast<u8>(m_scanoutActiveLineLsb)
		: GX_GPU_SKIPPED_LINE_NONE;
}

void GxGpu::updateDisplayModeStatusBits() {
	const u32 displayMode = m_displayModeWord;
	const u32 statusDisplayModeBits = ((displayMode & 0x03u) << GX_GPU_STATUS_HORIZONTAL_RESOLUTION_1_SHIFT)
		| ((displayMode & 0x04u) << 17u)
		| ((displayMode & 0x08u) << 17u)
		| ((displayMode & 0x10u) << 17u)
		| ((displayMode & 0x20u) << 17u)
		| ((displayMode & 0x40u) << 10u);
	m_statusWord = (m_statusWord & ~GX_GPU_STATUS_DISPLAY_MODE_MASK) | statusDisplayModeBits;
	updateScanoutStatusBits();
}

bool GxGpu::gp0WriteReady(MappedBusSignals busSignals) {
	if ((busSignals & MAPPED_BUS_MASTER_DMA) != 0u) {
		return !m_supervisorIngressStopped;
	}
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	return cpuCanWriteGp0();
}

void GxGpu::synchronizeDmaRequest() {
	synchronizeCommandExecution(m_scheduler.currentNowCycles());
	resumeGp0Write();
}

void GxGpu::notifySupervisorBoundary() {
	if (reachSupervisorFence()) {
		m_scheduler.scheduleDeviceService(DEVICE_SERVICE_SYSTEM, m_scheduler.currentNowCycles());
	}
}

u32 GxGpu::readGp0Thunk(void* context, u32 addr, MappedBusSignals busSignals) {
	(void)addr;
	GxGpu& gpu = *static_cast<GxGpu*>(context);
	return gpu.readGp0(busSignals);
}

void GxGpu::writeGp0PrefixThunk(void* context, const u32* words, u32 count) {
	auto& gpu = *static_cast<GxGpu*>(context);
	if (gpu.m_supervisorIngressStopped) return;
	gpu.synchronizeCommandExecution(gpu.m_scheduler.currentNowCycles());
	// If both FIFOs are empty and the whole burst continues the runnable
	// image, its final packet can own the payload immediately. Publish it
	// at block end, after the source device has processed the terminal word.
	if (gpu.m_gp0DmaIngress.empty() && gpu.m_gp0Fifo.empty()
		&& gpu.m_gp0Ingress.phase == GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD
		&& gpu.m_gp0Ingress.wordsRemaining > count
		&& gpu.m_gp0ImageLoadWordsRemaining > count
		&& gpu.m_commandBuffer.readback.phase() == GX_GPU_READBACK_IDLE) {
		std::copy_n(words, count, gpu.m_commandBuffer.words.data() + gpu.m_commandBuffer.wordEnd());
		gpu.m_gp0DmaImagePrefixWords = count;
	} else {
		gpu.m_gp0DmaIngress.writeWords(words, std::min<size_t>(count, gpu.m_gp0DmaIngress.free()));
	}
	gpu.m_gp0Word = words[count - 1u];
}

void GxGpu::writeGp0Thunk(void* context, u32 addr, u32 value, MappedBusSignals busSignals) {
	(void)addr;
	GxGpu& gpu = *static_cast<GxGpu*>(context);
	gpu.writeGp0(value, busSignals);
}

bool GxGpu::gp0WriteReadyThunk(void* context, u32 addr, MappedBusSignals busSignals) {
	(void)addr;
	return static_cast<GxGpu*>(context)->gp0WriteReady(busSignals);
}

bool GxGpu::gp1WriteReadyThunk(void* context, u32 addr, MappedBusSignals) {
	(void)addr;
	return !static_cast<GxGpu*>(context)->m_supervisorQuiesceRequested;
}

u32 GxGpu::readStatusThunk(void* context, u32 addr, MappedBusSignals) {
	(void)addr;
	GxGpu& gpu = *static_cast<GxGpu*>(context);
	return gpu.readStatus();
}

void GxGpu::writeGp1Thunk(void* context, u32 addr, u32 value, MappedBusSignals) {
	(void)addr;
	GxGpu& gpu = *static_cast<GxGpu*>(context);
	gpu.writeGp1(value);
}

u32 GxGpu::readPcrtcThunk(void* context, u32 address, MappedBusSignals) {
	const u32 index = address < IO_GX_PCRTC_TIMING_BASE
		? (address - IO_GX_PCRTC_BASE) / IO_WORD_SIZE
		: IO_GX_PCRTC_WORD_COUNT + (address - IO_GX_PCRTC_TIMING_BASE) / IO_WORD_SIZE;
	return static_cast<GxGpu*>(context)->m_pcrtc.readRegisterWord(index);
}

void GxGpu::writePcrtcThunk(void* context, u32 address, u32 value, MappedBusSignals) {
	const u32 index = address < IO_GX_PCRTC_TIMING_BASE
		? (address - IO_GX_PCRTC_BASE) / IO_WORD_SIZE
		: IO_GX_PCRTC_WORD_COUNT + (address - IO_GX_PCRTC_TIMING_BASE) / IO_WORD_SIZE;
	static_cast<GxGpu*>(context)->writePcrtcRegister(index, value);
}

} // namespace bmsx
