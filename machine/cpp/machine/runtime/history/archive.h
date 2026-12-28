#pragma once

#include "common/memory_image.h"
#include "common/types.h"
#include <atomic>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <optional>
#include <thread>

struct HistoryPages;

namespace bmsx {

class Runtime;
struct RuntimeCheckpointState;
struct HistoryOptions;
enum class HistoryRead { Poll, Wait };

// One bank image crosses the capture, page storage and restore boundaries.
// Devices keep their usual typed snapshots, not a second copy of each bank.
class CheckpointArchive {
public:
	CheckpointArchive(Runtime& runtime, const HistoryOptions& options);
	~CheckpointArchive();

	VideoMemoryImage video;
	size_t capacity;
	size_t reserve(size_t slot, size_t retained);
	void captureCpu(Runtime& runtime, RuntimeCheckpointState& state);
	void submit();
	const VideoMemoryImage* restore(Runtime& runtime, RuntimeCheckpointState& state, size_t slot, HistoryRead read);

private:
	enum class Work { Idle, Freeze, Store, Load, Stop };
	bool busy() const { return work.load(std::memory_order_acquire) != Work::Idle; }
	void workerMain();
	void dispatch(Work task);
	void wait();
	void exchangeDeviceBanks(RuntimeCheckpointState& state);

	const u8* ram;
	size_t cpuPrefix;
	std::vector<u8> mainRam;
	std::vector<u8> samples;
	std::optional<std::vector<u8>> cartridge;
	std::unique_ptr<u8[]> storage;
	HistoryPages* pages;

	std::mutex mutex;
	std::condition_variable signal;
	std::atomic<Work> work{Work::Idle};
	std::thread worker;
};

} // namespace bmsx
