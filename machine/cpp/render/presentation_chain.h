#pragma once

#include "render/backend/backend.h"
#include "machine/devices/gx/gpu_pcrtc.h"
#include "render/post/device_quantize/lut.h"
#include "common/rgba_image.h"

namespace bmsx {

// Direct display can borrow a resident image without allocating a target.
struct GxGpuPipelineState {
	i32 width = 0;
	i32 height = 0;
	TextureHandle target = nullptr;
};

struct CRTPipelineOptions {
	bool applyNoise = true;
	f32 noiseIntensity = 0.4f;
	bool applyColorBleed = true;
	std::array<f32, 3> colorBleed = {0.02f, 0.0f, 0.0f};
	bool applyScanlines = true;
	bool applyBlur = true;
	bool applyGlow = true;
	bool applyFringing = true;
	bool applyAperture = true;
	f32 blurIntensity = 0.6f;
	std::array<f32, 3> glowColor = {0.12f, 0.10f, 0.09f};

	bool needsNeighbours() const { return applyBlur || applyFringing || applyScanlines || applyAperture; }
};

struct CRTPipelineState {
	i32 width = 0;
	i32 height = 0;
	i32 srcWidth = 0;
	i32 srcHeight = 0;
	u32 noisePhase = 0u;
	TextureHandle colorTex = nullptr;
	CRTPipelineOptions options;
};

struct DeviceQuantizePipelineState {
	TextureHandle targetColorTex = nullptr;
	i32 width = 0;
	i32 height = 0;
	TextureHandle colorTex = nullptr;
	const DeviceQuantizeLuts* luts = nullptr;
	u64 configurationRevision = 0xffffffffffffffffull;
};

struct Host2DPipelineState {
	i32 width = 0;
	i32 height = 0;
	i32 overlayWidth = 0;
	i32 overlayHeight = 0;
	TextureHandle frameTexture = nullptr;
	i32 frameWidth = 0;
	i32 frameHeight = 0;
};

void writeCRTPresenterState(const VideoPresenter& presenter, CRTPipelineState& state);

// Keep the last committed image across holds, including hidden commits.
class PresentationChain {
public:
	explicit PresentationChain(VideoPresenter& presenter);
	~PresentationChain();

	void releaseTargets();
	void submitScanout(const GxGpuPcrtcScanout& scanout, bool commit);
	void compose(u32 frameIndex);
	RgbaImage capture() const;

private:
	VideoPresenter& m_presenter;
	GPUBackend& m_backend;
	const ScanoutBuffering m_buffering;
	GxGpuPipelineState m_gx;
	TextureHandle m_previousUpload = nullptr;
	TextureHandle m_quantized = nullptr;
	TextureHandle m_retained = nullptr;
};

} // namespace bmsx
