#ifndef BMSX_BACKEND_H
#define BMSX_BACKEND_H

#include "common/memory_image.h"
#include "render/host_overlay/clip.h"
#include "render/host_overlay/transform.h"
#include "render/backend/software/gx_gpu_state.h"
#include <array>
#include <cstddef>
#include <memory>
#include <vector>

namespace bmsx {

using TextureHandle = void*;

class VideoPresenter;
struct DeviceQuantizePipelineState;
struct CRTPipelineState;
struct Host2DPipelineState;
struct HostOverlayFrame;
class GxGpu;
struct GxGpuDeviceOutput;
struct GxGpuPcrtcScanout;
struct GxGpuPipelineState;

enum class BackendType {
	Software,   // CPU software renderer (libretro)
	OpenGLES2,  // OpenGL ES 2.0 (libretro HW)
};

struct SoftwareTexture {
	std::vector<u32> data;  // ARGB32 pixels
	i32 width = 0;
	i32 height = 0;
};

// Only CPU-written textures need to overlap the previous GPU read.
enum class ScanoutBuffering { Single, Double };
enum class GxGpuVramCapture { Snapshot, Checkpoint };

class GPUBackend {
public:
	virtual ~GPUBackend() = default;

	// ─────────────────────────────────────────────────────────────────────────
	// Texture management
	// ─────────────────────────────────────────────────────────────────────────
	virtual void destroyTexture(TextureHandle handle) = 0;
	virtual TextureHandle createColorTexture(i32 width, i32 height, bool clear) = 0;
	virtual std::vector<u8> readColorTexture(TextureHandle handle, i32 width, i32 height) = 0;

	virtual void resizePresentationTarget(i32 width, i32 height) = 0;
	virtual ScanoutBuffering initializePresentation(VideoPresenter& presenter) = 0;
	virtual void releasePresentation() = 0;
	virtual void releaseGxGpuDisplay() {}
	// The committed image may borrow a display surface instead of writing
	// state.target. Only the latter belongs to the presentation chain.
	virtual TextureHandle renderGxGpuScanout(GxGpuPipelineState& state, const GxGpuPcrtcScanout& scanout, bool quantize) = 0;
	virtual void renderDeviceQuantize(const DeviceQuantizePipelineState& state) = 0;
	virtual void activateDefaultRenderTarget() = 0;
	virtual void presentTexture(TextureHandle texture) = 0;
	virtual void renderCRT(const CRTPipelineState& state) = 0;
	virtual void renderHost2D(const Host2DPipelineState& state, const HostOverlayFrame& frame) = 0;

	virtual void beginFrame() = 0;
	virtual void endFrame() = 0;
	virtual void executeGxGpuPresentation(const GxGpuDeviceOutput& output) = 0;
	virtual void executeGxGpuCommandDrain(GxGpu& gxGpu) = 0;
	virtual void executeGxGpuReadback(GxGpu& gxGpu) = 0;
	// Execute through the current image-load line. Only a snapshot downloads VRAM.
	virtual void prepareGxGpuVramCapture(GxGpu& gxGpu, GxGpuVramCapture destination) = 0;
	// Store rendered VRAM without touching the machine or its command buffer.
	virtual bool residentVramCheckpoints() const = 0;
	virtual void captureGxGpuVramCheckpoint(VideoMemoryImage& video) = 0;
	virtual void restoreGxGpuVramCheckpoint(const VideoMemoryImage& video) = 0;
	virtual void releaseGxGpuVramCheckpoints() {}
};

/* ============================================================================
 * SoftwareBackend - CPU-based software renderer for libretro
 *
 * Renders directly to a framebuffer that libretro presents.
 * ============================================================================ */

class SoftwarePresentationTarget {
public:
	const u32* data() const { return m_pixels.data(); }
	i32 width() const { return m_width; }
	i32 height() const { return m_height; }
	i32 pitch() const { return m_width * static_cast<i32>(sizeof(u32)); }

private:
	friend class SoftwareBackend;

	std::vector<u32> m_pixels;
	i32 m_width = 0;
	i32 m_height = 0;
};

class SoftwareBackend : public GPUBackend {
public:
	explicit SoftwareBackend(size_t gxGpuVramByteCount);

	// Texture management
	void destroyTexture(TextureHandle handle) override;
	TextureHandle createColorTexture(i32 width, i32 height, bool clear) override;
	std::vector<u8> readColorTexture(TextureHandle handle, i32 width, i32 height) override;

	void resizePresentationTarget(i32 width, i32 height) override;
	ScanoutBuffering initializePresentation(VideoPresenter& presenter) override;
	void releasePresentation() override;
	TextureHandle renderGxGpuScanout(GxGpuPipelineState& state, const GxGpuPcrtcScanout& scanout, bool quantize) override;
	void renderDeviceQuantize(const DeviceQuantizePipelineState& state) override;
	void activateDefaultRenderTarget() override;
	void presentTexture(TextureHandle texture) override;
	void renderCRT(const CRTPipelineState& state) override;
	void renderHost2D(const Host2DPipelineState& state, const HostOverlayFrame& frame) override;

	// Frame lifecycle
	void beginFrame() override;
	void endFrame() override;
	void executeGxGpuPresentation(const GxGpuDeviceOutput& output) override;
	void executeGxGpuCommandDrain(GxGpu& gxGpu) override;
	void executeGxGpuReadback(GxGpu& gxGpu) override;
	void prepareGxGpuVramCapture(GxGpu& gxGpu, GxGpuVramCapture destination) override;
	bool residentVramCheckpoints() const override { return false; }
	void captureGxGpuVramCheckpoint(VideoMemoryImage& video) override;
	void restoreGxGpuVramCheckpoint(const VideoMemoryImage& video) override;

	// ─────────────────────────────────────────────────────────────────────────
	// Software-specific drawing primitives
	// ─────────────────────────────────────────────────────────────────────────
	HostOverlayClipState hostOverlayClip;
	HostOverlayRasterTransform hostOverlayTransform;
	const SoftwareTexture* hostOverlayFrame = nullptr;
	void setPixel(i32 x, i32 y, u32 color);
	void drawLine(i32 x0, i32 y0, i32 x1, i32 y1, u32 color);
	void fillRect(i32 x, i32 y, i32 w, i32 h, u32 color);
	void drawRect(i32 x, i32 y, i32 w, i32 h, u32 color);

	// Framebuffer access
	u32* framebuffer() { return m_presentation_target.m_pixels.data(); }
	i32 width() const { return m_presentation_target.width(); }
	i32 height() const { return m_presentation_target.height(); }
	i32 pitch() const { return m_presentation_target.pitch(); }
	const SoftwarePresentationTarget& presentationTarget() const { return m_presentation_target; }

private:
	SoftwarePresentationTarget m_presentation_target;
	GxGpuSoftwareState m_gx_gpu_software;

	// Texture storage

	// Helpers
	void blendPixel(i32 x, i32 y, u32 color);
};

} // namespace bmsx

#endif // BMSX_BACKEND_H
