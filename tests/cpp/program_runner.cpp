#include <cstdio>
#include <fstream>
#include <iostream>
#include <iterator>
#include <algorithm>
#include <optional>
#include <sstream>
#include <span>
#include <stdexcept>
#include <string>
#include <vector>
#include "machine/runtime/runtime.h"
#include "render/backend/backend.h"
#include "render/backend/pass/library.h"
#include "render/backend/software/gx_gpu.h"
#include "render/gx_gpu_presentation.h"
#include "spec/bmsx/model.h"

// Runs each program named on the command line to its end and prints how it ended: one
// line per program, in the form tests/helpers/machine_program.ts prints for the
// TypeScript machine. A program is `system.rom`, or `system.rom,cart.rom` for a cart;
// the cart part may also be empty (a card without ROM) and add `;ram=N` and `;mailbox`.
// `@file` after it names the input readings the host presents, and `^0110` the monitor
// request line at each VBlank, high for 1, the last one kept; `~N` has the host grant the
// machine N cycles at a time, as a libretro host does, instead of whole frames.

namespace {
using namespace bmsx;

// The host's input devices: the readings of an input file, one per line as 41 hexadecimal
// words in register order, the last one kept; the monitor request line; and the vibrations
// the program asks for.
class ScriptedInput final : public InputControllerInputSource {
public:
	std::vector<std::vector<u32>> readings;
	std::string requestLine;
	std::string vibrations;

