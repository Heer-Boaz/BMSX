#include "audio_output.h"
#include "content.h"
#include "host_frame.h"
#include "host_overlay_menu.h"
#include "input.h"
#include "presentation_state.h"
#include "rewind.h"
#include "video_output.h"
#include "machine/runtime/cpu_executor.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"

#include <algorithm>
#include <array>
#include <cstdarg>
#include <cmath>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <initializer_list>
#include <iostream>
#include <stdexcept>
#include <utility>

namespace {
using namespace bmsx;
constexpr u16 menuChord = (1u << RETRO_DEVICE_ID_JOYPAD_SELECT) | (1u << RETRO_DEVICE_ID_JOYPAD_START);
constexpr u16 menuAccept = 1u << RETRO_DEVICE_ID_JOYPAD_B;
constexpr u16 menuCancel = 1u << RETRO_DEVICE_ID_JOYPAD_A;
constexpr u16 menuKeyboard = 1u << RETRO_DEVICE_ID_JOYPAD_Y;

u16 buttons = 0;
u16 secondPadButtons = 0;
std::array<int16_t, 2> padLeftX{};
std::array<u16, 4> rumbleStrengths{};
u32 errors = 0;
void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}
void RETRO_CALLCONV logMessage(retro_log_level level, const char* format, ...) {
	if (level != RETRO_LOG_ERROR) return;
	++errors;
	va_list arguments;
	va_start(arguments, format);
	std::vfprintf(stderr, format, arguments);
	va_end(arguments);
}
void poll() {}
int16_t pointerX = 0, pointerY = 0;
int16_t mouseDeltaX = 0;
bool pointerPressed = false;
int16_t inputState(unsigned port, unsigned device, unsigned index, unsigned id) {
	if (port == 0 && device == RETRO_DEVICE_MOUSE && id == RETRO_DEVICE_ID_MOUSE_X) return mouseDeltaX;
	if (port == 0 && device == RETRO_DEVICE_POINTER && index == 0) {
		if (id == RETRO_DEVICE_ID_POINTER_X) return pointerX;
		if (id == RETRO_DEVICE_ID_POINTER_Y) return pointerY;
		if (id == RETRO_DEVICE_ID_POINTER_PRESSED) return pointerPressed;
	}
	if (port < padLeftX.size() && device == RETRO_DEVICE_ANALOG && index == RETRO_DEVICE_INDEX_ANALOG_LEFT && id == RETRO_DEVICE_ID_ANALOG_X) return padLeftX[port];
	if (device != RETRO_DEVICE_JOYPAD || port > 1) return 0;
	return ((port == 0 ? buttons : secondPadButtons) & (1u << id)) != 0 ? 1 : 0;
}
bool RETRO_CALLCONV supervisorRequest() { return false; }
bool RETRO_CALLCONV setRumble(unsigned port, retro_rumble_effect, u16 strength) { rumbleStrengths[port] = strength; return true; }

// During reconstruction, GP0 can overwrite the displayed VRAM while the host
// holds the completed picture. A skipped backbuffer still commits that picture.
void checkHeldScanout(Machine& machine, VideoPresenter& presenter) {
	auto& gpu = machine.gxGpu;
	presenter.setScanoutSize(2, 1);
	const auto submit = [&](std::initializer_list<u32> words, bool commit) {
		for (u32 word : words) gpu.writeGp0(word);
		machine.scheduler.advanceTo(machine.scheduler.nowCycles() + gpu.readPcrtcTiming().nextVblankCycleBudget);
		gpu.presentReadyFrameOnVblankEdge();
		const auto& output = gpu.readDeviceOutput();
		presenter.backend().executeGxGpuPresentation(output);
		presenter.submitScanout(output.pcrtcScanout, commit);
		presenter.present();
		gpu.retirePresentedCommands();
	};
	const auto checkPixels = [&](std::initializer_list<u8> expected) {
		const auto image = presenter.captureGameFrame();
		require(image.width == 2 && image.height == 1
			&& std::equal(expected.begin(), expected.end(), image.pixels.begin(), image.pixels.end()),
			"completed picture must show the pixels of the last commit");
	};
	for (bool visible : {true, false}) {
		gpu.reset();
		// Show pixels (21,15) and (22,15), first uploaded alone, then
		// as part of a 64x64 picture drawn at the same VRAM location.
		machine.memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_PMODE_LOW), 0xff21);
		machine.memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_LOW), 0x01800000);
		machine.memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_HIGH), 7);
		machine.memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPFB1_LOW), 21 | (15 << 11));
		presenter.presentToBackbuffer = visible;
		submit({0xa0000000, 0x000f0015, 0x00010002, 0x03e0001f}, true);
		const auto hold = [&](std::initializer_list<u32> words, std::initializer_list<u8> expected) {
			const auto sequence = presenter.gameFrameSequence();
			presenter.presentToBackbuffer = true;
			submit(words, false);
			// Do not capture the completed image until GP0 has overwritten it.
			require(presenter.gameFrameSequence() == sequence, "hold must not advance the completed frame");
			checkPixels(expected);
			presenter.presentToBackbuffer = visible;
			presenter.submitScanout(gpu.readDeviceOutput().pcrtcScanout, true);
			presenter.present();
		};
		hold({0xa0000000, 0x000f0015, 0x00010002, 0x7fff7c00}, {255, 0, 0, 255, 0, 255, 0, 255});
		hold({0x020000ff, 0, 0x00400040}, {0, 0, 255, 255, 255, 255, 255, 255});
		hold({0x02ff0000, 0, 0x00400040}, {255, 0, 0, 255, 255, 0, 0, 255});
		hold({0xa0000000, 0x000f0016, 0x00010001, 0x03e0}, {0, 0, 255, 255, 0, 0, 255, 255});
		hold({0x80000000, 0x000f0016, 0x000f0015, 0x00010001}, {0, 0, 255, 255, 0, 255, 0, 255});
		checkPixels({0, 255, 0, 255, 0, 255, 0, 255});
	}
}

