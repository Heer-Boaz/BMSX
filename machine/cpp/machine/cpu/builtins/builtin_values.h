#pragma once

#include <span>
#include <vector>
#include "machine/cpu/values/value_slots.h"

namespace bmsx {

inline constexpr int FFH_TAILCALL = -1;

// Register windows and detached arguments have the same TValue layout.
class BuiltinArgsView {
public:
	BuiltinArgsView() = default;
	explicit BuiltinArgsView(ConstValueSpan slots) : m_values(slots.slots(), slots.size()) {}
	BuiltinArgsView(const Value* values, size_t size) : m_values(values, size) {}
	BuiltinArgsView(const std::vector<Value>& values) : m_values(values) {}
	const Value* data() const noexcept { return m_values.data(); }
	size_t size() const noexcept { return m_values.size(); }
	bool empty() const noexcept { return m_values.empty(); }
	Value operator[](size_t index) const noexcept {
		return index < size() ? m_values[index] : valueNil(); // Missing Lua arguments.
	}
	void placeInto(ValueSpan& target, size_t base, size_t copied, size_t padded) const {
		target.copyFrom({m_values.data(), size()}, base, 0, copied, padded);
	}
	auto begin() const { return m_values.begin(); }
	auto end() const { return m_values.end(); }
private:
	std::span<const Value> m_values;
};

// As in LuaJIT FFH_RES, a builtin's results lie from BASE-1 up, over its frame
// slot. The first one is held back until the builtin is done, so that a fault
// after it still finds the frame's link. The stack view (not a raw BASE)
// survives collection.
class BuiltinResults {
public:
	static constexpr int frameHeaderCount = 9;
	BuiltinResults(ValueSpan& stack, int base) : m_stack(&stack), m_base(base) {}
	void push(Value value) {
		if (m_count) m_stack->set(m_base + m_count, value);
		else m_first = value;
		++m_count;
	}
	// The builtin is done: the result count.
	int finish() {
		if (m_count) m_stack->set(m_base, m_first);
		return m_count;
	}

private:
	ValueSpan* m_stack;
	Value m_first{};
	int m_base;
	int m_count = 0;
};

} // namespace bmsx
