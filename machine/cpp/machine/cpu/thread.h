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
	// The view a new activation is bound to: the running view, in place.
	CallFrame* acquireFrame() { return &m_running; }
	// The frame a return hands over to: the caller's window, read from the
	// leaving frame's link (CPU::publishCaller). Its code is bound when needed.
	CallFrame& bindHandover(i32 base, size_t extent, Blua32ExecutionImage* image) {
		m_handover.stackBaseSlot = base;
		m_handover.registers = stack.subspan(static_cast<size_t>(base), extent);
		m_handover.executionImage = image;
		m_handover.code = nullptr;
		m_handoverBound = true;
		return m_handover;
	}
	// No caller takes over: the frame about to leave is the thread's first, or
	// every frame is discarded. Also drops a view a faulting return left bound.
	void releaseHandover() {
		releaseFrameView(m_handover);
		m_handoverBound = false;
	}
	// The new activation is the top: its window end is the stack top.
	void enterFrame(CallFrame* frame, i32 top) {
		currentFrame = frame;
		publishFrame(top, frame->stackBase());
	}
	void closeUpvalues(u32 firstSlot) {
		if (const u32 head = read(ThreadField::OpenHead)) closeOpenPrefix(head, firstSlot);
	}
	// Close the captures of every frame above the one with this base (0: of all frames).
	void closeUpvaluesAbove(u32 base);
	// The running frame's base (ThreadField::Base); 0 without a frame.
	u32 base() const { return read(ThreadField::Base); }
	// How a protected record names the frame that issues it.
	u32 callerKey() const { return currentFrame ? base() : PROTECTED_NO_CALLER; }
	void leaveFrame() {
		auto* frame = currentFrame;
		// The frame slot becomes the plain closure again. A result already
		// placed on it has no link bits.
		unlinkFrameSlot(static_cast<size_t>(frame->stackBase()) - 1u);
		// A thread's first frame has no caller to hand over to (CPU::publishCaller).
		if (!m_handoverBound) {
			currentFrame = nullptr;
			publishFrame(0, 0);
			// Inactive pointers are not roots; active paths establish them before use.
			releaseFrameView(m_running);
			return;
		}
		// The caller's view was derived, and its registers set, before the
		// results were placed (CPU::publishCaller).
		installHandover();
		publishFrame(m_running.stackBase() + static_cast<i32>(m_running.registers.size()), m_running.stackBase());
	}
	// Replace the function of the frame with this base: the closure in its
	// frame slot, and in the real slot below a variadic window's arguments.
	void setFrameClosure(u32 base, u32 closure) {
		const size_t below = static_cast<size_t>(base) - 1u;
		const u32 distance = frameVarargDistance(stack.get(below));
		if (distance != 0u) stack.set(below, frameVarargSlotValue(closure, distance));
		stack.set(below - distance, frameSlotWithClosure(stack.get(below - distance), closure));
	}
	// Discard `count` frames whose results nobody takes: their frame slots
	// become plain closures, and the hand-over view (the survivor, or none
	// when every frame goes) becomes the running one.
	void discardFrames(u32 count);
	void detachFrameViews();
	void bindFrameViews();
	// How many frames the thread has: a walk of the links, for debugger readers and tests.
	size_t frameDepth() const { return ThreadRecord::frameCount(memory, address); }
	i32 stackTop() const { return static_cast<i32>(read(ThreadField::StackTop)); }
	// One past the highest slot an open capture refers to; 0 without one.
	u32 openSlotTop() const { return ThreadRecord::openSlotTop(memory, address); }
	// One load of the bound record: the common call has no open capture at all.
	bool hasOpenCaptures() const { return read(ThreadField::OpenHead) != 0u; }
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
	void resizeStack(size_t capacity, Value root = valueNil());
	// A frame needs stack slots only (LuaJIT BC_IFUNCF checks maxstack alone).
	void reserveFrame(size_t valueEnd, Value root = valueNil()) {
		if (valueEnd > stackCapacity) growStack(valueEnd, root);
	}
	void bindStack();
	u32 stackOffset() const;
	u32 stackByteLength() const { return static_cast<u32>(stack.size()) * THREAD_STACK_SLOT_BYTES; }
	// The interpreter's inline call and return (CPU::enterLuaCall,
	// leaveLuaCall): the running view takes another window of this stack.
	// Inside a grant that recorded this thread's window (recordWindowWrites).
	void enterAdmittedWindow(u32 base, u32 capacity, PreparedCode* code, bool call) {
		m_running.stackBaseSlot = static_cast<i32>(base);
		m_running.code = code;
		m_running.hotCallEntry = call;
		m_running.registers = stack.subspan(base, capacity);
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::StackTop), base + capacity);
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::Base), base);
	}
	void setAdmittedMultres(i32 top) { writeLE32(nativeRecord + static_cast<u32>(ThreadField::Multres), static_cast<u32>(top)); }
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// The native grant publishes its top pending activation: the running
	// view takes its window.
	void publishAdmittedFrame(const CallFrame& top) {
		m_running.stackBaseSlot = top.stackBaseSlot;
		m_running.executionImage = top.executionImage;
		m_running.code = top.code;
		m_running.hotCallEntry = top.hotCallEntry;
		m_running.registers = top.registers;
		publishAdmittedRunning();
	}
	// A native return hands over to the caller bound with bindHandover.
	void retireAdmittedFrame() {
		installHandover();
		publishAdmittedRunning();
	}
	// Inside a grant that recorded this thread's window (recordWindowWrites).
	void setAdmittedPc(u32 pc) { writeLE32(nativeRecord + static_cast<u32>(ThreadField::Pc), pc); }
