/*
 * entry.cpp - Libretro core entry points
 *
 * This file implements all the required libretro callbacks that RetroArch
 * uses to communicate with the BMSX machine runtime.
 */

#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <cstdlib>
#include <cstdint>
#include <exception>
#include <stdexcept>
#include <string>
#include <array>
#include <iterator>
#include <memory>
#include <optional>
#include <span>
#include <vector>

#include "audio_output.h"
#include "common/compiler.h"
#include "bmsx_libretro.h"
#include "common/endian.h"
#include "content.h"
#include "host_frame.h"
#if BMSX_ENABLE_GLES2
#include "gles_frame_worker.h"
#endif
#include "host_overlay_menu.h"
#include "input.h"
#include "libretro_state.h"
#include "platform_profile.h"
#include "presentation_state.h"
#include "rewind.h"
#include "runtime_error.h"
#include "video_output.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"
#include "spec/gx/gp1.h"
#include "machine/devices/gx/gpu_display.h"
#include "machine/devices/gx/gpu_pcrtc.h"
#include "machine/runtime/runtime.h"
#include "render/shared/bmsx_font.h"
#include "render/video_presenter.h"
#if BMSX_ENABLE_GLES2
#include "render/backend/gles2/backend.h"
#endif

// Core info
static constexpr const char* CORE_NAME = "BMSX";
static constexpr const char* CORE_VERSION = "1.0.0";
static constexpr const char* VALID_EXTENSIONS = "rom|bmsx";

// Libretro callbacks
static retro_environment_t environ_cb = nullptr;
static retro_video_refresh_t video_cb = nullptr;
static retro_audio_sample_t audio_cb = nullptr;
static retro_audio_sample_batch_t audio_batch_cb = nullptr;
static retro_input_poll_t input_poll_cb = nullptr;
static retro_input_state_t input_state_cb = nullptr;
static retro_log_callback logging;

static bool RETRO_CALLCONV supervisor_request_line_low(void) {
	return false;
}

static bmsx_supervisor_request_line_t g_supervisor_request_line_cb =
	supervisor_request_line_low;

static void RETRO_CALLCONV set_audio_transport_suspended_noop(bool) {
}

static bmsx_set_audio_transport_suspended_t g_set_audio_transport_suspended_cb =
	set_audio_transport_suspended_noop;

enum class HardwareContextLifecycle : uint8_t {
	Software,
	AwaitingReset,
	Ready,
	Fatal,
};

static retro_hw_render_callback g_hw_render;
static HardwareContextLifecycle g_hw_context_lifecycle = HardwareContextLifecycle::Software;
static bmsx::BackendType g_active_backend = bmsx::BackendType::Software;
static std::string g_backend_error;
static std::string g_system_dir;

static std::unique_ptr<bmsx::LibretroInput> g_input;
static std::unique_ptr<bmsx::LibretroAudioOutput> g_audio_output;
static bmsx::LibretroVideoOutput g_video_output;
#if BMSX_ENABLE_GLES2
// The frontend supplies a framebuffer for the visible part only. Move the
// final pass (including overlays) into it without a copy or an extra pass.
class LibretroGLES2Backend final : public bmsx::OpenGLES2Backend {
public:
	using OpenGLES2Backend::OpenGLES2Backend;
	void activateDefaultRenderTarget() override {
		OpenGLES2Backend::activateDefaultRenderTarget();
		const auto& raster = g_video_output.raster();
		if (raster.insetX || raster.insetY)
			drawState.viewport(-raster.insetX, -raster.insetY, raster.width, raster.height);
	}
};
#endif
static std::unique_ptr<bmsx::VideoPresenter> g_video_presenter;
static std::unique_ptr<bmsx::Font> g_default_font;
static const bmsx::SoftwarePresentationTarget* g_software_target = nullptr;
static std::unique_ptr<bmsx::LibretroContent> g_content;
#if defined(BMSX_DIAGNOSTIC_APU)
static void RETRO_CALLCONV read_apu_profile(BmsxApuProfile* output) {
	const auto apu = g_content->runtime.machine.audioController.diagnostics();
	const auto& mix = apu.mix;
	*output = {
		apu.clock.sampleSequence, apu.queuedFrames,
		mix.frames, mix.voiceFrames, mix.channelFrames, mix.badpVoiceFrames, mix.filteredVoiceFrames,
		mix.commands, mix.plays, apu.clock.transferWords,
		mix.renderNs, mix.badpVoiceNs, mix.otherVoiceNs, mix.outputNs,
		mix.commandNs, apu.clock.transferNs, g_audio_output->resampleNs, g_audio_output->deliveryNs,
	};
}
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
static void RETRO_CALLCONV read_execution_profile(BmsxExecutionProfile* output) {
	const auto& machine = g_content->runtime.machine;
	const auto& gc = machine.cpu.diagnosticGcProfile();
	*output = {
		machine.scheduler.nowCycles(), machine.scheduler.diagnosticCpuSliceCount,
		machine.scheduler.diagnosticCpuSliceConsumedCycles,
		gc.collections, gc.totalNanoseconds, gc.rootsNanoseconds, gc.traceNanoseconds,
		gc.weakNanoseconds, gc.sweepNanoseconds, gc.stringReclaimNanoseconds,
		gc.fullCollections, gc.steps, gc.maxStepNanoseconds, gc.stepsOver2ms, gc.stepsOver8ms, gc.markAgainNanoseconds, gc.atomicNanoseconds,
		machine.scheduler.diagnosticInterpreterOpcodes.newt, machine.scheduler.diagnosticInterpreterOpcodes.call,
		machine.scheduler.diagnosticInterpreterOpcodes.setfield, machine.scheduler.diagnosticInterpreterOpcodes.concat,
		machine.scheduler.diagnosticInterpreterOpcodes.concatn,
	};
}
#endif
static std::optional<bmsx::OnScreenKeyboard> g_keyboard_model;
static std::optional<bmsx::HostOnScreenKeyboard> g_keyboard_view;
static std::optional<bmsx::HostKeyboardInteraction> g_keyboard_interaction;
static std::optional<bmsx::HostOverlayMenu> g_overlay_menu;
static std::optional<bmsx::RenderPresentationState> g_presentation;
static std::optional<bmsx::HostRewind> g_rewind;
#if BMSX_ENABLE_GLES2
static std::unique_ptr<bmsx::GlesFrameWorker> g_gles_frame_worker;
#endif
static double g_frame_time_sec =
	static_cast<double>(bmsx::HZ_SCALE)
	/ static_cast<double>(bmsx::GX_GPU_PCRTC_RESET_REFRESH_UFPS_SCALED);
static int64_t g_runtime_ufps_scaled = 0;
static bool g_single_guest_tick = false;

static int32_t RETRO_CALLCONV read_active_execution_domain_id(void) {
	return g_content->runtime.machine.cpu.activeExecutionDomain();
}

static void RETRO_CALLCONV read_guest_progress(BmsxGuestProgress* progress) {
	const auto& runtime = g_content->runtime;
	*progress = {runtime.frameScheduler.lastTickSequence, runtime.machine.scheduler.currentNowCycles()};
}

static void RETRO_CALLCONV cancel_keyboard_input(void) {
	g_input->cancelKeyboardControlShortcutGesture();
}

static void RETRO_CALLCONV cancel_gamepad_input(unsigned port) {
	g_input->cancelGamepadControlShortcutGesture(port);
}

static int64_t g_current_ufps_scaled = bmsx::GX_GPU_PCRTC_RESET_REFRESH_UFPS_SCALED;

#if BMSX_ENABLE_GLES2
static bool RETRO_CALLCONV read_gx_upload_profile_frame(
		uint64_t afterRenderFrameSerial,
	BmsxGxUploadProfileFrame* frame) {
	auto* backend = &static_cast<bmsx::OpenGLES2Backend&>(
		g_video_presenter->backend());
	bmsx::GxUploadProfileFrame profile;
	if (!backend->readGxUploadProfileFrame(afterRenderFrameSerial, profile)) {
		return false;
	}
	*frame = BmsxGxUploadProfileFrame{
		profile.renderFrameSerial,
		profile.commands,
		profile.logicalBytes,
		profile.hostCalls,
		profile.hostBytes,
		profile.elapsedNanoseconds,
		profile.maxCommandNanoseconds,
		profile.softwareScanoutPixels,
		profile.softwareScanoutNanoseconds,
		profile.scanoutUploadCalls,
		profile.scanoutUploadBytes,
		profile.scanoutUploadNanoseconds,
	};
	return true;
}
#endif

static void sync_current_av_info(int64_t ufps_scaled) {
	g_video_output.setFrameRate(ufps_scaled);
	g_current_ufps_scaled = ufps_scaled;
	const auto& timing = g_video_output.avInfo().timing;
	g_frame_time_sec = 1.0 / timing.fps;
	g_audio_output->setSampleRate(timing.sample_rate);
}

static void RETRO_CALLCONV keyboard_event(bool down, unsigned keycode, uint32_t character, uint16_t key_modifiers) {
	(void)character;
	(void)key_modifiers;
	g_input->postKeyboardEvent(keycode, down);
}

