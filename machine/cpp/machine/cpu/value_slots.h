#pragma once

#include <algorithm>
#include <cstddef>
#include <cstring>
#include <string_view>
#include <type_traits>
#include "machine/memory/memory.h"
#include "machine/cpu/value.h"
#include "machine/cpu/value_storage.h"

namespace bmsx {
// Admitted stores go through this one-member type. Do not "simplify" it into
// a memcpy, a byte store or a plain Value* store.
//
// Why: memcpy and byte stores are character-typed accesses, which C++ allows
// to alias ANY object; after such a store GCC must assume that every other
// object may have changed, so the interpreter reloaded its grant and this
// span's base pointer after every register write (measured on the
// Cortex-A7: extra loads per MOV, plus lost register allocation). An access
// whose base type is AdmittedValue can only alias objects of that type or of
// its member type (type-based alias analysis on the base type). A CPU or
// CallFrame field is neither, so GCC keeps those values in registers across
// the store, while ordinary Value reads of the same slot still observe it.
struct AdmittedValue { Value value; };

// A borrowed logical register window: one 8-byte Value per slot, LuaJIT's
// 32-bit TValue split (payload word below the tag word, lj_obj.h). Guest
// stacks are private heap storage in guest RAM and hold Values in host
// order, as table records do.
template<bool Constant> class BasicValueSpan {
	using Slot = std::conditional_t<Constant, const Value, Value>;
public:
	BasicValueSpan() = default;
	BasicValueSpan(Slot* slots, size_t size) : m_slots(slots), m_size(size) {}
	// A window of a stack record in guest RAM, by its RAM address.
	BasicValueSpan(Memory& ram, u32 slotStart, size_t size)
		: m_slots(reinterpret_cast<Slot*>(ram.ramData() + (slotStart & RAM_RECORD_WORD_MASK))), m_size(size), m_ram(&ram) {}
	static constexpr size_t slotsOffset() { return offsetof(BasicValueSpan, m_slots); }
	static constexpr size_t sizeOffset() { return offsetof(BasicValueSpan, m_size); }
	static constexpr size_t ramOffset() { return offsetof(BasicValueSpan, m_ram); }
	template<bool Other> BasicValueSpan(const BasicValueSpan<Other>& other) requires (Constant && !Other)
		: m_slots(other.slots()), m_size(other.size()), m_ram(other.ram()) {}
	Memory* ram() const { return m_ram; }
	u32 slotAddress() const { return static_cast<u32>(reinterpret_cast<const u8*>(m_slots) - m_ram->ramData()); }
	size_t size() const { return m_size; }
	// The same slots with another extent.
	void setSize(size_t size) { m_size = size; }
	bool containsRange(size_t first, size_t count) const { return count == 0 || first + count <= m_size; }
	Slot* slots() const { return m_slots; }
	Value get(size_t index) const { return m_slots[index]; }
	void set(size_t index, Value value) requires (!Constant) {
		m_slots[index] = value;
		if (m_ram) m_ram->recordPrivateValueWrite(m_slots + index);
	}
	void setEncoded(size_t index, ValueTag tag, u32 payload) requires (!Constant) {
		set(index, valueFromTag(tag, payload));
	}
	ValueTag tag(size_t index) const { return valueTag(m_slots[index]); }
	uint32_t payload(size_t index) const { return valuePayload(m_slots[index]); }
	// A primitive (nil, boolean) has no payload: the whole slot is written.
	void setPrimitive(size_t index, ValueTag tag) requires (!Constant) {
		set(index, valueFromTag(tag));
	}
	void clear(size_t first, size_t count) requires (!Constant) {
		if (count == 0) return;
		clearLinear(first, count);
		reportWrite(first, count);
	}
	void copyFrom(BasicValueSpan<true> source, size_t destination, size_t first, size_t count, size_t padded = 0) requires (!Constant) {
		if (count != 0) copyLinearFrom(destination, source, first, count);
		if (padded != 0) clearLinear(destination + count, padded);
		reportWrite(destination, count + padded);
	}
	void placeByteIntegers(size_t destination, std::string_view bytes, size_t padded) requires (!Constant) {
		const size_t copied = bytes.size();
		for (size_t i = 0; i < copied; ++i)
			m_slots[destination + i] = valueFromTag(ValueTag::Integer, static_cast<u8>(bytes[i]));
		if (padded) clearLinear(destination + copied, padded);
		reportWrite(destination, copied + padded);
	}
	BasicValueSpan subspan(size_t first, size_t count) const {
		BasicValueSpan result(m_slots + first, count);
		result.m_ram = m_ram;
		return result;
	}
	// Writes inside the executing thread's register window: the "admitted"
	// stores of the scalar interpreter and the native tier.
	// Precondition: the owning thread recorded its window for the current
	// rewind-history epoch (Thread::recordWindowWrites) and has not moved its
	// stack since. Then these stores need neither the per-store history test
	// of set() nor any bus call. Violating the precondition loses rewind
	// history for the written page; it does not affect execution. Use set()
	// everywhere else.
	u32 admittedPayload(size_t index) const { return valuePayload(m_slots[index]); }
	void setAdmitted(size_t index, Value value) requires (!Constant) {
		reinterpret_cast<AdmittedValue*>(m_slots)[index].value = value;
	}
	void setPrimitiveAdmitted(size_t index, ValueTag tag) requires (!Constant) {
		setAdmitted(index, valueFromTag(tag));
	}
	void clearAdmitted(size_t first, size_t count) requires (!Constant) {
		clearLinear(first, count);
	}
	void placeAdmitted(size_t destination, BasicValueSpan<true> source, size_t first, size_t copied,
		size_t padded) requires (!Constant) {
		if (copied != 0) copyLinearFrom(destination, source, first, copied);
		if (padded != 0) clearLinear(destination + copied, padded);
	}

private:
	void copyLinearFrom(size_t destination, BasicValueSpan<true> source, size_t first, size_t count) requires (!Constant) {
		// Ranges of one stack may overlap (results moved down, arguments up).
		if (count == 1) m_slots[destination] = source.slots()[first];
		else std::memmove(m_slots + destination, source.slots() + first, count * sizeof(Value));
	}
	void clearLinear(size_t first, size_t count) requires (!Constant) {
		std::fill_n(m_slots + first, count, valueNil());
	}
	void reportWrite(size_t first, size_t extent) {
		if (!m_ram || extent == 0 || !m_ram->ramWriteWatches().historyWritesArmed()) return;
		m_ram->ramWriteWatches().consumeHistoryWrites(slotAddress() + first * sizeof(Value), extent * sizeof(Value));
	}
	Slot* m_slots = nullptr;
	size_t m_size = 0;
	Memory* m_ram = nullptr;
};
using ValueSpan = BasicValueSpan<false>;
using ConstValueSpan = BasicValueSpan<true>;
class ValueSlots {
public:
	explicit ValueSlots(size_t capacity = 0) : m_storage(capacity) {}
	size_t capacity() const { return m_storage.capacity(); }
	Value* slots() { return m_storage.slots(); }
	const Value* slots() const { return m_storage.slots(); }
	void reserveCapacity(size_t capacity) { if (capacity > m_storage.capacity()) m_storage.resize(std::max({capacity, m_storage.capacity() * 2, size_t{8}})); }
	void resize(size_t capacity) { m_storage.resize(capacity); }
	Value get(size_t index) const { return m_storage.slots()[index]; }
	void set(size_t index, Value value) { m_storage.slots()[index] = value; }
	ConstValueSpan view() const { return {m_storage.slots(), m_storage.capacity()}; }
	ValueSpan view() { return {m_storage.slots(), m_storage.capacity()}; }
	void clear(size_t first, size_t count) { m_storage.clear(first, count); }
private:
	ValueStorage m_storage;
};
} // namespace bmsx
