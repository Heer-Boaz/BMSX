#pragma once

#include <optional>

#include "machine/cpu/heap/gc_heap.h"

namespace bmsx {

struct GlobalBankState {
	u32 base = 0;
	u32 capacity = 0;
	u32 count = 0;
	bool operator==(const GlobalBankState&) const = default;
};

// A CPU-owned namespace. Ordinals are stable even when the bank moves.
// Private storage: name words, two hash buckets per slot, payloads, then tags.
class GlobalBank {
public:
	GlobalBank(Memory& memory, GcHeap& heap) : m_memory(memory), m_heap(heap) {}

	Value readSlot(u32 slot) const { return m_values.get(slot); }
	void writeSlot(u32 slot, Value value) {
		m_values.set(slot, value);
		if (valueTagHasGcEdge(valueTag(value))) GcHeap::writeRoot(m_heap, value);
	}
	u32 capacity() const { return m_state.capacity; }
	u32 count() const { return m_state.count; }
	StringId name(u32 slot) const { return m_memory.readRamRecordWord(m_state.base + 4u * slot); }
	ConstValueSpan values() const { return m_values; }
	const ValueSpan& values() { return m_values; }
	std::optional<u32> find(StringId key) const;
	u32 registerName(StringId key, Value pending = valueNil());
	GlobalBankState captureState() const { return m_state; }
	void bind(GlobalBankState state);
	void clear();

private:
	u32 bucketFor(StringId key) const;
	u32 readBucket(u32 bucket) const;
	void writeBucket(u32 bucket, u32 slot);
	void grow(u32 base, u32 capacity);

	Memory& m_memory;
	GcHeap& m_heap;
	GlobalBankState m_state;
	ValueSpan m_values;
};

} // namespace bmsx