static constexpr const char* kOptionRewindRecording = "bmsx_rewind_recording";
static constexpr const char* kOptionGlesThreaded = "bmsx_gles2_threaded";
static constexpr const char* kOptionGamepadHoldAction = "bmsx_gamepad_hold_action";
static constexpr const char* kGamepadHoldRewind = "rewind";
static constexpr const char* kGamepadHoldExit = "exit";
static constexpr const char* kOptionGamepadLetters = "bmsx_gamepad_letters";
static constexpr const char* kGamepadLettersXbox = "xbox";
static constexpr const char* kGamepadLettersNintendo = "nintendo";
static constexpr const char* kOptionRenderBackend = "bmsx_render_backend";
static constexpr const char* kRenderBackendSoftware = "software";
static constexpr const char* kRenderBackendGLES2 = "gles2";
static constexpr const char* kOptionCrtPostprocessing = "bmsx_crt_postprocessing";
static constexpr const char* kCrtPostprocessingOff = "off";
static constexpr const char* kCrtPostprocessingOn = "on";
static constexpr const char* kOptionCrtNoise = "bmsx_crt_noise";
static constexpr const char* kOptionCrtColorBleed = "bmsx_crt_color_bleed";
static constexpr const char* kOptionCrtScanlines = "bmsx_crt_scanlines";
static constexpr const char* kOptionCrtBlur = "bmsx_crt_blur";
static constexpr const char* kOptionCrtGlow = "bmsx_crt_glow";
static constexpr const char* kOptionCrtFringing = "bmsx_crt_fringing";
static constexpr const char* kOptionCrtAperture = "bmsx_crt_aperture";
static constexpr const char* kOptionDither = "bmsx_dither";
static constexpr const char* kOptionHostShowUsageGizmo = "bmsx_host_show_usage_gizmo";
static constexpr const char* kToggleOff = "off";
static constexpr const char* kToggleOn = "on";
static constexpr const char* kDitherOff = "off";
static constexpr const char* kDitherRGB565 = "rgb565";
static constexpr const char* kDitherMSX10 = "msx10";

enum class RenderBackendPreference {
	Auto,
	Software,
	GLES2
};

static RenderBackendPreference g_backend_preference = RenderBackendPreference::Auto;
// Read from the options in retro_init.
static bool g_crt_postprocessing_enabled;
static bool g_crt_noise_enabled;
static bool g_crt_color_bleed_enabled;
static bool g_crt_scanlines_enabled;
static bool g_crt_blur_enabled;
static bool g_crt_glow_enabled;
static bool g_crt_fringing_enabled;
static bool g_crt_aperture_enabled;
static bmsx::DeviceQuantizeMode g_device_quantize_mode = bmsx::DeviceQuantizeMode::None;
static bool g_resource_usage_gizmo_enabled = false;

static retro_core_option_v2_category g_option_categories_us[] = {
	{"video", "Video", "Video settings."},
	{"host", "Host", "Host features."},
	{nullptr, nullptr, nullptr},
};

static retro_core_option_v2_definition g_option_defs_us[] = {
	{
		kOptionRenderBackend,
		"Render Backend",
		"Render Backend",
		"Select the renderer backend. Requires restart.",
		"Select the renderer backend. Requires restart.",
		"video",
#if BMSX_ENABLE_GLES2
		{
			{kRenderBackendGLES2, "GLES2"},
			{kRenderBackendSoftware, "Software"},
			{nullptr, nullptr},
		},
		kRenderBackendGLES2
#else
		{
			{kRenderBackendSoftware, "Software"},
			{nullptr, nullptr},
		},
		kRenderBackendSoftware
#endif
	},
	{
		bmsx::PICTURE_OPTION,
		"Picture",
		"Picture",
		"Fit the whole picture or zoom in, cropping up to the selected percentage per edge.",
		nullptr,
		"video",
		{
			bmsx::PICTURE_MODES[0].option,
			bmsx::PICTURE_MODES[1].option,
			bmsx::PICTURE_MODES[2].option,
			{nullptr, nullptr},
		},
		bmsx::PICTURE_MODES[0].option.value
	},
	{
		kOptionCrtPostprocessing,
		"CRT Post-processing",
		"CRT Post-processing",
		"Enable CRT post-processing.",
		"Enable CRT post-processing.",
		"video",
		{
			{kCrtPostprocessingOff, "Off"},
			{kCrtPostprocessingOn, "On"},
			{nullptr, nullptr},
		},
		kCrtPostprocessingOn
	},
	{
		kOptionCrtNoise,
		"CRT Noise",
		"CRT Noise",
		"Toggle CRT noise/grain.",
		"Toggle CRT noise/grain.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOn
	},
	{
		kOptionCrtColorBleed,
		"CRT Color Bleed",
		"CRT Color Bleed",
		"Toggle CRT color bleed.",
		"Toggle CRT color bleed.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOn
	},
	{
		kOptionCrtScanlines,
		"CRT Scanlines",
		"CRT Scanlines",
		"Toggle CRT scanlines.",
		"Toggle CRT scanlines.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOn
	},
	{
		kOptionCrtBlur,
		"CRT Blur",
		"CRT Blur",
		"Toggle CRT blur.",
		"Toggle CRT blur.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOn
	},
	{
		kOptionCrtGlow,
		"CRT Glow",
		"CRT Glow",
		"Toggle CRT glow.",
		"Toggle CRT glow.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOn
	},
	{
		kOptionCrtFringing,
		"CRT Fringing",
		"CRT Fringing",
		"Toggle CRT fringing.",
		"Toggle CRT fringing.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOn
	},
	{
		kOptionCrtAperture,
		"CRT Aperture",
		"CRT Aperture",
		"Toggle CRT aperture grille.",
		"Toggle CRT aperture grille.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOn
	},
	{
		kOptionDither,
		"Output Dither",
		"Output Dither",
		"Select host output color quantization.",
		"Select host output color quantization.",
		"video",
		{
			{kDitherOff, "Off"},
			{kDitherRGB565, "RGB565"},
			{kDitherMSX10, "MSX10 3:4:3"},
			{nullptr, nullptr},
		},
		kDitherOff
	},
	{
		kOptionHostShowUsageGizmo,
		"Show Usage Gizmo",
		"Show Usage Gizmo",
		"Toggle the CPU/RAM/VRAM usage overlay.",
		"Toggle the CPU/RAM/VRAM usage overlay.",
		"video",
		{
			{kToggleOff, "Off"},
			{kToggleOn, "On"},
			{nullptr, nullptr},
		},
		kToggleOff
	},
	{
		kOptionRewindRecording,
		"Rewind Recording",
		"Rewind Recording",
		"Record periodic checkpoints for rewind. Disabling recording does not disable save states.",
		"Record periodic checkpoints for rewind. Disabling recording does not disable save states.",
		"host",
		{{kToggleOff, "Off"}, {kToggleOn, "On"}, {nullptr, nullptr}},
		kToggleOn
	},
	{
		kOptionGlesThreaded,
		"Threaded GLES2 Submission",
		"Threaded GLES2 Submission",
		"Run the machine on a worker thread while the frontend thread submits GX work. GLES2 only. Requires restart.",
		"Run the machine on a worker thread while the frontend thread submits GX work. GLES2 only. Requires restart.",
		"video",
		{{kToggleOff, "Off"}, {kToggleOn, "On"}, {nullptr, nullptr}},
		kToggleOn
	},
	{
		kOptionGamepadHoldAction,
		"Select + Start Hold",
		"Select + Start Hold",
		"Choose the action for holding Select and Start on a controller.",
		"Choose the action for holding Select and Start on a controller.",
		"host",
		{{kGamepadHoldRewind, "Rewind"}, {kGamepadHoldExit, "Exit Game"}, {nullptr, nullptr}},
		kGamepadHoldRewind
	},
	{
		kOptionGamepadLetters,
		"Gamepad Letters",
		"Gamepad Letters",
		"Choose where the controller has its A, B, X and Y, so that the BMSX menu and on-screen keyboard show the right letters. On a Nintendo controller the menu goes back with the left button.",
		"Choose where the controller has its A, B, X and Y, so that the BMSX menu and on-screen keyboard show the right letters. On a Nintendo controller the menu goes back with the left button.",
		"host",
		{{kGamepadLettersXbox, "Xbox (A at the bottom)"}, {kGamepadLettersNintendo, "Nintendo (A on the right)"}, {nullptr, nullptr}},
		kGamepadLettersXbox
	},
	{nullptr, nullptr, nullptr, nullptr, nullptr, nullptr, {{nullptr, nullptr}}, nullptr}
};

static retro_core_options_v2 g_options_us = {
	g_option_categories_us,
	g_option_defs_us
};

