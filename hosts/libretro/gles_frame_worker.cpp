#include "gles_frame_worker.h"
#include "input.h"

#include "machine/runtime/runtime.h"
#include "render/backend/gles2/backend.h"

namespace bmsx {

GlesFrameWorker::GlesFrameWorker(Runtime& runtime, VideoPresenter& presenter, LibretroInput& input,
	RenderPresentationState& presentation, HostOverlayMenu& overlayMenu, bool singleGuestTick)
	: m_runtime(runtime), m_backend(static_cast<OpenGLES2Backend&>(presenter.backend())), m_input(input),
	  m_presenter(presenter), m_presentation(presentation), m_overlayMenu(overlayMenu), m_singleGuestTick(singleGuestTick),
	  m_thread(&GlesFrameWorker::workerMain, this) {}

GlesFrameWorker::~GlesFrameWorker() {
	m_stop = true;
	m_consumed.advance(m_readSequence);
	m_thread.join();
}

void GlesFrameWorker::Cursor::advance(u32 sequence) {
	if (position.exchange(sequence, std::memory_order_release) & Parked) {
		std::lock_guard lock(mutex);
		changed.notify_one();
	}
}

u32 GlesFrameWorker::Cursor::waitForChange(u32 observed) {
	u32 next = position.load(std::memory_order_acquire);
	if (next != observed) return next;
	std::unique_lock lock(mutex);
	if (position.compare_exchange_strong(next, observed | Parked, std::memory_order_acquire)) {
		changed.wait(lock, [&] {
			next = position.load(std::memory_order_acquire);
			return next != (observed | Parked);
		});
	}
	return next;
}

GlesFrameWorker::Submission& GlesFrameWorker::reserve(Operation operation) {
	if (((m_writeSequence - m_released) & SequenceMask) == QueueCapacity)
		m_released = m_consumed.waitForChange(m_released);
	Submission& job = m_queue[m_writeSequence % QueueCapacity];
	job.operation = operation;
	return job;
}

void GlesFrameWorker::publish() {
	m_writeSequence = (m_writeSequence + 1u) & SequenceMask;
	m_published.advance(m_writeSequence);
}

void GlesFrameWorker::synchronize() {
	while (m_released != m_writeSequence) m_released = m_consumed.waitForChange(m_released);
	if (m_submissionError) std::rethrow_exception(m_submissionError);
}

// A host call ends seven eighths into the guest frame. The guest's work after a
// VBlank then overlaps the drawing of the frame that VBlank sealed, whatever the
// cart's startup took. The last eighth keeps the next VBlank out of this call.
bool GlesFrameWorker::runToFramePhase() {
	auto& scheduler = m_runtime.frameScheduler;
	const i64 phaseCycles = m_runtime.timing.cycleBudgetPerFrame * 7 / 8;
	return scheduler.runCyclesToNextLogicalTick(m_runtime, phaseCycles - scheduler.remainingCycleBudget(m_runtime));
}

void GlesFrameWorker::executeFrame(f64 hostDeltaMs) {
	auto& gpu = m_runtime.machine.gxGpu;
	auto& scheduler = m_runtime.frameScheduler;
	const i64 startTickSequence = scheduler.lastTickSequence;
	i64 presentedTickSequence = startTickSequence;
	bool framePublished = false;
	bool phaseGranted = false;
	bool tickCompleted = scheduler.runScheduledToNextLogicalTick(m_runtime, hostDeltaMs);
	for (;;) {
		const auto& output = gpu.readDeviceOutput();
		// Publish the sealed prefix before later commands can reach VRAM.
		if (scheduler.lastTickSequence != presentedTickSequence && !gpu.backendSubmissionFencePending()) {
			publishPresentation(presentedTickSequence);
			presentedTickSequence = scheduler.lastTickSequence;
			framePublished = true;
		}
		if (!gpu.backendServicePending() && !tickCompleted) break;
		if (gpu.backendSubmissionFencePending()) {
			synchronize();
			gpu.completePublishedCommands();
		} else if (gpu.backendCommandDrainPending()) {
			auto& job = reserve(Operation::Commands);
			job.commands = {output, output.commandBuffer.commandCount};
			publish();
			gpu.retirePublishedCommands();
		} else if (output.readbackPort.phase() == GX_GPU_READBACK_PENDING) {
			auto& readback = output.readbackPort;
			const size_t count = output.commandBuffer.commandCount;
#if BMSX_GLES2_SOFTWARE_GX
			// Software writes the same VRAM that the guest port reads. Only
			// unpublished writes need another descriptor.
			if (count != 0u) {
				auto& job = reserve(Operation::Commands);
				job.commands = {output, count};
				publish();
			}
#else
			auto& job = reserve(Operation::Readback);
			job.commands = {output, count};
			job.readback = readback.request();
			publish();
#endif
			// Publish DREQ only after all VRAM writes through the read fence.
			synchronize();
			readback.completeReadback();
			gpu.retireExecutedCommands();
			gpu.completePublishedCommands();
		}
		scheduler.synchronizeBackendService(m_runtime);
		if (m_runtime.history.checkpointPending && !gpu.backendServicePending()) publishCheckpoint();
		const bool pastVblank = scheduler.lastTickSequence != startTickSequence;
		if (pastVblank && m_singleGuestTick) {
			tickCompleted = false;
		} else if (pastVblank && !phaseGranted) {
			phaseGranted = true;
			tickCompleted = runToFramePhase();
		} else {
			tickCompleted = scheduler.runScheduledToNextLogicalTick(m_runtime, 0.0);
		}
	}
	if (!framePublished || scheduler.lastTickSequence != presentedTickSequence) publishPresentation(presentedTickSequence);
}

void GlesFrameWorker::publishPresentation(i64 previousTickSequence) {
	m_presentation.syncAfterRuntimeUpdate(m_runtime, previousTickSequence);
	if (m_overlayPresent) m_presentation.requestHeldPresentation();
	auto& job = reserve(Operation::Present);
	const auto* output = m_presentation.prepare(m_runtime, job.presentation);
	if (output == nullptr) return;
	if (m_captureUsage) job.usage = HostResourceUsage::capture(m_runtime);
	const size_t count = output->commandBuffer.presentCommandCount;
	job.commands = {*output, count};
	const bool commit = job.presentation.commitFrame;
	publish();
	if (commit) {
		m_runtime.machine.gxGpu.retirePublishedPresentation();
	} else if (count != 0u) {
		// A held/partial prefix is borrowed, not retired.
		synchronize();
		m_runtime.machine.gxGpu.completePublishedCommands();
	}
}

// Insert the VRAM copy in the same FIFO as the sealed presentation. While
// the frontend finishes those draws and copies VRAM, the scheduler captures
// the devices and the archive thread copies its share of RAM. Once those
// CPU banks are frozen, run the usual frame phase without waiting for VRAM.
// Its readers and writers are already ordered behind this descriptor.
void GlesFrameWorker::publishCheckpoint() {
	auto& gpu = m_runtime.machine.gxGpu;
	auto& history = m_runtime.history;
	const auto& output = gpu.readVramCaptureOutput();
	const size_t count = output.commandBuffer.commandCount;
	auto& job = reserve(Operation::Checkpoint);
	job.commands = {output, count};
	job.checkpoint = &history.beginCapture();
	publish();
	gpu.retirePublishedCommands();
	history.captureCpu();
}

bool GlesFrameWorker::submitRumble(void* context, unsigned port, u16 strength) {
	auto& worker = *static_cast<GlesFrameWorker*>(context);
	auto& job = worker.reserve(Operation::Rumble);
	job.rumblePort = port;
	job.rumbleStrength = strength;
	worker.publish();
	worker.synchronize();
	return worker.m_rumbleApplied;
}

void GlesFrameWorker::workerMain() {
	auto& gpu = m_runtime.machine.gxGpu;
	for (;;) {
		while (m_released != m_writeSequence) m_released = m_consumed.waitForChange(m_released);
		if (m_stop) return;
		m_workerError = nullptr;
		try {
			m_input.setRumbleSubmission({&submitRumble, this});
			gpu.setBackendSubmissionCommandLimit(SubmissionCommandLimit);
			executeFrame(m_hostDeltaMs);
		} catch (...) {
			m_workerError = std::current_exception();
		}
		gpu.setBackendSubmissionCommandLimit(GX_GPU_COMMAND_CAPACITY);
		m_input.setRumbleSubmission({});
		reserve(Operation::FrameEnd);
		publish();
	}
}

bool GlesFrameWorker::run(f64 deltaTime) {
	if (m_submissionError) std::rethrow_exception(m_submissionError);
	m_hostDeltaMs = deltaTime * 1000.0;
	m_overlayPresent = m_overlayMenu.livePresentationRequired(m_presenter);
	m_captureUsage = m_presenter.presentToBackbuffer && m_presenter.showResourceUsageGizmo && !m_overlayMenu.active();
	m_consumed.advance(m_readSequence);
	bool presented = false;
	bool captured = false;
	for (;;) {
		const u32 end = m_published.waitForChange(m_readSequence);
		do {
			const auto& job = m_queue[m_readSequence % QueueCapacity];
			m_readSequence = (m_readSequence + 1u) & SequenceMask;
			if (job.operation == Operation::FrameEnd) {
				// Both the machine and GL are back with the consumer.
				if (m_submissionError) std::rethrow_exception(m_submissionError);
				m_runtime.machine.gxGpu.completePublishedCommands();
				if (m_workerError) std::rethrow_exception(m_workerError);
				if (captured) m_runtime.history.finishCapture();
				return presented;
			}
			if (m_submissionError) continue;
			try {
				switch (job.operation) {
				case Operation::Present:
					if (job.presentation.commitFrame || job.commands.first != job.commands.end)
						m_backend.executeGxGpuCommands(job.commands);
					if (m_overlayPresent) m_overlayMenu.queueLiveOverlayCommands(m_presenter, 1.0 / deltaTime, job.usage);
					m_presentation.present(m_presenter, job.presentation);
					presented = true;
					break;
				case Operation::Checkpoint:
					m_backend.executeGxGpuCommands(job.commands);
					m_backend.captureGxGpuVramCheckpoint(*job.checkpoint);
					captured = true;
					break;
				case Operation::Commands:
					m_backend.executeGxGpuCommands(job.commands);
					break;
#if !BMSX_GLES2_SOFTWARE_GX
				case Operation::Readback:
					m_backend.executeGxGpuReadback(job.commands, job.readback);
					break;
#endif
				case Operation::Rumble:
					m_rumbleApplied = m_input.applyFrontendRumble(job.rumblePort, job.rumbleStrength);
					break;
				case Operation::FrameEnd:
					break;
				}
			} catch (...) {
				// Drain descriptors up to FrameEnd, but never acknowledge the
				// skipped commands to the machine as successful VRAM writes.
				m_submissionError = std::current_exception();
			}
		} while (m_readSequence != end);
		m_consumed.advance(m_readSequence);
	}
}

} // namespace bmsx
