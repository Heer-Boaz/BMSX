#include "machine/cpu/frames/call_state.h"
#include "machine/cpu/heap/gc_heap.h"
#include "machine/cpu/frames/thread.h"

namespace bmsx {

void CallFrame::growRegisterWindow(i32 capacity) {
	const int base = stackBase();
	registers = thread->stack.subspan(base, capacity);
	if (this == thread->currentFrame) thread->setStackTop(base + capacity);
}

CallResultPlacement CallFrame::receiver(u32 flags) const {
	if ((flags & FRAME_IMPLICIT_RESULT) == 0u) return {};
	const Value* slot = linkSlot();
	const u32 kind = valuePayload(slot[-FrameControlSlot::Continuation]);
	if (kind == FrameCont::Nop) return CallResultPlacement::discard();
	if (kind != FrameCont::Ra && kind != FrameCont::Cat) return CallResultPlacement::predicate(kind == FrameCont::CondT);
	const u32 ins = readLE32(controlMemory->guestBase() + frameContPc(slot) - INSTRUCTION_BYTES);
	return kind == FrameCont::Ra ? CallResultPlacement::single(static_cast<i32>(instructionA(ins)))
		: CallResultPlacement::concat(instructionA(ins), instructionB(ins),
			static_cast<int>(frameLinkDelta(*slot) - FRAME_DETACHED_SLOTS - instructionB(ins)));
}

} // namespace bmsx