// Forward declarations
static void fallback_log(enum retro_log_level level, const char* fmt, ...);
static void hw_context_reset();
static void hw_context_destroy();
static void set_core_options();
static RenderBackendPreference read_backend_preference();
#if BMSX_ENABLE_GLES2
static RenderBackendPreference parse_backend_preference(const char* value);
#endif
static bmsx::BackendType resolve_backend_preference(RenderBackendPreference preference);
static bool is_hardware_backend(bmsx::BackendType type);
static const char* backend_label(bmsx::BackendType type);
static void fail_hardware_backend(bmsx::BackendType backend, const char* reason);
static bool read_crt_postprocessing_enabled();
static bool read_crt_noise_enabled();
static bool read_crt_color_bleed_enabled();
static bool read_crt_scanlines_enabled();
static bool read_crt_blur_enabled();
static bool read_crt_glow_enabled();
static bool read_crt_fringing_enabled();
static bool read_crt_aperture_enabled();
static bmsx::DeviceQuantizeMode read_device_quantize_mode();
static bool read_toggle_option(const char* key, const char* label);
static bool read_resource_usage_gizmo_enabled();
static bmsx::HostMenuShortcutAction read_gamepad_hold_action();
static void apply_gamepad_letters();
static size_t RETRO_CALLCONV rewind_recording_size();
static size_t RETRO_CALLCONV save_rewind_recording(void* data);
static bool RETRO_CALLCONV load_rewind_recording(const void* data, size_t size, bool review);
static bool RETRO_CALLCONV rewind_recording_playing();

/* ============================================================================
 * Libretro callback setters
 * ============================================================================
 */

static bmsx::BackendType resolve_backend_preference(RenderBackendPreference preference) {
#if !BMSX_ENABLE_GLES2
	(void)preference;
	return bmsx::BackendType::Software;
#else
	if (preference == RenderBackendPreference::Software) {
		return bmsx::BackendType::Software;
	}
	if (preference == RenderBackendPreference::GLES2) {
		return bmsx::BackendType::OpenGLES2;
	}
	return bmsx::BackendType::OpenGLES2;
#endif
}

static bool is_hardware_backend(bmsx::BackendType type) {
	switch (type) {
		case bmsx::BackendType::Software:
			return false;
		case bmsx::BackendType::OpenGLES2:
			return true;
		default:
			throw BMSX_RUNTIME_ERROR("[BMSX] Unsupported libretro backend.");
	}
}

static const char* backend_label(bmsx::BackendType type) {
	switch (type) {
		case bmsx::BackendType::Software:
			return "Software";
		case bmsx::BackendType::OpenGLES2:
			return "GLES2";
		default:
			throw BMSX_RUNTIME_ERROR("[BMSX] Unsupported libretro backend.");
	}
}

static bool isHardwareBackendActive() {
	switch (g_hw_context_lifecycle) {
		case HardwareContextLifecycle::AwaitingReset:
		case HardwareContextLifecycle::Ready:
			return is_hardware_backend(g_active_backend);
		case HardwareContextLifecycle::Software:
		case HardwareContextLifecycle::Fatal:
			return false;
	}
	BMSX_UNREACHABLE();
}

static bool offerGxUploadProfileInterface(retro_environment_t environment) {
#if BMSX_ENABLE_GLES2
	if (isHardwareBackendActive()) {
		BmsxGxUploadProfileInterface gxUploadProfileInterface{
			read_gx_upload_profile_frame,
		};
		return environment(
			BMSX_ENVIRONMENT_SET_GX_UPLOAD_PROFILE_INTERFACE,
			&gxUploadProfileInterface);
	}
#else
	(void)environment;
#endif
	return false;
}

static void set_core_options() {
	environ_cb(RETRO_ENVIRONMENT_SET_CORE_OPTIONS_V2, &g_options_us);
}

// The option table is the one statement of each option's default: a frontend
// that registered no options reads the same values the table declares.
static const char* option_default(const char* key) {
	const retro_core_option_v2_definition* option = g_option_defs_us;
	while (std::strcmp(option->key, key) != 0) ++option;
	return option->default_value;
}

static const char* read_option(const char* key) {
	retro_variable var{key, nullptr};
	return environ_cb(RETRO_ENVIRONMENT_GET_VARIABLE, &var) && var.value ? var.value : option_default(key);
}

static bmsx::i32 read_picture() {
	const char* value = read_option(bmsx::PICTURE_OPTION);
	for (bmsx::i32 index = 0; index < std::ssize(bmsx::PICTURE_MODES); ++index) {
		if (std::strcmp(value, bmsx::PICTURE_MODES[index].option.value) == 0) return index;
	}
	throw std::invalid_argument(std::string("Unknown libretro picture option: ") + value);
}

#if BMSX_ENABLE_GLES2
static RenderBackendPreference parse_backend_preference(const char* value) {
	if (!value[0]) return RenderBackendPreference::Auto;
	if (std::strcmp(value, kRenderBackendSoftware) == 0 || std::strcmp(value, "Software") == 0) {
		return RenderBackendPreference::Software;
	}
	if (std::strcmp(value, kRenderBackendGLES2) == 0 || std::strcmp(value, "GLES2") == 0) {
		return RenderBackendPreference::GLES2;
	}
	logging.log(RETRO_LOG_WARN,
				"[BMSX] Unknown render backend option '%s', using automatic backend selection\n",
				value);
	return RenderBackendPreference::Auto;
}
#endif

static bool parse_toggle_option(const char* value, const char* label, bool default_value) {
	if (!value[0]) return default_value;
	if (std::strcmp(value, kToggleOn) == 0 || std::strcmp(value, "On") == 0) {
		return true;
	}
	if (std::strcmp(value, kToggleOff) == 0 || std::strcmp(value, "Off") == 0) {
		return false;
	}
	logging.log(RETRO_LOG_WARN,
				"[BMSX] Unknown %s option '%s', using %s\n",
				label, value, default_value ? "on" : "off");
	return default_value;
}

static RenderBackendPreference read_backend_preference() {
#if !BMSX_ENABLE_GLES2
	return RenderBackendPreference::Software;
#else
	return parse_backend_preference(read_option(kOptionRenderBackend));
#endif
}

static bool read_crt_postprocessing_enabled() {
	return read_toggle_option(kOptionCrtPostprocessing, "CRT post-processing");
}

static bool read_resource_usage_gizmo_enabled() {
	return read_toggle_option(kOptionHostShowUsageGizmo, "Show Usage Gizmo");
}

static bmsx::HostMenuShortcutAction read_gamepad_hold_action() {
	return std::strcmp(read_option(kOptionGamepadHoldAction), kGamepadHoldExit) == 0
		? bmsx::HostMenuShortcutAction::ExitGame
		: bmsx::HostMenuShortcutAction::Rewind;
}

static void apply_gamepad_letters() {
	const bool nintendo = std::strcmp(read_option(kOptionGamepadLetters), kGamepadLettersNintendo) == 0;
	if (nintendo == g_input->nintendoLetters()) return;
	g_input->setNintendoLetters(nintendo);
	g_keyboard_view->setNintendoLetters(nintendo);
}

// The buttons of each player's gamepads are remembered in the save directory.
static void remember_gamepad_buttons() {
	const char* save_dir = nullptr;
	if (!environ_cb(RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY, &save_dir) || !save_dir) return;
	for (size_t player = 0; player < g_input->gamepadPortRemaps.size(); ++player) {
		bmsx::GamepadPortRemap& remap = g_input->gamepadPortRemaps[player];
		const std::string path = std::string(save_dir) + "/bmsx.gamepad." + std::to_string(player + 1);
		bmsx::GamepadPortRemap::Targets targets;
		if (std::ifstream(path, std::ios::binary).read(reinterpret_cast<char*>(targets.data()), sizeof(targets))) remap.restore(targets);
		remap.onChange = [&remap, path] {
			std::ofstream(path, std::ios::binary).write(reinterpret_cast<const char*>(remap.targets().data()), sizeof(targets));
		};
	}
}

static bool read_toggle_option(const char* key, const char* label) {
	const bool default_value = std::strcmp(option_default(key), kToggleOn) == 0;
	return parse_toggle_option(read_option(key), label, default_value);
}

static bool read_crt_noise_enabled() {
	return read_toggle_option(kOptionCrtNoise, "CRT Noise");
}

static bool read_crt_color_bleed_enabled() {
	return read_toggle_option(kOptionCrtColorBleed, "CRT Color Bleed");
}

static bool read_crt_scanlines_enabled() {
	return read_toggle_option(kOptionCrtScanlines, "CRT Scanlines");
}

static bool read_crt_blur_enabled() {
	return read_toggle_option(kOptionCrtBlur, "CRT Blur");
}

static bool read_crt_glow_enabled() {
	return read_toggle_option(kOptionCrtGlow, "CRT Glow");
}

static bool read_crt_fringing_enabled() {
	return read_toggle_option(kOptionCrtFringing, "CRT Fringing");
}

static bool read_crt_aperture_enabled() {
	return read_toggle_option(kOptionCrtAperture, "CRT Aperture");
}

static bmsx::DeviceQuantizeMode read_device_quantize_mode() {
	const char* value = read_option(kOptionDither);
	if (std::strcmp(value, kDitherRGB565) == 0) return bmsx::DeviceQuantizeMode::Rgb565;
	if (std::strcmp(value, kDitherMSX10) == 0) return bmsx::DeviceQuantizeMode::Msx10Rgb343;
	return bmsx::DeviceQuantizeMode::None;
}

