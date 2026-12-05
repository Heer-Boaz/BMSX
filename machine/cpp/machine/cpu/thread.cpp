#include "machine/cpu/thread.h"
#include "machine/common/numeric.h"
#include "machine/cpu/gc_heap.h"
#include "machine/memory/memory.h"

#include <algorithm>

namespace bmsx {
Thread::Thread(GcHeap& heap, u32 address) : address(address),
	nativeRecord(address != 0u ? heap.memory.ramData() + (address & RAM_RECORD_WORD_MASK) : nullptr), heap(heap) {}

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
	boundFrameOffset = 0;
	boundProtectedOffset = 0;
	boundFrameCapacity = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	m_retainedFrameDepth = 0;
	recordedWriteEpoch = 0;
#endif
}

void Thread::write(ThreadField field, u32 word) { heap.memory.writeRamRecordWord(address + static_cast<u32>(field), word); }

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

u32 Thread::stackOffset() const { return stack.wordAddress(); }
u32 Thread::frameCapacity() const { return read(ThreadField::FrameCapacity) & THREAD_CONTROL_COUNT_MASK; }
u32 Thread::protectedCapacity() const { return read(ThreadField::ProtectedCapacity) & THREAD_CONTROL_COUNT_MASK; }
u32 Thread::protectedDepth() const { return read(ThreadField::ProtectedDepth) & THREAD_CONTROL_COUNT_MASK; }
void Thread::setProtectedDepth(u32 depth) { write(ThreadField::ProtectedDepth, depth); }
u32 Thread::frameControlAddress(u32 index) const {
	return boundFrameOffset + index * FRAME_CONTROL_BYTES;
}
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
	const u32 depth = protectedWord(index, ProtectedField::Caller);
	// An index outside the active window has no activation.
	if (depth >= frameDepth()) return nullptr;
	CallFrame* frame = currentFrame;
	for (size_t at = frameDepth() - 1; at > depth; --at) frame = frame->previous;
	return frame;
}
CallResultPlacement Thread::protectedResult(u32 index) const {
	return {static_cast<i32>(protectedWord(index, ProtectedField::Base)), protectedWord(index, ProtectedField::Wanted)};
}
int Thread::closingIndex(u32 level) const {
	const u32 depth = protectedDepth();
	if (!depth) return -1;
	const u32 index = depth - 1;
	return (protectedWord(index, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) == static_cast<u32>(ProtectedCallKind::ClosingSlot)
		&& protectedWord(index, ProtectedField::Caller) == frameDepth() - 1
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
		const u32 block = heap.budget.reserveThreadControls(address, ThreadField::ProtectedBlock, capacity, reserved, value);
		boundProtectedOffset = block & RAM_RECORD_WORD_MASK;
	}
	const u32 addr = protectedAddress(index);
	auto& memory = heap.memory;
	auto* ram = memory.ramData();
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Flags),
		static_cast<u32>(kind) | (parent ? PROTECTED_CALL_PARENT : 0u)
		| (static_cast<u32>(valueTag(value)) << PROTECTED_VALUE_TAG_SHIFT));
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Caller), static_cast<u32>(frameDepth() - 1));
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Base), static_cast<u32>(result.base));
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Wanted), result.word);
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::ValueWord), valuePayload(value));
	memory.invalidateRamWrite(addr, PROTECTED_CALL_BYTES);
	setProtectedDepth(index + 1);
	return index;
}

void Thread::bindStack() {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	recordedWriteEpoch = 0;
#endif
	const auto layout = ThreadRecord::storageLayout(heap.memory, address);
	stackCapacity = layout.valueCapacity;
	boundFrameCapacity = layout.frameCapacity;
	boundFrameOffset = layout.frameAddress(0);
	boundProtectedOffset = layout.protectedAddress(0);
	bindFrameControls();
	stack = layout.slots(heap.memory);
	rebindRegisters();
}

void Thread::rebindRegisters() {
	for (auto* frame = currentFrame; frame; frame = frame->previous)
		frame->registers = stack.subspan(frame->stackBase(), frame->stackCapacity());
}

void Thread::bindFrameControls() {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	m_retainedFrameDepth = 0;
#endif
	u32 index = 0;
	for (auto* frame = firstFrame; frame; frame = frame->next, ++index)
		bindFrameControl(*frame, frameControlAddress(index), index);
	// Native entries borrow prebound spare nodes, but need none beyond the
	// incoming Thread's actual frame reservation.
	for (; index < boundFrameCapacity && m_parkedFrameViews; ++index)
		bindFrameControl(*frameNode(m_lastBoundFrame), frameControlAddress(index), index);
}

void Thread::bindFrameControl(CallFrame& frame, u32 address, u32 index) {
	frame.bindControl(heap.memory, address);
	if (index >= boundFrameCapacity)
		frame.nativeControl = nullptr;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Spare views are bound in stack order; keep the exception slot free.
	if (index == m_retainedFrameDepth && index + 1u < boundFrameCapacity)
		++m_retainedFrameDepth;
#endif
}

