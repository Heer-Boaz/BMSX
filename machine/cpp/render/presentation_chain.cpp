#include "presentation_chain.h"

#include "render/video_presenter.h"
#include "render/post/crt/noise.h"
#include "common/hash.h"

namespace bmsx {

// What the presenter's sizes and options alone decide about the CRT pass.
void writeCRTPresenterState(const VideoPresenter& presenter, CRTPipelineState& crtState) {
	crtState.width = static_cast<i32>(presenter.canvasSize.x);
	crtState.height = static_cast<i32>(presenter.canvasSize.y);
	crtState.srcWidth = static_cast<i32>(presenter.offscreenCanvasSize.x);

	const bool applyCrt = presenter.crt_postprocessing_enabled;
	crtState.options.applyNoise = applyCrt && presenter.applyNoise;
	crtState.options.noiseIntensity = presenter.noiseIntensity;
	crtState.options.applyColorBleed = applyCrt && presenter.applyColorBleed;
	crtState.options.colorBleed = presenter.colorBleed;
	crtState.options.applyScanlines = applyCrt && presenter.applyScanlines;
	crtState.options.applyBlur = applyCrt && presenter.applyBlur;
	crtState.options.blurIntensity = presenter.blurIntensity;
	crtState.options.applyGlow = applyCrt && presenter.applyGlow;
	crtState.options.glowColor = presenter.glowColor;
	crtState.options.applyFringing = applyCrt && presenter.applyFringing;
	crtState.options.applyAperture = applyCrt && presenter.applyAperture;
}

PresentationChain::PresentationChain(VideoPresenter& presenter)
	: m_presenter(presenter), m_backend(presenter.backend()), m_buffering(m_backend.initializePresentation(presenter)) {}

PresentationChain::~PresentationChain() {
	releaseTargets();
	m_backend.releasePresentation();
}

void PresentationChain::releaseTargets() {
	m_backend.releaseGxGpuDisplay();
	if (m_gx.target) m_backend.destroyTexture(m_gx.target);
	if (m_previousUpload) m_backend.destroyTexture(m_previousUpload);
	if (m_quantized) m_backend.destroyTexture(m_quantized);
	m_gx.target = m_previousUpload = m_quantized = m_retained = nullptr;
}

RgbaImage PresentationChain::capture() const {
	const i32 width = static_cast<i32>(m_presenter.offscreenCanvasSize.x);
	const i32 height = static_cast<i32>(m_presenter.offscreenCanvasSize.y);
	return {width, height, m_backend.readColorTexture(m_retained, width, height)};
}

void PresentationChain::submitScanout(const GxGpuPcrtcScanout& scanout, bool commit) {
	auto& presenter = m_presenter;
	const i32 width = static_cast<i32>(presenter.offscreenCanvasSize.x);
	const i32 height = static_cast<i32>(presenter.offscreenCanvasSize.y);
	if (commit) {
		m_gx.width = width;
		m_gx.height = height;
		if (m_buffering == ScanoutBuffering::Double) std::swap(m_gx.target, m_previousUpload);
		const auto mode = presenter.deviceQuantizeMode();
		const bool quantize = mode != DeviceQuantizeMode::None;
		m_retained = m_backend.renderGxGpuScanout(m_gx, scanout, quantize);
		if (quantize) {
			if (!m_quantized) m_quantized = m_backend.createColorTexture(width, height, false);
			m_backend.renderDeviceQuantize({m_quantized, width, height, m_retained,
				&DEVICE_QUANTIZE_LUTS[static_cast<u32>(mode) - static_cast<u32>(DeviceQuantizeMode::Rgb565)],
				presenter.deviceQuantizeConfigurationRevision()});
			m_retained = m_quantized;
		}
	}
}

void PresentationChain::compose(u32 frameIndex) {
	auto& presenter = m_presenter;
	auto& queue = presenter.hostOverlayQueue;
	const bool overlay = queue.hasPendingOverlayFrame();
	const bool menu = queue.hasPendingHostMenuFrame();
	if (!presenter.presentToBackbuffer && !overlay && !menu) return;
	const i32 width = static_cast<i32>(presenter.offscreenCanvasSize.x);
	const i32 height = static_cast<i32>(presenter.offscreenCanvasSize.y);
	// A hold before the first commit displays opaque black.
	if (!m_retained) m_retained = m_gx.target = m_backend.createColorTexture(width, height, true);
	m_backend.activateDefaultRenderTarget();
	if (presenter.presentToBackbuffer) {
		if (presenter.crtActive()) {
			CRTPipelineState crt;
			writeCRTPresenterState(presenter, crt);
			crt.colorTex = m_retained;
			if (crt.options.applyNoise) crt.noisePhase = fmix32(frameIndex) & CRTPipeline::NOISE_PHASE_MASK;
			m_backend.renderCRT(crt);
		} else {
			m_backend.presentTexture(m_retained);
		}
	}
	if (overlay || menu) {
		const auto draw = [&](const HostOverlayFrame& frame) {
			m_backend.renderHost2D({
				static_cast<i32>(presenter.canvasSize.x), static_cast<i32>(presenter.canvasSize.y),
				frame.logicalWidth, frame.logicalHeight, m_retained, width, height}, frame);
		};
		if (overlay) draw(queue.consumeOverlayFrame());
		if (menu) draw(queue.consumeHostMenuFrame());
	}
}

} // namespace bmsx
