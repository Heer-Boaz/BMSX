#pragma once

#include <memory>
#include <vector>
#include "machine/cpu/value.h"

namespace bmsx {

class GcHeap;
class NativeTraceConstants;

// A dense root bank for incremental marking. No entry for code without GC
// constants. Registration, handoff and removal all belong to the CPU thread.
class NativeTraceRootBank {
public:
	void intern(std::unique_ptr<NativeTraceConstants>& trace, GcHeap& heap, Value value);
	size_t size() const { return m_entries.size(); }
	void mark(GcHeap& heap, size_t first, size_t end) const;
private:
	friend class NativeTraceConstants;
	struct Entry { NativeTraceConstants* owner; u32 word; u16 ordinal; ValueTag tag; };
	std::vector<Entry> m_entries;
};

// The same KGC set moves from the recorder to the pending job and then to
// the installed region. Its lifetime never depends on a worker touching RAM.
class NativeTraceConstants {
public:
	explicit NativeTraceConstants(NativeTraceRootBank& bank) : m_bank(bank) {}
	NativeTraceConstants(const NativeTraceConstants&) = delete;
	~NativeTraceConstants();
	size_t bytes() const {
		return sizeof(*this) + m_slots.capacity() * sizeof(u32) + m_slots.size() * sizeof(NativeTraceRootBank::Entry);
	}
private:
	friend class NativeTraceRootBank;
	NativeTraceRootBank& m_bank;
	std::vector<u32> m_slots;
};

} // namespace bmsx
