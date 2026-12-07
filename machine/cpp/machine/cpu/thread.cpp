#include "machine/cpu/thread.h"
#include "machine/common/numeric.h"
#include "machine/cpu/gc_heap.h"
#include "machine/memory/memory.h"

#include <algorithm>

namespace bmsx {
Thread::Thread(GcHeap& heap, u32 address) : address(address),
	nativeRecord(address != 0u ? heap.memory.ramData() + (address & RAM_RECORD_WORD_MASK) : nullptr), heap(heap), memory(heap.memory) {}

void Thread::select(u32 selected) {
	if (m_lastBoundFrame) {
		m_lastBoundFrame->next = m_parkedFrameViews;
		m_parkedFrameViews = firstFrame;
		firstFrame = m_lastBoundFrame = nullptr;
	}
	address = selected;
	nativeRecord = selected != 0u ? heap.memory.ramData() + (selected & RAM_RECORD_WORD_MASK) : nullptr;
	currentFrame = nullptr;
	stack = {};
	stackCapacity = 0;
	boundProtectedOffset = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	m_retainedFrameDepth = 0;
#endif
	recordedWriteEpoch = 0;
}

ThreadStatus Thread::status() const { return static_cast<ThreadStatus>(read(ThreadField::Status)); }
void Thread::setStatus(ThreadStatus status) { write(ThreadField::Status, static_cast<u32>(status)); }
u32 Thread::resumer() const {
	const u32 owner = read(ThreadField::Resumer);
	return owner == 0u ? 0u : heap.threadRecordAddress(owner);
}
void Thread::setResumer(u32 thread) { write(ThreadField::Resumer, thread); }

CallResultPlacement Thread::transferResult() const {
	return {static_cast<i32>(read(ThreadField::CallBase)), read(ThreadField::ReturnCount)};
}
void Thread::setTransferResult(CallResultPlacement result) {
	heap.memory.writeRamRecordPair(address + static_cast<u32>(ThreadField::CallBase), static_cast<u32>(result.base), result.word);
}
Value Thread::error() const { return ThreadRecord::error(heap.memory, address); }
void Thread::setError(Value value) {
	heap.memory.writeRamRecordPair(address + static_cast<u32>(ThreadField::ErrorWord), valuePayload(value), static_cast<u32>(valueTag(value)));
}


Thread::~Thread() {
	for (auto* frame : {firstFrame, m_parkedFrameViews}) {
		while (frame) {
			auto* next = frame->next;
			delete frame;
			frame = next;
		}
	}
}

u32 Thread::stackOffset() const { return stack.slotAddress(); }
u32 Thread::protectedCapacity() const { return read(ThreadField::ProtectedCapacity) & THREAD_CONTROL_COUNT_MASK; }
u32 Thread::protectedDepth() const { return read(ThreadField::ProtectedDepth) & THREAD_CONTROL_COUNT_MASK; }
void Thread::setProtectedDepth(u32 depth) { write(ThreadField::ProtectedDepth, depth); }
u32 Thread::protectedAddress(u32 index) const {
	return boundProtectedOffset + index * PROTECTED_CALL_BYTES;
}
u32 Thread::protectedWord(u32 index, ProtectedField field) const {
	return heap.memory.readRamRecordWord(protectedAddress(index) + static_cast<u32>(field));
}
void Thread::setMessageHandlerDepth(u32 index, u32 depth) {
	const auto kind = depth ? ProtectedCallKind::XPCallHandler : ProtectedCallKind::XPCallBody;
	heap.memory.writeRamRecordByte(protectedAddress(index) + static_cast<u32>(ProtectedField::Flags), static_cast<u8>(kind) | (depth << PROTECTED_HANDLER_SHIFT));
}
CallFrame* Thread::protectedCaller(u32 index) const {
	const u32 caller = protectedWord(index, ProtectedField::Caller);
	// A base above the running frame's has no activation any more.
	for (CallFrame* frame = currentFrame; frame; frame = frame->previous) {
		const u32 at = static_cast<u32>(frame->stackBase());
		if (at <= caller) return at == caller ? frame : nullptr;
	}
	return nullptr;
}
CallResultPlacement Thread::protectedResult(u32 index) const {
	return {static_cast<i32>(protectedWord(index, ProtectedField::Base)), protectedWord(index, ProtectedField::Wanted)};
}
int Thread::closingIndex(u32 level) const {
	const u32 depth = protectedDepth();
	if (!depth) return -1;
	const u32 index = depth - 1;
	return (protectedWord(index, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) == static_cast<u32>(ProtectedCallKind::ClosingSlot)
		&& protectedWord(index, ProtectedField::Caller) == callerKey()
		&& protectedWord(index, ProtectedField::Base) >= level ? static_cast<int>(index) : -1;
}
Value Thread::protectedValue(u32 index) const {
	const u32 payload = protectedWord(index, ProtectedField::ValueWord);
	return valueFromTag(static_cast<ValueTag>(protectedWord(index, ProtectedField::Flags) >> PROTECTED_VALUE_TAG_SHIFT), payload);
}
u32 Thread::pushProtectedCall(ProtectedCallKind kind, bool parent, CallResultPlacement result, Value value) {
	const u32 index = protectedDepth();
	const u32 reserved = protectedCapacity();
	if (index == reserved) {
		const u32 capacity = reserved == 0 ? 1 : reserved * 2;
		const u32 block = heap.budget.reserveThreadProtected(address, capacity, reserved, value);
		boundProtectedOffset = block & RAM_RECORD_WORD_MASK;
	}
	const u32 addr = protectedAddress(index);
	auto& memory = heap.memory;
	auto* ram = memory.ramData();
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Flags),
		static_cast<u32>(kind) | (parent ? PROTECTED_CALL_PARENT : 0u)
		| (static_cast<u32>(valueTag(value)) << PROTECTED_VALUE_TAG_SHIFT));
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Caller), callerKey());
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Base), static_cast<u32>(result.base));
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Wanted), result.word);
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::ValueWord), valuePayload(value));
	memory.invalidateRamWrite(addr, PROTECTED_CALL_BYTES);
	setProtectedDepth(index + 1);
	return index;
}