void Thread::resizeStack(size_t capacity, Value root) {
	if (capacity == stackCapacity) return;
	if (capacity < stackCapacity) ThreadRecord::resizeStackBacking(heap, address, static_cast<u32>(capacity));
	else heap.budget.reserveThreadFrameStorage(address, static_cast<u32>(capacity), 0u, root);
	const u32 offset = read(ThreadField::StackBlock) & RAM_RECORD_WORD_MASK;
	stackCapacity = capacity;
	stack = ValueSpan(heap.memory, offset, offset + static_cast<u32>(capacity) * sizeof(u32), capacity);
	rebindRegisters();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	recordedWriteEpoch = 0;
#endif
}

void Thread::reserveFrame(size_t valueEnd, Value root, bool exception) {
	// The last control slot is reserved for an exception activation.
	const size_t wanted = std::max<size_t>(THREAD_INITIAL_FRAMES, frameDepth() + (exception ? 1u : 2u));
	if (valueEnd <= stackCapacity && wanted <= boundFrameCapacity) return;
	u32 frames = std::max(THREAD_INITIAL_FRAMES, boundFrameCapacity);
	while (frames < wanted) frames *= 2;
	const u32 valueChange = valueEnd <= stackCapacity ? 0u : static_cast<u32>(std::max<size_t>(8, nextPowerOfTwo(valueEnd)));
	const u32 frameChange = frames == boundFrameCapacity ? 0u : frames;
	heap.budget.reserveThreadFrameStorage(address, valueChange, frameChange, root);
	if (frameChange != 0u) {
		boundFrameCapacity = frameChange;
		boundFrameOffset = read(ThreadField::FrameBlock) & RAM_RECORD_WORD_MASK;
		bindFrameControls();
	}
	if (valueChange != 0u) {
		stackCapacity = valueChange;
		const u32 offset = read(ThreadField::StackBlock) & RAM_RECORD_WORD_MASK;
		stack = ValueSpan(heap.memory, offset, offset + valueChange * sizeof(u32), valueChange);
		rebindRegisters();
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	recordedWriteEpoch = 0;
#endif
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
		frame->nativeContinuationCells = {};
		frame->nativeContinuationPc = 0;
#endif
	} else {
		frame = new CallFrame;
		frame->thread = this;
	}
	frame->previous = previous;
	m_lastBoundFrame = frame;
	return frame;
}

CallFrame* Thread::acquireFrame() {
	if (auto* frame = currentFrame ? currentFrame->next : firstFrame) return frame;
	auto* frame = frameNode(currentFrame);
	const auto index = static_cast<u32>(frameDepth());
	bindFrameControl(*frame, frameControlAddress(index), index);
	return frame;
}

void Thread::detachFrameViews() {
	while (currentFrame) {
		auto* frame = currentFrame;
		currentFrame = frame->previous;
		frame->registers = {};
		frame->decodedPage = nullptr;
		frame->compilationEntry = true;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		frame->nativeContinuationCells = {};
#endif
	}
}

void Thread::bindFrameViews() {
	detachFrameViews();
	const size_t depth = frameDepth();
	for (size_t index = 0; index < depth; ++index) {
		currentFrame = frameNode(currentFrame);
		currentFrame->decodedPage = nullptr;
		currentFrame->compilationEntry = true;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		currentFrame->nativeCallEntry = false;
		currentFrame->nativeContinuationCells = {};
#endif
	}
	bindStack();
}

void Thread::publishDepth(u32 depth) {
	const u32 offset = (address + static_cast<u32>(ThreadField::FrameDepth)) & RAM_RECORD_WORD_MASK;
	writeLE32(nativeRecord + static_cast<u32>(ThreadField::FrameDepth), depth);
	heap.memory.invalidateRamWrite(offset, sizeof(u32));
}

void Thread::closeFrameUpvalues(u32 first) {
	if (const u32 head = read(ThreadField::OpenHead)) {
		const u32 base = first ? heap.memory.readRamRecordWord(frameControlAddress(first) + static_cast<u32>(FrameField::StackBase)) : 0u;
		closeOpenPrefix(head, base);
	}
}

void Thread::closeOpenPrefix(u32 head, u32 firstSlot) {
	auto& memory = heap.memory;
	const u32 level = stack.wordAddress() + firstSlot * sizeof(u32);
	u32 cell = head;
	do {
		if (memory.readRamRecordWord(cell + UPVALUE_WORD_REF) < level) break;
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

void Thread::leaveFrame() {
	auto* frame = currentFrame;
	currentFrame = frame->previous;
	setStackTop(currentFrame ? currentFrame->stackBase() + currentFrame->stackCapacity() : 0);
	publishDepth(static_cast<u32>(frameDepth()) - 1u);
	// Inactive pointers are not roots; active paths establish them before use.
	releaseFrameView(*frame);
}

CallFrame* Thread::frameAtDepth(size_t depth) const {
	auto* frame = firstFrame;
	for (size_t index = 0; index < depth; ++index) frame = frame->next;
	return frame;
}

} // namespace bmsx
