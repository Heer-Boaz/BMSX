#pragma once

#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/ir/value_flow.h"

namespace bmsx {

class NativeBackwardFlow;

// Memory SSA on the successful path. Facts name a location by captured
// receiver + interned key, *not* by a decoded prediction or a VM register.
class NativeMemoryValues {
public:
	explicit NativeMemoryValues(std::span<const NativeImageConstant> constants) : m_constants(constants) {}
	static void finishRegion(std::span<NativeIrBlock> blocks, NativeBackwardFlow& flow);
	// Public entries can be invoked with arbitrary incoming values.
	void beginBlock() { m_count = 0; m_occupied.fill(0); }
	void transfer(NativeIrBlock& block, u8 row, NativeRowValues& values);
private:
	struct Field {
		NativeValueId receiver, value;
		StringId key;
		NativeValueRef selector;
		u8 row;
	};
	std::span<const NativeImageConstant> m_constants;
	std::array<Field, NATIVE_BLOCK_MAX_INSTRUCTIONS> m_fields;
	size_t m_count = 0;
	std::array<u64, NATIVE_LOCAL_VALUE_HOMES> m_occupied{};
	std::array<u8, NATIVE_BLOCK_MAX_INSTRUCTIONS> m_lastUse;
};

} // namespace bmsx
