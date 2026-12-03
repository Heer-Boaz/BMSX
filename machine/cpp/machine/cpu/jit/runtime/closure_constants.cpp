#include "machine/cpu/jit/runtime/closure_constants.h"

namespace bmsx {

const u32* NativeClosureConstants::bind(u32 prototype, u32 closure) {
	const u32 offset = closure & GC_RECORD_MASK;
	for (auto& weak : m_constants[prototype].offsets) {
		if (weak == unused) weak = offset;
		if (weak == offset) return &weak;
	}
	// A replacement image may have inherited closures allocated by the old
	// image. Three distinct instances are already evidence of polymorphism.
	return nullptr;
}

void NativeClosureConstants::release(u32 prototype, u32 closure) {
	const auto found = m_constants.find(prototype);
	if (found == m_constants.end()) return;
	for (auto& weak : found->second.offsets)
		if (weak == (closure & GC_RECORD_MASK)) weak = collected;
}

} // namespace bmsx
