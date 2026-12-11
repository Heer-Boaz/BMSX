#include "machine/cpu/jit/runtime/numeric_kernel.h"

#include "machine/cpu/value_arithmetic.h"

namespace bmsx {
namespace {
// Unknown operand subtypes use a nonallocating C++ leaf, not a VM exit. The
// leaf owns the exception boundary: generated frames have no unwind metadata.
// Complete Values are confined to these temporary C++ arguments/results. A
// non-Number operand or a numeric fault replays the instruction in the CPU,
// which owns coercion, event metamethods and the fault.
template <OpCode op> NativeNumericCompletion numericKernel(const Value* args, Value* out) noexcept {
	const Value left = args[0], right = op == OpCode::UNM || op == OpCode::BNOT ? left : args[1];
	if (!valuesAreNumbers(left, right)) return NativeNumericCompletion::Replay;
	try {
		*out = valueArithmetic(op, left, right);
		return NativeNumericCompletion::Completed;
	} catch (const LuaExecutionError&) {
		return NativeNumericCompletion::Replay;
	}
}

} // namespace

u32 nativeWordOperandKernel(const Value* value, u32* out) noexcept { return valueToWord(*value, *out); }

NativeNumericKernel nativeNumericKernel(OpCode op) {
	switch (op) {
	case OpCode::ADD: return &numericKernel<OpCode::ADD>;
	case OpCode::SUB: return &numericKernel<OpCode::SUB>;
	case OpCode::MUL: return &numericKernel<OpCode::MUL>;
	case OpCode::DIV: return &numericKernel<OpCode::DIV>;
	case OpCode::MOD: return &numericKernel<OpCode::MOD>;
	case OpCode::FLOORDIV: return &numericKernel<OpCode::FLOORDIV>;
	case OpCode::UNM: return &numericKernel<OpCode::UNM>;
	case OpCode::BAND: return &numericKernel<OpCode::BAND>;
	case OpCode::BOR: return &numericKernel<OpCode::BOR>;
	case OpCode::BXOR: return &numericKernel<OpCode::BXOR>;
	case OpCode::SHL: return &numericKernel<OpCode::SHL>;
	case OpCode::SHR: return &numericKernel<OpCode::SHR>;
	case OpCode::BNOT: return &numericKernel<OpCode::BNOT>;
	default: BMSX_UNREACHABLE();
	}
}

} // namespace bmsx
