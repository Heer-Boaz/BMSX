#include "machine/cpu/cpu.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/exit_contract.h"

namespace bmsx {

void CPU::observeNativeArithmeticReplay(DecodedInstructionPage& page, u32 word,
	NativeArithmeticFeedback assumption, Value left, Value right) {
	auto& decoded = page.words[word];
	decoded.observeNativeNumericTypes(left, right);
	const auto observed = decoded.nativeNumericTypes();
	if (observed.stable() && observed.left == assumption.left && observed.right == assumption.right) return;

	// The guard already sent this instruction through the interpreter.
	// Widen future compilation without withdrawing guarded resident code.
	decoded.widenNativeNumericFeedback();
}

} // namespace bmsx
