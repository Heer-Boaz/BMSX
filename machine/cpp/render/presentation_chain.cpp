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
	: m_presenter(presenter), m_backend(presenter.backend()) {
	m_backend.initializePresentation(presenter);
}

PresentationChain::~PresentationChain() {
	releaseTargets();
	m_backend.releasePresentation();
}

void PresentationChain::releaseTargets() {
	for (auto& texture : m_history) {
		if (texture) m_backend.destroyTexture(texture);
		texture = nullptr;
	}
	if (m_quantize.colorTex) m_backend.destroyTexture(m_quantize.colorTex);
	m_quantize = {};
	m_current = 0;
}

RgbaImage PresentationChain::capture() const {
	const i32 width = static_cast<i32>(m_presenter.offscreenCanvasSize.x);
	const i32 height = static_cast<i32>(m_presenter.offscreenCanvasSize.y);
	return {width, height, m_backend.readColorTexture(m_history[m_current], width, height)};
}

void PresentationChain::execute(const GxGpuPcrtcScanout& scanout, bool commit, u32 frameIndex) {
	auto& presenter = m_presenter;
	auto& queue = presenter.hostOverlayQueue;
	const bool overlay = queue.hasPendingOverlayFrame();
	const bool menu = queue.hasPendingHostMenuFrame();
	const bool display = presenter.presentToBackbuffer || overlay || menu;
	if (!commit && !display) return;

	const i32 width = static_cast<i32>(presenter.offscreenCanvasSize.x);
	const i32 height = static_cast<i32>(presenter.offscreenCanvasSize.y);
	if (commit) m_current ^= 1u;
	auto& history = m_history[m_current];
	if (!history) history = m_backend.createColorTexture(width, height, !commit);

	if (commit) {
		const auto mode = presenter.deviceQuantizeMode();
		const bool quantize = mode != DeviceQuantizeMode::None;
		if (quantize && !m_quantize.colorTex) m_quantize.colorTex = m_backend.createColorTexture(width, height, false);
		m_backend.renderGxGpuScanout({width, height}, scanout, quantize ? m_quantize.colorTex : history, quantize);
		if (quantize) {
			m_quantize.targetColorTex = history;
			m_quantize.width = width;
			m_quantize.height = height;
			m_quantize.luts = &DEVICE_QUANTIZE_LUTS[static_cast<u32>(mode) - static_cast<u32>(DeviceQuantizeMode::Rgb565)];
			m_quantize.configurationRevision = presenter.deviceQuantizeConfigurationRevision();
			m_backend.renderDeviceQuantize(m_quantize);
		}
	}

	if (!display) return;
	m_backend.activateDefaultRenderTarget();
	if (presenter.presentToBackbuffer) {
		if (presenter.crtActive()) {
			CRTPipelineState crt;
			writeCRTPresenterState(presenter, crt);
			crt.colorTex = history;
			if (crt.options.applyNoise) crt.noisePhase = fmix32(frameIndex) & CRTPipeline::NOISE_PHASE_MASK;
			m_backend.renderCRT(crt);
		} else {
			m_backend.presentTexture(history);
		}
	}
	if (overlay || menu) {
		const auto draw = [&](const HostOverlayFrame& frame) {
			m_backend.renderHost2D({
				static_cast<i32>(presenter.canvasSize.x), static_cast<i32>(presenter.canvasSize.y),
				frame.logicalWidth, frame.logicalHeight, history, width, height}, frame);
		};
		if (overlay) draw(queue.consumeOverlayFrame());
		if (menu) draw(queue.consumeHostMenuFrame());
	}
}

} // namespace bmsx
