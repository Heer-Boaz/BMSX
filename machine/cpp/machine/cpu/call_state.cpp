#include "machine/cpu/call_state.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/thread.h"

namespace bmsx {

void CallFrame::growRegisterWindow(i32 capacity) {
	const int base = stackBase();
	registers = thread->stack.subspan(base, capacity);
	if (this == thread->currentFrame) thread->setStackTop(base + capacity);
}

} // namespace bmsx
