#pragma once

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <utility>

#include "machine/cpu/values/value.h"

namespace bmsx {

// Dense host slot backing: one 8-byte Value per slot (tag word above the
// payload word), the same slot as the guest stack and table records use.
// Numeric typing and object-reference encoding belong to the value/heap
// owners, not storage.
class ValueStorage {
public:
	explicit ValueStorage(size_t capacity = 0) { resize(capacity); }
	ValueStorage(const ValueStorage&) = delete;
	ValueStorage& operator=(const ValueStorage&) = delete;

	ValueStorage(ValueStorage&& other) noexcept
		: m_slots(std::move(other.m_slots)), m_capacity(std::exchange(other.m_capacity, 0)) {}
	ValueStorage& operator=(ValueStorage&& other) noexcept {
		m_slots = std::move(other.m_slots);
		m_capacity = std::exchange(other.m_capacity, 0);
		return *this;
	}

	size_t capacity() const noexcept { return m_capacity; }
	Value* slots() noexcept { return m_slots.get(); }
	const Value* slots() const noexcept { return m_slots.get(); }

	// Resizing invalidates borrowed views. New slots are nil; retained slots
	// copy unchanged.
	void resize(size_t capacity) {
		if (capacity == m_capacity) return;
		if (capacity == 0) {
			m_slots.reset();
			m_capacity = 0;
			return;
		}
		std::unique_ptr<Value[]> next(new Value[capacity]);
		const size_t retained = std::min(m_capacity, capacity);
		std::copy_n(m_slots.get(), retained, next.get());
		std::fill_n(next.get() + retained, capacity - retained, valueNil());
		m_slots = std::move(next);
		m_capacity = capacity;
	}

	void clear(size_t first, size_t count) noexcept {
		std::fill_n(m_slots.get() + first, count, valueNil());
	}

private:
	std::unique_ptr<Value[]> m_slots;
	size_t m_capacity = 0;
};

} // namespace bmsx
