#include "audio/output_resampler.h"
#include "common/endian.h"
#include "spec/bmsx/io.h"
#include "spec/gx/pcrtc.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/audio/controller.h"
#include "machine/devices/audio/output.h"
#include "machine/devices/dma/controller.h"
#include "machine/devices/input/contracts.h"
#include "machine/devices/irq/controller.h"
#include "machine/machine.h"
#include "spec/bmsx/memory_map.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "machine/runtime/machine_state.h"
#include "machine/runtime/runtime.h"
#include "machine/save_state.h"
#include "machine/scheduler/budget.h"
#include "machine/scheduler/device.h"
#include "support/cartridge_fixture.h"

#include <array>
#include <cstdint>
#include <stdexcept>
#include <vector>

namespace {

void require(bool condition, const char* message) {
	if (!condition) {
		throw std::runtime_error(message);
	}
}

struct AudioHarness {
	using SystemRom = std::array<bmsx::u8, 4096>;
	SystemRom systemRom;
	std::array<bmsx::u8, 4> cartRom{{0x40u, 0x80u, 0x80u, 0x80u}};
	bmsx::Memory memory;
	bmsx::IrqController irq;
	bmsx::ExecutionAddressSpace executionAddressSpace;
	bmsx::CPU cpu;
	bmsx::DeviceScheduler scheduler;
	bmsx::ApuOutputMixer output;
	bmsx::DmaController dma;
	bmsx::AudioController audio;

	explicit AudioHarness(const SystemRom& rom = {{0xc0u, 0x80u, 0x80u, 0x80u}})
		: systemRom(rom)
		, memory(bmsx::MemoryInit{
			{systemRom.data(), systemRom.size()},
			bmsx::test::cartridge(cartRom)},
			bmsx::PSX_MACHINE_SPEC.ramBytes)
		, irq(memory)
		, executionAddressSpace(memory)
		, cpu(memory, irq, executionAddressSpace)
		, scheduler(cpu)
		, output()
		, dma(memory, cpu, irq, scheduler)
		, audio(memory, cpu, output, dma, irq, scheduler) {
		require(cpu.heapAllocator().setFloor(bmsx::RAM_BASE + bmsx::HEAP_PAGE_SIZE),
			"APU DMA transfer buffers occupy the first static RAM page");
		memory.cartridgeController().connect(memory, irq, dma);
		irq.reset();
		dma.reset();
		memory.cartridgeController().reset();
		audio.reset();
		dma.setTiming(1, 0, 1, 0, 0, 0);
		audio.setTiming(bmsx::APU_SAMPLE_RATE_HZ, 0);
	}
};

using namespace bmsx;

void command(AudioHarness& h, u32 dest, u32 value) {
	h.memory.writeMappedU32LE(IO_APU_MUSIC_DEST, dest);
	h.memory.writeMappedU32LE(IO_APU_MUSIC_DATA, value);
}

void edge(AudioHarness& h, i64 cycle) {
	h.scheduler.advanceTo(cycle);
	h.audio.onService(cycle);
}

void publicationAndReplay() {
	AudioHarness h;
	command(h, 0, 0x81000000);
	command(h, 23, CART_ROM_BASE >> 24);
	command(h, 1, 1);
	command(h, 6, 65536);
	command(h, 9, 4096);
	command(h, 10, 0x40004000);
	command(h, 13, 0x8000);
	command(h, 17, 0xaaff0011);
	command(h, 19, 44100);
	command(h, 0x8000, 1);
	h.memory.writeMappedU32LE(IO_APU_IRQ_ENABLE, 1);
	edge(h, 1);
	require(h.output.outputRing.queuedFrames() == 0, "no preceding DAC pair on edge zero");
	require((h.memory.readIoU32(IO_APU_MUSIC_COUNT) & 65535) == 10, "taken prefix still occupies its slots");
	require(h.memory.readIoU32(IO_APU_END_MASK) == 0, "END waits for publication");
	const auto saved = h.audio.captureState();
	for (int pass = 0; pass < 2; ++pass) {
		if (pass) {
			h.scheduler.setNowCycles(1);
			h.audio.restoreState(saved, 1);
		}
		edge(h, 2);
		require(h.output.outputRing.readFramePacked() == 0xc000c000, "signed DAC pair from direct cart bytes");
		require(h.memory.readIoU32(IO_APU_MUSIC_COUNT) == 256u << 16, "prefix freed at publication");
		require(h.memory.readIoU32(IO_APU_END_MASK) == 1 && h.memory.readIoU32(IO_APU_END_TIME) == 0, "edge zero natural end");
		require(h.memory.readIoU32(IO_APU_END_TAG) == 0xaaff0011, "slot tag");
		h.memory.writeMappedU32LE(IO_APU_END_MASK, 1);
		require(h.memory.readIoU32(IO_APU_END_MASK) == 1, "same cycle END dominates W1C");
		edge(h, 3);
		h.irq.acknowledge(IRQ_APU);
		require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_APU) != 0, "IRQ resampled until mask cleared");
		h.memory.writeMappedU32LE(IO_APU_END_MASK, 1);
		h.irq.acknowledge(IRQ_APU);
		require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_APU) == 0, "cleared END releases level");
	}
}