static void fail_hardware_backend(bmsx::BackendType backend, const char* reason) {
	g_active_backend = backend;
	g_backend_error = reason;
	g_hw_context_lifecycle = HardwareContextLifecycle::Fatal;
	logging.log(RETRO_LOG_ERROR, "%s\n", reason);
	retro_message msg;
	msg.msg = g_backend_error.c_str();
	msg.frames = 240;
	environ_cb(RETRO_ENVIRONMENT_SET_MESSAGE, &msg);
}

static void request_hw_context_for_backend(bmsx::BackendType backend) {
	g_backend_error.clear();
	g_hw_context_lifecycle = HardwareContextLifecycle::Software;
	if (!is_hardware_backend(backend)) {
		return;
	}

	g_hw_context_lifecycle = HardwareContextLifecycle::AwaitingReset;
	std::memset(&g_hw_render, 0, sizeof(g_hw_render));
	g_hw_render.context_type = RETRO_HW_CONTEXT_OPENGLES2;
	g_hw_render.context_reset = hw_context_reset;
	g_hw_render.context_destroy = hw_context_destroy;
	g_hw_render.depth = false;
	g_hw_render.stencil = false;
	// Row 0 of the frame is its top: a host can scan the frame out as it is.
	g_hw_render.bottom_left_origin = false;
	g_hw_render.cache_context = false;
	g_hw_render.version_major = 2;
	g_hw_render.version_minor = 0;
	g_hw_render.debug_context = false;

	logging.log(RETRO_LOG_INFO, "[BMSX] Requesting HW context for backend %s\n", backend_label(backend));

	if (!environ_cb(RETRO_ENVIRONMENT_SET_HW_RENDER, &g_hw_render)) {
		// A frontend built against desktop OpenGL has no OpenGL ES context to give.
		g_hw_render.context_type = RETRO_HW_CONTEXT_OPENGL;
	}
	if (g_hw_render.context_type == RETRO_HW_CONTEXT_OPENGL && !environ_cb(RETRO_ENVIRONMENT_SET_HW_RENDER, &g_hw_render)) {
		const std::string reason =
			std::string("[BMSX] ") + backend_label(backend) +
			" backend failed: RETRO_ENVIRONMENT_SET_HW_RENDER rejected by frontend";
		fail_hardware_backend(backend, reason.c_str());
		return;
	}
}

void retro_set_environment(retro_environment_t cb) {
	// RetroArch may reinstall this callback inside one core session. AV publication
	// validity follows retro_init/retro_deinit, not the callback function address.
	environ_cb = cb;
	g_video_output.setEnvironment(cb);
	if (g_input) {
		BmsxInputLifecycleInterface lifecycle{cancel_keyboard_input, cancel_gamepad_input};
		cb(BMSX_ENVIRONMENT_SET_INPUT_LIFECYCLE_INTERFACE, &lifecycle);
	}
	offerGxUploadProfileInterface(cb);
	BmsxRewindRecordingInterface rewindRecordingInterface{rewind_recording_size, save_rewind_recording, load_rewind_recording, rewind_recording_playing};
	cb(BMSX_ENVIRONMENT_SET_REWIND_RECORDING_INTERFACE, &rewindRecordingInterface);
	BmsxExecutionDomainInterface executionDomainInterface{
		read_active_execution_domain_id,
	};
	cb(BMSX_ENVIRONMENT_SET_EXECUTION_DOMAIN_INTERFACE,
		&executionDomainInterface);
	BmsxGuestProgressInterface guestProgressInterface{read_guest_progress};
	cb(BMSX_ENVIRONMENT_SET_GUEST_PROGRESS_INTERFACE, &guestProgressInterface);
#if defined(BMSX_DIAGNOSTIC_APU)
	BmsxApuProfileInterface apuProfile{read_apu_profile};
	cb(BMSX_ENVIRONMENT_SET_APU_PROFILE_INTERFACE, &apuProfile);
#endif
	BmsxSupervisorRequestInterface supervisorRequestInterface{
		supervisor_request_line_low,
	};
	if (cb(BMSX_ENVIRONMENT_GET_SUPERVISOR_REQUEST_INTERFACE,
			&supervisorRequestInterface)) {
		g_supervisor_request_line_cb =
			supervisorRequestInterface.request_line_high;
	} else {
		g_supervisor_request_line_cb = supervisor_request_line_low;
	}
	BmsxAudioTransportInterface audioTransportInterface{
		set_audio_transport_suspended_noop,
	};
	if (cb(BMSX_ENVIRONMENT_GET_AUDIO_TRANSPORT_INTERFACE,
			&audioTransportInterface)) {
		g_set_audio_transport_suspended_cb = audioTransportInterface.set_suspended;
	} else {
		g_set_audio_transport_suspended_cb = set_audio_transport_suspended_noop;
	}

	// Try to get logging interface
	if (!cb(RETRO_ENVIRONMENT_GET_LOG_INTERFACE, &logging)) {
	logging.log = fallback_log;
	}

	// System firmware can run with the cartridge socket empty.
	bool no_game = true;
	cb(RETRO_ENVIRONMENT_SET_SUPPORT_NO_GAME, &no_game);

	uint64_t serialization_quirks = RETRO_SERIALIZATION_QUIRK_MUST_INITIALIZE;
	cb(RETRO_ENVIRONMENT_SET_SERIALIZATION_QUIRKS, &serialization_quirks);

	// RetroPad ids are positional; each frontend port uses the same BMSX
	// button labels. Pointer and mouse belong to the single shared cursor.
	static_assert(BMSX_LIBRETRO_JOYPAD_PORTS == bmsx::INPUT_CONTROLLER_PAD_COUNT);
	static constexpr auto descriptors = [] {
		constexpr const char* buttons[] = {"A","X","Select","Start","Up","Down","Left","Right",
			"B","Y","L","R","L2","R2","L3","R3"};
		constexpr retro_input_descriptor pointer[] = {
			{0, RETRO_DEVICE_MOUSE, 0, RETRO_DEVICE_ID_MOUSE_LEFT, "Pointer Primary"},
			{0, RETRO_DEVICE_MOUSE, 0, RETRO_DEVICE_ID_MOUSE_RIGHT, "Pointer Secondary"},
			{0, RETRO_DEVICE_MOUSE, 0, RETRO_DEVICE_ID_MOUSE_MIDDLE, "Pointer Aux"},
			{0, RETRO_DEVICE_MOUSE, 0, RETRO_DEVICE_ID_MOUSE_BUTTON_4, "Pointer Back"},
			{0, RETRO_DEVICE_MOUSE, 0, RETRO_DEVICE_ID_MOUSE_BUTTON_5, "Pointer Forward"},
			{0, RETRO_DEVICE_POINTER, 0, RETRO_DEVICE_ID_POINTER_X, "Pointer X"},
			{0, RETRO_DEVICE_POINTER, 0, RETRO_DEVICE_ID_POINTER_Y, "Pointer Y"},
		};
		std::array<retro_input_descriptor, BMSX_LIBRETRO_JOYPAD_PORTS * std::size(buttons) + std::size(pointer) + 1> out{};
		size_t i = 0;
		for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port)
			for (unsigned id = 0; id < std::size(buttons); ++id)
				out[i++] = {port, RETRO_DEVICE_JOYPAD, 0, id, buttons[id]};
		for (auto descriptor : pointer) out[i++] = descriptor;
		return out;
	}();
	cb(RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS, (void*)descriptors.data());

	// RetroArch reports the devices only of the ports that the core declares.
	static constexpr retro_controller_description gamepadType{"Gamepad", RETRO_DEVICE_JOYPAD};
	static constexpr auto controllerPorts = [] {
		std::array<retro_controller_info, BMSX_LIBRETRO_JOYPAD_PORTS + 1> out{};
		for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port) out[port] = {&gamepadType, 1};
		return out;
	}();
	cb(RETRO_ENVIRONMENT_SET_CONTROLLER_INFO, (void*)controllerPorts.data());

	set_core_options();
}

void retro_set_video_refresh(retro_video_refresh_t cb) {
	video_cb = cb;
}

void retro_set_audio_sample(retro_audio_sample_t cb) { audio_cb = cb; }

void retro_set_audio_sample_batch(retro_audio_sample_batch_t cb) {
	audio_batch_cb = cb;
}

void retro_set_input_poll(retro_input_poll_t cb) {
	input_poll_cb = cb;
	if (g_input) {
		g_input->setInputPollCallback(cb);
	}
}

void retro_set_input_state(retro_input_state_t cb) {
	input_state_cb = cb;
	if (g_input) {
		g_input->setInputStateCallback(cb);
	}
}

static void sync_runtime_timing(bmsx::Runtime& runtime) {
	if (runtime.timing.ufpsScaled == g_runtime_ufps_scaled) {
		return;
	}
	g_runtime_ufps_scaled = runtime.timing.ufpsScaled;
	g_input->setFrameDurationMs(runtime.timing.frameDurationMs);
	g_audio_output->setEmulationFrameTimeSec(
		static_cast<bmsx::f64>(bmsx::HZ_SCALE)
		/ static_cast<bmsx::f64>(g_runtime_ufps_scaled));
}

