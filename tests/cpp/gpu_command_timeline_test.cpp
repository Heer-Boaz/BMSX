#include "machine/devices/dma/controller.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/devices/gx/gpu.h"
#include "machine/devices/gx/gpu_command_timing.h"
#include "machine/memory/memory.h"
#include "machine/scheduler/device.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/memory_map.h"
#include "spec/gx/gp0.h"
#include "spec/gx/gp1.h"
#include "spec/gx/pcrtc.h"
#include "support/cartridge_fixture.h"

#include <array>
#include <limits>
#include <stdexcept>
#include <vector>

namespace {
using namespace bmsx;
void require(bool value, const char* message) { if (!value) throw std::runtime_error(message); }
constexpr u32 DmaPacket = DYNAMIC_RAM_BASE + 0x1000u;
constexpr std::array<u32, 12> gouraudTexturedQuad{
	0x3c0000ffu, 0u, 0u, 0x0000ff00u, 8u, 0x01000008u,
	0x00ff0000u, 0x00080000u, 0x00080000u, 0x00ffffffu, 0x00080008u, 0x00080008u,
};
struct Harness {
	std::array<u8, 8> system{};
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace execution;
	CPU cpu;
	DeviceScheduler scheduler;
	DmaController dma;
	GxGpu gpu;
	Harness() : memory(MemoryInit{{system.data(), system.size()}, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes),
		irq(memory), execution(memory), cpu(memory, irq, execution), scheduler(cpu), dma(memory, cpu, irq, scheduler),
		gpu(memory, cpu, irq, scheduler, dma, PSX_MACHINE_SPEC.gxGpuVramBytes) {
		require(cpu.heapAllocator().setFloor(DmaPacket + HEAP_PAGE_SIZE), "GPU timeline DMA uses public static RAM");
		memory.cartridgeController().connect(memory, irq, dma);
		dma.reset(); memory.cartridgeController().reset(); gpu.reset(); irq.reset();
		dma.setTiming(1, 40, 1, 1, 0, 0);
		const u32 mode = gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SMODE1_LOW);
		memory.writeMappedU32LE(mode, memory.readMappedU32LE(mode) | GX_GPU_PCRTC_SMODE1_SINT);
		gpu.onService(0);
	}
	void enqueue(u32 fills) {
		for (u32 i = 0; i < fills; ++i) for (u32 word : {0x020000ffu, 0u, 0x00010001u}) gpu.writeGp0(word);
		gpu.writeGp0(0x1f000000u);
	}
	u32 step() {
		const i64 deadline = scheduler.nextDeadline();
		require(deadline != std::numeric_limits<i64>::max(), "required event is scheduled");
		scheduler.advanceTo(deadline);
		u32 gpuServices = 0u;
		while (scheduler.hasDueTimer()) {
			const auto kind = scheduler.popDueTimer();
			if (kind == DEVICE_SERVICE_GPU) { gpu.onService(deadline); ++gpuServices; }
			else if (kind == DEVICE_SERVICE_DMA) dma.onService(deadline);
			else throw std::runtime_error("unexpected device event");
		}
		return gpuServices;
	}
	void submitDmaCommands(const std::vector<u32>& words, bool setupDrawingArea = true) {
		if (setupDrawingArea) gpu.writeGp0((GX_GPU_GP0_DRAWING_AREA_BOTTOM_RIGHT << 24u) | (255u << 10u) | 255u);
		gpu.writeGp1((GX_GPU_GP1_DMA_DIRECTION << 24u) | GX_GPU_DMA_DIRECTION_CPU_TO_GP0);
		constexpr u32 source = DmaPacket;
		for (u32 i = 0u; i < words.size(); ++i) memory.writeU32(source + 4u * i, words[i]);
		memory.writeMappedU32LE(IO_DMA0_READ_ADDR, source);
		memory.writeMappedU32LE(IO_DMA0_TRANSFER_COUNT, static_cast<u32>(words.size()));
		memory.writeMappedU32LE(IO_DMA0_CONTROL, DMA_ROUTE_TO_GPU);
		memory.writeMappedU32LE(IO_DMA0_TRIGGER, DMA_TRIGGER_START);
		for (u32 i = 0u; i < 8u && memory.readIoU32(IO_DMA0_STATUS) != DMA_STATUS_DONE; ++i) step();
		require(memory.readIoU32(IO_DMA0_STATUS) == DMA_STATUS_DONE, "whole command burst accepted before GPU-only services");
	}
	u32 runToIrq() {
		u32 services = 0u;
		for (u32 i = 0u; i < 128u && (memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u; ++i) services += step();
		require((memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) != 0u, "bounded command stream reaches its IRQ");
		return services;
	}
	void advance(i64 target) {
		while (scheduler.nextDeadline() <= target) {
			const i64 deadline = scheduler.nextDeadline();
			scheduler.advanceTo(deadline);
			while (scheduler.hasDueTimer()) {
				require(scheduler.popDueTimer() == DEVICE_SERVICE_GPU, "only GPU/PCRTC timer expected");
				const auto edge = gpu.onService(deadline) & GX_GPU_SERVICE_RUNTIME_EDGE_MASK;
				if (edge == GX_GPU_PCRTC_RUNTIME_EDGE_VBLANK_BEGIN) gpu.presentReadyFrameOnVblankEdge();
			}
		}
		scheduler.advanceTo(target);
	}
};
void requireSameCommandBuffer(const GxGpuCommandBufferState& actual, const GxGpuCommandBufferState& expected) {
	require(actual.commandCount == expected.commandCount
		&& actual.presentCommandCount == expected.presentCommandCount && actual.wordCount == expected.wordCount,
		"command buffer frontiers match");
	require(actual.words == expected.words && actual.commandKind == expected.commandKind && actual.commandOpcode == expected.commandOpcode
		&& actual.commandWordStart == expected.commandWordStart && actual.commandWordCount == expected.commandWordCount
		&& actual.commandDrawModeWord == expected.commandDrawModeWord
		&& actual.commandVramYAddressExtensionWord == expected.commandVramYAddressExtensionWord
		&& actual.commandTextureWindowWord == expected.commandTextureWindowWord
		&& actual.commandDrawingAreaTopLeftWord == expected.commandDrawingAreaTopLeftWord
		&& actual.commandDrawingAreaBottomRightWord == expected.commandDrawingAreaBottomRightWord
		&& actual.commandDrawingOffsetWord == expected.commandDrawingOffsetWord
		&& actual.commandMaskBitModeWord == expected.commandMaskBitModeWord
		&& actual.commandSkippedLineParity == expected.commandSkippedLineParity,
		"command words and all latched draw state match");
	require(actual.readbackPhase == expected.readbackPhase && actual.readbackFenceCommandCount == expected.readbackFenceCommandCount
		&& actual.readbackX == expected.readbackX && actual.readbackY == expected.readbackY
		&& actual.readbackVramYAddressExtensionWord == expected.readbackVramYAddressExtensionWord
		&& actual.readbackWidth == expected.readbackWidth && actual.readbackHeight == expected.readbackHeight
		&& actual.readbackPixelCursor == expected.readbackPixelCursor && actual.readbackPixelBytes == expected.readbackPixelBytes,
		"readback state matches");
}
// A 1x1 fill costs 29 cycles, a 1x16 fill 111 and a 1x100 fill 573. The device
// accepts a command while at most 64 cycles of accepted work remain; the GP0
// interrupt and VRAM-to-CPU commands wait for all of it.
void testIrqWaitsForAcceptedWork() {
	Harness h; h.enqueue(4);
	h.advance(115);
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "IRQ is not early");
	h.advance(116);
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) != 0u, "IRQ starts when the four fills are complete");
}
void testCpuFifoWait() {
	Harness h;
	for (u32 word : {0x020000ffu, 0u, 0x00640001u}) h.gpu.writeGp0(word);
	for (u32 i = 0u; i < GX_GPU_COMMAND_FIFO_WORD_CAPACITY; ++i) h.gpu.writeGp0(0xe1000000u);
	require(!h.memory.mappedWriteReady(IO_GX_GPU_GP0), "a full FIFO blocks CPU writes");
	h.advance(508); require(!h.memory.mappedWriteReady(IO_GX_GPU_GP0), "not ready before the window");
	h.advance(509); require(h.memory.mappedWriteReady(IO_GX_GPU_GP0), "CPU admission wakes when a queued word is accepted");
}
void testGp1AndRestore() {
	{
		Harness h; h.enqueue(4); h.scheduler.advanceTo(10);
		h.gpu.readStatus();
		h.gpu.writeGp1((GX_GPU_GP1_GET_GPU_INFO << 24) | 7u);
		h.gpu.writeGp1(GX_GPU_GP1_ACK_INTERRUPT << 24);
		require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "GP1 queries do not execute future IRQ");
		h.runToIrq(); require(h.scheduler.nowCycles() == 116, "IRQ follows query at 116");
	}
	{
		Harness h; h.enqueue(4); h.scheduler.advanceTo(10);
		h.gpu.writeGp1(GX_GPU_GP1_CLEAR_FIFO << 24);
		require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "FIFO reset discards future IRQ");
		h.advance(86); require((h.gpu.readStatus() & GX_GPU_STATUS_GPU_IDLE) == 0u, "accepted fills keep their time");
		h.advance(1000);
		require((h.gpu.readStatus() & GX_GPU_STATUS_GPU_IDLE) != 0u && (h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "the discarded IRQ never starts");
	}
	{
		Harness h; h.enqueue(4); h.scheduler.advanceTo(10);
		const auto gpuState = h.gpu.captureState();
		const auto dmaState = h.dma.captureState();
		Harness restored; restored.scheduler.advanceTo(10);
		restored.dma.restoreState(dmaState, 10); restored.gpu.restoreState(gpuState);
		restored.dma.postLoad(); restored.gpu.synchronizeDmaRequest();
		require(restored.gpu.captureState().gp0FifoWords == gpuState.gp0FifoWords, "restore preserves raw FIFO");
		restored.runToIrq(); require(restored.scheduler.nowCycles() == 116, "restored queue reaches the same IRQ cycle");
	}
}
void testDmaWait() {
	Harness h;
	h.gpu.writeGp1((GX_GPU_GP1_DMA_DIRECTION << 24) | GX_GPU_DMA_DIRECTION_CPU_TO_GP0);
	for (u32 word : {0x020000ffu, 0u, 0x00640001u}) h.gpu.writeGp0(word);
	constexpr u32 source = DmaPacket, count = GX_GPU_DMA_INGRESS_WORD_CAPACITY + 1u;
	for (u32 i = 0; i < count; ++i) h.memory.writeU32(source + 4u * i, 0xe1000000u);
	h.memory.writeMappedU32LE(IO_DMA0_READ_ADDR, source); h.memory.writeMappedU32LE(IO_DMA0_TRANSFER_COUNT, count);
	h.memory.writeMappedU32LE(IO_DMA0_CONTROL, DMA_ROUTE_TO_GPU); h.memory.writeMappedU32LE(IO_DMA0_TRIGGER, DMA_TRIGGER_START);
	h.step();
	require(h.memory.readIoU32(IO_DMA0_STATUS) == DMA_STATUS_BUSY && !h.dma.cpuBusHeld(), "DMA waits for occupied GP0 ingress");
	for (u32 i = 0; i < 300u && h.memory.readIoU32(IO_DMA0_STATUS) == DMA_STATUS_BUSY; ++i) h.step();
	require(h.memory.readIoU32(IO_DMA0_STATUS) == DMA_STATUS_DONE, "DMA tail wakes when ingress frees");
}
void testReadbackTimeline() {
	Harness h;
	for (u32 i = 0; i < 4u; ++i) for (u32 word : {0x020000ffu, 0u, 0x00010001u}) h.gpu.writeGp0(word);
	for (u32 word : {0xc0000000u, 0u, 0x00010001u}) h.gpu.writeGp0(word);
	require(h.gpu.captureState().commandBuffer.readbackPhase == 0u, "readback begins idle");
	h.advance(115);
	require(h.gpu.captureState().commandBuffer.readbackPhase == 0u, "readback not pending early");
	h.advance(116);
	require(h.gpu.captureState().commandBuffer.readbackPhase == 1u, "readback starts when the accepted fills are complete");
}
void testDmaQueuedIrq() {
	Harness h;
	constexpr u32 fills = 84u;
	std::vector<u32> words;
	for (u32 i = 0; i < fills; ++i) words.insert(words.end(), {0x020000ffu, 0u, 0x00010001u});
	words.push_back(0x1f000000u);
	h.submitDmaCommands(words, false);
	const i64 irqCycle = h.scheduler.nowCycles() + fills * 29;
	h.runToIrq();
	require(h.scheduler.nowCycles() == irqCycle, "deep DMA IRQ at exact cycle");
	require(h.gpu.captureState().commandBuffer.commandCount == fills, "every fill is accepted before the IRQ");
}
void testDmaLongPackets() {
	Harness h;
	std::vector<u32> words;
	for (u32 i = 0u; i < 20u; ++i) words.insert(words.end(), gouraudTexturedQuad.begin(), gouraudTexturedQuad.end());
	words.push_back(0x1f000000u);
	h.submitDmaCommands(words);
	h.runToIrq();
	require(h.scheduler.nowCycles() == 7122, "twenty long packets retain exact IRQ cycle 7122");
	words.pop_back();
	require(h.gpu.captureState().commandBuffer.words == words, "all long packet parameters survive ingress");
}
void testDmaHeaderNops() {
	Harness h;
	constexpr std::array<u32, 3> nops{0u, 0x04001234u, 0xe700ffffu};
	std::vector<u32> words, expected;
	for (u32 i = 0u; i < 18u; ++i) {
		words.push_back(nops[i % nops.size()]);
		words.insert(words.end(), gouraudTexturedQuad.begin(), gouraudTexturedQuad.end());
		expected.insert(expected.end(), gouraudTexturedQuad.begin(), gouraudTexturedQuad.end());
	}
	words.push_back(0x1f000000u);
	h.submitDmaCommands(words);
	const i64 dmaDoneCycle = h.scheduler.nowCycles();
	h.runToIrq();
	require(h.scheduler.nowCycles() == dmaDoneCycle + 18 * 330, "header NOPs do not add command time");
	require(h.gpu.captureState().commandBuffer.words == expected, "NOP-like parameters remain packet data while header NOPs are skipped");
}
void testDmaReset() {
	Harness h;
	std::vector<u32> words;
	for (u32 i = 0u; i < 20u; ++i) words.insert(words.end(), gouraudTexturedQuad.begin(), gouraudTexturedQuad.end());
	words.push_back(0x1f000000u);
	h.submitDmaCommands(words);
	h.scheduler.advanceTo(h.scheduler.nowCycles() + 10);
	h.gpu.writeGp1(GX_GPU_GP1_CLEAR_FIFO << 24u);
	const auto cleared = h.gpu.captureState();
	require(cleared.gp0FifoWords.empty() && cleared.gp0DmaIngressWords.empty(), "FIFO reset clears both raw input queues");
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "reset cannot publish the discarded future IRQ");
	require(cleared.pendingCommandCycles == 320, "the accepted packet keeps its time");
	const i64 resetCycle = h.scheduler.nowCycles();
	h.enqueue(1u);
	h.runToIrq();
	require(h.scheduler.nowCycles() == resetCycle + cleared.pendingCommandCycles + 29, "new work follows the accepted packet");
}
void testDmaRestore() {
	Harness h;
	std::vector<u32> words;
	for (u32 i = 0u; i < 20u; ++i) words.insert(words.end(), gouraudTexturedQuad.begin(), gouraudTexturedQuad.end());
	words.push_back(0x1f000000u);
	h.submitDmaCommands(words);
	h.scheduler.advanceTo(h.scheduler.nowCycles() + 10);
	const i64 cycle = h.scheduler.nowCycles();
	const auto gpuState = h.gpu.captureState();
	const auto dmaState = h.dma.captureState();
	Harness restored; restored.scheduler.advanceTo(cycle);
	restored.dma.restoreState(dmaState, cycle); restored.gpu.restoreState(gpuState);
	restored.dma.postLoad(); restored.gpu.synchronizeDmaRequest();
	const auto restoredState = restored.gpu.captureState();
	require(restoredState.gp0FifoWords == gpuState.gp0FifoWords && restoredState.gp0DmaIngressWords == gpuState.gp0DmaIngressWords
		&& restoredState.pendingCommandCycles == gpuState.pendingCommandCycles, "restore preserves raw FIFO, ingress words and command time");
	restored.runToIrq();
	h.runToIrq();
	require(restored.scheduler.nowCycles() == 7122 && h.scheduler.nowCycles() == 7122, "restored ingress reaches the exact original IRQ edge");
	requireSameCommandBuffer(restored.gpu.captureState().commandBuffer, h.gpu.captureState().commandBuffer);
}
void testZeroTickCommands() {
	Harness h;
	std::vector<u32> words{0x020000ffu, 0u, 0x00010001u};
	for (u32 i = 0u; i < 48u; ++i) words.insert(words.end(), {0x400000ffu, 0x012c012cu, 0x012d012du});
	words.insert(words.end(), gouraudTexturedQuad.begin(), gouraudTexturedQuad.end());
	words.push_back(0x1f000000u);
	h.submitDmaCommands(words);
	const i64 dmaDoneCycle = h.scheduler.nowCycles();
	h.runToIrq();
	require(h.scheduler.nowCycles() == dmaDoneCycle + 29 + 330, "clipped finite lines have zero command ticks");
	words.pop_back();
	require(h.gpu.captureState().commandBuffer.words == words, "zero-tick packets keep their operation words");
}
void testPolyline(bool gouraud) {
	Harness h;
	constexpr u32 segments = 80u;
	constexpr std::array<u32, 4> colors{0x1f000011u, 0x00000022u, 0xe7000033u, 0x04000044u};
	std::vector<u32> words{gouraud ? 0x580000ffu : 0x480000ffu, 0x00080008u};
	for (u32 vertex = 1u; vertex <= segments; ++vertex) {
		if (gouraud) words.push_back(colors[(vertex - 1u) & 3u]);
		words.push_back(gouraud && vertex == 16u ? 0x50005000u : ((vertex & 1u) == 0u ? 0x00080008u : 0x00080018u));
	}
	words.insert(words.end(), {0x50005000u, 0u, 0xe7001234u, 0x1f000000u});
	require(words.size() <= 256u, "complete polyline fits one accepted DMA block");
	h.submitDmaCommands(words);
	const i64 start = h.scheduler.nowCycles();
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "IRQ-shaped colors remain payload");
	h.runToIrq();
	require(h.scheduler.nowCycles() == start + 17 + (segments - 1u) * 9u + (gouraud ? 8 : 0), "polyline IRQ has exact per-segment rounded timing");
	const auto actual = h.gpu.captureState().commandBuffer;
	require(actual.commandCount == segments, "all segments are accepted before the IRQ");
	if (gouraud) {
		require(actual.words[actual.commandWordStart[15] + 3u] == 0x50005000u, "terminator-shaped position remains position data");
		for (u32 segment = 0u; segment < segments; ++segment) {
			require(actual.words[actual.commandWordStart[segment] + 2u] == colors[segment & 3u], "NOP/IRQ-shaped colors are unchanged");
		}
	}
}
void testPolylineRestore() {
	Harness h;
	constexpr u32 segments = 80u;
	std::vector<u32> words{0x480000ffu, 0x00080008u};
	for (u32 vertex = 1u; vertex <= segments; ++vertex) words.push_back((vertex & 1u) == 0u ? 0x00080008u : 0x00080018u);
	words.insert(words.end(), {0x50005000u, 0u, 0xe7001234u, 0x1f000000u});
	h.submitDmaCommands(words);
	const i64 start = h.scheduler.nowCycles();
	h.scheduler.advanceTo(start + 5);
	const auto state = h.gpu.captureState(); const auto dmaState = h.dma.captureState();
	require(state.gp0PolylineOpcode == 0x48u && state.pendingCommandCycles > GX_GPU_COMMAND_RUN_AHEAD_CYCLES,
		"capture retains the open polyline and its accepted segments' time");
	Harness restored; restored.scheduler.advanceTo(start + 5);
	restored.dma.restoreState(dmaState, start + 5); restored.gpu.restoreState(state);
	restored.dma.postLoad(); restored.gpu.synchronizeDmaRequest();
	const auto restoredState = restored.gpu.captureState();
	require(restoredState.gp0FifoWords == state.gp0FifoWords && restoredState.gp0DmaIngressWords == state.gp0DmaIngressWords,
		"restore preserves raw physical queues");
	restored.runToIrq(); h.runToIrq();
	require(restored.scheduler.nowCycles() == start + 17 + (segments - 1u) * 9u && h.scheduler.nowCycles() == restored.scheduler.nowCycles(),
		"restored open polyline reaches exact IRQ");
	requireSameCommandBuffer(restored.gpu.captureState().commandBuffer, h.gpu.captureState().commandBuffer);
}
void testOpenGouraudColorRestore() {
	Harness h;
	for (u32 word : {0xe403fcffu, 0x580000ffu, 0x00080008u, 0x1f000011u, 0x00080018u}) h.gpu.writeGp0(word);
	h.scheduler.advanceTo(18); h.gpu.readStatus();
	const auto open = h.gpu.captureState();
	require(open.gp0PolylineOpcode == 0x58u && open.commandBuffer.commandCount == 1u, "open polyline executes before any terminator");
	h.gpu.writeGp0(0xe7000033u);
	const auto state = h.gpu.captureState(); const auto dmaState = h.dma.captureState();
	require(state.gp0PolylinePayloadPhase == 1u && state.gp0PolylineNextColorWord == 0xe7000033u, "partial continuation color is retained raw");
	Harness restored; restored.scheduler.advanceTo(18);
	restored.dma.restoreState(dmaState, 18); restored.gpu.restoreState(state);
	restored.dma.postLoad(); restored.gpu.synchronizeDmaRequest();
	require(restored.gpu.captureState().gp0PolylineNextColorWord == 0xe7000033u, "restore retains incomplete Gouraud color");
	std::vector<u32> words{0x50005000u};
	for (u32 vertex = 0u; vertex < 40u; ++vertex) {
		words.push_back((vertex & 1u) != 0u ? 0x04000044u : 0x1f000011u);
		words.push_back((vertex & 1u) != 0u ? 0x00080008u : 0x00080018u);
	}
	words.insert(words.end(), {0x50005000u, 0u, 0xe7001234u, 0x1f000000u});
	h.submitDmaCommands(words, false); restored.submitDmaCommands(words, false);
	const i64 start = restored.scheduler.nowCycles();
	require((restored.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "opcode-looking colors do not raise IRQ");
	restored.runToIrq(); h.runToIrq();
	require(restored.scheduler.nowCycles() == start + 13 + 13 + 39 * 9 && h.scheduler.nowCycles() == restored.scheduler.nowCycles(),
		"partial-color restore has exact IRQ timing");
	const auto actual = restored.gpu.captureState().commandBuffer;
	requireSameCommandBuffer(actual, h.gpu.captureState().commandBuffer);
	require(actual.words[actual.commandWordStart[1] + 2u] == 0xe7000033u
		&& actual.words[actual.commandWordStart[1] + 3u] == 0x50005000u, "saved color and terminator-shaped position remain raw payload");
}
void testPolylineGp1AppliesToLaterSegments() {
	Harness h;
	constexpr u32 segments = 40u;
	std::vector<u32> words{0x480000ffu, 0x00080008u};
	for (u32 vertex = 1u; vertex <= segments; ++vertex) words.push_back((vertex & 1u) == 0u ? 0x00080008u : 0x00080018u);
	words.insert(words.end(), {0x50005000u, 0u, 0xe7001234u, 0x1f000000u});
	h.submitDmaCommands(words);
	h.scheduler.advanceTo(h.scheduler.nowCycles() + 1);
	const size_t accepted = h.gpu.captureState().commandBuffer.commandCount;
	require(accepted != 0u && accepted < segments, "only the segments inside the run-ahead window are accepted");
	h.gpu.writeGp1((GX_GPU_GP1_VRAM_Y_ADDRESS_EXTENSION << 24u) | 1u);
	h.runToIrq();
	const auto actual = h.gpu.captureState().commandBuffer;
	require(actual.commandVramYAddressExtensionWord.size() == segments, "every segment has its own draw-state latch");
	for (u32 segment = 0u; segment < segments; ++segment) require(actual.commandVramYAddressExtensionWord[segment] == (segment < accepted ? 0u : 1u),
		"accepted segments keep the old Y gate; later segments latch the new one");
}
void testPolylineReadbackAndBackendDrain(bool drain) {
	Harness h;
	constexpr u32 segments = 20u;
	std::vector<u32> words{0x480000ffu, 0x00080008u};
	for (u32 vertex = 1u; vertex <= segments; ++vertex) words.push_back((vertex & 1u) == 0u ? 0x00080008u : 0x00080018u);
	words.insert(words.end(), {0x50005000u, 0xc0000000u, 0x00080008u, 0x00010001u, 0x1f000000u});
	if (drain) h.gpu.setBackendSubmissionCommandLimit(3u);
	h.submitDmaCommands(words);
	const i64 start = h.scheduler.nowCycles();
	u32 drains = 0u;
	size_t retired = 0u;
	for (u32 event = 0u; event < 64u; ++event) {
		if (h.gpu.backendCommandDrainPending()) {
			++drains;
			retired += h.gpu.captureState().commandBuffer.commandCount;
			h.gpu.retirePublishedCommands(); h.gpu.completePublishedCommands();
		}
		if (h.gpu.captureState().commandBuffer.readbackPhase != 0u) break;
		h.step();
	}
	if (drain) require(drains >= 2u, "backend retires accepted prefixes while the polyline is open");
	require(h.scheduler.nowCycles() == start + 17 + (segments - 1u) * 9u, "readback starts at exact polyline completion");
	const auto state = h.gpu.captureState();
	require(state.commandBuffer.readbackPhase == GX_GPU_READBACK_PENDING
		&& state.commandBuffer.readbackFenceCommandCount == state.commandBuffer.commandCount
		&& retired + state.commandBuffer.commandCount == segments + 1u, "C0 becomes pending behind every segment");
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "pending readback prevents later IRQ");
}
void testBackendSubmissionLimit() {
	Harness h;
	h.gpu.setBackendSubmissionCommandLimit(3u);
	h.enqueue(4u);
	require(h.gpu.backendCommandDrainPending(), "three accepted commands establish the host submission boundary");
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "submission does not publish the future IRQ");
	h.gpu.retirePublishedCommands();
	h.gpu.completePublishedCommands();
	h.runToIrq();
	require(h.scheduler.nowCycles() == 116, "the queued IRQ keeps its logical start after prefix publication and retirement");
}
void testGp1YGate() {
	Harness h;
	auto initial = h.gpu.captureState();
	initial.drawingAreaBottomRightWord = (1023u << 10) | 1023u;
	h.gpu.restoreState(initial);
	// The 111-cycle fill keeps the following commands outside the window until cycle 47.
	for (u32 word : {0x020000ffu, 0u, 0x00100001u, 0x600000ffu, 512u << 16u, 0x00020004u,
		0x0200ff00u, 0u, 0x00010001u, 0x1f000000u}) h.memory.writeMappedU32LE(IO_GX_GPU_GP0, word);
	h.advance(10);
	h.gpu.writeGp1((GX_GPU_GP1_VRAM_Y_ADDRESS_EXTENSION << 24) | 1u);
	require(h.gpu.captureState().commandBuffer.commandVramYAddressExtensionWord[0] == 0u, "accepted fill retains old Y gate");
	h.advance(151); require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) == 0u, "Y-adjusted IRQ not early");
	h.advance(152); require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) != 0u, "Y-adjusted IRQ starts at 152");
	const auto state = h.gpu.captureState();
	require(state.commandBuffer.commandVramYAddressExtensionWord.size() == 3u
		&& state.commandBuffer.commandVramYAddressExtensionWord[1] == 1u
		&& state.commandBuffer.commandVramYAddressExtensionWord[2] == 1u, "queued commands latch updated Y gate");
}
void testPcrtcCsrKeepsAcceptedWork() {
	for (const u32 action : {GX_GPU_PCRTC_CSR_FLUSH, GX_GPU_PCRTC_CSR_RESET}) {
		for (const i64 cycle : {10, 59, 70}) {
			Harness h;
			for (const u32 word : {0x020000ffu, 0u, 0x00010001u, 0xe1000123u, 0x0200ff00u, 0u, 0x00010001u}) {
				h.memory.writeMappedU32LE(IO_GX_GPU_GP0, word);
			}
			h.advance(cycle);
			h.memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_CSR_LOW), action);
			const auto actual = h.gpu.captureState();
			require(actual.commandBuffer.commandCount == 2u, "CSR action retains accepted commands");
			require(actual.pendingCommandCycles == (cycle < 59 ? 59 - cycle : 0), "accepted commands retain their time");
			require(actual.drawModeWord == (action == GX_GPU_PCRTC_CSR_FLUSH ? 0x123u : 0u), "the accepted environment survives a flush and is cleared by a reset");
			require(actual.gp0FifoWords.empty() && actual.gp0DmaIngressWords.empty(), "only future input is discarded");
			h.advance(70);
			require(h.gpu.captureState().pendingCommandCycles == 0 && (h.gpu.readStatus() & GX_GPU_STATUS_GPU_IDLE) != 0u,
				"retained drawing completes after its original interval");
		}
	}
}
void testPcrtcFieldEdge() {
	Harness h;
	auto initial = h.gpu.captureState(); initial.drawingAreaBottomRightWord = (1023u << 10) | 1023u; h.gpu.restoreState(initial);
	h.gpu.setTiming(1000000, 0);
	const u32 mode = gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SMODE1_LOW);
	h.memory.writeMappedU32LE(mode, h.memory.readMappedU32LE(mode) & ~GX_GPU_PCRTC_SMODE1_SINT);
	h.memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SMODE2_LOW), GX_GPU_PCRTC_SMODE2_INT);
	const u32 syncv = gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SYNCV_LOW);
	h.memory.writeMappedU32LE(syncv, (h.memory.readMappedU32LE(syncv) & ~0x3ffu) | 5u);
	h.gpu.onService(0); h.gpu.writeGp1((GX_GPU_GP1_DISPLAY_MODE << 24) | 0x24u);
	for (u32 word : {0x020000ffu, 0u, 0x01ff03ffu, 0x600000ffu, 0u, 0x00050004u, 0x1f000000u}) h.memory.writeMappedU32LE(IO_GX_GPU_GP0, word);
	h.advance(40000);
	const auto state = h.gpu.captureState();
	require(state.commandBuffer.commandSkippedLineParity.size() >= 2u
		&& state.commandBuffer.commandSkippedLineParity[0] != state.commandBuffer.commandSkippedLineParity[1], "PCRTC field edge updates future packet only");
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GPU) != 0u, "IRQ follows updated packet timing");
}
}
int main() {
	testIrqWaitsForAcceptedWork(); testCpuFifoWait(); testGp1AndRestore(); testDmaWait(); testReadbackTimeline();
	testDmaQueuedIrq(); testDmaLongPackets(); testDmaHeaderNops(); testDmaReset(); testDmaRestore(); testZeroTickCommands();
	testPolyline(false); testPolyline(true); testPolylineRestore(); testOpenGouraudColorRestore();
	testPolylineGp1AppliesToLaterSegments(); testPolylineReadbackAndBackendDrain(false); testPolylineReadbackAndBackendDrain(true);
	testBackendSubmissionLimit(); testGp1YGate(); testPcrtcCsrKeepsAcceptedWork(); testPcrtcFieldEdge();
}
