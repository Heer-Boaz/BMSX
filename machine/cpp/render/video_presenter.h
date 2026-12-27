/*
 * video_presenter.h - Host video presentation for BMSX
 *
 * Manages viewport, render submissions, and presentation.
 */

#ifndef BMSX_VIDEO_PRESENTER_H
#define BMSX_VIDEO_PRESENTER_H

#include "backend/backend.h"
#include "shared/submissions.h"
#include "render/post/device_quantize/mode.h"
#include "render/host_overlay/overlay_queue.h"
#include "render/video_output.h"
#include "common/rgba_image.h"
#include "render/gx_gpu_presentation.h"
#include <optional>
#include <array>
#include <memory>
#include <unordered_map>
#include <string>

namespace bmsx {

// Forward declarations
class RenderPassLibrary;
class RenderGraphRuntime;

/* ============================================================================
 * VideoPresenter - Frontend video presentation
 *
 * canvasSize describes the allocated framebuffer; viewportSize may select
 * different dimensions for the next presentation.
 * ============================================================================ */

struct GameFrameObserver {
	void (*committed)(void* context, u32 sequence) = nullptr;
	void* context = nullptr;
};

class VideoPresenter {
public:
	enum class PresentationMode : i32 {
		Partial = 0,
		Completed = 1,
	};
	VideoPresenter(VideoOutput& output, std::unique_ptr<GPUBackend> backend, i32 viewportWidth, i32 viewportHeight);
	~VideoPresenter();

	// ─────────────────────────────────────────────────────────────────────────
	// Backend management
	// ─────────────────────────────────────────────────────────────────────────
	GPUBackend& backend() { return *m_backend; }
	const GPUBackend& backend() const { return *m_backend; }

	// ─────────────────────────────────────────────────────────────────────────
	// Viewport and canvas sizes
	// ─────────────────────────────────────────────────────────────────────────
	Vec2 viewportSize;       // Selected logical size for the next composition.
	Vec2 displayedViewportSize; // Logical coordinates of the published presentation.
	const RectBounds& visibleViewportBounds;
	Vec2 canvasSize;         // Allocated backing-buffer size; changes only when presenting.
	Vec2 offscreenCanvasSize;// Native PCRTC source size, independent of the host surface.

	// Whether the options ask for the CRT; a plain copy presents the picture otherwise.
	bool crtActive() const;
	// Target pixels per scanout pixel: only the CRT draws inside a source pixel.
	i32 presentationScale() const { return crtActive() ? m_output.presentationScale : 1; }
	void setScanoutSize(i32 width, i32 height);
	void setFixedRenderTargetSize(i32 width, i32 height, i32 viewportWidth, i32 viewportHeight);
	void useScanoutRenderTargetSize();

	// ─────────────────────────────────────────────────────────────────────────
	// Frame rendering
	// ─────────────────────────────────────────────────────────────────────────
	void clearTextures();
	void initializeDefaultTextures();
	void present(const GxGpuPresentation& output, f64 timeSeconds, f64 deltaSeconds);
	RgbaImage captureGameFrame();
	void setGameFrameObserver(GameFrameObserver observer) { m_gameFrameObserver = observer; }
	std::optional<u32> gameFrameSequence() const { return m_committedSequence; }
	void configurePresentation(PresentationMode mode, bool commitFrame);
	u8 presentationHistoryDestinationIndex() const { return presentationHistorySourceIndex == 0 ? 1 : 0; }

	// ─────────────────────────────────────────────────────────────────────────
	// Textures map
	// ─────────────────────────────────────────────────────────────────────────
	std::unordered_map<std::string, TextureHandle> textures;
	HostOverlayQueue hostOverlayQueue;

	// ─────────────────────────────────────────────────────────────────────────
	// Pipeline registry
	// ─────────────────────────────────────────────────────────────────────────
	void installRenderPipeline(std::unique_ptr<RenderPassLibrary> registry);
	void releaseRenderPipeline();

	// ─────────────────────────────────────────────────────────────────────────
	// Font
	// ─────────────────────────────────────────────────────────────────────────
	BFont* default_font = nullptr;

	// ─────────────────────────────────────────────────────────────────────────
	// Post-processing settings
	// ─────────────────────────────────────────────────────────────────────────
	// Hosts catching up can discard output while GX and presentation history advance.
	bool presentToBackbuffer = true;
	bool crt_postprocessing_enabled = true;
	DeviceQuantizeMode deviceQuantizeMode() const { return m_deviceQuantizeMode; }
	u64 deviceQuantizeConfigurationRevision() const { return m_deviceQuantizeConfigurationRevision; }
	void setDeviceQuantizeMode(DeviceQuantizeMode mode);

	// CRT effect toggles and parameters
	bool applyNoise = true;
	bool applyColorBleed = true;
	bool applyScanlines = true;
	bool applyBlur = true;
	bool applyGlow = true;
	bool applyFringing = true;
	bool applyAperture = false;
	bool showResourceUsageGizmo = false;
	f32 noiseIntensity = 0.3f;
	std::array<f32, 3> colorBleed = {0.02f, 0.0f, 0.0f};
	f32 blurIntensity = 0.6f;
	std::array<f32, 3> glowColor = {0.12f, 0.10f, 0.09f};

	// ─────────────────────────────────────────────────────────────────────────
	// Presentation history
	// ─────────────────────────────────────────────────────────────────────────
	PresentationMode presentationMode = PresentationMode::Completed;
	bool commitPresentationFrame = false;
	u8 presentationHistorySourceIndex = 0;

	// ─────────────────────────────────────────────────────────────────────────
	// Render graph
	// ─────────────────────────────────────────────────────────────────────────
	void rebuildGraph();

private:
	void finalizePresentation();
	void resetPresentationHistory();

	VideoOutput& m_output;
	std::unique_ptr<GPUBackend> m_backend;
	std::unique_ptr<RenderPassLibrary> m_pipelineRegistry;
	std::unique_ptr<RenderGraphRuntime> m_renderGraph;
	DeviceQuantizeMode m_deviceQuantizeMode = DeviceQuantizeMode::None;
	u64 m_deviceQuantizeConfigurationRevision = 0u;
	bool fixedRenderTargetSize = false;
	Vec2 m_fixedTargetSize{};

	// Frame timing
	u32 m_renderFrameIndex = 0u;
	std::optional<u32> m_committedSequence;
	GameFrameObserver m_gameFrameObserver;
};

} // namespace bmsx

#endif // BMSX_VIDEO_PRESENTER_H