void endInterruptAfterSustain() {
	AudioHarness h;
	command(h, 0, 0x81000000);
	command(h, 1, 300);
	command(h, 6, 65536);
	command(h, 13, 32768);
	command(h, 19, 44100);
	command(h, 0x8000, 1);
	h.memory.writeMappedU32LE(IO_APU_IRQ_ENABLE, 1);
	edge(h, 1);
	edge(h, 2);
	h.scheduler.advanceTo(40);
	require(!h.scheduler.hasDueTimer(), "stable sustain needs no intermediate service");
	require(h.memory.readMappedU32LE(IO_APU_POS) == 39, "position read synchronizes inside the block");
	h.memory.writeMappedU32LE(IO_APU_IRQ_ENABLE, 1 | 8);
	h.memory.writeMappedU32LE(IO_APU_LIVE_TIME, 75);
	h.memory.writeMappedU32LE(IO_APU_LIVE_DEST, 9);
	h.memory.writeMappedU32LE(IO_APU_LIVE_DATA, 4096);
	while (h.scheduler.nextDeadline() <= 76) edge(h, h.scheduler.nextDeadline());
	require(!(h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_APU), "queue IRQ waits for publication");
	require(h.scheduler.nextDeadline() == 77, "timed command shortens the service interval");
	edge(h, 77);
	require(h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_APU, "live queue low IRQ");
	edge(h, 78);
	h.memory.writeMappedU32LE(IO_APU_IRQ_PENDING, 8);
	h.irq.acknowledge(IRQ_APU);
	while (h.scheduler.nextDeadline() <= 300) edge(h, h.scheduler.nextDeadline());
	require(!(h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_APU), "no interrupt before END publication");
	require(h.scheduler.nextDeadline() == 301, "service on END publication edge");
	edge(h, 301);
	require((h.memory.readIoU32(IO_IRQ_FLAGS) & IRQ_APU) && h.memory.readIoU32(IO_APU_END_TIME) == 299,
		"END interrupt and final sample timestamp");
}

