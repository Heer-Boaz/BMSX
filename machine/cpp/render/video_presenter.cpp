/*
 * video_presenter.cpp - Host video presentation for BMSX
 *
 * Routes host/editor render submissions to render queues.
 */

#include "video_presenter.h"
#include "presentation_chain.h"
#include <stdexcept>
#include <utility>

namespace bmsx {

/* ============================================================================
 * VideoPresenter implementation
 * ============================================================================ */

VideoPresenter::VideoPresenter(VideoOutput& output, std::unique_ptr<GPUBackend> backend, i32 viewportWidth, i32 viewportHeight)
	: viewportSize{static_cast<f32>(viewportWidth), static_cast<f32>(viewportHeight)}
	, displayedViewportSize{static_cast<f32>(viewportWidth), static_cast<f32>(viewportHeight)}
	, visibleViewportBounds(output.visibleViewportBounds)
	, canvasSize{static_cast<f32>(viewportWidth), static_cast<f32>(viewportHeight)}
	, offscreenCanvasSize{static_cast<f32>(viewportWidth), static_cast<f32>(viewportHeight)}
	, m_output(output)
	, m_backend(std::move(backend))
{
}

VideoPresenter::~VideoPresenter() = default;

void VideoPresenter::setScanoutSize(i32 width, i32 height) {
	if (!fixedRenderTargetSize) {
		viewportSize = {static_cast<f32>(width), static_cast<f32>(height)};
	}
	if (offscreenCanvasSize.x == static_cast<f32>(width) && offscreenCanvasSize.y == static_cast<f32>(height)) return;
	offscreenCanvasSize = {static_cast<f32>(width), static_cast<f32>(height)};
	m_chain->releaseTargets();
	m_committedSequence.reset();
	m_deviceQuantizeConfigurationRevision += 1u;
}

void VideoPresenter::setFixedRenderTargetSize(i32 width, i32 height, i32 viewportWidth, i32 viewportHeight) {
	fixedRenderTargetSize = true;
	m_fixedTargetSize = {static_cast<f32>(width), static_cast<f32>(height)};
	viewportSize = {static_cast<f32>(viewportWidth), static_cast<f32>(viewportHeight)};
}

void VideoPresenter::useScanoutRenderTargetSize() {
	fixedRenderTargetSize = false;
	viewportSize = offscreenCanvasSize;
}

bool VideoPresenter::crtActive() const {
	return crt_postprocessing_enabled
		&& (applyNoise
			|| applyColorBleed
			|| applyScanlines
			|| applyBlur
			|| applyGlow
			|| applyFringing
			|| applyAperture);
}

void VideoPresenter::setDeviceQuantizeMode(DeviceQuantizeMode mode) {
	if (m_deviceQuantizeMode == mode) {
		return;
	}
	m_deviceQuantizeMode = mode;
	m_deviceQuantizeConfigurationRevision += 1u;
}

RgbaImage VideoPresenter::captureGameFrame() {
	if (!m_committedSequence) throw std::runtime_error("No completed game frame is available.");
	return m_chain->capture();
}

void VideoPresenter::submitScanout(const GxGpuPcrtcScanout& scanout, bool commit) {
	if (m_submission == FrameSubmission::None) m_backend->beginFrame();
	m_submission = commit ? FrameSubmission::Commit : FrameSubmission::Held;
	if (scanout.outputActive && (offscreenCanvasSize.x != scanout.outputWidth || offscreenCanvasSize.y != scanout.outputHeight)) {
		setScanoutSize(static_cast<i32>(scanout.outputWidth), static_cast<i32>(scanout.outputHeight));
	}
	m_chain->submitScanout(scanout, commit);
}

void VideoPresenter::present() {
	// Size requests may arrive between frames. Allocate only when the new
	// target will actually be drawn, retaining the old image in the meantime.
	Vec2 targetSize = m_fixedTargetSize;
	if (!fixedRenderTargetSize) {
		const auto scale = m_output.presentationScale(crtActive(), static_cast<i32>(offscreenCanvasSize.x), static_cast<i32>(offscreenCanvasSize.y));
		targetSize = {offscreenCanvasSize.x * scale, offscreenCanvasSize.y * scale};
	}
	const i32 width = static_cast<i32>(targetSize.x), height = static_cast<i32>(targetSize.y);
	const bool resized = canvasSize.x != targetSize.x || canvasSize.y != targetSize.y;
	if (resized) {
		m_backend->resizePresentationTarget(width, height);
		canvasSize = targetSize;
	}
	if (resized || displayedViewportSize.x != viewportSize.x || displayedViewportSize.y != viewportSize.y) {
		displayedViewportSize = viewportSize;
		m_output.setDisplaySize(width, height, static_cast<i32>(viewportSize.x), static_cast<i32>(viewportSize.y));
	}
	const bool commit = m_submission == FrameSubmission::Commit;
	m_chain->compose(m_renderFrameIndex);
	m_renderFrameIndex += 1u;
	if (commit) m_committedSequence = m_renderFrameIndex;
	m_backend->endFrame();
	m_submission = FrameSubmission::None;
	if (commit && m_gameFrameObserver.committed != nullptr) {
		m_gameFrameObserver.committed(m_gameFrameObserver.context, m_renderFrameIndex);
	}
}

void VideoPresenter::installRenderPipeline() {
	m_chain = std::make_unique<PresentationChain>(*this);
	m_committedSequence.reset();
	m_deviceQuantizeConfigurationRevision += 1u;
}

void VideoPresenter::releaseRenderPipeline() {
	m_chain.reset();
}

} // namespace bmsx
