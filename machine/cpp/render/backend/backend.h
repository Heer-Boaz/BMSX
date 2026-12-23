/*
 * backend.h - GPU Backend interface for BMSX
 *
 * For libretro, we implement a software framebuffer backend.
 *
 * TS/C++ parity boundary:
 * - Shared runtime contract in this file: TextureHandle, BackendCaps,
 *   ColorAttachmentSpec, DepthAttachmentSpec, RenderPassDesc, PassEncoder,
 *   GPUBackend texture/render-target methods, render-pass methods, draw methods
 *   except TS drawIndexed indexType, GX readback-fence execution and VRAM
 *   snapshot capture, frame lifecycle, getCaps(), and stats.
 * - Shared render semantics above this boundary are GX GPU command buffers.
 *   Concrete WebGL/GLES pass code owns GPU API binding such as shader
 *   programs, VAO/buffer state, glVertexAttribPointer calls, uniform binding,
 *   texture units, and draw-call issue.
 * - TS-only public symbols in render/backend/backend.ts are browser/WebGL
 *   render-graph plumbing: TextureFormat, BufferHandle, BackendContext,
 *   RenderTargetHandle, PresentationMode, GraphicsPipelineBindingLayout,
 *   RenderGraphSlot, RenderGraphPassContext, RenderPassGraphDef, RenderPassDef,
 *   GraphicsPipelineBuildDesc, RenderPassInstanceHandle,
 *   RenderPassStateRegistry, RenderPassStateId, pipeline-state types, and
 *   RenderContext. C++ owns its native pass scheduling in render/backend/pass
 *   files.
 * - TS-only GPUBackend methods in render/backend/backend.ts are
 *   browser/backend-resource controls: setActiveTexture(), bindTexture2D(),
 *   bindTextureCube(), createImageBitmapFromSource(),
 *   createCubemapFromSources(), createSolidCubemap(), createCubemapEmpty(),
 *   uploadCubemapFace(), createRenderPassInstance(),
 *   destroyRenderPassInstance(), setGraphicsPipeline(), setPassState(),
 *   getPassState(), createVertexBuffer(), updateVertexBuffer(),
 *   bindArrayBuffer(), createVertexArray(), bindVertexArray(),
 *   deleteVertexArray(), drawInstanced(), drawIndexedInstanced(),
 *   createUniformBuffer(), updateUniformBuffer(), bindUniformBufferBase(), and
 *   accountUpload(). TS drawIndexed also carries WebGL indexType because WebGL
 *   drawElements needs the index-buffer scalar format at the backend boundary.
 *   C++ exposes these responsibilities on concrete native backends and pass
 *   owners instead of the common interface. There is intentionally no
 *   GPUBackend vertex-layout API; attribute packing and pointer setup belong to
 *   concrete pass code.
 * - C++-only public symbols here are C++/libretro backend storage and
 *   ownership: BackendType, FrameStats, SoftwareTexture, SoftwareBackend,
 *   readyForTextureUpload(), and native render-target
 *   activation for the C++ render graph.
 * - readColorTexture emits owned top-down RGBA8 on both sides, without gamma
 *   conversion. TS returns a Promise for WebGPU mapping; native software/GLES2
 *   readback is synchronous. Concrete TS sync backends also offer region reads.
 */

#ifndef BMSX_BACKEND_H
#define BMSX_BACKEND_H

#include "render/host_overlay/clip.h"
#include "render/host_overlay/transform.h"
#include "render/backend/software/gx_gpu_state.h"
#include "texture_params.h"
#include <array>
#include <cstddef>
#include <memory>
#include <functional>
#include <optional>
#include <string>
#include <unordered_map>
#include <vector>

