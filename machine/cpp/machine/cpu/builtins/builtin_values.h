#pragma once

#include <span>
#include <vector>
#include "machine/cpu/values/value_slots.h"

namespace bmsx {

// Register windows and detached arguments have the same TValue layout.
class BuiltinArgsView {
public:
	BuiltinArgsView() = default;
	explicit BuiltinArgsView(ConstValueSpan slots) : m_values(slots.slots(), slots.size()) {}
	BuiltinArgsView(const Value* values, size_t size) : m_values(values, size) {}
	BuiltinArgsView(const std::vector<Value>& values) : m_values(values) {}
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

using BuiltinResults = std::vector<Value>;

} // namespace bmsx