void mixerGrantBoundaries() {
	AudioHarness::SystemRom rom;
	for (u32 i = 0; i < rom.size(); ++i) rom[i] = u8(i * 83 + i / 3);
	AudioHarness single(rom), batch(rom);
	for (auto* h : {&single, &batch}) {
		for (u32 slot = 0; slot < 2; ++slot) {
			const auto d = slot << 5;
			command(*h, d, slot ? 0xcb000000 : 0xc9000000);
			command(*h, d + 1, slot ? 2048 : 8192);
			command(*h, d + 3, 5);
			command(*h, d + 4, slot ? 193 : 4093);
			command(*h, d + 6, slot ? 0x13013 : 8 * 65536);
			command(*h, d + 9, 512);
			command(*h, d + 10, 0xc0004000);
			command(*h, d + 11, 0x30001800);
			command(*h, d + 13, 32768);
			command(*h, d + 14, 0x12003000);
			command(*h, d + 15, 0xf0000800);
			command(*h, d + 19, slot ? 32000 : 44100);
			command(*h, d + 21, 2048);
			command(*h, d + 23, slot ? 32 : 128);
		}
		command(*h, 0x4001, 0x20002000);
		command(*h, 0x4002, 0x30003000);
		command(*h, 0x4005, 1536);
		command(*h, 0x4006, 3072);
		command(*h, 0x4008, 0x00030005);
		command(*h, 0x400f, 0x4000);
		command(*h, 0x4010, 3);
		command(*h, 0x8000, 3);
		h->memory.writeMappedU32LE(IO_APU_MUSIC_TIME, 143);
		command(*h, 6, 65536);
		command(*h, 19, 8000); // several output frames share each BADP tap
		command(*h, 9, 0x80000000); // wide products and cancellation
		command(*h, 20, 146);
		command(*h, 0x8007, 1); // gain rewrite at 214 must not move the fade end
		h->memory.writeMappedU32LE(IO_APU_LIVE_TIME, 214);
		h->memory.writeMappedU32LE(IO_APU_LIVE_DEST, 9);
		h->memory.writeMappedU32LE(IO_APU_LIVE_DATA, 4096);
		h->memory.writeMappedU32LE(IO_APU_ALARM, 251);
	}
	for (i64 n = 1; n <= 300; ++n) edge(single, n);
	edge(batch, 300);
	require(batch.output.outputRing.queuedFrames() == 299, "one DAC latch remains unpublished");
	for (int n = 0; n < 299; ++n)
		require(single.output.outputRing.readFramePacked() == batch.output.outputRing.readFramePacked(), "stereo mix differs across grants");
	const auto a = single.audio.captureState();
	const auto b = batch.audio.captureState();
	require(a.registers == b.registers && a.dac == b.dac && a.sampleRam == b.sampleRam, "pending DAC, FX or IRQ differs");
	require((b.registers[9] & 16) && b.registers[25] == 0, "alarm and both command deadlines");
	require((b.registers[15] & 1) && b.voices[0].endTime == 288, "fade includes its last contribution before END");
	for (int i = 0; i < 2; ++i) {
		const auto& x = a.voices[i];
		const auto& y = b.voices[i];
		require(x.publishedPos == y.publishedPos && x.publishedFrac == y.publishedFrac
			&& x.position == y.position && x.remainder == y.remainder && x.decoder == y.decoder
			&& x.gain == y.gain && x.fadeError == y.fadeError && x.fadeLeft == y.fadeLeft
			&& x.nextCode == y.nextCode && x.z1 == y.z1 && x.z2 == y.z2, "voice phase, history or publication differs");
	}
}

void gainRampBlockWidth() {
	// Held PCM value -32768. The first block starts within the narrow
	// mix bound but crosses it as the ramp rises.
	const AudioHarness::SystemRom rom{{0u, 0x80u, 0x80u, 0x80u}};
	AudioHarness single(rom), batch(rom);
	for (auto* h : {&single, &batch}) {
		command(*h, 0, 0x83000000);
		command(*h, 1, 2);
		command(*h, 10, 0x40004000);
		command(*h, 13, 32768);
		command(*h, 18, 131072);
		command(*h, 20, 128);
		command(*h, 0x8000, 1);
		command(*h, 0x8008, 1);
	}
	for (i64 n = 1; n <= 130; ++n) edge(single, n);
	edge(batch, 130);
	for (int n = 0; n < 129; ++n) {
		const auto frame = single.output.outputRing.readFramePacked();
		require(frame == batch.output.outputRing.readFramePacked(), "growing gain must not overflow a narrow block");
		if (n >= 4) require(frame == 0x80008000u, "negative saturation through the end of the ramp");
	}
	const auto s = batch.audio.captureState();
	require(s.active == 1 && s.voices[0].gain == 131072 && !s.voices[0].fadeLeft, "ramp holds its target");
}