static void activate_runtime(bmsx::Runtime& runtime) {
#if BMSX_ENABLE_GLES2
	g_gles_frame_worker.reset();
	if (g_active_backend == bmsx::BackendType::OpenGLES2
		&& read_toggle_option(kOptionGlesThreaded, "Threaded GLES2 submission")) {
		g_gles_frame_worker = std::make_unique<bmsx::GlesFrameWorker>(runtime,
			*g_video_presenter, *g_input, *g_presentation, *g_overlay_menu, g_single_guest_tick);
		logging.log(RETRO_LOG_INFO, "[BMSX] Threaded GLES submission enabled\n");
	}
#endif
	g_rewind.emplace(runtime, *g_video_presenter, *g_presentation);
	const bool recordRewind = read_toggle_option(kOptionRewindRecording, "Rewind Recording");
	g_rewind->setRecordingEnabled(recordRewind);
	g_input->setGamepadHoldAction(read_gamepad_hold_action());
	apply_gamepad_letters();
	logging.log(RETRO_LOG_INFO, "[BMSX] Rewind recording %s\n", recordRewind ? "enabled" : "disabled");
	g_audio_output->resetPlayback();
	g_presentation->reset(*g_video_presenter, runtime);
	sync_runtime_timing(runtime);
	runtime.frameScheduler.clearQueuedTime();
	bmsx::flushLibretroSystemOutput(runtime, logging);
	// Recording takes its first checkpoint before the first frame. A hardware backend holds
	// VRAM in its context, so there it starts when the frontend hands that context over.
	if (g_hw_context_lifecycle == HardwareContextLifecycle::Software) g_rewind->service(true);
}

static void unload_content() {
#if BMSX_ENABLE_GLES2
	g_gles_frame_worker.reset();
#endif
	const bool wasLoaded = g_content != nullptr;
	if (wasLoaded) {
		g_input->reset();
		g_overlay_menu->resetInputState(*g_rewind);
		g_presentation->clearPresentation();
	}
	g_rewind.reset();
	g_content.reset();
	g_runtime_ufps_scaled = 0;
	if (wasLoaded) {
		logging.log(RETRO_LOG_INFO, "[BMSX] ROM unloaded\n");
	}
}

static bool load_default_content() {
	unload_content();
	g_content = bmsx::loadLibretroContent(
		g_system_dir,
		{},
		*g_input,
		logging);
	if (!g_content) return false;
	activate_runtime(g_content->runtime);
	logging.log(RETRO_LOG_INFO, "[BMSX] Booted system ROM firmware\n");
	return true;
}

static bool load_content_from_path(const std::string& path) {
	unload_content();
	g_content = bmsx::loadLibretroContent(
		g_system_dir,
		path,
		*g_input,
		logging);
	if (!g_content) return false;
	activate_runtime(g_content->runtime);
	return true;
}

static void reset_hardware_context() {
#if BMSX_ENABLE_GLES2
	auto& presenter = *g_video_presenter;
	auto& backend = static_cast<bmsx::OpenGLES2Backend&>(presenter.backend());
	logging.log(RETRO_LOG_INFO, "[BMSX] onContextReset: begin\n");
	backend.resizePresentationTarget(
		static_cast<bmsx::i32>(presenter.canvasSize.x),
		static_cast<bmsx::i32>(presenter.canvasSize.y));
	backend.onContextReset();
	logging.log(RETRO_LOG_INFO, "[BMSX] onContextReset: initialize presentation\n");
	presenter.installRenderPipeline();
	logging.log(RETRO_LOG_INFO, "[BMSX] onContextReset: done\n");
#else
	throw BMSX_RUNTIME_ERROR("OpenGLES2 backend disabled at compile time.");
#endif
}

static void destroy_hardware_context() {
#if BMSX_ENABLE_GLES2
	auto& presenter = *g_video_presenter;
	auto& backend = static_cast<bmsx::OpenGLES2Backend&>(presenter.backend());
	backend.invalidateContextState();
	backend.prepareGxGpuVramCapture(g_content->runtime.machine.gxGpu, bmsx::GxGpuVramCapture::Snapshot);
	// The backend's checkpoint VRAM goes with the context; rewind records anew.
	g_content->runtime.history.stop();
	presenter.releaseRenderPipeline();
	backend.onContextDestroy();
#else
	throw BMSX_RUNTIME_ERROR("OpenGLES2 backend disabled at compile time.");
#endif
}

static void lose_hardware_context() {
#if BMSX_ENABLE_GLES2
	auto& presenter = *g_video_presenter;
	auto& backend = static_cast<bmsx::OpenGLES2Backend&>(presenter.backend());
	backend.onContextLost();
	presenter.releaseRenderPipeline();
#else
	throw BMSX_RUNTIME_ERROR("OpenGLES2 backend disabled at compile time.");
#endif
}

/* ============================================================================
 * Core lifecycle
 * ============================================================================
 */

void retro_init(void) {
	logging.log(RETRO_LOG_INFO, "[BMSX] retro_init\n");
	g_single_guest_tick = false;
	environ_cb(BMSX_ENVIRONMENT_GET_SINGLE_GUEST_TICK, &g_single_guest_tick);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	BmsxExecutionProfileInterface executionProfile{read_execution_profile};
	environ_cb(BMSX_ENVIRONMENT_SET_EXECUTION_PROFILE_INTERFACE, &executionProfile);
#endif
	const RenderBackendPreference preference = read_backend_preference();
	const bmsx::BackendType desired_backend = resolve_backend_preference(preference);
	g_crt_postprocessing_enabled = read_crt_postprocessing_enabled();
	g_crt_noise_enabled = read_crt_noise_enabled();
	g_crt_color_bleed_enabled = read_crt_color_bleed_enabled();
	g_crt_scanlines_enabled = read_crt_scanlines_enabled();
	g_crt_blur_enabled = read_crt_blur_enabled();
	g_crt_glow_enabled = read_crt_glow_enabled();
	g_crt_fringing_enabled = read_crt_fringing_enabled();
	g_crt_aperture_enabled = read_crt_aperture_enabled();
	g_device_quantize_mode = read_device_quantize_mode();
	g_resource_usage_gizmo_enabled = read_resource_usage_gizmo_enabled();
	g_backend_preference = preference;
	g_active_backend = desired_backend;
	request_hw_context_for_backend(desired_backend);
#if BMSX_ENABLE_GLES2
	const bool profile_gx_uploads =
		offerGxUploadProfileInterface(environ_cb);
#endif
	set_core_options();

	const char* system_dir = nullptr;
	if (environ_cb(RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY, &system_dir) && system_dir && system_dir[0]) {
		g_system_dir = system_dir;
		logging.log(RETRO_LOG_INFO, "[BMSX] System directory: %s\n", g_system_dir.c_str());
	} else {
		g_system_dir.clear();
		logging.log(RETRO_LOG_INFO, "[BMSX] System directory not provided\n");
	}
	if (!isHardwareBackendActive()) {
		const bmsx::BackendType desired_backend = resolve_backend_preference(g_backend_preference);
		if (is_hardware_backend(desired_backend)) {
			if (g_hw_context_lifecycle != HardwareContextLifecycle::Fatal) {
				const std::string reason =
					std::string("[BMSX] ") + backend_label(desired_backend) +
					" hardware backend was requested but not initialized.";
				fail_hardware_backend(desired_backend, reason.c_str());
			}
		} else {
			logging.log(RETRO_LOG_INFO,
						"[BMSX] Software backend selected via core option\n");
		}
	}

	g_video_output.resetAvInfo(read_picture());
	g_current_ufps_scaled = bmsx::GX_GPU_PCRTC_RESET_REFRESH_UFPS_SCALED;

	g_input = std::make_unique<bmsx::LibretroInput>(g_supervisor_request_line_cb);
	g_input->setInputPollCallback(input_poll_cb);
	g_input->setInputStateCallback(input_state_cb);
	BmsxInputLifecycleInterface lifecycle{cancel_keyboard_input, cancel_gamepad_input};
	environ_cb(BMSX_ENVIRONMENT_SET_INPUT_LIFECYCLE_INTERFACE, &lifecycle);
	retro_rumble_interface rumbleInterface{};
	environ_cb(RETRO_ENVIRONMENT_GET_RUMBLE_INTERFACE, &rumbleInterface);
	g_input->installRumbleInterface(rumbleInterface);
	remember_gamepad_buttons();
	g_audio_output = std::make_unique<bmsx::LibretroAudioOutput>();

	const bmsx::i32 viewportWidth = static_cast<bmsx::i32>(
		bmsx::gxGpuDisplayModeScreenWidth(bmsx::GX_GPU_RESET_DISPLAY_MODE_WORD));
	const bmsx::i32 viewportHeight = bmsx::gxGpuVerticalVisibleLines(
		bmsx::GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD,
		bmsx::GX_GPU_RESET_DISPLAY_MODE_WORD);
	std::unique_ptr<bmsx::GPUBackend> backend;
	switch (g_active_backend) {
		case bmsx::BackendType::OpenGLES2: {
#if BMSX_ENABLE_GLES2
			backend = std::make_unique<LibretroGLES2Backend>(
				viewportWidth,
				viewportHeight,
				profile_gx_uploads,
				bmsx::PSX_MACHINE_SPEC.gxGpuVramBytes);
			break;
#else
			throw std::runtime_error("OpenGLES2 backend disabled at compile time.");
#endif
		}
		case bmsx::BackendType::Software: {
			auto softwareBackend = std::make_unique<bmsx::SoftwareBackend>(bmsx::PSX_MACHINE_SPEC.gxGpuVramBytes);
			g_software_target = &softwareBackend->presentationTarget();
			backend = std::move(softwareBackend);
			break;
		}
		default:
			throw std::runtime_error("Unsupported libretro backend.");
	}
	backend->resizePresentationTarget(viewportWidth, viewportHeight);
	g_video_presenter = std::make_unique<bmsx::VideoPresenter>(
		g_video_output,
		std::move(backend),
		viewportWidth,
		viewportHeight);
	g_default_font = std::make_unique<bmsx::Font>();
	g_video_presenter->default_font = g_default_font.get();
	g_video_presenter->crt_postprocessing_enabled = g_crt_postprocessing_enabled;
	g_video_presenter->applyNoise = g_crt_noise_enabled;
	g_video_presenter->applyColorBleed = g_crt_color_bleed_enabled;
	g_video_presenter->applyScanlines = g_crt_scanlines_enabled;
	g_video_presenter->applyBlur = g_crt_blur_enabled;
	g_video_presenter->applyGlow = g_crt_glow_enabled;
	g_video_presenter->applyFringing = g_crt_fringing_enabled;
	g_video_presenter->applyAperture = g_crt_aperture_enabled;
	g_video_output.stageScanoutSize(viewportWidth, viewportHeight, g_video_presenter->crtActive());
	bmsx_display_aspect_t displayAspect = [](float aspect) { g_video_output.setDisplayAspect(aspect); };
	environ_cb(BMSX_ENVIRONMENT_SET_DISPLAY_ASPECT_CALLBACK, &displayAspect);
	g_video_presenter->setDeviceQuantizeMode(g_device_quantize_mode);
	g_video_presenter->showResourceUsageGizmo = g_resource_usage_gizmo_enabled;
	// The passes build what the presenter's options ask for, so those are set first. A hardware
	// backend installs its pipeline when the frontend hands over the context.
	if (g_active_backend == bmsx::BackendType::Software) {
		auto* presenter = g_video_presenter.get();
		presenter->installRenderPipeline();
	}

	g_keyboard_model.emplace(*g_input, bmsx::NATIVE_KEYBOARD_PAGES);
	g_keyboard_view.emplace(*g_keyboard_model);
	g_keyboard_interaction.emplace(*g_keyboard_model, *g_keyboard_view);
	g_overlay_menu.emplace(*g_input, *g_keyboard_interaction, g_video_output);
	g_presentation.emplace();
	g_runtime_ufps_scaled = 0;
	if (isHardwareBackendActive()) {
		try {
#if BMSX_ENABLE_GLES2
			static_cast<bmsx::OpenGLES2Backend&>(g_video_presenter->backend())
				.setContextCallbacks(
					g_hw_render.get_current_framebuffer,
					g_hw_render.get_proc_address);
#endif
		} catch (const std::exception& err) {
			logging.log(RETRO_LOG_ERROR,
						"[BMSX] %s setup exception: %s\n",
						backend_label(g_active_backend),
						err.what());
			const std::string reason =
				std::string("[BMSX] ") + backend_label(g_active_backend) +
				" setup failed: " + err.what();
			fail_hardware_backend(g_active_backend, reason.c_str());
		}
	}
	sync_current_av_info(g_current_ufps_scaled);
}

