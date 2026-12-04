#include "machine/cpu/jit/runtime/trace_constants.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/jit/limits.h"

namespace bmsx {

void NativeTraceRootBank::intern(std::unique_ptr<NativeTraceConstants>& trace, GcHeap& heap, Value value) {
	if (!trace) trace = std::make_unique<NativeTraceConstants>(*this);
	auto& slots = trace->m_slots;
	const u32 word = valuePayload(value);
	const auto tag = valueTag(value);
	for (const u32 slot : slots)
		if (m_entries[slot].word == word && m_entries[slot].tag == tag) return;
	static_assert(NATIVE_REGION_MAX_INSTRUCTIONS <= UINT16_MAX);
	const auto ordinal = static_cast<u16>(slots.size());
	const auto slot = static_cast<u32>(m_entries.size());
	// Neither half of the back-reference is published until both can fit.
	if (slots.size() == slots.capacity()) slots.reserve(ordinal ? 2 * ordinal : 1);
	m_entries.push_back({trace.get(), word, ordinal, tag});
	slots.push_back(slot);
	heap.writeRoot(value);
}

NativeTraceConstants::~NativeTraceConstants() {
	auto& entries = m_bank.m_entries;
	while (!m_slots.empty()) {
		const u32 slot = m_slots.back();
		const auto moved = entries.back();
		entries[slot] = moved;
		moved.owner->m_slots[moved.ordinal] = slot;
		entries.pop_back();
		m_slots.pop_back();
	}
}

void NativeTraceRootBank::mark(GcHeap& heap, size_t first, size_t end) const {
	while (end != first) {
		const auto& k = m_entries[--end];
		heap.markValue(valueFromTag(k.tag, k.word));
	}
}

} // namespace bmsx
