#pragma once

#include "machine/runtime/save_state.h"
#include "machine/runtime/history/archive.h"
#include "machine/runtime/history/input_journal.h"
#include "machine/runtime/history/input_source.h"
#include <functional>
#include <optional>
#include <span>
#include <vector>

namespace bmsx {

class Runtime;
enum class HistoryMode { Disabled, Recording, Replaying, Reviewing };
enum class HistorySeekResult { Progressed, BackendPending, Complete, Stopped };

struct HistoryOptions {
	size_t checkpointCapacity;
	size_t inputCapacity;
	i64 checkpointIntervalCycles;
	size_t bankBudget;
	bool residentVideo;
};

class RuntimeHistory {
public:
	RuntimeHistory(Runtime& runtime, InputControllerInputSource& liveInput) : input(*this, liveInput), runtime(runtime) {}
	HistoryMode mode = HistoryMode::Disabled;
	// Recording admission reports whether it branches, independently of review lifetime.
	std::function<void(bool branched)> onWillResumeRecording;
	// Reconcile host bookmarks before the reviewed heap can be mutated or replaced.
	std::function<void()> onWillEndReview;
	bool checkpointPending = false;
	InputJournal inputJournal;
	HistoryInputSource input;
	i64 targetCycles = 0;
	size_t checkpointCount() const { return static_cast<size_t>(next - first); }
	i64 checkpointCycles(size_t index) const { return checkpoints[(first + index) % checkpoints.size()].cycles; }
	i64 earliestCycles() const { return next == first ? 0 : checkpoints[first % checkpoints.size()].cycles; }
	i64 latestCycles() const { return endCycles; }
	// Provenance for host observations, not a save-state or guest identity.
	i64 recordingCheckpoint() const {
		return mode == HistoryMode::Recording && next != first
			? checkpoints[(next - 1) % checkpoints.size()].id : -1;
	}
	bool canSeekFrom(i64 checkpoint, i64 cycles) const;
	bool executionPaused() const { return checkpointPending || mode == HistoryMode::Reviewing; }
	void start(const HistoryOptions& options);
	void stop();
	// CPU, memory and renderer all share a single published boundary.
	VideoMemoryImage& beginCapture();
	void captureCpu();
	void finishCapture();
	void recordInputBoundary(bool high);
	// No bank is published while the archive worker is still loading it.
	const VideoMemoryImage* beginSeek(i64 cycles, HistoryRead read);
	HistorySeekResult advanceSeek(i64 cycleGrant);
	void cancelSeek() { mode = HistoryMode::Reviewing; }
	void beginPlayback();
	void advancePlayback(f64 hostDeltaMs);
	void resumeRecording();
	// The input recorded since the earliest checkpoint, for a host that keeps a recording beyond
	// this run: stored records, InputJournal::STORED_RECORD_WORD_COUNT words each.
	size_t recordedInputCount() const { return static_cast<size_t>(inputJournal.endSequence - checkpoints[first % checkpoints.size()].inputSequence); }
	void storeRecordedInput(std::span<u32> stored) const;
	// The same records, into a history whose only checkpoint is the one they were recorded from.
	void restoreRecordedInput(std::span<const u32> stored);
private:
	void resetFrameAdmission();
	struct Checkpoint {
		i64 id;
		i64 cycles;
		// Exclusive end of the original continuation after a live branch.
		i64 seekUntilCycles;
		i64 inputSequence;
		RuntimeCheckpointState state;
	};
	Runtime& runtime;
	std::vector<Checkpoint> checkpoints;
	std::optional<CheckpointArchive> archive;
	u64 first = 0;
	u64 next = 0;
	i64 nextCheckpointId = 0;
	i64 intervalCycles = 0;
	i64 nextCheckpointCycles = 0;
	i64 latestCheckpointInputSequence = 0;
	i64 endCycles = 0;
	i64 targetTick = 0;
};

} // namespace bmsx