void retro_deinit(void) {
	logging.log(RETRO_LOG_INFO, "[BMSX] retro_deinit\n");
	BmsxInputLifecycleInterface lifecycle{};
	environ_cb(BMSX_ENVIRONMENT_SET_INPUT_LIFECYCLE_INTERFACE, &lifecycle);

	unload_content();
	g_presentation.reset();
	g_overlay_menu.reset();
	g_keyboard_interaction.reset();
	g_keyboard_view.reset();
	g_keyboard_model.reset();
	g_video_presenter.reset();
	g_default_font.reset();
	g_audio_output.reset();
	g_input.reset();
	g_software_target = nullptr;
	g_hw_context_lifecycle = HardwareContextLifecycle::Software;
	g_video_output.clearFrontendAvInfo();
}

unsigned retro_api_version(void) { return RETRO_API_VERSION; }

void retro_get_system_info(struct retro_system_info* info) {
	std::memset(info, 0, sizeof(*info));
	info->library_name = CORE_NAME;
	info->library_version = CORE_VERSION;
	info->valid_extensions = VALID_EXTENSIONS;
	info->need_fullpath = true;  // Load ROM from path to avoid duplicate in-memory copy
	info->block_extract = false;  // Allow the frontend to extract archived content.
}

void retro_get_system_av_info(struct retro_system_av_info* info) {
	g_video_output.getSystemAvInfo(*info);

	logging.log(
		RETRO_LOG_INFO,
		"[BMSX] System AV Info requested: %ux%u @ %.2fHz, Sample Rate: %.2fHz\n",
		info->geometry.base_width, info->geometry.base_height, info->timing.fps,
		info->timing.sample_rate);
}

void retro_set_controller_port_device(unsigned port, unsigned device) {
	logging.log(RETRO_LOG_INFO, "[BMSX] Port %u set to device %u\n", port,
				device);
	g_input->setControllerDevice(port, device);
}

/* ============================================================================
 * Game lifecycle
 * ============================================================================
 */

static bool begin_content_load() {
	if (!g_backend_error.empty()) {
		logging.log(RETRO_LOG_ERROR, "%s\n", g_backend_error.c_str());
		return false;
	}
	enum retro_pixel_format pixelFormat = RETRO_PIXEL_FORMAT_XRGB8888;
	if (!environ_cb(RETRO_ENVIRONMENT_SET_PIXEL_FORMAT, &pixelFormat)) {
		logging.log(RETRO_LOG_ERROR, "XRGB8888 output is not supported by the frontend\n");
		return false;
	}
	return true;
}

static void complete_content_load() {
	sync_current_av_info(g_content->runtime.timing.ufpsScaled);
	retro_keyboard_callback keyboardCallback = { keyboard_event };
	environ_cb(RETRO_ENVIRONMENT_SET_KEYBOARD_CALLBACK, &keyboardCallback);
}

bool retro_load_game(const struct retro_game_info* game) {
	if (!begin_content_load()) {
		return false;
	}
	bool loaded_ok = false;
	if (!game) {
		logging.log(RETRO_LOG_INFO,
					"[BMSX] No game provided, booting system firmware without a cartridge\n");
		loaded_ok = load_default_content();
	} else if (game->path) {
		logging.log(
			RETRO_LOG_INFO,
			"[BMSX] Loading game: %s\n",
			game->path);
		loaded_ok = load_content_from_path(std::string(game->path));
	} else {
		logging.log(
			RETRO_LOG_ERROR,
			"[BMSX] Full-path content is required\n");
		return false;
	}
	if (!loaded_ok) {
		return false;
	}

	complete_content_load();
	return true;
}

bool retro_load_game_special(unsigned, const struct retro_game_info*, size_t) {
	return false;
}

void retro_unload_game(void) {
	logging.log(RETRO_LOG_INFO, "[BMSX] Unloading game\n");
	unload_content();
	sync_current_av_info(bmsx::GX_GPU_PCRTC_RESET_REFRESH_UFPS_SCALED);
}

/* ============================================================================
 * Emulation
 * ============================================================================
 */

void retro_reset(void) {
#if BMSX_ENABLE_GLES2
	if (isHardwareBackendActive())
		static_cast<bmsx::OpenGLES2Backend&>(g_video_presenter->backend()).invalidateContextState();
#endif
	logging.log(RETRO_LOG_INFO, "[BMSX] Reset\n");
	if (g_content) {
		g_content->runtime.rebootSystem();
		activate_runtime(g_content->runtime);
	} else if (!load_default_content()) {
		logging.log(
			RETRO_LOG_ERROR,
			"[BMSX] Reset failed: cartridge-free firmware boot failed\n");
		return;
	}
	logging.log(RETRO_LOG_INFO, "[BMSX] Game reset (runtime rebooted)\n");
}

