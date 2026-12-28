#include "machine/runtime/history/history.h"
#include "machine/runtime/runtime.h"
#include <algorithm>
#include <limits>

namespace bmsx {

bool RuntimeHistory::canSeekFrom(i64 checkpoint, i64 cycles) const {
	if (cycles < earliestCycles() || cycles > endCycles) return false;
	u64 lower = first, end = next;
	while (lower < end) {
		const u64 middle = lower + (end - lower) / 2;
		const auto& candidate = checkpoints[middle % checkpoints.size()];
		if (candidate.id < checkpoint) lower = middle + 1;
		else if (candidate.id > checkpoint) end = middle;
		else return cycles >= candidate.cycles && cycles < candidate.seekUntilCycles;
	}
	return false;
}

void RuntimeHistory::start(const HistoryOptions& options) {
	archive.emplace(runtime, options);
	checkpoints.resize(archive->capacity);
	first = next = 0;
	intervalCycles = options.checkpointIntervalCycles;
	inputJournal.reset(options.inputCapacity);
	targetCycles = 0;
	targetTick = 0;
	endCycles = runtime.machine.scheduler.currentNowCycles();
	mode = HistoryMode::Recording;
	checkpointPending = true;
}

void RuntimeHistory::resetFrameAdmission() {
	runtime.frameScheduler.reset();
	runtime.frameLoop.abandonFrameState(runtime);
}

void RuntimeHistory::stop() {
	if (mode == HistoryMode::Disabled) return;
	if (mode == HistoryMode::Replaying || mode == HistoryMode::Reviewing) {
		if (onWillEndReview) onWillEndReview();
		resetFrameAdmission();
	}
	mode = HistoryMode::Disabled;
	checkpointPending = false;
	archive.reset();
	checkpoints = {};
	first = next = 0;
	endCycles = 0;
	targetCycles = 0;
	inputJournal.reset(0);
}

VideoMemoryImage& RuntimeHistory::beginCapture() {
	requirePublishedRuntimeState(runtime);
	first = next - archive->reserve(next % checkpoints.size(), checkpointCount());
	return archive->video;
}

void RuntimeHistory::captureCpu() {
	auto& checkpoint = checkpoints[next % checkpoints.size()];
	archive->captureCpu(runtime, checkpoint.state);
	checkpoint.id = nextCheckpointId++;
	checkpoint.cycles = runtime.machine.scheduler.currentNowCycles();
	checkpoint.seekUntilCycles = std::numeric_limits<i64>::max();
	checkpoint.inputSequence = inputJournal.endSequence;
	latestCheckpointInputSequence = checkpoint.inputSequence;
	nextCheckpointCycles = checkpoint.cycles + intervalCycles;
	checkpointPending = false;
}

// The renderer has now retired its copy. It can trail the CPU because
// every subsequent draw or guest read is ordered behind that copy.
void RuntimeHistory::finishCapture() {
	archive->submit();
	++next;
	inputJournal.firstSequence = checkpoints[first % checkpoints.size()].inputSequence;
}

void RuntimeHistory::recordInputBoundary(bool high) {
	const i64 cycles = runtime.machine.scheduler.currentNowCycles();
	inputJournal.recordLine(cycles, high);
	endCycles = cycles;
	// Recycle expired snapshot storage at capture, not inside the ICU poll.
	while (checkpoints[first % checkpoints.size()].inputSequence < inputJournal.firstSequence) ++first;
	// The capture boundary belongs to guest time, even in an unpaced run.
	checkpointPending = cycles >= nextCheckpointCycles
		|| inputJournal.endSequence - latestCheckpointInputSequence == static_cast<i64>(inputJournal.capacity());
}

void RuntimeHistory::storeRecordedInput(std::span<u32> stored) const {
	i64 sequence = checkpoints[first % checkpoints.size()].inputSequence;
	for (size_t offset = 0; offset < stored.size(); offset += InputJournal::STORED_RECORD_WORD_COUNT) {
		inputJournal.storeRecord(sequence++, stored, offset);
	}
}

void RuntimeHistory::restoreRecordedInput(std::span<const u32> stored) {
	for (size_t offset = 0; offset < stored.size(); offset += InputJournal::STORED_RECORD_WORD_COUNT) {
		endCycles = inputJournal.appendRecord(stored, offset);
	}
}

const VideoMemoryImage* RuntimeHistory::beginSeek(i64 cycles, HistoryRead read) {
	requirePublishedRuntimeState(runtime);
	cycles = std::clamp(cycles, earliestCycles(), endCycles);
	u64 number = next - 1;
	while (checkpoints[number % checkpoints.size()].cycles > cycles) --number;
	auto& checkpoint = checkpoints[number % checkpoints.size()];
	const auto* video = archive->restore(runtime, checkpoint.state, number % checkpoints.size(), read);
	if (!video) return nullptr;
	const i64 endSequence = inputJournal.endAt(cycles);
	targetCycles = endSequence == checkpoint.inputSequence ? checkpoint.cycles : inputJournal.cycleAt(endSequence - 1);
	targetTick = checkpoint.state.machineState.frameScheduler.lastTickSequence + endSequence - checkpoint.inputSequence;
	resetFrameAdmission();
	inputJournal.replaySequence = checkpoint.inputSequence;
	checkpointPending = false;
	mode = runtime.frameScheduler.lastTickSequence == targetTick ? HistoryMode::Reviewing : HistoryMode::Replaying;
	return video;
}

HistorySeekResult RuntimeHistory::advanceSeek(i64 cycleGrant) {
	if (mode == HistoryMode::Reviewing) return HistorySeekResult::Complete;
	const i64 before = runtime.machine.scheduler.currentNowCycles();
	const i64 budgetBefore = runtime.frameScheduler.remainingCycleBudget(runtime);
	runtime.frameScheduler.advanceLogicalTick(runtime, cycleGrant);
	if (runtime.frameScheduler.lastTickSequence == targetTick) {
		mode = HistoryMode::Reviewing;
		return HistorySeekResult::Complete;
	}
	if (runtime.machine.gxGpu.backendServicePending()) return HistorySeekResult::BackendPending;
	// A grant can pay for an indivisible instruction already executed without advancing the clock.
	if (runtime.machine.scheduler.currentNowCycles() != before
		|| (budgetBefore < 0 && runtime.frameScheduler.remainingCycleBudget(runtime) > budgetBefore)) return HistorySeekResult::Progressed;
	return HistorySeekResult::Stopped;
}

void RuntimeHistory::beginPlayback() {
	const auto& checkpoint = checkpoints[first % checkpoints.size()];
	targetCycles = endCycles;
	targetTick = checkpoint.state.machineState.frameScheduler.lastTickSequence
		+ inputJournal.endSequence - checkpoint.inputSequence;
	resetFrameAdmission();
	mode = runtime.frameScheduler.lastTickSequence == targetTick ? HistoryMode::Reviewing : HistoryMode::Replaying;
}

void RuntimeHistory::advancePlayback(f64 hostDeltaMs) {
	while (mode == HistoryMode::Replaying) {
		const bool completed = runtime.frameScheduler.runScheduledToNextLogicalTick(runtime, hostDeltaMs);
		hostDeltaMs = 0;
		if (runtime.frameScheduler.lastTickSequence == targetTick) mode = HistoryMode::Reviewing;
		if (!completed) break;
	}
}

void RuntimeHistory::resumeRecording() {
	const i64 cycles = runtime.machine.scheduler.currentNowCycles();
	const bool rejoiningLatest = cycles == endCycles;
	if (onWillEndReview) onWillEndReview();
	if (onWillResumeRecording) onWillResumeRecording(!rejoiningLatest);
	while (next > first && checkpoints[(next - 1) % checkpoints.size()].cycles > cycles) --next;
	if (!rejoiningLatest) for (u64 number = first; number < next; ++number) {
		auto& checkpoint = checkpoints[number % checkpoints.size()];
		checkpoint.seekUntilCycles = std::min(checkpoint.seekUntilCycles, cycles);
	}
	inputJournal.branch();
	resetFrameAdmission();
	endCycles = cycles;
	mode = HistoryMode::Recording;
	checkpointPending = !rejoiningLatest || cycles >= nextCheckpointCycles
		|| inputJournal.endSequence - latestCheckpointInputSequence == static_cast<i64>(inputJournal.capacity());
}

} // namespace bmsx
