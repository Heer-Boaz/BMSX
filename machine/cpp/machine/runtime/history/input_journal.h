#pragma once

#include "machine/devices/input/contracts.h"
#include <span>
#include <vector>

namespace bmsx {

// One record per ICU VBlank poll: the supervisor request line, then the snapshot.
class InputJournal {
	static constexpr size_t RECORD_WORD_COUNT = 1 + INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT;
public:
	// A record as a host keeps it beyond this run: its cycle count in two words, then the record.
	static constexpr size_t STORED_RECORD_WORD_COUNT = 2 + RECORD_WORD_COUNT;
	i64 firstSequence = 0;
	i64 endSequence = 0;
	i64 replaySequence = 0;
	size_t capacity() const { return cycles.size(); }
	void reset(size_t capacity);
	void recordSample(const InputControllerSnapshot& snapshot);
	void recordLine(i64 cycles, bool high);
	void replaySample(InputControllerSnapshot& snapshot) const;
	bool replayLine();
	i64 cycleAt(i64 sequence) const { return cycles[sequence % capacity()]; }
	i64 endAt(i64 cycles) const;
	void branch() { endSequence = replaySequence; }
	void storeRecord(i64 sequence, std::span<u32> stored, size_t offset) const;
	// Returns the record's cycle count.
	i64 appendRecord(std::span<const u32> stored, size_t offset);
private:
	std::vector<i64> cycles;
	std::vector<u32> words;
};

} // namespace bmsx