void retro_run(void) {
	// Libretro video notifications belong to retro_run. Publishing a change that
	// was queued by reset/state work first lets a synchronous frontend context
	// reset finish before this frame uses the context.
	g_video_output.publishPendingAvInfo();
	switch (g_hw_context_lifecycle) {
		case HardwareContextLifecycle::Software:
		case HardwareContextLifecycle::Ready:
			break;
		case HardwareContextLifecycle::AwaitingReset: {
			const std::string reason =
				std::string("[BMSX] ") + backend_label(g_active_backend) +
				" frontend did not initialize the requested hardware context.";
			fail_hardware_backend(g_active_backend, reason.c_str());
			environ_cb(RETRO_ENVIRONMENT_SHUTDOWN, nullptr);
			return;
		}
		case HardwareContextLifecycle::Fatal:
			return;
	}
#if BMSX_ENABLE_GLES2
	if (isHardwareBackendActive())
		static_cast<bmsx::OpenGLES2Backend&>(g_video_presenter->backend()).invalidateContextState();
#endif
	bool vars_updated = false;
	if (environ_cb(RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE, &vars_updated) && vars_updated) {
		g_video_output.setPicture(read_picture());
		const RenderBackendPreference new_preference = read_backend_preference();
		if (new_preference != g_backend_preference) {
			g_backend_preference = new_preference;
			retro_message msg;
			msg.msg = "BMSX: Render backend change requires core restart.";
			msg.frames = 180;
			environ_cb(RETRO_ENVIRONMENT_SET_MESSAGE, &msg);
			logging.log(RETRO_LOG_WARN,
						"[BMSX] Render backend change detected; restart required\n");
		}
		const bool recordRewind = read_toggle_option(kOptionRewindRecording, "Rewind Recording");
		if (!recordRewind && g_overlay_menu->executionMode() == bmsx::HostMenuExecution::Rewind)
			g_overlay_menu->resetInputState(*g_rewind);
		g_rewind->setRecordingEnabled(recordRewind);
		g_input->setGamepadHoldAction(read_gamepad_hold_action());
		apply_gamepad_letters();
		const bool new_crt = read_crt_postprocessing_enabled();
		if (new_crt != g_crt_postprocessing_enabled) {
			g_crt_postprocessing_enabled = new_crt;
			g_video_presenter->crt_postprocessing_enabled = g_crt_postprocessing_enabled;
		}
		const bool new_crt_noise = read_crt_noise_enabled();
		const bool new_crt_color_bleed = read_crt_color_bleed_enabled();
		const bool new_crt_scanlines = read_crt_scanlines_enabled();
		const bool new_crt_blur = read_crt_blur_enabled();
		const bool new_crt_glow = read_crt_glow_enabled();
		const bool new_crt_fringing = read_crt_fringing_enabled();
		const bool new_crt_aperture = read_crt_aperture_enabled();
		bool crt_effects_changed = false;
		if (new_crt_noise != g_crt_noise_enabled) {
			g_crt_noise_enabled = new_crt_noise;
			crt_effects_changed = true;
		}
		if (new_crt_color_bleed != g_crt_color_bleed_enabled) {
			g_crt_color_bleed_enabled = new_crt_color_bleed;
			crt_effects_changed = true;
		}
		if (new_crt_scanlines != g_crt_scanlines_enabled) {
			g_crt_scanlines_enabled = new_crt_scanlines;
			crt_effects_changed = true;
		}
		if (new_crt_blur != g_crt_blur_enabled) {
			g_crt_blur_enabled = new_crt_blur;
			crt_effects_changed = true;
		}
		if (new_crt_glow != g_crt_glow_enabled) {
			g_crt_glow_enabled = new_crt_glow;
			crt_effects_changed = true;
		}
		if (new_crt_fringing != g_crt_fringing_enabled) {
			g_crt_fringing_enabled = new_crt_fringing;
			crt_effects_changed = true;
		}
		if (new_crt_aperture != g_crt_aperture_enabled) {
			g_crt_aperture_enabled = new_crt_aperture;
			crt_effects_changed = true;
		}
		if (crt_effects_changed) {
			g_video_presenter->applyNoise = g_crt_noise_enabled;
			g_video_presenter->applyColorBleed = g_crt_color_bleed_enabled;
			g_video_presenter->applyScanlines = g_crt_scanlines_enabled;
			g_video_presenter->applyBlur = g_crt_blur_enabled;
			g_video_presenter->applyGlow = g_crt_glow_enabled;
			g_video_presenter->applyFringing = g_crt_fringing_enabled;
			g_video_presenter->applyAperture = g_crt_aperture_enabled;
		}
		// The first frame announces no size of its own when its target is allocated already,
		// so the size staged at start must follow the options.
		const auto& scanoutSize = g_video_presenter->offscreenCanvasSize;
		g_video_output.stageScanoutSize(static_cast<bmsx::i32>(scanoutSize.x), static_cast<bmsx::i32>(scanoutSize.y), g_video_presenter->crtActive());
		const bmsx::DeviceQuantizeMode new_device_quantize_mode = read_device_quantize_mode();
		if (new_device_quantize_mode != g_device_quantize_mode) {
			g_device_quantize_mode = new_device_quantize_mode;
			g_video_presenter->setDeviceQuantizeMode(g_device_quantize_mode);
		}
		const bool new_resource_usage_gizmo = read_resource_usage_gizmo_enabled();
		if (new_resource_usage_gizmo != g_resource_usage_gizmo_enabled) {
			g_resource_usage_gizmo_enabled = new_resource_usage_gizmo;
			g_video_presenter->showResourceUsageGizmo = g_resource_usage_gizmo_enabled;
		}
	}
	int avEnable;
	g_video_presenter->presentToBackbuffer =
		!environ_cb(RETRO_ENVIRONMENT_GET_AUDIO_VIDEO_ENABLE, &avEnable) || (avEnable & RETRO_AV_ENABLE_VIDEO) != 0;
	const bool hardware_frame = isHardwareBackendActive();
#if BMSX_ENABLE_GLES2
	if (hardware_frame) {
		auto& backend = static_cast<bmsx::OpenGLES2Backend&>(g_video_presenter->backend());
		if (backend.profilesGxUploads()) backend.beginGxUploadProfileFrame();
	}
#endif
	const bmsx::f64 deltaTime = g_frame_time_sec;
	g_input->poll(
		g_video_output.visibleViewportBounds,
		std::chrono::duration<bmsx::f64, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count());
	bmsx::Runtime& runtime = g_content->runtime;
#if defined(BMSX_DIAGNOSTIC_GEO)
	const auto geoBefore = runtime.machine.geometryController.overlapProfile();
	const auto tickBefore = runtime.frameScheduler.lastTickSequence;
#endif
	bmsx::LibretroFrameResult frameResult = bmsx::LibretroFrameResult::NotPresented;
	try {
		frameResult = bmsx::runLibretroFrame(
			runtime,
			*g_input,
			*g_overlay_menu,
			*g_rewind,
			*g_presentation,
			*g_video_presenter,
			deltaTime,
			g_single_guest_tick
#if BMSX_ENABLE_GLES2
			, g_gles_frame_worker.get()
#endif
		);
#if defined(BMSX_DIAGNOSTIC_GEO)
		const auto geo = runtime.machine.geometryController.overlapProfile();
		logging.log(RETRO_LOG_INFO,
			"[GEO] tick=%lld->%lld passes=%llu instances=%llu services=%llu pairs=%llu mask_pass=%llu exact=%llu service_cpu_ns=%llu\n",
			static_cast<long long>(tickBefore), static_cast<long long>(runtime.frameScheduler.lastTickSequence),
			static_cast<unsigned long long>(geo.passes - geoBefore.passes),
			static_cast<unsigned long long>(geo.instances - geoBefore.instances),
			static_cast<unsigned long long>(geo.services - geoBefore.services),
			static_cast<unsigned long long>(geo.visited - geoBefore.visited),
			static_cast<unsigned long long>(geo.maskPassed - geoBefore.maskPassed),
			static_cast<unsigned long long>(geo.exact - geoBefore.exact),
			static_cast<unsigned long long>(geo.threadNs - geoBefore.threadNs));
#endif
		switch (frameResult) {
			case bmsx::LibretroFrameResult::RebootRequested:
				runtime.rebootSystem();
				activate_runtime(runtime);
				break;
			case bmsx::LibretroFrameResult::ExitRequested:
			case bmsx::LibretroFrameResult::SuspendRequested: {
				BmsxShutdownReason reason = frameResult == bmsx::LibretroFrameResult::ExitRequested
					? BMSX_SHUTDOWN_REASON_EXIT_GAME : BMSX_SHUTDOWN_REASON_SUSPEND;
				environ_cb(BMSX_ENVIRONMENT_SET_SHUTDOWN_REASON, &reason);
				environ_cb(RETRO_ENVIRONMENT_SHUTDOWN, nullptr);
				break;
			}
			case bmsx::LibretroFrameResult::NotPresented:
			case bmsx::LibretroFrameResult::Presented:
				break;
		}
	} catch (const std::exception& error) {
		bmsx::reportLibretroRuntimeError(
			runtime,
			g_content->systemRomImage,
			g_content->cartridgePackage,
			error.what(),
			logging);
	} catch (...) {
		bmsx::reportLibretroRuntimeError(
			runtime,
			g_content->systemRomImage,
			g_content->cartridgePackage,
			"Unhandled host frame exception.",
			logging);
	}
	bmsx::flushLibretroSystemOutput(runtime, logging);
	sync_runtime_timing(runtime);
	const bmsx::HostMenuExecution menuExecution = g_overlay_menu->executionMode();
	const bool audioMuted = menuExecution == bmsx::HostMenuExecution::Paused
		|| (menuExecution == bmsx::HostMenuExecution::Rewind && !g_rewind->playing())
		|| g_rewind->audioMuted() || (
		runtime.machine.memory.readIoU32(bmsx::IO_SYS_STATUS)
		& bmsx::SYS_STATUS_SUPERVISOR_ACTIVE
	) != 0u;
	const bool audioMuteChanged = g_audio_output->setMuted(
		runtime.machine.audioController,
		audioMuted
	);
	g_audio_output->collectFrame(runtime.machine.audioController);
	if (audioMuteChanged) {
		g_set_audio_transport_suspended_cb(audioMuted);
	}
	const bool video_frame_presented =
		frameResult == bmsx::LibretroFrameResult::Presented;
	const int64_t runtime_ufps_scaled = runtime.timing.ufpsScaled;
	const bool timing_changed = runtime_ufps_scaled != g_current_ufps_scaled;
	if (timing_changed) {
		sync_current_av_info(runtime_ufps_scaled);
	}
	const bmsx::LibretroAvInfoNotification av_info_notification = g_video_output.publishPendingAvInfo();
	const bool suppress_hardware_frame =
		hardware_frame && av_info_notification == bmsx::LibretroAvInfoNotification::System;

	// Output video
	const bool publish_video_frame =
		video_frame_presented && !suppress_hardware_frame;
	const auto& geometry = g_video_output.avInfo().geometry;
	if (hardware_frame) {
		video_cb(
			publish_video_frame ? RETRO_HW_FRAME_BUFFER_VALID : nullptr,
			geometry.base_width,
			geometry.base_height,
			0);
	} else {
		const auto& framebuffer = *g_software_target;
		const auto& raster = g_video_output.raster();
		video_cb(
			publish_video_frame ? framebuffer.data() + raster.insetY * framebuffer.width() + raster.insetX : nullptr,
			geometry.base_width,
			geometry.base_height,
			static_cast<size_t>(framebuffer.pitch()));
	}

	// Output audio
	const auto& audio = *g_audio_output;
	if (audio_batch_cb && audio.frameCount() > 0u) {
#if defined(BMSX_DIAGNOSTIC_APU)
		bmsx::DiagnosticAudioBlock delivery(g_audio_output->deliveryNs);
#endif
		audio_batch_cb(audio.data(), audio.frameCount());
	}
}