void Thread::bindStack() {
	recordedWriteEpoch = 0;
	const auto layout = ThreadRecord::storageLayout(heap.memory, address);
	stackCapacity = layout.valueCapacity;
	boundProtectedOffset = layout.protectedAddress(0);
	stack = layout.slots(heap.memory);
	rebindRegisters();
}

void Thread::rebindRegisters() {
	for (auto* frame = currentFrame; frame; frame = frame->previous)
		frame->registers = stack.subspan(frame->stackBase(), frame->registers.size());
}

void Thread::resizeStack(size_t capacity, Value root) {
	if (capacity == stackCapacity) return;
	if (capacity < stackCapacity) ThreadRecord::resizeStackBacking(heap, address, static_cast<u32>(capacity));
	else heap.budget.reserveThreadStack(address, static_cast<u32>(capacity), root);
	const u32 offset = read(ThreadField::StackBlock) & RAM_RECORD_WORD_MASK;
	stackCapacity = capacity;
	stack = ValueSpan(heap.memory, offset, capacity);
	rebindRegisters();
	recordedWriteEpoch = 0;
}

void Thread::growStack(size_t valueEnd, Value root) {
	resizeStack(std::max<size_t>(8, nextPowerOfTwo(valueEnd)), root);
}

CallFrame* Thread::frameNode(CallFrame* previous) {
	CallFrame*& frame = previous ? previous->next : firstFrame;
	if (frame) return frame;
	if (m_parkedFrameViews) {
		frame = m_parkedFrameViews;
		m_parkedFrameViews = frame->next;
		frame->next = nullptr;
		releaseFrameView(*frame);
		frame->executionImage = nullptr;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		frame->nativeContinuationCell = {};
		frame->nativeContinuationPc = 0;
#endif
	} else {
		frame = new CallFrame;
		frame->thread = this;
		frame->controlMemory = &heap.memory;
	}
	frame->previous = previous;
	m_lastBoundFrame = frame;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	++m_retainedFrameDepth;
#endif
	return frame;
}

CallFrame* Thread::bindNextFrame() {
	return frameNode(currentFrame);
}

void Thread::detachFrameViews() {
	while (currentFrame) {
		auto* frame = currentFrame;
		currentFrame = frame->previous;
		frame->registers = {};
		frame->code = nullptr;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		frame->nativeContinuationCell = {};
#endif
	}
}

void Thread::bindFrameViews() {
	detachFrameViews();
	const size_t depth = frameDepth();
	for (size_t index = 0; index < depth; ++index) {
		currentFrame = frameNode(currentFrame);
		currentFrame->code = nullptr;
		currentFrame->hotCallEntry = false;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		currentFrame->nativeContinuationCell = {};
#endif
	}
	// Parked views of an earlier selection serve native entries above the
	// live depth, so a coroutine switch does not return them to the interpreter.
	for (size_t spare = depth + 8u; spare != 0u && m_parkedFrameViews; --spare) frameNode(m_lastBoundFrame);
	bindStack();
	// No frame stores its base or extent: the stack gives each view its own,
	// from the running frame down.
	if (!depth) return;
	auto cursor = ThreadRecord::runningFrame(heap.memory, address);
	for (auto* frame = currentFrame;;) {
		frame->stackBaseSlot = static_cast<i32>(cursor.base);
		frame->registers = stack.subspan(cursor.base, cursor.end - cursor.base);
		frame = frame->previous;
		if (!frame) break;
		cursor.toCaller();
	}
}

void Thread::closeUpvaluesAbove(u32 base) {
	if (const u32 head = read(ThreadField::OpenHead)) {
		// The lowest frame above that base: its window and everything above it.
		u32 first = 0u, left = static_cast<u32>(frameDepth());
		for (FrameCursor frame = ThreadRecord::runningFrame(heap.memory, address); frame.base > base; frame.toCaller()) {
			first = frame.base;
			if (--left == 0u) break;
		}
		closeOpenPrefix(head, first);
	}
}

void Thread::closeOpenPrefix(u32 head, u32 firstSlot) {
	auto& memory = heap.memory;
	const u32 level = stack.slotAddress() + firstSlot * sizeof(Value);
	u32 cell = head;
	do {
		if (memory.readRamRecordWord(cell + UPVALUE_REF) < level) break;
		const u32 next = memory.readRamRecordWord(cell + UPVALUE_NEXT);
		Upvalue::close(heap, cell);
		cell = next;
	} while (cell);
	if (head != cell) {
		const u32 link = address + u32(ThreadField::OpenHead);
		memory.writeRamRecordWord(link, cell);
		if (cell) memory.writeRamRecordWord(cell - UPVALUE_PREV_LINK_BEFORE, link);
	}
}

bool Thread::hasOpenCapture(u32 slot) const {
	auto& memory = heap.memory;
	const u32 word = stack.slotAddress() + slot * sizeof(Value);
	for (u32 cell = read(ThreadField::OpenHead); cell; cell = memory.readRamRecordWord(cell + UPVALUE_NEXT)) {
		const u32 open = memory.readRamRecordWord(cell + UPVALUE_REF);
		if (open <= word) return open == word;
	}
	return false;
}

CallFrame* Thread::frameAtDepth(size_t depth) const {
	auto* frame = firstFrame;
	for (size_t index = 0; index < depth; ++index) frame = frame->next;
	return frame;
}

} // namespace bmsx