void idleBlockBoundaries() {
	AudioHarness single, batch;
	for (auto* h : {&single, &batch}) {
		h->memory.writeMappedU32LE(IO_APU_ALARM, 150);
		h->memory.writeMappedU32LE(IO_APU_MUSIC_TIME, 161);
		command(*h, 0, 0x81000000); // system ROM byte 0xc0: unsigned PCM8, +16384
		command(*h, 1, 1);
		command(*h, 6, 65536);
		command(*h, 9, 4096);
		command(*h, 10, 0x40004000);
		command(*h, 11, 0x4000);
		command(*h, 13, 32768);
		command(*h, 19, 44100);
		command(*h, 0x4001, 0x40004000);
		command(*h, 0x4005, 37 << 10);
		command(*h, 0x4006, 37 << 10);
		command(*h, 0x4010, 1);
		command(*h, 0x8000, 1);
		h->memory.writeMappedU32LE(IO_APU_LIVE_TIME, 235);
		h->memory.writeMappedU32LE(IO_APU_LIVE_DEST, 0x4010);
		h->memory.writeMappedU32LE(IO_APU_LIVE_DATA, 0);
	}
	for (i64 n = 1; n <= 400; ++n) edge(single, n);
	edge(batch, 400);
	const auto a = single.audio.captureState();
	const auto b = batch.audio.captureState();
	require(a.registers == b.registers && a.sampleRam == b.sampleRam && a.dac == b.dac, "idle grants change no device results");
	require((b.registers[9] & 16) && b.registers[25] == 0 && b.voices[0].endTime == 161, "idle spans stop at alarms and commands");
	require(batch.output.outputRing.queuedFrames() == 399 && batch.output.outputRing.firstFrameSequence() == 0, "idle DAC keeps its publication edge");
	for (int n = 0; n < 399; ++n) {
		const auto frame = batch.output.outputRing.readFramePacked();
		require(frame == single.output.outputRing.readFramePacked(), "effect tail differs across grants");
		require(frame == (n == 161 || n == 198 ? 0x40004000u : 0u), "one impulse and its delayed return");
	}
}

void fifoBoundaries() {
	AudioHarness h;
	for (u32 i = 0; i < 257; ++i) command(h, 0xc000, i);
	require(h.memory.readIoU32(IO_APU_DROP_COUNT) == 1, "full drops just the overflowing record");
	edge(h, 1);
	require(h.memory.readIoU32(IO_APU_MUSIC_COUNT) == 256, "no premature capacity");
	edge(h, 2);
	require(h.memory.readIoU32(IO_APU_MUSIC_COUNT) == ((48u << 16) | 208u), "48 record limit");
	h.memory.writeMappedU32LE(IO_APU_MUSIC_PURGE, 1);
	command(h, 0xc000, 55);
	edge(h, 3);
	require((h.memory.readIoU32(IO_APU_MUSIC_COUNT) & 65535) == 1, "purge excludes pushes after write boundary");
	require(h.memory.readIoU32(IO_APU_LATE_COUNT) == 48, "late records counted once");
}

void voiceCommandPublication() {
	AudioHarness h;
	constexpr u32 slot = 31, bit = 1u << slot;
	command(h, slot * 32, 0x8c000000);
	command(h, slot * 32 + 1, 1);
	command(h, slot * 32 + 4, 1);
	command(h, slot * 32 + 6, 65536);
	for (u32 i = 4; i < 48; ++i) command(h, 0xc000, i);
	command(h, 0x8000, bit); // Record 49 is due at zero but won't fit on that edge.
	h.memory.writeMappedU32LE(IO_APU_MUSIC_TIME, 4);
	command(h, 0x8003, bit);
	h.memory.writeMappedU32LE(IO_APU_MUSIC_TIME, 200);
	command(h, 0x8000, 1);

	edge(h, 1);
	edge(h, 2);
	require((h.memory.readIoU32(IO_APU_MUSIC_COUNT) & 65535) == 3, "ON not published yet");
	require(h.memory.readIoU32(IO_APU_ACTIVE_MASK) == 0, "time passed without a visible start");
	edge(h, 3);
	require((h.memory.readIoU32(IO_APU_MUSIC_COUNT) & 65535) == 2, "ON retired");
	require(h.memory.readIoU32(IO_APU_ACTIVE_MASK) == bit, "ON and ACTIVE published together");
	require(h.memory.readIoU32(IO_APU_LATE_COUNT) == 1, "only the start missed its edge");
	edge(h, 4);
	edge(h, 5);
	require((h.memory.readIoU32(IO_APU_MUSIC_COUNT) & 65535) == 2, "KILL still occupies its slot");
	require(h.memory.readIoU32(IO_APU_ACTIVE_MASK) == bit, "KILL not yet published");
	edge(h, 6);
	require((h.memory.readIoU32(IO_APU_MUSIC_COUNT) & 65535) == 1, "only unrelated future work remains");
	require(h.memory.readIoU32(IO_APU_ACTIVE_MASK) == 0, "KILL and inactivity published together");
	require(h.memory.readIoU32(IO_APU_END_MASK) == 0, "KILL is not natural completion");
}