/* ============================================================================
 * Serialization (save states)
 * ============================================================================
 */

size_t retro_serialize_size(void) {
	return g_content ? bmsx::libretroStateSize(g_content->runtime) : 0u;
}

static bool serialize_state(std::span<bmsx::u8> state) {
	bool serialized = false;
	try {
#if BMSX_ENABLE_GLES2
		if (isHardwareBackendActive())
			static_cast<bmsx::OpenGLES2Backend&>(g_video_presenter->backend()).invalidateContextState();
#endif
		auto& runtime = g_content->runtime;
		g_video_presenter->backend().prepareGxGpuVramCapture(runtime.machine.gxGpu, bmsx::GxGpuVramCapture::Snapshot);
		serialized = bmsx::serializeLibretroState(runtime, state);
	} catch (const std::exception& error) {
		logging.log(
			RETRO_LOG_ERROR,
			"[BMSX] Save state failed: %s\n",
			error.what());
	}
	return serialized;
}

static bool unserialize_state(std::span<const bmsx::u8> state) {
	bool restored = false;
	try {
		auto& runtime = g_content->runtime;
		restored = bmsx::unserializeLibretroState(runtime, state);
		if (restored) {
			g_audio_output->resetPlayback();
			const auto& scanout = runtime.machine.gxGpu.readDeviceOutput().pcrtcScanout;
			if (scanout.outputActive) {
				g_video_output.stageScanoutSize(static_cast<bmsx::i32>(scanout.outputWidth), static_cast<bmsx::i32>(scanout.outputHeight), g_video_presenter->crtActive());
			}
			sync_current_av_info(runtime.timing.ufpsScaled);
			sync_runtime_timing(runtime);
			g_presentation->requestRestoredPresentation();
		}
	} catch (const std::exception& error) {
		logging.log(
			RETRO_LOG_ERROR,
			"[BMSX] Load state failed: %s\n",
			error.what());
	}
	return restored;
}

bool retro_serialize(void* data, size_t size) {
	return g_content && serialize_state(std::span<bmsx::u8>(static_cast<bmsx::u8*>(data), size));
}

bool retro_unserialize(const void* data, size_t size) {
	return g_content && unserialize_state(std::span<const bmsx::u8>(static_cast<const bmsx::u8*>(data), size));
}

/* ============================================================================
 * Rewind recording: the earliest retained state, then its stored input records
 * ============================================================================
 */

static size_t RETRO_CALLCONV rewind_recording_size() {
	return bmsx::libretroStateSize(g_content->runtime)
		+ bmsx::PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY * bmsx::InputJournal::STORED_RECORD_WORD_COUNT * sizeof(bmsx::u32);
}

static size_t RETRO_CALLCONV save_rewind_recording(void* data) {
	auto& runtime = g_content->runtime;
	const size_t stateBytes = bmsx::libretroStateSize(runtime);
	const auto bytes = static_cast<bmsx::u8*>(data);
	if (!g_rewind->reviewEarliest() || !serialize_state(std::span<bmsx::u8>(bytes, stateBytes))) return 0;
	std::vector<bmsx::u32> input(runtime.history.recordedInputCount() * bmsx::InputJournal::STORED_RECORD_WORD_COUNT);
	runtime.history.storeRecordedInput(input);
	for (size_t index = 0; index < input.size(); ++index) {
		bmsx::writeLE32(bytes + stateBytes + index * sizeof(bmsx::u32), input[index]);
	}
	return stateBytes + input.size() * sizeof(bmsx::u32);
}

static bool RETRO_CALLCONV load_rewind_recording(const void* data, size_t size, bool review) {
	const size_t stateBytes = bmsx::libretroStateSize(g_content->runtime);
	const std::span<const bmsx::u8> bytes(static_cast<const bmsx::u8*>(data), size);
	if (size < stateBytes || !unserialize_state(bytes.first(stateBytes))) return false;
	if (!g_rewind->playRecording(bmsx::readLE32Array(bytes.subspan(stateBytes)))) return false;
	if (review) g_overlay_menu->openRewind(*g_rewind);
	return true;
}

static bool RETRO_CALLCONV rewind_recording_playing() {
	return g_rewind->playing();
}

/* ============================================================================
 * Cheats
 * ============================================================================
 */

void retro_cheat_reset(void) {}

void retro_cheat_set(unsigned, bool, const char*) {}

/* ============================================================================
 * Memory access
 * ============================================================================
 */

unsigned retro_get_region(void) {
	// Cartridges are regionless. Dynamic PCRTC timing is published through AV info.
	return RETRO_REGION_PAL;
}

// A flat writable view bypasses the bus and its code/rewind write watches,
// and overlaps the language runtime's private records.
void* retro_get_memory_data(unsigned) {
	return nullptr;
}

size_t retro_get_memory_size(unsigned) {
	return 0;
}

/* ============================================================================
 * Utility
 * ============================================================================
 */

static void fallback_log(enum retro_log_level level, const char* fmt, ...) {
	(void)level;
	va_list args;
	va_start(args, fmt);
	vfprintf(stderr, fmt, args);
	va_end(args);
}

static void hw_context_reset() {
	logging.log(RETRO_LOG_INFO, "[BMSX] hw_context_reset called\n");
	switch (g_hw_context_lifecycle) {
		case HardwareContextLifecycle::AwaitingReset:
			// The frontend hands over the context here, before it runs a frame.
			try {
				reset_hardware_context();
			} catch (const std::exception& err) {
				logging.log(RETRO_LOG_ERROR,
							"[BMSX] %s context reset exception: %s\n",
							backend_label(g_active_backend),
							err.what());
				lose_hardware_context();
				const std::string reason =
					std::string("[BMSX] ") + backend_label(g_active_backend) +
					" context reset failed: " + err.what();
				fail_hardware_backend(g_active_backend, reason.c_str());
				environ_cb(RETRO_ENVIRONMENT_SHUTDOWN, nullptr);
				return;
			}
			g_hw_context_lifecycle = HardwareContextLifecycle::Ready;
			if (g_content) g_rewind->service(true);
			return;
		case HardwareContextLifecycle::Ready: {
			// Libretro omits context_destroy only when the old context is already dead.
			// Retired GX commands cannot reconstruct newer GPU-only VRAM from the last snapshot.
			lose_hardware_context();
			const std::string reason =
				std::string("[BMSX] ") + backend_label(g_active_backend) +
				" context was lost before guest VRAM could be checkpointed.";
			fail_hardware_backend(g_active_backend, reason.c_str());
			environ_cb(RETRO_ENVIRONMENT_SHUTDOWN, nullptr);
			return;
		}
		case HardwareContextLifecycle::Software:
		case HardwareContextLifecycle::Fatal:
			return;
	}
}

static void hw_context_destroy() {
	logging.log(RETRO_LOG_INFO, "[BMSX] hw_context_destroy called\n");
	switch (g_hw_context_lifecycle) {
		case HardwareContextLifecycle::Ready:
			destroy_hardware_context();
			g_hw_context_lifecycle = HardwareContextLifecycle::AwaitingReset;
			return;
		case HardwareContextLifecycle::Software:
		case HardwareContextLifecycle::AwaitingReset:
		case HardwareContextLifecycle::Fatal:
			return;
	}
}
