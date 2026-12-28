#pragma once

#include "machine/scheduler/frame.h"
#include "common/primitives.h"
#include "render/video_presenter.h"
#include <chrono>

namespace bmsx {

class Runtime;

struct RenderPresentation {
	bool commitFrame = false;
	GxGpuPcrtcScanout scanout;
};

class RenderPresentationState {
public:
	void recordHostFrame();
	void beginHostFrame();
	void clearPresentation();
	void reset(VideoPresenter& presenter, Runtime& runtime);
	void requestHeldPresentation();
	void requestRestoredPresentation();
	void syncAfterRuntimeUpdate(Runtime& runtime, i64 previousTickSequence);
	i64 latchBeforeService(VideoPresenter& presenter, Runtime& runtime, i64 previousTick);
	// The producer uses this borrowed output only to submit the selected
	// prefix. The frame itself owns every value consumed by presentation.
	const GxGpuDeviceOutput* prepare(Runtime& runtime, RenderPresentation& frame);
	void present(VideoPresenter& presenter, const RenderPresentation& frame);
	bool render(VideoPresenter& presenter, Runtime& runtime);

private:
	enum class PresentationIntent : u8 { None, Held, Partial, Latched, Commit };

	void recordTickCompletion(bool visualCommitted);
	void recordPresentation(PresentationIntent intent);
	void flushDebugReport(const Runtime& runtime);
	void markPresentation(PresentationIntent intent);

	PresentationIntent m_presentationIntent = PresentationIntent::None;
	bool m_debugPresentReportInitialized = false;
	std::chrono::steady_clock::time_point m_debugPresentReportAt;
	u64 m_debugPresentHostFrames = 0;
	u64 m_debugPresentTickCompleted = 0;
	u64 m_debugPresentTickCommitted = 0;
	u64 m_debugPresentTickDeferred = 0;
	u64 m_debugPresentPartialPresents = 0;
	u64 m_debugPresentCommitPresents = 0;
	u64 m_debugPresentHoldPresents = 0;
	TickCompletion m_tickCompletionScratch;
};

} // namespace bmsx