void transferPublication() {
	AudioHarness h;
	h.memory.writeMappedU32LE(IO_APU_TRANSFER_ADDRESS, 0xffffc);
	h.memory.writeMappedU32LE(IO_APU_XFER_COUNT, 25);
	h.memory.writeMappedU32LE(IO_APU_TRANSFER_CONTROL, 1);
	for (u32 i = 1; i <= 25; ++i) h.memory.writeMappedU32LE(IO_APU_TRANSFER_DATA, i);
	edge(h, 1);
	const auto saved = h.audio.captureState();
	require(readLE32(saved.sampleRam.data() + 0xffffc) == 0, "RAM unchanged until next edge");
	require(saved.transfer.reserved == 24 && saved.transfer.remaining == 1, "24 words admitted");
	h.memory.writeMappedU32LE(IO_APU_TRANSFER_CONTROL, 0);
	edge(h, 2);
	const auto stopped = h.audio.captureState();
	require(readLE32(stopped.sampleRam.data() + 0xffffc) == 1 && readLE32(stopped.sampleRam.data()) == 2, "STOP publishes taken writes across wrap");
	require(readLE32(stopped.sampleRam.data() + 92) == 0 && stopped.transfer.count == 0, "STOP discards tail");
	h.audio.restoreState(saved, 2);
	edge(h, 4);
	const auto done = h.audio.captureState();
	require(readLE32(done.sampleRam.data() + 92) == 25 && done.registers[29] == 1, "restored transfer commits once");
}

class SilentInputSource final : public bmsx::InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(
		bmsx::InputControllerSnapshot&,
		bmsx::InputControllerSampleContext) override {
	}

	auto supervisorRequestLineHigh() const -> bool override {
		return false;
	}

	void applyInputControllerVibrationEffect(bmsx::i32, bmsx::f64, bmsx::f64) override {
	}
};

struct AudioMachineHarness {
	std::array<bmsx::u8, 1> emptyRom{{0}};
	bmsx::Memory memory;
	SilentInputSource input;
	bmsx::Machine machine;

	explicit AudioMachineHarness(bmsx::i64 cpuHz = bmsx::APU_SAMPLE_RATE_HZ)
		: memory(
			bmsx::MemoryInit{{emptyRom.data(), 0u}, std::nullopt},
			bmsx::PSX_MACHINE_SPEC.ramBytes)
		, machine(memory, input, bmsx::PSX_MACHINE_SPEC) {
		machine.resetDevices();
		const bmsx::u32 smode1Address = bmsx::gxGpuPcrtcRegisterAddress(bmsx::GX_GPU_PCRTC_SMODE1_LOW);
		memory.writeMappedU32LE(smode1Address, memory.readMappedU32LE(smode1Address) | bmsx::GX_GPU_PCRTC_SMODE1_SINT);
		machine.gxGpu.onService(0);
		machine.audioController.setTiming(cpuHz, 0);
	}
};

void testOutputRingExposesUnsignedHardwareWords() {
	bmsx::ApuOutputRing ring;
	const std::array<bmsx::i16, 2> frame{{0x1234, static_cast<bmsx::i16>(-0x8000)}};
	ring.write(frame.data(), 1u, 0);
	require(ring.readFramePacked() == 0x80001234u, "output ring should expose one unsigned packed stereo word");
}


void playPulse(Memory& memory, u32 hz) {
	const auto write = [&](u32 dest, u32 value) {
		memory.writeMappedU32LE(IO_APU_MUSIC_DEST, dest);
		memory.writeMappedU32LE(IO_APU_MUSIC_DATA, value);
	};
	memory.writeMappedU32LE(IO_APU_MUSIC_TIME, memory.readIoU32(IO_APU_SAMPLE_SEQUENCE));
	write(0, 0x8c000000);
	write(1, 1);
	write(4, 1);
	write(6, 65536);
	write(9, 4096);
	write(10, 0x40004000);
	write(13, 0x8000);
	write(16, 0x08000000);
	write(19, hz);
	write(0x8000, 1);
}