// A synchronous frontend can run past VBlank and hit a backend fence before
// drawing the canvas. A full command buffer must not expose the next clear.
void checkSealedScanout(Runtime& runtime, VideoPresenter& presenter) {
	runtime.resetForSystemBoot();
	presenter.presentToBackbuffer = true;
	RenderPresentationState screen;
	auto& scheduler = runtime.frameScheduler;
	auto& gpu = runtime.machine.gxGpu;
	auto& memory = runtime.machine.memory;
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_PMODE_LOW), 0xff21);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_LOW), 0x01800000);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_HIGH), 7);
	const auto published = presenter.gameFrameSequence();
	auto tick = scheduler.lastTickSequence;
	for (u32 word : {0xa0000000u, 0u, 0x00010002u, 0x03e0001fu}) gpu.writeGp0(word);
	require(scheduler.runDevicesToNextLogicalTick(runtime, runtime.timing.cycleBudgetPerFrame), "first VBlank");
	for (size_t i = 1; i < GX_GPU_COMMAND_DRAIN_THRESHOLD; ++i) {
		for (u32 word : {0x02ff0000u, 0u, 0x00010010u}) gpu.writeGp0(word);
		require(!scheduler.runDevicesToNextLogicalTick(runtime, 64), "still drawing the next picture");
	}
	require(gpu.backendCommandDrainPending(), "pending GX drain");
	tick = screen.latchBeforeService(presenter, runtime, tick);
	presenter.backend().executeGxGpuCommandDrain(gpu);
	scheduler.synchronizeBackendService(runtime);
	require(presenter.gameFrameSequence() == published, "no early publication");
	screen.syncAfterRuntimeUpdate(runtime, tick);
	screen.requestHeldPresentation();
	require(screen.render(presenter, runtime), "the sealed frame is presented");
	const auto redGreen = presenter.captureGameFrame();
	require(redGreen.width == 2 && redGreen.height == 1
		&& redGreen.pixels == std::vector<u8>{255, 0, 0, 255, 0, 255, 0, 255}, "the sealed image precedes the clear");
	require(scheduler.runDevicesToNextLogicalTick(runtime, runtime.timing.cycleBudgetPerFrame), "second VBlank");
	screen.syncAfterRuntimeUpdate(runtime, tick);
	require(screen.render(presenter, runtime), "the next frame is presented");
	require(presenter.captureGameFrame().pixels == std::vector<u8>{0, 0, 255, 255, 0, 0, 255, 255}, "the clear reaches the next frame");
}

} // namespace