#endif
	// Rewind history is a mode, not a per-store test (the same idea as
	// LuaJIT's lj_dispatch_update: pay when the mode changes, not on every
	// instruction). Once per history epoch the whole window is marked written:
	// the value stack and this Thread's record. After
	// that, admitted stores of the scalar interpreter (cpu.cpp: fetch and every
	// RESUME_SCALAR_FRONTIER) and of the native tier (NativeCpuRunState::
	// enterFrame, dispatch.cpp) write Values and the top/base words
	// without a history test. The cost is that untouched stack pages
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
	// Null without a frame, else the running view.
	CallFrame* currentFrame = nullptr;
	// The bank exposes the selected record's physical bounds to generated
	// calls. stackTop is the current physical activation extent; caller
	// windows overlap it above their call sites.
	ValueSpan stack;
	size_t stackCapacity = 0;
	u8* nativeRecord;
private:
	CallFrame m_running;
	CallFrame m_handover;
	bool m_handoverBound = false;
	void installHandover() {
		m_running.stackBaseSlot = m_handover.stackBaseSlot;
		m_running.executionImage = m_handover.executionImage;
		m_running.code = m_handover.code;
		m_running.hotCallEntry = false;
		m_running.registers = m_handover.registers;
		releaseFrameView(m_handover);
		m_handoverBound = false;
	}
	// Clear the link bits of a discarded frame's slots.
	void unlinkFrameSlot(size_t slot) {
		if (const Value linked = stack.get(slot); (valueHeader(linked) >> FRAME_LINK_SHIFT) != 0u) {
			stack.set(slot, valueFromTag(valueTag(linked), valuePayload(linked)));
			// A variadic window: the real slot below its arguments as well.
			if (const u32 distance = frameVarargDistance(linked)) {
				const Value real = stack.get(slot - distance);
				if ((valueHeader(real) >> FRAME_LINK_SHIFT) != 0u) stack.set(slot - distance, valueFromTag(valueTag(real), valuePayload(real)));
			}
		}
	}
	static void releaseFrameView(CallFrame& frame) {
		frame.registers = {};
		frame.code = nullptr;
	}
	friend struct CallFrame;
	u32 protectedCapacity() const;
	void growStack(size_t valueEnd, Value root);
	void rebindRegisters();
	void closeOpenPrefix(u32 head, u32 firstSlot);
	// Frame entry and exit store the stack top and the running
	// frame's base as plain stores. All of them lie in the
	// window recordWindowWrites marks once per history epoch, and none is bus
	// RAM, so one epoch test after the stores replaces a write-watch or
	// history test per word (as in the native tier). Marks are per epoch, so
	// recording after the stores in the same call is equivalent.
	void publishFrame(i32 top, i32 base) {
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::StackTop), static_cast<u32>(top));
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::Base), static_cast<u32>(base));
		recordWindowWrites(memory.ramWriteWatches());
	}
	u32 protectedAddress(u32 index) const;
	u32 read(ThreadField field) const { return readLE32(nativeRecord + static_cast<u32>(field)); }
	void write(ThreadField field, u32 word) { memory.writeRamRecordWord(address + static_cast<u32>(field), word); }
	u32 boundProtectedOffset = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	void publishAdmittedRunning() {
		currentFrame = &m_running;
		const u32 base = static_cast<u32>(m_running.stackBase());
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::StackTop), base + static_cast<u32>(m_running.registers.size()));
		writeLE32(nativeRecord + static_cast<u32>(ThreadField::Base), base);
	}
#endif
	u32 recordedWriteEpoch = 0;
	GcHeap& heap;
	Memory& memory;
};

inline u32 CallFrame::pc() const { return thread->pc(); }
inline void CallFrame::setPc(u32 pc) { thread->setPc(pc); }
inline void CallFrame::setTop(i32 top) { thread->setMultres(top); }
inline i32 CallFrame::top() const { return thread->multres(); }
inline void CallFrame::setClosure(u32 closure) { thread->setFrameClosure(static_cast<u32>(stackBase()), closure); }
inline void CallFrame::enterProtected(u32 continuation) {
	const size_t slot = static_cast<size_t>(stackBase()) - 1u - varargDistance();
	const Value link = thread->stack.get(slot);
	thread->stack.set(slot - static_cast<size_t>((valueHeader(link) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED
		? FrameControlSlot::ReceiverBase : FrameControlSlot::ProtectedIndex), valueInteger(static_cast<i32>(continuation)));
	thread->stack.set(slot, frameProtectedLink(link));
}

// Inline with the call path (CPU::pushFrame). The thread record learns the
// base from the Thread::enterFrame that follows.
BMSX_ALWAYS_INLINE void CallFrame::bindWindow(i32 base, size_t capacity) {
	hotCallEntry = true;
	stackBaseSlot = base;
	registers = thread->stack.subspan(static_cast<size_t>(base), capacity);
}

} // namespace bmsx
