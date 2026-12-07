#pragma once

#include "machine/cpu/thread_record.h"
#include "common/compiler.h"

#include <algorithm>

namespace bmsx {

struct Thread {
	Thread(GcHeap& heap, u32 address = 0u);
	void select(u32 address);
	Thread(const Thread&) = delete;
	Thread& operator=(const Thread&) = delete;
	~Thread();

	// The call path (CPU::pushFrame, leaveFrame) is straight-line inline code:
	// only a missing frame view or storage growth leaves it.
	CallFrame* acquireFrame() {
		if (auto* frame = currentFrame ? currentFrame->next : firstFrame) return frame;
		return bindNextFrame();
	}
	// The new activation is the top: its window end is the stack top.
	void enterFrame(CallFrame* frame, i32 top) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		// Ordinary/interpreter and exception entries have no compiled callsite.
		if (currentFrame) currentFrame->nativeContinuationCell = {};
#endif
		currentFrame = frame;
		publishFrame(static_cast<u32>(frameDepth()) + 1u, top);
	}
	void closeUpvalues(u32 firstSlot) {
		if (const u32 head = read(ThreadField::OpenHead)) closeOpenPrefix(head, firstSlot);
	}
	void closeFrameUpvalues(u32 firstFrame);
	void leaveFrame() {
		auto* frame = currentFrame;
		// The frame slot becomes the plain closure again. A result already
		// placed on it has no link bits.
		const size_t slot = static_cast<size_t>(frame->stackBase()) - 1u;
		if (const Value linked = stack.get(slot); (valueHeader(linked) >> FRAME_LINK_SHIFT) != 0u) {
			stack.set(slot, valueFromTag(valueTag(linked), valuePayload(linked)));
			// A variadic window: the real slot below its arguments as well.
			if (const u32 distance = frameVarargDistance(linked)) {
				const Value real = stack.get(slot - distance);
				if ((valueHeader(real) >> FRAME_LINK_SHIFT) != 0u) stack.set(slot - distance, valueFromTag(valueTag(real), valuePayload(real)));
			}
		}
		currentFrame = frame->previous;
		// The caller's registers were set before the results were placed (CPU::publishCaller).
		publishFrame(static_cast<u32>(frameDepth()) - 1u, currentFrame ? currentFrame->stackBase() + static_cast<i32>(currentFrame->registers.size()) : 0);
		// Inactive pointers are not roots; active paths establish them before use.
		releaseFrameView(*frame);
	}
	void detachFrameViews();
	void bindFrameViews();
	size_t frameDepth() const { return read(ThreadField::FrameDepth) & THREAD_CONTROL_COUNT_MASK; }
	i32 stackTop() const { return static_cast<i32>(read(ThreadField::StackTop)); }
	// One past the highest slot an open capture refers to; 0 without one.
	u32 openSlotTop() const { return ThreadRecord::openSlotTop(memory, address); }
	// A frame slot must not be an open capture: guest code could then store to
	// it through the capture. The list is ordered from the highest slot down,
	// so a call above every open capture decides on the head alone.
	bool capturesFrameSlot(i32 argumentBase, i32 frameSlot) const {
		if (openSlotTop() < static_cast<u32>(argumentBase)) [[likely]] return false;
		return hasOpenCapture(static_cast<u32>(argumentBase) - 1u)
			|| (frameSlot != argumentBase - 1 && hasOpenCapture(static_cast<u32>(frameSlot)));
	}
	bool hasOpenCapture(u32 slot) const;
	i32 multres() const { return static_cast<i32>(read(ThreadField::Multres)); }
	void setMultres(i32 top) { write(ThreadField::Multres, static_cast<u32>(top)); }
	u32 pc() const { return read(ThreadField::Pc); }
	void setPc(u32 pc) { write(ThreadField::Pc, pc); }
	void setStackTop(i32 top) { write(ThreadField::StackTop, static_cast<u32>(top)); }
	CallFrame* frameAtDepth(size_t depth) const;
	void resizeStack(size_t capacity, Value root = valueNil());
	void reserveFrame(size_t valueEnd, Value root = valueNil(), bool exception = false) {
		// The last control slot is reserved for an exception activation.
		const size_t wanted = std::max<size_t>(THREAD_INITIAL_FRAMES, frameDepth() + (exception ? 1u : 2u));
		if (valueEnd > stackCapacity || wanted > boundFrameCapacity) growFrameStorage(valueEnd, root, wanted);
	}
	void bindStack();
	u32 stackOffset() const;
	u32 stackByteLength() const { return static_cast<u32>(stack.size()) * THREAD_STACK_SLOT_BYTES; }
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Inclusive depth with attached, linear control views, excluding the
	// exception reservation. No linked-list walk or table scan on a call.
	u32 retainedFrameDepth() const { return m_retainedFrameDepth; }
	CallFrame* retainedFrameForEntry(const CallFrame& caller, u32 nextDepth) const {
		return nextDepth <= retainedFrameDepth() ? caller.next : nullptr;
	}
	void publishAdmittedFrame(CallFrame& frame, u32 depth, i32 top) {
		currentFrame = &frame;
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::StackTop), static_cast<u32>(top));
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::FrameDepth), depth);
	}
	void retireAdmittedFrame(CallFrame& leaving, CallFrame& caller, u32 depth) {
		const auto base = caller.readAdmittedWindow(FrameField::StackBase);
		publishAdmittedFrame(caller, depth, base + static_cast<i32>(caller.registers.size()));
		releaseFrameView(leaving);
	}
	// Inside a grant that recorded this thread's window (recordWindowWrites).
	void setAdmittedPc(u32 pc) { writeLE32(nativeRecord + static_cast<u32>(ThreadField::Pc), pc); }
	void setAdmittedMultres(i32 top) { writeLE32(nativeRecord + static_cast<u32>(ThreadField::Multres), static_cast<u32>(top)); }
	void discardPendingFrame(CallFrame& leaving) {
		leaving.pendingNativeCall = nullptr;
		releaseFrameView(leaving);
	}
