/*
 * gles2/backend.h - OpenGL ES 2.0 backend for BMSX
 */

#ifndef BMSX_GLES2_BACKEND_H
#define BMSX_GLES2_BACKEND_H

#include "render/backend/backend.h"
#include "render/backend/texture_params.h"
#include "render/backend/gles2/draw_state.h"
#include "render/backend/gx_gpu_upload_profile.h"
#include <array>
#include <cstdint>
#include <memory>
#include <span>

#include "render/backend/gles2/gl.h"

namespace bmsx {

void applyGLES2TextureParams(const TextureParams& params);

#if BMSX_PLATFORM_SNESMINI
struct MaliFence;
struct MaliMappedImage;
#endif

struct GLES2Texture {
	GLuint id = 0;
	GLuint framebuffer = 0;
	u32 generation = 0;
	i32 width = 0;
	i32 height = 0;
	// Map the bottom-up display UV to its source rectangle. Drawing VRAM
	// starts at row zero; regular render targets have the opposite Y axis.
	Vec4 sourceTransform{1.0f, 1.0f, 0.0f, 0.0f};
	i32 field = 0;
#if BMSX_GLES2_SOFTWARE_GX
	GLenum pixelType = GL_UNSIGNED_BYTE;
#if BMSX_GLES2_MALI_SCANOUT
	std::unique_ptr<MaliMappedImage> upload;
	~GLES2Texture();
#endif
#else
	i32 displayX = 0, displayY = 0, displayStride = 0;
#if BMSX_PLATFORM_SNESMINI
	MaliFence* readers = nullptr;
#endif
#endif
};

struct GxGpuCommandRange;
struct GxGpuReadbackRequest;
struct OpenGLES2GxGpuState;
struct OpenGLES2GxGpuStateDeleter {
	void operator()(OpenGLES2GxGpuState* state) const noexcept;
};
struct OpenGLES2Pipelines;

struct GLES2AttributeBinding {
	GLuint location;
	const char* name;
};

inline constexpr std::array<GLES2AttributeBinding, 1> GLES2_FULLSCREEN_ATTRIBUTES{{{0u, "a_position"}}};

enum class GLES2FramebufferRead : u8 { Sample, TextureBarrier, ArmFetch, ExtFetch };

class OpenGLES2Backend : public GPUBackend {
public:
	GLES2DrawState drawState;
	using FramebufferGetter = uintptr_t (*)();
	using ProcAddress = void (*)();
	using ProcAddressGetter = ProcAddress (*)(const char*);

	OpenGLES2Backend(i32 width, i32 height, bool profileGxUploads, u32 gxGpuVramByteCount);
	~OpenGLES2Backend() override;

	std::vector<u8> readColorTexture(TextureHandle handle, i32 width, i32 height) override;

	TextureHandle createTexture(const u8* data, i32 width, i32 height, const TextureParams& params);
	void destroyTexture(TextureHandle handle) override;
	TextureHandle createColorTexture(i32 width, i32 height, bool clear) override;

	void resizePresentationTarget(i32 width, i32 height) override;
	ScanoutBuffering initializePresentation(VideoPresenter& presenter) override;
	void releasePresentation() override;
#if !BMSX_GLES2_SOFTWARE_GX
	void releaseGxGpuDisplay() override;
#endif
	TextureHandle renderGxGpuScanout(GxGpuPipelineState& state, const GxGpuPcrtcScanout& scanout, bool quantize) override;
	void renderDeviceQuantize(const DeviceQuantizePipelineState& state) override;
	void activateDefaultRenderTarget() override;
	void presentTexture(TextureHandle texture) override;
	void renderCRT(const CRTPipelineState& state) override;
	void renderHost2D(const Host2DPipelineState& state, const HostOverlayFrame& frame) override;

	void beginFrame() override;
	void endFrame() override;
	void executeGxGpuPresentation(const GxGpuDeviceOutput& output) override;
	void executeGxGpuCommandDrain(GxGpu& gxGpu) override;
	void executeGxGpuReadback(GxGpu& gxGpu) override;
	void executeGxGpuCommands(const GxGpuCommandRange& commands);
#if !BMSX_GLES2_SOFTWARE_GX
	void executeGxGpuReadback(const GxGpuCommandRange& commands, const GxGpuReadbackRequest& readback);
#endif
	void prepareGxGpuVramCapture(GxGpu& gxGpu, GxGpuVramCapture destination) override;
	void captureGxGpuVramCheckpoint(VideoMemoryImage& video) override;
	void restoreGxGpuVramCheckpoint(const VideoMemoryImage& video) override;
#if BMSX_GLES2_SOFTWARE_GX
	bool residentVramCheckpoints() const override { return false; }
#else
	bool residentVramCheckpoints() const override { return true; }
	void releaseGxGpuVramCheckpoints() override;
#endif

