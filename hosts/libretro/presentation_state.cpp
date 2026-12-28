#include "presentation_state.h"
#include "common/time.h"
#include "machine/devices/gx/gpu_display.h"
#include "machine/runtime/runtime.h"
#include <cstdio>
#include <cstdlib>

namespace bmsx {
namespace {

bool isPresentRateDebugEnabled() {
	static int cached = -1;
	if (cached < 0) {
		const char* env = std::getenv("BMSX_DEBUG_PRESENTRATE");
		cached = (env != nullptr && env[0] != '\0' && !(env[0] == '0' && env[1] == '\0')) ? 1 : 0;
	}
	return cached != 0;
}

} // namespace

void RenderPresentationState::recordHostFrame() {
	if (!isPresentRateDebugEnabled()) {
		return;
	}
	if (!m_debugPresentReportInitialized) {
		m_debugPresentReportInitialized = true;
		m_debugPresentReportAt = std::chrono::steady_clock::now();
	}
	m_debugPresentHostFrames += 1;
}

void RenderPresentationState::recordTickCompletion(bool visualCommitted) {
	if (!isPresentRateDebugEnabled()) {
		return;
	}
	m_debugPresentTickCompleted += 1;
	if (visualCommitted) {
		m_debugPresentTickCommitted += 1;
	} else {
		m_debugPresentTickDeferred += 1;
	}
}

void RenderPresentationState::recordPresentation(PresentationIntent intent) {
	if (!isPresentRateDebugEnabled()) {
		return;
	}
	if (intent == PresentationIntent::Partial) {
		m_debugPresentPartialPresents += 1;
		return;
	}
	if (intent >= PresentationIntent::Latched) {
		m_debugPresentCommitPresents += 1;
		return;
	}
	m_debugPresentHoldPresents += 1;
}

void RenderPresentationState::flushDebugReport(const Runtime& runtime) {
	if (!isPresentRateDebugEnabled()) {
		return;
	}
	const auto now = std::chrono::steady_clock::now();
	if (!m_debugPresentReportInitialized) {
		m_debugPresentReportInitialized = true;
		m_debugPresentReportAt = now;
		return;
	}
	const double elapsedMs = to_ms(now - m_debugPresentReportAt);
	if (elapsedMs < 1000.0) {
		return;
	}
	const double scale = 1000.0 / elapsedMs;
	const double hostFps = static_cast<double>(m_debugPresentHostFrames) * scale;
	std::fprintf(
		stderr,
		"[BMSX] host_frames=%llu host_fps=%.2f ufps=%.2f tick_completed=%llu tick_committed=%llu tick_deferred=%llu present_partial=%llu present_commit=%llu present_hold=%llu draw_pending=%d active_tick=%d\n",
		static_cast<unsigned long long>(m_debugPresentHostFrames),
		hostFps,
		runtime.timing.ufps,
		static_cast<unsigned long long>(m_debugPresentTickCompleted),
		static_cast<unsigned long long>(m_debugPresentTickCommitted),
		static_cast<unsigned long long>(m_debugPresentTickDeferred),
		static_cast<unsigned long long>(m_debugPresentPartialPresents),
		static_cast<unsigned long long>(m_debugPresentCommitPresents),
		static_cast<unsigned long long>(m_debugPresentHoldPresents),
		runtime.isDrawPending() ? 1 : 0,
		runtime.frameLoop.frameActive ? 1 : 0
	);
	m_debugPresentReportAt = now;
	m_debugPresentHostFrames = 0;
	m_debugPresentTickCompleted = 0;
	m_debugPresentTickCommitted = 0;
	m_debugPresentTickDeferred = 0;
	m_debugPresentPartialPresents = 0;
	m_debugPresentCommitPresents = 0;
	m_debugPresentHoldPresents = 0;
}

void RenderPresentationState::beginHostFrame() {
	if (m_presentationIntent < PresentationIntent::Latched) clearPresentation();
}

void RenderPresentationState::clearPresentation() {
	m_presentationIntent = PresentationIntent::None;
}

void RenderPresentationState::reset(VideoPresenter& presenter, Runtime& runtime) {
	clearPresentation();
	const GxGpuDeviceOutput& output = runtime.machine.gxGpu.readDeviceOutput();
	presenter.setScanoutSize(
		static_cast<i32>(gxGpuDisplayModeScreenWidth(output.displayModeWord)),
		gxGpuVerticalVisibleLines(output.verticalDisplayRangeWord, output.displayModeWord)
	);
	m_debugPresentReportInitialized = false;
	m_debugPresentHostFrames = 0;
	m_debugPresentTickCompleted = 0;
	m_debugPresentTickCommitted = 0;
	m_debugPresentTickDeferred = 0;
	m_debugPresentPartialPresents = 0;
	m_debugPresentCommitPresents = 0;
	m_debugPresentHoldPresents = 0;
}

void RenderPresentationState::markPresentation(PresentationIntent intent) {
	if (intent > m_presentationIntent) m_presentationIntent = intent;
}

void RenderPresentationState::requestHeldPresentation() {
	markPresentation(PresentationIntent::Held);
}

void RenderPresentationState::requestRestoredPresentation() {
	markPresentation(PresentationIntent::Commit);
}

void RenderPresentationState::syncAfterRuntimeUpdate(Runtime& runtime, i64 previousTickSequence) {
	bool tickVisualCommitted = runtime.frameScheduler.lastTickVisualFrameCommitted;
	while (runtime.frameScheduler.consumeTickCompletion(m_tickCompletionScratch)) {
		if (m_tickCompletionScratch.visualCommitted) {
			tickVisualCommitted = true;
		}
		recordTickCompletion(m_tickCompletionScratch.visualCommitted);
	}
	if (runtime.frameScheduler.lastTickSequence != previousTickSequence) {
		markPresentation(tickVisualCommitted ? PresentationIntent::Commit : PresentationIntent::Held);
	} else if (runtime.isDrawPending()) {
		markPresentation(PresentationIntent::Partial);
	}
}

const GxGpuDeviceOutput* RenderPresentationState::prepare(Runtime& runtime, RenderPresentation& frame) {
	if (m_presentationIntent == PresentationIntent::None) return nullptr;
	const auto& output = runtime.machine.gxGpu.readDeviceOutput();
	frame.commitFrame = m_presentationIntent == PresentationIntent::Commit;
	frame.scanout = output.pcrtcScanout;
	recordPresentation(m_presentationIntent);
	clearPresentation();
	flushDebugReport(runtime);
	return &output;
}

// The threaded worker submits the sealed prefix at VBlank. In the
// synchronous path a drain or GPUREAD can span both sides of that edge.
i64 RenderPresentationState::latchBeforeService(VideoPresenter& presenter, Runtime& runtime, i64 previousTick) {
	const i64 tick = runtime.frameScheduler.lastTickSequence;
	if (tick == previousTick && m_presentationIntent != PresentationIntent::Commit) return previousTick;
	const auto& output = runtime.machine.gxGpu.readDeviceOutput();
	if (output.commandBuffer.presentCommandCount == output.commandBuffer.commandCount) return previousTick;
	if (tick != previousTick) syncAfterRuntimeUpdate(runtime, previousTick);
	if (m_presentationIntent == PresentationIntent::Commit) {
		presenter.backend().executeGxGpuPresentation(output);
		presenter.submitScanout(output.pcrtcScanout, true);
		runtime.machine.gxGpu.retirePresentedCommands();
		m_presentationIntent = PresentationIntent::Latched;
	}
	return tick;
}

void RenderPresentationState::present(
	VideoPresenter& presenter, const RenderPresentation& frame
) {
	presenter.submitScanout(frame.scanout, frame.commitFrame);
	presenter.present();
}

bool RenderPresentationState::render(
	VideoPresenter& presenter, Runtime& runtime
) {
	if (m_presentationIntent == PresentationIntent::Latched) {
		recordPresentation(m_presentationIntent);
		clearPresentation();
		flushDebugReport(runtime);
		presenter.present();
		return true;
	}
	RenderPresentation frame;
	const auto* output = prepare(runtime, frame);
	if (output == nullptr) return false;
	presenter.backend().executeGxGpuPresentation(*output);
	present(presenter, frame);
	if (frame.commitFrame) runtime.machine.gxGpu.retirePresentedCommands();
	return true;
}

} // namespace bmsx