#endif
	// Rewind history is a mode, not a per-store test (the same idea as
	// LuaJIT's lj_dispatch_update: pay when the mode changes, not on every
	// instruction). Once per history epoch the whole window is marked written:
	// the value stack, the bound frame controls and this Thread's record. After
	// that, admitted stores of the scalar interpreter (cpu.cpp: fetch and every
	// RESUME_SCALAR_FRONTIER) and of the native tier (NativeCpuRunState::
	// enterFrame, dispatch.cpp) write Values, frame controls and the depth/top
	// words without a history test. The cost is that untouched stack pages
	// count as dirty in that epoch; a per-store test cost five instructions on
	// every register write. recordedWriteEpoch is reset whenever the stack or
	// the frame views are rebound (thread.cpp), because the recorded ranges
	// moved; callers therefore record again after anything that can grow the
	// stack. Protected handling uses the record owner.
	void recordWindowWrites(MappedPageWriteWatches& watches) {
		const u32 epoch = watches.historyEpoch();
		if (recordedWriteEpoch == epoch) return;
		recordedWriteEpoch = epoch;
		if ((epoch & 1u) == 0u) return;
		watches.consumeHistoryWrites(stackOffset(), stackByteLength());
		watches.consumeHistoryWrites(boundFrameOffset, boundFrameCapacity * FRAME_CONTROL_BYTES);
		watches.consumeHistoryWrites(address & RAM_RECORD_WORD_MASK, THREAD_HEAP_BYTES);
	}
	u32 protectedDepth() const;
	int closingIndex(u32 level) const;
	void setProtectedDepth(u32 depth);
	u32 protectedWord(u32 index, ProtectedField field) const;
	void setMessageHandlerDepth(u32 index, u32 depth);
	CallFrame* protectedCaller(u32 index) const;
	CallResultPlacement protectedResult(u32 index) const;
	Value protectedValue(u32 index) const;
	u32 pushProtectedCall(ProtectedCallKind kind, bool parent, CallResultPlacement result, Value value);

	u32 address;
	ThreadStatus status() const;
	void setStatus(ThreadStatus status);
	u32 resumer() const;
	void setResumer(u32 thread);
	u32 entry() const { return read(ThreadField::Entry); }
	void setEntry(u32 closure) { write(ThreadField::Entry, closure); }
	CallResultPlacement transferResult() const;
	void setTransferResult(CallResultPlacement);
	Value error() const;
	void setError(Value value);
	// Retained nodes are this CPU view bank's translation cache. Only the
	// live prefix named by depth owns architectural frame controls and roots;
	// retired control bytes have no meaning and need not be materialized.
	CallFrame* firstFrame = nullptr;
	CallFrame* currentFrame = nullptr;
	// The bank exposes the selected record's physical bounds to generated
	// calls. stackTop is the current physical activation extent; caller
	// windows overlap it above their call sites.
	ValueSpan stack;
	size_t stackCapacity = 0;
	u8* nativeRecord;
