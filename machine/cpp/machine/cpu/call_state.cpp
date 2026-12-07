#include "machine/cpu/call_state.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/thread.h"

namespace bmsx {

void CallFrame::bindControl(Memory& memory, u32 offset) {
	controlMemory = &memory;
	controlOffset = offset & RAM_RECORD_WORD_MASK;
	nativeControl = memory.ramData() + controlOffset;
}

void CallFrame::addControlFlags(u32 flags) {
	writeControl(FrameField::Flags, readControl(FrameField::Flags) | flags);
}

void CallFrame::growRegisterWindow(i32 capacity) {
	const u32 address = controlOffset + static_cast<u32>(FrameField::StackCapacity);
	writeLE32(controlMemory->ramData() + address, static_cast<u32>(capacity));
	const int base = stackBase();
	registers = thread->stack.subspan(base, capacity);
	if (this == thread->currentFrame) thread->setStackTop(base + capacity);
	controlMemory->invalidateRamWrite(address, sizeof(u32));
}

} // namespace bmsx