namespace bmsx {

using TextureHandle = void*;

class RenderPassLibrary;
class GxGpu;
struct GxGpuDeviceOutput;
struct GxGpuPresentation;
struct GxGpuPipelineState;

const std::array<u8, 256>& srgbToLinearLut();
const std::array<u8, 256>& linearToSrgbLut();
void convertSrgbToLinear(const u8* src, size_t pixels, std::vector<u8>& out);
void convertLinearToSrgb(const u8* src, size_t pixels, std::vector<u8>& out);

/* ============================================================================
 * Backend type discriminator
 * ============================================================================ */

enum class BackendType {
	Software,   // CPU software renderer (libretro)
	OpenGLES2,  // OpenGL ES 2.0 (libretro HW)
	Headless    // No rendering (testing)
};

/* ============================================================================
 * Backend capabilities
 * ============================================================================ */

struct BackendCaps {
	i32 maxColorAttachments = 1;
	i32 maxTextureSize = 4096;
	bool supportsInstancing = false;
	bool supportsDepthTexture = true;
	bool supportsCorePresentation = true;
};

/* ============================================================================
 * Frame statistics
 * ============================================================================ */

struct FrameStats {
	u32 draws = 0;
	u32 drawIndexed = 0;
	u32 drawsInstanced = 0;
	u32 drawIndexedInstanced = 0;
	u64 bytesUploaded = 0;
};

/* ============================================================================
 * Software texture storage
 * ============================================================================ */

struct SoftwareTexture {
	std::vector<u32> data;  // ARGB32 pixels
	i32 width = 0;
	i32 height = 0;
};

/* ============================================================================
 * Render pass description
 * ============================================================================ */

struct ColorAttachmentSpec {
	TextureHandle tex = nullptr;
	std::optional<std::array<f32, 4>> clear;
	bool discardAfter = false;
};

struct DepthAttachmentSpec {
	TextureHandle tex = nullptr;
	std::optional<f32> clearDepth;
	bool discardAfter = false;
};

struct RenderPassDesc {
	std::optional<std::string> label;
	std::optional<ColorAttachmentSpec> color;
	std::vector<ColorAttachmentSpec> colors;
	std::optional<DepthAttachmentSpec> depth;
};

/* ============================================================================
 * Pass encoder (active render pass)
 * ============================================================================ */

struct PassEncoder {
	void* fbo = nullptr;
	RenderPassDesc desc;
};

/* ============================================================================
 * GPUBackend - Abstract rendering backend interface
 *
 * This boundary exposes render-pass execution and texture ownership. Concrete
 * OpenGL ES pass files own program-specific GPU binding.
 * ============================================================================ */

class GPUBackend {
public:
	virtual ~GPUBackend() = default;

	// ─────────────────────────────────────────────────────────────────────────
	// Backend identification
	// ─────────────────────────────────────────────────────────────────────────
	virtual BackendType type() const = 0;

	// ─────────────────────────────────────────────────────────────────────────
	// Texture management
	// ─────────────────────────────────────────────────────────────────────────
	virtual TextureHandle createTexture(const u8* data, i32 width, i32 height, const TextureParams& params) = 0;
	virtual void updateTexture(TextureHandle handle, const u8* data, i32 width, i32 height, const TextureParams& params) = 0;
	virtual TextureHandle resizeTexture(TextureHandle handle, i32 width, i32 height, const TextureParams& params) = 0;
	virtual void updateTextureRegion(TextureHandle handle, const u8* data, i32 width, i32 height, i32 x, i32 y, const TextureParams& params) = 0;
	virtual TextureHandle createSolidTexture2D(i32 width, i32 height, u32 color, const TextureParams& params) = 0;
	virtual void destroyTexture(TextureHandle handle) = 0;
	virtual TextureHandle createColorTexture(i32 width, i32 height, const std::array<f32, 4>* initialClearColor) = 0;
	virtual std::vector<u8> readColorTexture(TextureHandle handle, i32 width, i32 height) = 0;
	virtual TextureHandle createDepthTexture(i32 width, i32 height) = 0;
	virtual void destroyDepthTexture(TextureHandle handle) = 0;
	virtual void* createRenderTarget(TextureHandle color, TextureHandle depth) = 0;
	virtual void destroyRenderTarget(void* target) = 0;
	virtual void activateRenderTarget(void* target, i32 width, i32 height) = 0;
	virtual void activateDefaultRenderTarget() = 0;
	virtual void registerBuiltinPasses(RenderPassLibrary& registry) = 0;
	virtual void resizePresentationTarget(i32 width, i32 height) = 0;

	// ─────────────────────────────────────────────────────────────────────────
	// Render pass management
	// ─────────────────────────────────────────────────────────────────────────
	virtual void clear(const std::array<f32, 4>* color, const f32* depth) = 0;
	virtual PassEncoder beginRenderPass(const RenderPassDesc& desc) = 0;
	virtual void endRenderPass(PassEncoder& pass) = 0;

	// ─────────────────────────────────────────────────────────────────────────
	// Drawing commands
	// ─────────────────────────────────────────────────────────────────────────
	virtual void draw(PassEncoder& pass, i32 first, i32 count) = 0;
	virtual void drawIndexed(PassEncoder& pass, i32 indexCount, i32 firstIndex) = 0;

	// ─────────────────────────────────────────────────────────────────────────
	// Frame lifecycle
	// ─────────────────────────────────────────────────────────────────────────
	virtual void beginFrame() = 0;
	virtual void endFrame() = 0;
	virtual FrameStats getFrameStats() const = 0;
	virtual void executeGxGpuPresentation(const GxGpuDeviceOutput& output) = 0;
	virtual void executeGxGpuCommandDrain(GxGpu& gxGpu) = 0;
	virtual void executeGxGpuReadback(GxGpu& gxGpu) = 0;
	// Complete callbacks writing machine-owned readback buffers before replacement.
	virtual void finishGxGpuReadbacks() = 0;
	// Download rendered VRAM into the machine's snapshot bytes, for a save state.
	virtual void captureGxGpuVramSnapshot(GxGpu& gxGpu) = 0;
	// Keep rendered VRAM in a history slot, where the backend holds VRAM. Nothing is downloaded.
	virtual void captureGxGpuVramCheckpoint(GxGpu& gxGpu, size_t slot) = 0;
	virtual void restoreGxGpuVramCheckpoint(size_t slot) = 0;
	virtual void releaseGxGpuVramCheckpoints() = 0;