private:
	// Only the attached prefix is visible to the CPU and its observers.
	CallFrame* m_lastBoundFrame = nullptr;
	CallFrame* m_parkedFrameViews = nullptr;
	static void releaseFrameView(CallFrame& frame) {
		frame.registers = {};
		frame.code = nullptr;
	}
	friend struct CallFrame;
	u32 frameCapacity() const;
	u32 protectedCapacity() const;
	u32 frameControlAddress(u32 index) const;
	CallFrame* frameNode(CallFrame* previous);
	CallFrame* bindNextFrame();
	void growFrameStorage(size_t valueEnd, Value root, size_t wantedFrames);
	void bindFrameControl(CallFrame& frame, u32 address, u32 index);
	void bindFrameControls();
	void rebindRegisters();
	void closeOpenPrefix(u32 head, u32 firstSlot);
	// Frame entry and exit store the depth, the stack top and (initializeControl)
	// the activation's control words as plain stores. All of them lie in the
	// window recordWindowWrites marks once per history epoch, and none is bus
	// RAM, so one epoch test after the stores replaces a write-watch or
	// history test per word (as in the native tier). Marks are per epoch, so
	// recording after the stores in the same call is equivalent.
	void publishFrame(u32 depth, i32 top) {
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::StackTop), static_cast<u32>(top));
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::FrameDepth), depth);
		recordWindowWrites(memory.ramWriteWatches());
	}
	u32 protectedAddress(u32 index) const;
	u32 read(ThreadField field) const { return readLE32(nativeRecord + static_cast<u32>(field)); }
	void write(ThreadField field, u32 word) { memory.writeRamRecordWord(address + static_cast<u32>(field), word); }
	u32 boundFrameOffset = 0;
	u32 boundProtectedOffset = 0;
	u32 boundFrameCapacity = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	u32 m_retainedFrameDepth = 0;
#endif
	u32 recordedWriteEpoch = 0;
	GcHeap& heap;
	Memory& memory;
};

inline u32 CallFrame::pc() const { return thread->pc(); }
inline void CallFrame::setPc(u32 pc) { thread->setPc(pc); }
inline void CallFrame::setTop(i32 top) { thread->setMultres(top); }
inline i32 CallFrame::top() const { return thread->multres(); }
inline void CallFrame::setClosure(u32 closure) {
	const size_t below = static_cast<size_t>(stackBase()) - 1u;
	const u32 distance = varargDistance();
	if (distance != 0u) thread->stack.set(below, frameVarargSlotValue(closure, distance));
	thread->stack.set(below - distance, frameSlotWithClosure(thread->stack.get(below - distance), closure));
}
inline void CallFrame::enterProtected(u32 continuation) {
	const size_t slot = static_cast<size_t>(stackBase()) - 1u - varargDistance();
	const Value link = thread->stack.get(slot);
	thread->stack.set(slot - static_cast<size_t>((valueHeader(link) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED
		? FrameControlSlot::ReceiverBase : FrameControlSlot::ProtectedIndex), valueInteger(static_cast<i32>(continuation)));
	thread->stack.set(slot, frameProtectedLink(link));
}

inline i32 CallFrame::registerCount() const {
	if (this == thread->currentFrame) return thread->stackTop() - stackBase();
	const Value* slot = next->linkSlot();
	if ((valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED) slot -= FRAME_DETACHED_SLOTS;
	return static_cast<i32>(slot - registers.slots());
}

// Inline with the call path (CPU::pushFrame); the record is written
// straight into its bound RAM words.
BMSX_ALWAYS_INLINE void CallFrame::initializeControl(const FrameEntryControl& entry) {
	hotCallEntry = true;
	registers = thread->stack.subspan(entry.stackBase, entry.capacity);
	// A local base: stores through u8* may alias this node, so the member
	// would be reloaded before every word.
	u8* const control = nativeControl;
	entry.writeWords([control](FrameField field, u32 word) {
		writeLE32(control + static_cast<u32>(field), word);
	});
	// History: recorded with the window by the Thread::enterFrame that follows.
}

} // namespace bmsx
