#include "machine/cpu/frames/call_state.h"
#include "machine/cpu/heap/gc_heap.h"
#include "machine/cpu/frames/thread.h"

namespace bmsx {

void CallFrame::growRegisterWindow(i32 capacity) {
	const int base = stackBase();
	registers = thread->stack.subspan(base, capacity);
	if (this == thread->currentFrame) thread->setStackTop(base + capacity);
}

} // namespace bmsx