	void setContextCallbacks(FramebufferGetter framebufferGetter, ProcAddressGetter procAddressGetter);
	// Called once when an external context owner hands execution back to us.
	void invalidateContextState();
	void onContextReset();
	void onContextDestroy();
	void onContextLost();

	void bindFullscreenTriangle();
	void drawFullscreenTexture(TextureHandle source, GLint sourceTransform, GLint display);
	void setActiveTextureUnit(i32 unit);
	void bindTexture2D(TextureHandle tex);
	void bindDisplayTexture(TextureHandle source, GLint display);
	void invalidateTextureBindingCache();
	GLuint framebufferName(TextureHandle color);
	void setRenderTarget(GLuint fbo, i32 width, i32 height);
	GLuint compileShader(
		GLenum type,
		const char* source,
		const char* label,
		const char* stage,
		const char* shaderDefines = nullptr);
	// Program linking borrows both shader names; the compiling build operation owns deletion.
	GLuint linkProgram(
		GLuint vertexShader,
		GLuint fragmentShader,
		const char* label,
		std::span<const GLES2AttributeBinding> attributeBindings = {});
	// Shared-vertex builds borrow the vertex shader and own the fragment shader they compile.
	GLuint buildProgramWithVertexShader(
		GLuint vertexShader,
		const char* fragmentShaderSource,
		const char* label,
		const char* shaderDefines = nullptr,
		std::span<const GLES2AttributeBinding> attributeBindings = {});
	GLuint buildProgram(
		const char* vertexShaderSource,
		const char* fragmentShaderSource,
		const char* label,
		const char* shaderDefines = nullptr,
		std::span<const GLES2AttributeBinding> attributeBindings = {});
	ProcAddress resolveProcAddress(const char* name) const;
	ProcAddress resolveProcAddress(const char* coreName, const char* angleName, const char* extName) const;
	GLES2FramebufferRead framebufferRead() const { return m_framebuffer_read; }
	void textureBarrier() const { m_texture_barrier(); }
	u32 contextGeneration() const { return m_context_generation; }
	bool profilesGxUploads() const { return m_profile_gx_uploads; }
	u32 gxGpuVramTextureRows() const { return m_gx_gpu_vram_texture_rows; }
	void beginGxUploadProfileFrame();
	bool readGxUploadProfileFrame(u64 afterRenderFrameSerial, GxUploadProfileFrame& frame) const;
	GxUploadProfileFrame* gxUploadProfile() {
		return m_profile_gx_uploads ? &m_gx_upload_profile_frame : nullptr;
	}

	static GLES2Texture* asTexture(TextureHandle handle) { return static_cast<GLES2Texture*>(handle); }

private:
	friend void initGxGpu(OpenGLES2Backend& backend);
	friend void shutdownGxGpu(OpenGLES2Backend& backend);

	static constexpr i32 kTrackedTextureUnits = 16;
	void bindTextureForUpload(GLES2Texture* texture, const TextureParams& params);
	FramebufferGetter m_get_framebuffer = nullptr;
	ProcAddressGetter m_get_proc_address = nullptr;
	i32 m_default_width = 0;
	i32 m_default_height = 0;
	bool m_profile_gx_uploads = false;
	u32 m_gx_gpu_vram_texture_rows = 0u;
	GxUploadProfileFrame m_gx_upload_profile_frame{};
	i32 m_active_texture_unit = -1;
	std::array<GLuint, kTrackedTextureUnits> m_bound_texture_2d_by_unit{};
	u32 m_touched_texture_units = 0u;
	std::unique_ptr<OpenGLES2Pipelines> m_pipelines;
	GLuint m_fullscreen_triangle = 0;
#if BMSX_PLATFORM_SNESMINI
	MaliFence* m_sampled_image = nullptr;
#endif
	u32 m_context_generation = 0;
	bool m_context_ready = false;
	const char* m_shader_language = "";
	GLES2FramebufferRead m_framebuffer_read = GLES2FramebufferRead::Sample;
	ProcAddress m_texture_barrier = nullptr;
	std::unique_ptr<OpenGLES2GxGpuState, OpenGLES2GxGpuStateDeleter> m_gx_gpu;
};

} // namespace bmsx

#endif // BMSX_GLES2_BACKEND_H