void testSilentOutputDoesNotSplitPalGrant() {
	AudioHarness harness;
	constexpr bmsx::i64 palFrames = bmsx::APU_SAMPLE_RATE_HZ / 50u;
	harness.scheduler.advanceTo(palFrames);
	require(!harness.scheduler.hasDueTimer(), "silence does not create a mixer-batch deadline");
	const auto& output = harness.audio.synchronizeOutput();
	require(output.firstFrameSequence() == 0 && output.queuedFrames() == palFrames - 1,
		"the host receives all published samples without an intermediate CPU grant");
}

void testRuntimeClockResetAndRestorePreserveApuTimebase() {
	std::array<bmsx::u8, 1> emptyRom{{0}};
	bmsx::MachineModelSpec machineModel = bmsx::PSX_MACHINE_SPEC;
	machineModel.cpuFreqHz = 5'000'000;
	SilentInputSource input;
	bmsx::Runtime runtime(
		bmsx::RuntimeOptions{
			{emptyRom.data(), 0u},
			std::nullopt,
			machineModel,
		},
		input
	);
	auto& machine = runtime.machine;
	playPulse(machine.memory, static_cast<u32>(runtime.timing.cpuHz));
	machine.audioController.onService(0);

	machine.scheduler.advanceTo(100'000);
	machine.audioController.onService(100'000);
	machine.audioOutput.outputRing.clear();
	runtime.vblank.reset(runtime);
	require(machine.scheduler.nowCycles() == 100'000, "VBLANK reset should preserve the monotonic device clock");
	machine.scheduler.advanceTo(100'114);
	machine.audioController.onService(100'114);
	require(machine.audioOutput.outputRing.queuedFrames() == 1u, "APU should continue from the retained device clock after VBLANK reset");

	const bmsx::RuntimeMachineState state = bmsx::captureRuntimeMachineState(runtime);
	machine.scheduler.advanceTo(200'000);
	machine.audioController.onService(200'000);
	machine.audioOutput.outputRing.clear();
	bmsx::applyRuntimeMachineState(runtime, state);
	require(machine.scheduler.nowCycles() == 100'114, "runtime restore should restore the captured device clock");
	require(machine.audioOutput.outputRing.queuedFrames() == 0u, "runtime restore should not restore host presentation audio");
	machine.scheduler.advanceTo(100'228);
	machine.audioController.onService(100'228);
	require(machine.audioOutput.outputRing.queuedFrames() == 1u, "restored APU should resume on the captured clock phase");

	runtime.resetHardwareState();
	require(machine.scheduler.nowCycles() == 0, "hardware reset should reset the machine clock");
	require(machine.audioOutput.outputRing.queuedFrames() == 0u, "hardware reset should clear APU presentation audio");
}

void testResamplerChunkContinuityAndUnderrun() {
	std::array<bmsx::i16, 128> source{};
	for (size_t frame = 0u; frame < source.size() / 2u; frame += 1u) {
		source[frame * 2u] = static_cast<bmsx::i16>(static_cast<int>(frame) * 13 - 12000);
		source[frame * 2u + 1u] = static_cast<bmsx::i16>(12000 - static_cast<int>(frame) * 7);
	}
	bmsx::ApuOutputRing splitRing;
	bmsx::ApuOutputRing batchRing;
	splitRing.write(source.data(), source.size() / 2u, 0);
	batchRing.write(source.data(), source.size() / 2u, 0);
	bmsx::AudioOutputResampler split;
	bmsx::AudioOutputResampler batch;
	std::array<bmsx::i16, 34> splitFirst{};
	std::array<bmsx::i16, 86> splitSecond{};
	std::array<bmsx::i16, 120> batched{};
	require(split.pull(splitRing, splitFirst.data(), splitFirst.size() / 2u, 48000) == splitFirst.size() / 2u, "first resampler chunk should be produced immediately");
	require(split.pull(splitRing, splitSecond.data(), splitSecond.size() / 2u, 48000) == splitSecond.size() / 2u, "second resampler chunk should be complete");
	require(batch.pull(batchRing, batched.data(), batched.size() / 2u, 48000) == batched.size() / 2u, "batched resampler pull should be complete");
	for (size_t index = 0u; index < splitFirst.size(); index += 1u) {
		require(splitFirst[index] == batched[index], "resampler chunks should retain the same interpolation phase");
	}
	for (size_t index = 0u; index < splitSecond.size(); index += 1u) {
		require(splitSecond[index] == batched[splitFirst.size() + index], "resampler chunks should match one batched pull");
	}

	constexpr size_t sourceFramesPerPalFrame = static_cast<size_t>(bmsx::APU_SAMPLE_RATE_HZ / 50);
	constexpr size_t outputFramesPerPalFrame = 48000u / 50u;
	std::array<bmsx::i16, sourceFramesPerPalFrame * 4u> palSource{};
	for (size_t frame = 0u; frame < palSource.size() / 2u; frame += 1u) {
		palSource[frame * 2u] = static_cast<bmsx::i16>(static_cast<int>(frame) * 13 - 12000);
		palSource[frame * 2u + 1u] = static_cast<bmsx::i16>(12000 - static_cast<int>(frame) * 7);
	}
	bmsx::ApuOutputRing referenceRing;
	referenceRing.write(palSource.data(), palSource.size() / 2u, 0);
	bmsx::AudioOutputResampler reference;
	std::array<bmsx::i16, (outputFramesPerPalFrame - 1u) * 2u> referenceFirst{};
	std::array<bmsx::i16, outputFramesPerPalFrame * 2u> referenceSecond{};
	require(reference.pull(referenceRing, referenceFirst.data(), referenceFirst.size() / 2u, 48000) == referenceFirst.size() / 2u, "reference PAL prefix should be complete");
	require(reference.pull(referenceRing, referenceSecond.data(), referenceSecond.size() / 2u, 48000) == referenceSecond.size() / 2u, "reference second PAL frame should be complete");

	bmsx::ApuOutputRing starvedRing;
	starvedRing.write(palSource.data(), sourceFramesPerPalFrame, 0);
	bmsx::AudioOutputResampler starved;
	std::array<bmsx::i16, outputFramesPerPalFrame * 2u> starvedFirst{};
	starvedFirst.fill(12345);
	const size_t producedFirst = starved.pull(starvedRing, starvedFirst.data(), starvedFirst.size() / 2u, 48000);
	require(producedFirst == outputFramesPerPalFrame - 1u, "one PAL hardware frame should publish only its interpolable host frames");
	for (size_t index = 0u; index < referenceFirst.size(); index += 1u) {
		require(starvedFirst[index] == referenceFirst[index], "starved PAL output should match the uninterrupted prefix");
	}
	require(starvedFirst[producedFirst * 2u] == 12345 && starvedFirst[producedFirst * 2u + 1u] == 12345, "resampler must not write unpublished silence");

	starvedRing.write(palSource.data() + sourceFramesPerPalFrame * 2u, sourceFramesPerPalFrame, static_cast<bmsx::i64>(sourceFramesPerPalFrame));
	std::array<bmsx::i16, outputFramesPerPalFrame * 2u> recoveredSecond{};
	require(starved.pull(starvedRing, recoveredSecond.data(), recoveredSecond.size() / 2u, 48000) == recoveredSecond.size() / 2u, "resampler should resume with a complete second PAL frame");
	require(recoveredSecond == referenceSecond, "resampler should preserve interpolation phase across source starvation");
}

void testResamplerDropsOverwrittenInterpolationEndpoints() {
	bmsx::ApuOutputRing ring;
	const std::array<bmsx::i16, 6> initial{{100, 100, 200, 200, 300, 300}};
	ring.write(initial.data(), initial.size() / 2u, 0);
	bmsx::AudioOutputResampler resampler;
	std::array<bmsx::i16, 4> first{};
	require(resampler.pull(ring, first.data(), 2u, 48000) == 2u, "initial output frames should be available");
	require(first[0] == 100 && first[1] == 100 && first[2] == 192 && first[3] == 192, "initial output should establish a non-zero fractional source phase");

	std::array<bmsx::i16, bmsx::APU_OUTPUT_RING_CAPACITY_SAMPLES> retained{};
	retained[0] = 1000;
	retained[1] = 1000;
	for (size_t frame = 1u; frame < bmsx::APU_OUTPUT_RING_CAPACITY_FRAMES; frame += 1u) {
		retained[frame * 2u] = 2000;
		retained[frame * 2u + 1u] = 2000;
	}
	ring.write(retained.data(), bmsx::APU_OUTPUT_RING_CAPACITY_FRAMES, 3);
	std::array<bmsx::i16, 2> afterOverwrite{};
	require(resampler.pull(ring, afterOverwrite.data(), 1u, 48000) == 1u, "retained output frame should be available after overwrite");
	require(afterOverwrite[0] == 1838 && afterOverwrite[1] == 1838, "resampler must discard stale endpoints while retaining only fractional output phase");
}

void testOutputPresentationReachesPalHostAfterOneIdleSecond() {
	constexpr bmsx::i64 cpuHz = 33'868'800;
	constexpr bmsx::i32 hostSampleRate = 48000;
	constexpr size_t hostFramesPerPalFrame = 960u;
	AudioMachineHarness harness(cpuHz);
	const bmsx::i64 primeCycle = bmsx::cyclesUntilBudgetUnits(cpuHz, bmsx::APU_SAMPLE_RATE_HZ, 0, 3);
	harness.machine.scheduler.advanceTo(primeCycle);
	harness.machine.audioController.onService(primeCycle);
	bmsx::AudioOutputResampler hostOutput;
	std::array<bmsx::i16, 2> primedOutput{};
	require(hostOutput.pull(harness.machine.audioOutput.outputRing, primedOutput.data(), 1u, hostSampleRate) == 1u, "host resampler should prime from the initial silent DAC window");
	require(primedOutput[0] == 0 && primedOutput[1] == 0, "initial DAC window should be silent");

	const bmsx::i64 playCycle = primeCycle + cpuHz;
	harness.machine.scheduler.advanceTo(playCycle);
	harness.machine.audioController.onService(playCycle);
	require(harness.machine.audioController.captureState().sampleSequence == bmsx::APU_SAMPLE_RATE_HZ + 3, "33.8688 MHz APU clock should produce exactly one idle second after resampler priming");
	require(harness.machine.audioOutput.outputRing.queuedFrames() == bmsx::APU_OUTPUT_RING_CAPACITY_FRAMES, "presentation history should remain bounded during idle output");

	playPulse(harness.memory, APU_SAMPLE_RATE_HZ / 4u);
	harness.machine.audioController.onService(playCycle);
	const bmsx::i64 carry = harness.machine.audioController.captureState().sampleCarry;
	const bmsx::i64 firstAudioCycle = playCycle + bmsx::cyclesUntilBudgetUnits(cpuHz, bmsx::APU_SAMPLE_RATE_HZ, carry, 4);
	harness.machine.scheduler.advanceTo(firstAudioCycle);
	harness.machine.audioController.onService(firstAudioCycle);

	std::array<bmsx::i16, hostFramesPerPalFrame * 2u> output{};
	constexpr size_t historyAtHostRate = (bmsx::APU_OUTPUT_RING_CAPACITY_FRAMES * static_cast<size_t>(hostSampleRate)
		+ static_cast<size_t>(bmsx::APU_SAMPLE_RATE_HZ) - 1u) / static_cast<size_t>(bmsx::APU_SAMPLE_RATE_HZ);
	constexpr size_t publicationBound = historyAtHostRate + hostFramesPerPalFrame;
	size_t publishedFrames = 0u;
	size_t firstAudibleFrame = publicationBound;
	while (publishedFrames < publicationBound && firstAudibleFrame == publicationBound) {
		const size_t produced = hostOutput.pull(harness.machine.audioOutput.outputRing, output.data(), hostFramesPerPalFrame, hostSampleRate);
		require(produced != 0u, "host drain should keep making progress through retained presentation");
		for (size_t frame = 0u; frame < produced; frame += 1u) {
			if (output[frame * 2u] != 0 || output[frame * 2u + 1u] != 0) {
				firstAudibleFrame = publishedFrames + frame;
				break;
			}
		}
		publishedFrames += produced;
	}
	require(firstAudibleFrame < publicationBound, "post-command audio should reach the host within AOUT history plus one publication quantum");
}
} // namespace

int main() {
	testOutputRingExposesUnsignedHardwareWords();
	testSilentOutputDoesNotSplitPalGrant();
	testRuntimeClockResetAndRestorePreserveApuTimebase();
	testResamplerChunkContinuityAndUnderrun();
	testResamplerDropsOverwrittenInterpolationEndpoints();
	testOutputPresentationReachesPalHostAfterOneIdleSecond();
	publicationAndReplay();
	endInterruptAfterSustain();
	mixerGrantBoundaries();
	gainRampBlockWidth();
	idleBlockBoundaries();
	fifoBoundaries();
	voiceCommandPublication();
	transferPublication();
}