int main(int argc, char** argv) {
	try {
		require(argc == 3 || argc == 4, "Usage: bmsx_host_rewind_conformance_runner SYSTEM_DIRECTORY CART_ROM [OUTPUT_DIRECTORY]");
		{
			LibretroInput input(supervisorRequest);
			input.setInputPollCallback(poll);
			input.setInputStateCallback(inputState);
			LibretroVideoOutput video;
			video.resetAvInfo(1);
			video.stageScanoutSize(320, 240, true);
			pointerPressed = true;
			pointerX = -32767; pointerY = 32767;
			input.poll(video.visibleViewportBounds, 0);
			i32 x, y;
			require(input.pointerPosition(x, y) && x == 8 && y == 233,
				"the frontend pointer covers the visible scanout, not the doubled CRT target");
			video.setDisplayAspect(16.0f / 9.0f);
			pointerX = 32767; pointerY = -32767;
			input.poll(video.visibleViewportBounds, 0);
			require(input.pointerPosition(x, y) && x == 319 && y == 6,
				"the pointer reaches both horizontal edges on a wide display");
			pointerPressed = false;
			pointerX = pointerY = 0;
		}
		LibretroInput input(supervisorRequest);
		input.setInputPollCallback(poll);
		input.setInputStateCallback(inputState);
		for (unsigned port = 2; port < 4; ++port) input.setControllerDevice(port, RETRO_DEVICE_NONE);
		auto content = loadLibretroContent(argv[1], argv[2], input, {logMessage});
		require(content != nullptr, "real cartridge admission failed");
		auto& runtime = content->runtime;
		auto& history = runtime.history;
		u32 restoredStates = 0;
		i64 restoredCycles = 0;
		runtime.onStateRestored = [&](bmsx::RuntimeRestoreOrigin origin) {
			require(origin == bmsx::RuntimeRestoreOrigin::HistorySeek, "host rewind preserves restore provenance");
			++restoredStates;
			restoredCycles = runtime.machine.scheduler.currentNowCycles();
		};
		LibretroVideoOutput video;
		video.stageScanoutSize(256, 212, false);
		auto backend = std::make_unique<SoftwareBackend>(PSX_MACHINE_SPEC.gxGpuVramBytes);
		auto& software = *backend;
		VideoPresenter presenter(video, std::move(backend), 256, 212);
		Font font;
		presenter.default_font = &font;
		presenter.installRenderPipeline();
		presenter.crt_postprocessing_enabled = false;
		RenderPresentationState presentation;
		presentation.reset(presenter, runtime);
		HostRewind rewind(runtime, presenter, presentation);
		OnScreenKeyboard keyboard(input, NATIVE_KEYBOARD_PAGES);
		HostOnScreenKeyboard keyboardView(keyboard);
		HostKeyboardInteraction keyboardInteraction(keyboard, keyboardView);
		HostOverlayMenu menu(input, keyboardInteraction, video);
		LibretroAudioOutput audio;
		f64 totalTime = 0;
		size_t audioFrames = 0;
		bool audible = false;
		const auto frame = [&]() {
			const auto publishedSequence = presenter.gameFrameSequence();
			const f64 delta = runtime.timing.frameDurationMs / 1000.0;
			input.setFrameDurationMs(runtime.timing.frameDurationMs);
			totalTime += delta;
			input.poll(video.visibleViewportBounds, totalTime * 1000.0);
			mouseDeltaX = 0;
			runLibretroFrame(runtime, input, menu, rewind, presentation, presenter, delta);
			if (rewind.seeking() && !rewind.playing()) require(presenter.gameFrameSequence() == publishedSequence, "seek reconstruction must retain the published game image");
			audio.setEmulationFrameTimeSec(delta);
			const auto menuExecution = menu.executionMode();
			audio.setMuted(runtime.machine.audioController,
				menuExecution == HostMenuExecution::Paused
				|| (menuExecution == HostMenuExecution::Rewind && !rewind.playing())
				|| rewind.audioMuted()
				|| (runtime.machine.memory.readIoU32(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_ACTIVE) != 0u);
			audio.collectFrame(runtime.machine.audioController);
			audioFrames += audio.frameCount();
			for (size_t index = 0; index < audio.frameCount() * 2; ++index) audible |= audio.data()[index] != 0;
			require(runtime.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE) == 0u && errors == 0, "real cart fault");

		};
		const auto press = [&](u16 mask) { buttons = mask; frame(); buttons = 0; frame(); };
		const auto holdMenuChord = [&]() {
			const auto initialMode = menu.executionMode();
			buttons = menuChord; frame();
			const f64 deadline = input.pollTimestampMs() + HOST_MENU_HOLD_MS;
			require(menu.executionMode() == initialMode, "host chord down never opens menu or commits rewind");
			while (input.pollTimestampMs() < deadline) {
				frame();
				if (input.pollTimestampMs() < deadline) require(menu.executionMode() == initialMode, "short action remains deferred during hold");
			}
			require(menu.executionMode() == HostMenuExecution::Rewind, "holding SELECT+START opens rewind without the options page");
			const i64 heldCycles = runtime.machine.scheduler.currentNowCycles();
			for (int count = 0; count < 5; ++count) frame();
			require(runtime.machine.scheduler.currentNowCycles() == heldCycles, "held opening START neither retriggers nor commits");
			buttons = 0; frame();
			require(menu.executionMode() == HostMenuExecution::Rewind, "long release neither opens menu nor takes over");
		};
		const auto settle = [&]() {
			for (unsigned count = 0; count < 4000 && rewind.seeking(); ++count) frame();
			require(!rewind.seeking() && history.mode == HistoryMode::Reviewing, "controller must complete the seek, not merely hold cycles");
			return runtime.machine.scheduler.currentNowCycles();
		};
		const auto returnLive = [&]() {
			for (unsigned count = 0; count < 4000 && rewind.active; ++count) frame();
			require(!rewind.active && history.mode == HistoryMode::Recording, "controller must rejoin live recording");
		};
		struct TimelineIcon { i32 x, y; u32 color; };
		const auto timelineIcon = [&](std::string_view imgid) -> TimelineIcon {
			menu.queueRenderCommands(runtime, presenter, rewind);
			const auto bar = presenter.hostOverlayQueue.consumeHostMenuFrame();
			for (size_t index = 0; index < bar.commandCount; ++index) {
				if (bar.commandKinds[index] != Host2DKind::Img) continue;
				const auto& icon = *bar.commandRefs[index].img;
				if (icon.imgid == imgid) return {static_cast<i32>(icon.pos.x), static_cast<i32>(icon.pos.y), icon.colorize};
			}
			throw std::runtime_error("no such timeline button");
		};
		const auto clickTimeline = [&](std::string_view imgid, int heldFrames = 1) {
			// Absolute POINTER has no hover when not pressed; enter pointer UI with a real mouse move.
			i32 mouseX = 0, mouseY = 0;
			input.mousePosition(mouseX, mouseY);
			mouseDeltaX = mouseX == 0 ? 1 : -1;
			frame();
			const TimelineIcon idle = timelineIcon(imgid);
			pointerX = static_cast<i16>((idle.x + 3) * 65534 / (static_cast<i32>(presenter.viewportSize.x) - 1) - 32767);
			pointerY = static_cast<i16>((idle.y + 3) * 65534 / (static_cast<i32>(presenter.viewportSize.y) - 1) - 32767);
			frame();
			pointerPressed = true;
			for (int index = 0; index < heldFrames; ++index) {
				frame();
				require(timelineIcon(imgid).color != idle.color, "a button lights up under the pointer");
			}
			pointerPressed = false;
			frame();
		};
		const auto openRewind = [&]() {
			press(menuChord);
			press(1u << RETRO_DEVICE_ID_JOYPAD_DOWN);
			buttons = menuAccept; frame();
			const auto held = runtime.machine.scheduler.currentNowCycles();
			for (int index = 0; index < 3; ++index) frame();
			require(runtime.machine.scheduler.currentNowCycles() == held && menu.active(), "held accept must not activate the destination page");
			buttons = 0; frame();
		};
		const auto snapshot = [&](const char* name) {
			if (argc != 4) return;
			std::filesystem::create_directories(argv[3]);
			std::ofstream stream(std::string(argv[3]) + "/" + name + ".ppm", std::ios::binary);
			stream << "P6\n" << software.width() << " " << software.height() << "\n255\n";
			for (i32 index = 0; index < software.width() * software.height(); ++index) {
				const u32 pixel = software.framebuffer()[index];
				const char rgb[] = {static_cast<char>(pixel >> 16u), static_cast<char>(pixel >> 8u), static_cast<char>(pixel)};
				stream.write(rgb, 3);
			}
		};
		for (int count = 0; count < 75 && runtime.machine.memory.readIoU32(IO_APU_ACTIVE_MASK) != 1u << 4; ++count) frame();
		require(runtime.machine.memory.readIoU32(IO_APU_ACTIVE_MASK) == 1u << 4, "fixture has a live APU voice");
		const auto tapKeys = [&](std::initializer_list<unsigned> keys) {
			for (bool down : {true, false}) {
				for (auto key : keys) input.postKeyboardEvent(key, down);
				frame();
			}
		};
		tapKeys({RETROK_RCTRL, RETROK_RALT});
		require(menu.executionMode() == HostMenuExecution::Paused, "keyboard chord opens menu");
		tapKeys({RETROK_RCTRL, RETROK_RALT});
		require(menu.executionMode() == HostMenuExecution::Live, "keyboard chord closes menu");
		press(menuChord);
		require(menu.executionMode() == HostMenuExecution::Paused, "pad chord opens menu");
		press(menuChord);
		require(menu.executionMode() == HostMenuExecution::Live, "pad chord closes menu");
		// Only CONTINUE and the shortcut that opens the menu lead back to the game.
		press(menuChord);
		for (unsigned key : {RETROK_ESCAPE, RETROK_BACKSPACE, RETROK_RETURN, RETROK_KP_ENTER}) tapKeys({key});
		press(menuCancel); press(1u << RETRO_DEVICE_ID_JOYPAD_START);
		require(menu.executionMode() == HostMenuExecution::Paused, "no other button closes the menu");
		press(menuAccept);
		require(menu.executionMode() == HostMenuExecution::Live, "CONTINUE closes the menu");

		// REBOOT CART asks first.
		press(menuChord);
		press(1u << RETRO_DEVICE_ID_JOYPAD_UP); press(1u << RETRO_DEVICE_ID_JOYPAD_UP);
		press(menuAccept); snapshot("confirm");
		require(menu.executionMode() == HostMenuExecution::Paused, "one press does not reboot");
		press(menuCancel);
		require(menu.executionMode() == HostMenuExecution::Paused, "B takes the question back, not the menu");
		press(menuChord);
		require(menu.executionMode() == HostMenuExecution::Live, "the shortcut closes the menu");

		// RetroArch sends Z and X as keys and as pad buttons at once; both must mean the same.
		const auto tapPadKey = [&](unsigned key, u16 padButton) {
			input.postKeyboardEvent(key, true); buttons = padButton; frame();
			input.postKeyboardEvent(key, false); buttons = 0; frame();
		};
		for (bool nintendo : {false, true}) {
			input.setNintendoLetters(nintendo);
			const auto confirm = [&]() { nintendo ? tapPadKey(RETROK_x, menuCancel) : tapPadKey(RETROK_z, menuAccept); };
			const auto back = [&]() { nintendo ? tapPadKey(RETROK_z, menuAccept) : tapPadKey(RETROK_x, menuCancel); };
			press(menuChord);
			for (int count = 0; count < 4; ++count) press(1u << RETRO_DEVICE_ID_JOYPAD_DOWN);
			confirm(); back();
			for (int count = 0; count < 4; ++count) press(1u << RETRO_DEVICE_ID_JOYPAD_UP);
			confirm();
			require(menu.executionMode() == HostMenuExecution::Live, "back leaves the page and confirm does what the row says");
		}
		input.setNintendoLetters(false);
		InputControllerSnapshot guestInput;
		input.postKeyboardEvent(RETROK_F10, true);
		for (int count = 0; count < 6; ++count) {
			frame();
			require(menu.executionMode() == HostMenuExecution::Paused, "F10 opens the menu once, however long it is held");
			input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext::Normal);
			require(std::ranges::all_of(guestInput.keyWords, [](u32 word) { return word == 0; }), "the guest never sees the menu key");
		}
		input.postKeyboardEvent(RETROK_F10, false);
		frame();
		require(menu.executionMode() == HostMenuExecution::Paused, "releasing F10 leaves the menu open");

		// Submenus: A enters, B returns one page at a time.
		constexpr u16 menuRight = 1u << RETRO_DEVICE_ID_JOYPAD_RIGHT;
		constexpr u16 menuLeft = 1u << RETRO_DEVICE_ID_JOYPAD_LEFT;
		constexpr u16 menuDown = 1u << RETRO_DEVICE_ID_JOYPAD_DOWN;
		for (int count = 0; count < 4; ++count) press(menuDown);
		press(menuAccept); snapshot("display-options");
		press(menuDown); press(menuAccept); snapshot("crt-options");
		press(menuDown);
		const bool crtNoise = presenter.applyNoise;
		press(menuRight);
		require(presenter.applyNoise != crtNoise, "the CRT options have their own page under the display options");
		press(menuLeft);
		require(presenter.applyNoise == crtNoise, "left changes the option back");
		require(!presenter.crt_postprocessing_enabled, "a part can be set while the filter is off");
		press(1u << RETRO_DEVICE_ID_JOYPAD_UP); press(menuRight); snapshot("crt-on");
		require(presenter.crt_postprocessing_enabled, "the first row switches the filter");
		press(menuLeft);
		press(menuCancel); press(menuCancel);
		require(menu.executionMode() == HostMenuExecution::Paused, "cancel returns to the root page");
		snapshot("options");

		// The controls page lists every device with its player; left and right choose another player.
		const auto devicePlayers = [&]() {
			std::vector<int> players;
			for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device)
				if (input.playerDeviceConnected(device)) players.push_back(input.playerOfDevice(device) + 1);
			return players;
		};
		const auto playersAre = [&](std::initializer_list<int> players) { return devicePlayers() == std::vector<int>(players); };
		const auto openControls = [&]() {
			for (int count = 0; count < 3; ++count) press(menuDown);
			press(menuAccept);
		};
		require(playersAre({1, 1, 2}), "a frontend port plays for its own player, and a port without a gamepad is not a device");
		press(1u << RETRO_DEVICE_ID_JOYPAD_UP); press(menuAccept); snapshot("controls");
		press(menuAccept);
		require(playersAre({2, 1, 2}), "the accept button moves a device too");
		press(menuLeft);
		press(menuDown);
		buttons = menuRight;
		for (int count = 0; count < 40; ++count) frame();
		buttons = 0; frame();
		require(playersAre({1, 2, 2}), "a pad that holds the direction moves itself once");
		press(menuLeft);
		require(playersAre({1, 1, 2}), "the moved pad still works the menu, and the selection followed it");
		press(menuDown); press(menuLeft);
		require(playersAre({1, 1, 1}), "one player can have the keyboard and two pads");
		snapshot("controls-shared");
		input.setControllerDevice(1, RETRO_DEVICE_NONE); frame();
		press(menuRight);
		require(playersAre({2, 1}), "the keyboard takes over the selection of a pad that is unplugged");
		press(menuLeft);
		input.setControllerDevice(1, RETRO_DEVICE_JOYPAD); frame();
		require(playersAre({1, 1, 1}), "a pad that returns to its port plays for the same player");
		tapKeys({RETROK_F10});

		const auto padsAre = [&](std::array<u32, 4> expected) {
			input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext::Normal);
			return std::ranges::equal(guestInput.pads, expected, {}, &InputControllerPadSnapshot::buttons);
		};
		constexpr u32 padA = 1u << static_cast<u32>(InputControllerGamepadButtonBit::A);
		input.setControllerDevice(1, RETRO_DEVICE_ANALOG);
		buttons = secondPadButtons = menuAccept; frame();
		require(padsAre({padA, 0, 0, 0}), "both pads play for player 1, whatever type the frontend calls them");
		buttons = 0; frame();
		require(padsAre({padA, 0, 0, 0}), "a button stays down while the other pad holds it");
		secondPadButtons = 0; frame();
		require(padsAre({0, 0, 0, 0}), "the button is up when both pads let go");
		padLeftX = {-16384, 4096}; frame();
		input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext::Normal);
		require(toSignedWord(guestInput.pads[0].axesQ16[static_cast<size_t>(InputControllerGamepadAxis::LeftX)]) == -FIX16_ONE / 2,
			"the stick that is pushed furthest counts");
		padLeftX = {}; frame();
		input.installRumbleInterface({setRumble});
		input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext::Normal);
		require(guestInput.rumbleSupportMask == 1u, "only player 1 has pads that rumble");
		input.applyInputControllerVibrationEffect(0, 10000, 1);
		require(rumbleStrengths == std::array<u16, 4>{65535, 65535, 0, 0}, "every pad of the player rumbles");
		input.installRumbleInterface({});
		require(rumbleStrengths == std::array<u16, 4>{}, "every pad stops");
		buttons = menuAccept; secondPadButtons = menuCancel; frame();
		input.setControllerDevice(1, RETRO_DEVICE_NONE); frame();
		require(padsAre({padA, 0, 0, 0}), "a pad that is unplugged takes only its own buttons with it");
		buttons = secondPadButtons = 0; frame();

		// The keyboard can play for player 3, who has no pad, while the host keeps its keys.
		tapKeys({RETROK_F10});
		openControls();
		press(menuRight); press(menuRight);
		require(playersAre({3, 1}), "the keyboard moves like a pad");
		tapKeys({RETROK_F10});
		require(menu.executionMode() == HostMenuExecution::Live, "F10 closes the menu");
		for (auto key : {RETROK_x, RETROK_LCTRL}) input.postKeyboardEvent(key, true);
		frame();
		input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext::Normal);
		require(std::ranges::all_of(guestInput.keyWords, [](u32 word) { return word == 0; }), "keys that play a pad are not keyboard input");
		require(guestInput.pads[2].buttons == (padA | (1u << static_cast<u32>(InputControllerGamepadButtonBit::LeftTrigger)))
			&& guestInput.pads[2].axesQ16[static_cast<size_t>(InputControllerGamepadAxis::LeftTrigger)] == static_cast<u32>(FIX16_ONE)
			&& guestInput.pads[0].buttons == 0, "the keys play the pad of player 3");
		input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext::Supervisor);
		require(std::ranges::any_of(guestInput.keyWords, [](u32 word) { return word != 0; }) && guestInput.pads[2].buttons == 0,
			"the supervisor always types on the keyboard");
		for (auto key : {RETROK_x, RETROK_LCTRL}) input.postKeyboardEvent(key, false);
		frame();
		tapKeys({RETROK_F10});
		require(menu.executionMode() == HostMenuExecution::Paused, "the keyboard of another player still opens the menu");
		openControls();
		press(menuLeft); press(menuLeft);
		require(playersAre({1, 1}), "the keyboard returns to player 1");
		tapKeys({RETROK_F10});
		require(menu.executionMode() == HostMenuExecution::Live, "F10 closes the menu again");
		rewind.service(false);
		rewind.service(true);
		const i64 recordedUntil = history.latestCycles() + runtime.timing.cpuHz * 3;
		for (int count = 0; count < 201 && history.latestCycles() < recordedUntil; ++count) frame();
		require(history.latestCycles() >= recordedUntil && history.checkpointCount() >= 3, "transport has a recorded interval");
		for (size_t i = 1; i < history.checkpointCount(); ++i) {
			const auto gap = history.checkpointCycles(i) - history.checkpointCycles(i - 1);
			require(gap >= runtime.timing.cpuHz && gap < runtime.timing.cpuHz + 2 * runtime.timing.cycleBudgetPerFrame,
				"host captures at the first input boundary after one guest second");
		}
		require(audible && audioFrames > 48000, "the guest voice produced real audio");
		snapshot("live");
		press((1u << RETRO_DEVICE_ID_JOYPAD_SELECT) | menuKeyboard);
		require(menu.executionMode() == HostMenuExecution::Live, "keyboard is a live host view");
		// Over a game the physical keyboard works the on-screen keyboard, and only what that types reaches the cart.
		using CartKeys = std::array<u32, INPUT_CONTROLLER_KEY_WORD_COUNT>;
		const auto cartKeys = [&]() {
			input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext::Normal);
			CartKeys keys;
			std::ranges::copy(guestInput.keyWords, keys.begin());
			return keys;
		};
		const auto cartKeysWhile = [&](unsigned key) {
			input.postKeyboardEvent(key, true); frame(); frame();
			const CartKeys keys = cartKeys();
			input.postKeyboardEvent(key, false); frame();
			return keys;
		};
		const i16 firstKey = keyboard.selectedKey();
		for (unsigned key : {RETROK_RIGHT, RETROK_q, RETROK_RETURN, RETROK_LSHIFT}) require(cartKeysWhile(key) == CartKeys{}, "the cart does not see the physical keys");
		require(keyboard.selectedKey() != firstKey, "the arrows choose a key");
		CartKeys typed{};
		const u8 usage = ON_SCREEN_KEY_DEFINITIONS[static_cast<size_t>(keyboard.selectedKey())].usage;
		typed[usage >> 5u] = 1u << (usage & 31u);
		require(cartKeysWhile(RETROK_z) == typed, "A types the chosen key");
		keyboard.selectKey(MODIFIER_KEY_INDICES[kModifierShift], keyboard.page());
		tapPadKey(RETROK_z, menuAccept);
		require(keyboard.shiftActive(), "a key that is also a pad button is one press");
		tapPadKey(RETROK_z, menuAccept);
		require(!keyboard.shiftActive(), "the next press takes shift back");
		input.postKeyboardEvent(RETROK_q, true); frame();
		tapKeys({RETROK_F10});
		require(cartKeys() == CartKeys{}, "a key that is still down after closing is not a press in the cart");
		input.postKeyboardEvent(RETROK_q, false); frame();
		require(cartKeysWhile(RETROK_q) != CartKeys{}, "the next press is");
		press((1u << RETRO_DEVICE_ID_JOYPAD_SELECT) | menuKeyboard);
		snapshot("keyboard");
		keyboardView.setNintendoLetters(true); frame();
		snapshot("keyboard-nintendo");
		keyboardView.setNintendoLetters(false);
		holdMenuChord();
		holdMenuChord();
		press(menuCancel); returnLive();
		require(menu.executionMode() == HostMenuExecution::Live, "east cancels rewind to ordinary live execution");
		openRewind();
		const i64 latest = history.latestCycles();
		const i64 oldest = history.earliestCycles();
		const auto lastVideoTick = runtime.frameScheduler.lastTickSequence;
		const auto journalEnd = history.inputJournal.endSequence;
		for (int index = 0; index < 3; ++index) {
			press(1u << RETRO_DEVICE_ID_JOYPAD_L); settle();
			require(runtime.frameScheduler.lastTickSequence == lastVideoTick - 1, "LB selects the previous recorded video boundary");
			const auto restores = restoredStates;
			press(1u << RETRO_DEVICE_ID_JOYPAD_R); settle();
			require(runtime.frameScheduler.lastTickSequence == lastVideoTick && runtime.machine.scheduler.currentNowCycles() == latest,
				"RB replays exactly one recorded frame without rounding drift");
			require(restoredStates == restores && history.inputJournal.endSequence == journalEnd && history.latestCycles() == latest,
				"forward stepping neither restores a checkpoint nor branches recorded future");
		}
		for (int roundTrip = 0; roundTrip < 3; ++roundTrip) {
			press(1u << RETRO_DEVICE_ID_JOYPAD_LEFT);
			const i64 selected = settle();
			require(rewind.positionCycles() == latest - runtime.timing.cpuHz, "Left retains the selected coordinate");
			require(selected <= rewind.positionCycles() && selected > rewind.positionCycles() - runtime.timing.cycleBudgetPerFrame, "machine resolves to the preceding PCRTC boundary");
			const size_t reviewAudio = audioFrames;
			for (int index = 0; index < 5; ++index) frame();
			require(audioFrames == reviewAudio && runtime.machine.scheduler.currentNowCycles() == selected, "review holds machine time and mutes audio");
			snapshot("rewind");
			press(1u << RETRO_DEVICE_ID_JOYPAD_RIGHT);
			require(settle() == latest && rewind.positionCycles() == latest, "Left/Right round trip has no rounding drift");
		}
		buttons = 1u << RETRO_DEVICE_ID_JOYPAD_LEFT;
		for (int index = 0; index < 150 && rewind.positionCycles() != oldest; ++index) frame();
		buttons = 0; frame();
		require(settle() == oldest, "holding Left reaches the oldest boundary");
		press(1u << RETRO_DEVICE_ID_JOYPAD_LEFT);
		require(settle() == oldest, "oldest boundary never wraps");
		snapshot("oldest");
		require(restoredStates != 0 && restoredCycles == oldest, "post-restore notification observes installed machine state");
		const auto playbackSequence = history.inputJournal.endSequence;
		const auto playbackRestores = restoredStates;
		const auto playbackAudio = audioFrames;
		audible = false;
		buttons = menuKeyboard;
		for (int index = 0; index < 21; ++index) frame();
		require(rewind.playing() && menu.active(), "held preview starts replay only once and retains the transport");
		const auto replayedCycles = runtime.machine.scheduler.currentNowCycles() - oldest;
		require(std::abs(replayedCycles - runtime.timing.cpuHz * runtime.timing.frameDurationMs * 20 / 1000) <= runtime.timing.cycleBudgetPerFrame, "replay obeys normal host/PCRTC pacing");
		buttons = 0; frame();
		require(audible && audioFrames > playbackAudio, "paced replay delivers fresh nonzero audio");
		press(menuKeyboard);
		const auto previewPaused = runtime.machine.scheduler.currentNowCycles();
		const auto previewAudio = audioFrames;
		require(!rewind.playing() && rewind.active && history.mode == HistoryMode::Reviewing, "preview pauses replay without takeover");
		for (int index = 0; index < 8; ++index) frame();
		require(runtime.machine.scheduler.currentNowCycles() == previewPaused && rewind.positionCycles() == previewPaused, "pause retains the actual replay position");
		require(audioFrames == previewAudio && history.latestCycles() == latest && history.inputJournal.endSequence == playbackSequence, "pause preserves future and stops audio");
		require(restoredStates == playbackRestores, "Play/Pause does not restore");
		snapshot("playback-paused");
		press(menuKeyboard);
		for (int index = 0; index < 4000 && rewind.playing(); ++index) frame();
		require(runtime.machine.scheduler.currentNowCycles() == latest && !rewind.playing() && menu.active() && rewind.active, "recorded end pauses, not live takeover");
		press(1u << RETRO_DEVICE_ID_JOYPAD_LEFT); settle();
		const auto retained = runtime.machine.scheduler.currentNowCycles();
		menu.dismiss(rewind);
		for (int index = 0; index < 5; ++index) frame();
		require(!menu.active() && rewind.active && runtime.machine.scheduler.currentNowCycles() == retained
			&& history.latestCycles() == latest, "external view navigation retains selected state and recorded future");
		openRewind();
		clickTimeline("timeline_now"); returnLive();
		for (int index = 0; index < 12; ++index) frame();
		require(runtime.machine.scheduler.currentNowCycles() >= latest, "cancel preserves the recorded future");
		openRewind();
		const i64 branchEnd = history.latestCycles();
		press(1u << RETRO_DEVICE_ID_JOYPAD_LEFT);
		settle();
		press(menuKeyboard);
		require(rewind.playing(), "preview starts recorded playback");
		for (int index = 0; index < 7; ++index) frame();
		press(menuKeyboard);
		require(!rewind.playing(), "preview pauses without accepting");
		const i64 branch = runtime.machine.scheduler.currentNowCycles();
		clickTimeline("timeline_continue", 5); returnLive();
		for (int index = 0; index < 20; ++index) frame();
		require(runtime.machine.scheduler.currentNowCycles() > branch && history.latestCycles() < branchEnd, "accept branches at the selected position");
		require(history.checkpointCycles(history.checkpointCount() - 1) == branch, "takeover captures the exact paused playback position, not a nearby checkpoint");
		snapshot("branched");
		openRewind();
		const i64 beforeKeyboard = history.latestCycles();
		press(1u << RETRO_DEVICE_ID_JOYPAD_LEFT); settle();
		press((1u << RETRO_DEVICE_ID_JOYPAD_SELECT) | menuKeyboard); returnLive();
		require(runtime.machine.scheduler.currentNowCycles() >= beforeKeyboard, "rewind -> keyboard preserves the recorded future");
		holdMenuChord();
		require(menu.executionMode() == HostMenuExecution::Rewind, "rewind hold remains available after a keyboard transition");
		press(1u << RETRO_DEVICE_ID_JOYPAD_LEFT); settle();
		const i64 startBranch = runtime.machine.scheduler.currentNowCycles();
		press(menuAccept); returnLive();
		require(!rewind.active && menu.executionMode() == HostMenuExecution::Live
			&& history.checkpointCycles(history.checkpointCount() - 1) == startBranch,
			"A takes over the exact selected point, independently of pointer acceptance");
		checkHeldScanout(runtime.machine, presenter);
		require(software.framebuffer()[0] == 0xff0000ff && software.framebuffer()[1] == 0xff00ff00,
			"the final hidden commit leaves the visible hold on the backbuffer");
		checkSealedScanout(runtime, presenter);
		std::cout << "RUNTIME-HOST-REWIND:PASS\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n'; return 1;
	}
}