	// ─────────────────────────────────────────────────────────────────────────
	// Capabilities
	// ─────────────────────────────────────────────────────────────────────────
	virtual BackendCaps getCaps() const = 0;
	virtual bool readyForTextureUpload() const { return true; }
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
	SoftwareBackend(i32 width, i32 height, size_t gxGpuVramByteCount);
	~SoftwareBackend() override;

	BackendType type() const override { return BackendType::Software; }

	// Texture management
	TextureHandle createTexture(const u8* data, i32 width, i32 height, const TextureParams& params) override;
	void updateTexture(TextureHandle handle, const u8* data, i32 width, i32 height, const TextureParams& params) override;
	TextureHandle resizeTexture(TextureHandle handle, i32 width, i32 height, const TextureParams& params) override;
	void updateTextureRegion(TextureHandle handle, const u8* data, i32 width, i32 height, i32 x, i32 y, const TextureParams& params) override;
	TextureHandle createSolidTexture2D(i32 width, i32 height, u32 color, const TextureParams& params) override;
	void destroyTexture(TextureHandle handle) override;
	TextureHandle createColorTexture(i32 width, i32 height, const std::array<f32, 4>* initialClearColor) override;
	std::vector<u8> readColorTexture(TextureHandle handle, i32 width, i32 height) override;
	TextureHandle createDepthTexture(i32 width, i32 height) override;
	void destroyDepthTexture(TextureHandle handle) override;
	void* createRenderTarget(TextureHandle color, TextureHandle depth) override;
	void destroyRenderTarget(void* target) override;
	void activateRenderTarget(void* target, i32 width, i32 height) override;
	void activateDefaultRenderTarget() override;
	void registerBuiltinPasses(RenderPassLibrary& registry) override;
	void resizePresentationTarget(i32 width, i32 height) override;

	// Render pass management
	void clear(const std::array<f32, 4>* color, const f32* depth) override;
	PassEncoder beginRenderPass(const RenderPassDesc& desc) override;
	void endRenderPass(PassEncoder& pass) override;

	// Drawing
	void draw(PassEncoder& pass, i32 first, i32 count) override;
	void drawIndexed(PassEncoder& pass, i32 indexCount, i32 firstIndex) override;

	// Frame lifecycle
	void beginFrame() override;
	void endFrame() override;
	FrameStats getFrameStats() const override { return m_stats; }
	void executeGxGpuPresentation(const GxGpuDeviceOutput& output) override;
	void executeGxGpuCommandDrain(GxGpu& gxGpu) override;
	void executeGxGpuReadback(GxGpu& gxGpu) override;
	void finishGxGpuReadbacks() override;
	void captureGxGpuVramSnapshot(GxGpu& gxGpu) override;
	void captureGxGpuVramCheckpoint(GxGpu& gxGpu, size_t slot) override;
	void restoreGxGpuVramCheckpoint(size_t slot) override;
	void releaseGxGpuVramCheckpoints() override;

	// Capabilities
	BackendCaps getCaps() const override;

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
	void presentTexture(TextureHandle texture);

	// Framebuffer access
	u32* framebuffer() { return m_framebuffer; }
	i32 width() const { return m_width; }
	i32 height() const { return m_height; }
	i32 pitch() const { return m_width * static_cast<i32>(sizeof(u32)); }
	const SoftwarePresentationTarget& presentationTarget() const { return m_presentation_target; }

private:
	friend void renderGxGpuSoftwareFrame(
		SoftwareBackend& backend,
		const GxGpuPipelineState& state,
		const GxGpuPresentation& output);

	SoftwarePresentationTarget m_presentation_target;
	u32* m_default_framebuffer;
	i32 m_default_width;
	i32 m_default_height;
	u32* m_framebuffer;
	i32 m_width;
	i32 m_height;

	FrameStats m_stats;
	GxGpuSoftwareState m_gx_gpu_software;

	// Texture storage
	std::vector<std::unique_ptr<SoftwareTexture>> m_textures;

	// Helpers
	void applyFramebufferTarget(u32* fb, i32 width, i32 height);
	void blendPixel(i32 x, i32 y, u32 color);
};

} // namespace bmsx

#endif // BMSX_BACKEND_H