	void sampleInputControllerSnapshot(InputControllerSnapshot& snapshot, InputControllerSampleContext) override {
		if (readings.empty()) return;
		const auto& reading = readings[std::min(taken++, readings.size() - 1)];
		for (size_t index = 0; index < 8; ++index) snapshot.keyWords[index] = reading[index];
		snapshot.pointerButtons = reading[8]; snapshot.pointerXQ16 = reading[9]; snapshot.pointerYQ16 = reading[10]; snapshot.pointerWheelQ16 = reading[11];
		for (size_t pad = 0; pad < 4; ++pad) {
			snapshot.pads[pad].buttons = reading[12 + pad * 7];
			for (size_t axis = 0; axis < 6; ++axis) snapshot.pads[pad].axesQ16[axis] = reading[13 + pad * 7 + axis];
		}
		snapshot.rumbleSupportMask = reading[40];
	}
	bool supervisorRequestLineHigh() const override {
		return !requestLine.empty() && requestLine[std::min(lineSamples++, requestLine.size() - 1)] == '1';
	}
	void applyInputControllerVibrationEffect(i32 padIndex, f64 durationMs, f64 intensity) override {
		std::ostringstream text;
		text << " vibration:" << padIndex << ':' << durationMs << ':' << intensity;
		vibrations += text.str();
	}

private:
	size_t taken = 0;
	mutable size_t lineSamples = 0;
};

std::vector<u8> readRom(const std::string& path) {
	std::ifstream file(path, std::ios::binary);
	if (!file) throw std::runtime_error("cannot open " + path);
	return {std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
}

std::string outcome(std::string argument) {
	ScriptedInput input;
	const bool sound = argument.ends_with("+sound");
	if (sound) argument.resize(argument.size() - 6);
	const bool picture = argument.ends_with("+picture");
	if (picture) argument.resize(argument.size() - 8);
	i64 grant = 0;
	if (const size_t at = argument.find('~'); at != std::string::npos) {
		grant = std::stoll(argument.substr(at + 1));
		argument.resize(at);
	}
	if (const size_t line = argument.find('^'); line != std::string::npos) {
		input.requestLine = argument.substr(line + 1);
		argument.resize(line);
	}
	const size_t at = argument.find('@');
	if (at != std::string::npos) {
		std::ifstream file(argument.substr(at + 1));
		if (!file) throw std::runtime_error("cannot open " + argument.substr(at + 1));
		for (std::string line; std::getline(file, line);) {
			std::istringstream words(line);
			std::vector<u32> reading;
			for (u32 word; words >> std::hex >> word;) reading.push_back(word);
			if (reading.size() != 41) throw std::runtime_error("an input reading has 41 words");
			input.readings.push_back(reading);
		}
	}
	const std::string program = argument.substr(0, at);
	const size_t comma = program.find(',');
	const std::vector<u8> rom = readRom(program.substr(0, comma));
	std::vector<u8> cartRom;
	std::optional<CartridgeCardMedia> cartridge;
	if (comma != std::string::npos) {
		std::string card = program.substr(comma + 1);
		CartridgeCardMedia media{std::nullopt, std::nullopt, false};
		if (card.ends_with(";mailbox")) { media.mailboxPresent = true; card.resize(card.size() - 8); }
		if (const size_t ram = card.find(";ram="); ram != std::string::npos) {
			media.ramByteCount = std::stoul(card.substr(ram + 5));
			card.resize(ram);
		}
		if (!card.empty()) {
			cartRom = readRom(card);
			media.rom = std::span<const u8>(cartRom);
		}
		cartridge = media;
	}
	Runtime runtime({rom, cartridge, PSX_MACHINE_SPEC}, input);
	runtime.boot();
	auto& cpu = runtime.machine.cpu;
	// Whole frames through the scheduler a host uses; it completes frames for as long
	// as the CPU runs or waits for an interrupt.
	// The machine hands the host its GP0 commands and waits for the pixels of a readback;
	// the host answers between ticks, as hosts/libretro/host_frame.cpp does.
	GxGpu& gxGpu = runtime.machine.gxGpu;
	SoftwareBackend video(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes);
	// The host takes the output frames the APU has mixed after every tick, as hosts/libretro/audio_output.cpp does.
	size_t heardFrames = 0;
	u32 heardHash = 0x811c9dc5u;
	const auto listen = [&] {
		ApuOutputRing& ring = runtime.machine.audioController.synchronizeOutput();
		while (ring.queuedFrames() > 0) {
			const u32 frame = ring.readFramePacked();
			for (int shift = 0; shift < 32; shift += 8) heardHash = (heardHash ^ ((frame >> shift) & 0xffu)) * 0x01000193u;
			++heardFrames;
		}
	};
	const auto run = [&](i64 cycles) {
		return grant == 0 ? runtime.frameScheduler.runToNextLogicalTick(runtime) : runtime.frameScheduler.runCyclesToNextLogicalTick(runtime, cycles);
	};
	for (int frame = 0;;) {
		bool completed = run(grant);
		while (gxGpu.backendServicePending()) {
			if (gxGpu.backendCommandDrainPending()) video.executeGxGpuCommandDrain(gxGpu);
			else video.executeGxGpuReadback(gxGpu);
			runtime.frameScheduler.synchronizeBackendService(runtime);
			if (!completed) completed = run(0);
		}
		listen();
		// The program has returned or faulted; a tick that a system RESET abandons, or a grant that
		// ends before the tick does, completes nothing too, and the program goes on.
		if (!completed && (!cpu.hasFrame() || cpu.readLuaFaultReasonWord() != 0)) break;
		if (completed && ++frame == 200) return "unfinished";
	}
	std::string line = "values";
	char word[16];
	const auto values = runtime.readCompletionValues();
	// A program that stopped on a fault nothing handled returned nothing: report the reason the CPU kept.
	if (values.size() == 0 && cpu.readLuaFaultReasonWord() != 0) return "fault " + std::to_string(cpu.readLuaFaultReasonWord());
	for (size_t index = 0; index < values.size(); ++index) {
		const Value value = values.get(index);
		switch (valueTag(value)) {
			case ValueTag::Nil: line += " nil"; break;
			case ValueTag::False: line += " false"; break;
			case ValueTag::True: line += " true"; break;
			case ValueTag::Integer: std::snprintf(word, sizeof word, " i%08x", valuePayload(value)); line += word; break;
			case ValueTag::Float: std::snprintf(word, sizeof word, " f%08x", valuePayload(value)); line += word; break;
			case ValueTag::String:
				line += " s";
				for (const unsigned char byte : cpu.stringPool().bytes(valuePayload(value))) { std::snprintf(word, sizeof word, "%02x", byte); line += word; }
				break;
			case ValueTag::Table: line += " table"; break;
			case ValueTag::Thread: line += " thread"; break;
			default: line += " function"; break;
		}
	}
	line += input.vibrations;
	if (picture) {
		// What the libretro host's video pass does with the output the PCRTC latched at VBlank.
		const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
		const i32 width = static_cast<i32>(output.pcrtcScanout.outputWidth), height = static_cast<i32>(output.pcrtcScanout.outputHeight);
		video.resizePresentationTarget(width, height);
		video.executeGxGpuPresentation(output);
		GxGpuPipelineState state;
		state.width = width; state.height = height;
		renderGxGpuSoftwareFrame(video, state, GxGpuPresentation{output.pcrtcScanout, output.vramReplacementSerial});
		// FNV-1a over the pixel words, low byte first.
		u32 hash = 0x811c9dc5u;
		const u32* pixels = video.presentationTarget().data();
		for (i32 index = 0; index < width * height; ++index) {
			// The libretro target holds blue in the low byte; the line states red first.
			const u32 argb = pixels[index], pixel = (argb & 0xff00ff00u) | ((argb & 0xffu) << 16u) | ((argb >> 16u) & 0xffu);
			for (int shift = 0; shift < 32; shift += 8) hash = (hash ^ ((pixel >> shift) & 0xffu)) * 0x01000193u;
		}
		std::snprintf(word, sizeof word, ":%08x", hash);
		line += " picture:" + std::to_string(width) + 'x' + std::to_string(height) + word;
	}
	if (sound) {
		std::snprintf(word, sizeof word, ":%08x", heardHash);
		line += " sound:" + std::to_string(heardFrames) + word;
	}
	return line;
}
}

int main(int argc, char** argv) {
	try {
		for (int index = 1; index < argc; ++index) std::cout << outcome(argv[index]) << '\n';
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
