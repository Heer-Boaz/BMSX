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

	// A proven mixed site widens once for this decoded image. The generic
	// native operation remains usable through later runs of either pair.
	decoded.widenNativeNumericFeedback();
	retireNativeInstructionUsers(page, word);
}

void CPU::recompileNativeSource(CallFrame& frame, DecodedInstructionPage& page, u32 changedWord, u32 sourcePc) {
	retireNativeInstructionUsers(page, changedWord);
	prepareNativeBlock(frame, *instructionImageForFrame(frame, sourcePc), page, sourcePc, m_executionBusSignals);
}

} // namespace bmsx
