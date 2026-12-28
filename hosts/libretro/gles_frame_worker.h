#pragma once

#include "common/primitives.h"
#include "render/backend/gx_gpu_command_range.h"
#include "presentation_state.h"
#include "host_overlay_menu.h"

#include <array>
#include <atomic>
#include <condition_variable>
#include <exception>
#include <mutex>
#include <span>
#include <thread>

namespace bmsx {

class Runtime;
class LibretroInput;
class OpenGLES2Backend;

// The machine appends GP0 packets on the scheduler thread. Only the frontend
// consumes them and touches GL. FrameEnd returns the machine to the caller;
// the next run grants exactly one more interval of guest input and time.
class GlesFrameWorker {
public:
	GlesFrameWorker(Runtime& runtime, VideoPresenter& presenter, LibretroInput& input,
		RenderPresentationState& presentation, HostOverlayMenu& overlayMenu, bool singleGuestTick);
	~GlesFrameWorker();
	bool run(f64 currentTime, f64 deltaTime);

private:
	enum class Operation { Commands, Readback, ReplaceVram, Rumble, Present, FrameEnd };
	struct Submission {
		Operation operation;
		GxGpuCommandRange commands;
		GxGpuReadbackRequest readback;
		u8* pixels;
		std::span<const u8> snapshot;
		u64 snapshotSerial;
		unsigned rumblePort;
		u16 rumbleStrength;
		RenderPresentation presentation;
		HostResourceUsage usage;
	};

	// Each direction has one writer and one waiter. The high bit arms a wake
	// atomically with observing an unchanged cursor, so a busy pair needs no
	// mutex or OS notification. The Mini's GCC 10 has no atomic::wait.
	static constexpr u32 Parked = 1u << 31u;
	static constexpr u32 SequenceMask = Parked - 1u;
	struct alignas(64) Cursor {
		std::atomic<u32> position;
		std::mutex mutex;
		std::condition_variable changed;
		explicit Cursor(u32 initial) : position(initial) {}
		void advance(u32 sequence);
		u32 waitForChange(u32 observed);
	};

	static constexpr size_t QueueCapacity = 16;
	static constexpr size_t SubmissionCommandLimit = 128;
	void workerMain();
	void executeFrame(f64 hostDeltaMs);
	bool runToFramePhase();
	void publishSnapshot();
	void publishPresentation(i64 previousTickSequence);
	Submission& reserve(Operation operation);
	void publish();
	void synchronize();
	static bool submitRumble(void* context, unsigned port, u16 strength);

	Runtime& m_runtime;
	OpenGLES2Backend& m_backend;
	LibretroInput& m_input;
	VideoPresenter& m_presenter;
	RenderPresentationState& m_presentation;
	HostOverlayMenu& m_overlayMenu;
	const bool m_singleGuestTick;
	std::array<Submission, QueueCapacity> m_queue;
	// Sequence zero is the initial FrameEnd. Its acknowledgement starts
	// the first job just as each later acknowledgement starts the next.
	Cursor m_published{1u};
	u32 m_writeSequence = 1u;
	u32 m_released = 0u;
	u64 m_snapshotSerial = 0u;
	std::exception_ptr m_workerError;
	Cursor m_consumed{0u};
	u32 m_readSequence = 1u;
	f64 m_hostDeltaMs = 0;
	bool m_rumbleApplied = false;
	bool m_overlayPresent = false;
	bool m_captureUsage = false;
	bool m_shutdown = false;
	std::exception_ptr m_submissionError;
	std::thread m_thread;
};

} // namespace bmsx
