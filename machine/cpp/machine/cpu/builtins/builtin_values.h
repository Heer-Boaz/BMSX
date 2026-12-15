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

// As in LuaJIT FFH_RES, an ordinary builtin writes over the callable.
// The register view (not a raw BASE) survives collection. A direct
// pcall leaves one slot for its status. A detached target or suspended
// continuation has no such destination until its caller resumes.
class BuiltinResults {
public:
	static constexpr int frameHeaderCount = 9;
	BuiltinResults(ValueSpan& registers, int base, int limit)
		: m_registers(&registers), m_base(base), m_limit(limit) {}
	explicit BuiltinResults(std::vector<Value>& detached) : m_detached(&detached) {}
	void push(Value value) {
		if (!m_registers) m_detached->push_back(value);
		else if (m_count < m_limit) m_registers->set(m_base + m_count, value);
		++m_count;
	}
	int count() const { return m_count; }

private:
	ValueSpan* m_registers = nullptr;
	std::vector<Value>* m_detached = nullptr;
	int m_base, m_limit;
	int m_count = 0;
};

} // namespace bmsx
