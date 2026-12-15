#include "machine/cpu/frames/thread.h"
#include "machine/common/numeric.h"
#include "machine/cpu/heap/gc_heap.h"
#include "machine/memory/memory.h"

#include <algorithm>

namespace bmsx {
Thread::Thread(GcHeap& heap, u32 address) : address(address),
	nativeRecord(address != 0u ? heap.memory.ramData() + (address & RAM_RECORD_WORD_MASK) : nullptr), heap(heap), memory(heap.memory) {
	for (CallFrame* view : {&m_running, &m_handover}) {
		view->thread = this;
		view->controlMemory = &heap.memory;
	}
}

void Thread::select(u32 selected) {
	address = selected;
	nativeRecord = selected != 0u ? heap.memory.ramData() + (selected & RAM_RECORD_WORD_MASK) : nullptr;
	currentFrame = nullptr;
	releaseFrameView(m_running);
	releaseFrameView(m_handover);
	m_handoverBound = false;
	m_running.executionImage = m_handover.executionImage = nullptr;
	stack = {};
	stackCapacity = 0;
	boundProtectedOffset = 0;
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


Thread::~Thread() = default;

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
	// The issuer runs, or a return is handing over to it.
	if (currentFrame && static_cast<u32>(m_running.stackBase()) == caller) return const_cast<CallFrame*>(&m_running);
	if (m_handoverBound && static_cast<u32>(m_handover.stackBase()) == caller) return const_cast<CallFrame*>(&m_handover);
	return nullptr;
}
CallResultPlacement Thread::protectedResult(u32 index) const {
	return {static_cast<i32>(protectedWord(index, ProtectedField::Base)), protectedWord(index, ProtectedField::Wanted)};
}
int Thread::closingIndex(u32 base, u32 level) const {
	const u32 depth = protectedDepth();
	if (!depth) return -1;
	const u32 index = depth - 1;
	return (protectedWord(index, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) == static_cast<u32>(ProtectedCallKind::ClosingSlot)
		&& protectedWord(index, ProtectedField::Caller) == base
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
	writeProtectedCall(index, callerKey(), kind, parent, result, value);
	return index;
}

// ff_pcall / ff_xpcall. The real link is over the target (pcall) or
// handler (xpcall); the preceding slot names the continuation. Both
// the register window and the protected record have already been admitted.
u32 Thread::linkProtectedCall(Thread& thread, Value* slot, u32 word, u32 skip) {
	const u32 receiver = instructionA(word);
	const u32 callee = receiver + skip;
	const u32 caller = static_cast<u32>(slot - thread.stack.slots()) - callee;
	const u32 index = thread.protectedDepth();
	const bool xp = skip == 2;
	thread.writeProtectedCall(index, caller, xp ? ProtectedCallKind::XPCallBody : ProtectedCallKind::PCall,
		false, {static_cast<i32>(receiver), instructionC(word)}, xp ? *slot : valueNil());
	*slot = frameProtectedLink(xp ? slot[-1] : *slot);
	slot[-FrameControlSlot::ProtectedIndex] = valueInteger(index);
	return callee;
}

void Thread::writeProtectedCall(u32 index, u32 caller, ProtectedCallKind kind, bool parent, CallResultPlacement result, Value value) {
	const u32 addr = protectedAddress(index);
	auto& memory = heap.memory;
	auto* ram = memory.ramData();
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Flags),
		static_cast<u32>(kind) | (parent ? PROTECTED_CALL_PARENT : 0u)
		| (static_cast<u32>(valueTag(value)) << PROTECTED_VALUE_TAG_SHIFT));
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Caller), caller);
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Base), static_cast<u32>(result.base));
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::Wanted), result.word);
	writeLE32(ram + addr + static_cast<u32>(ProtectedField::ValueWord), valuePayload(value));
	memory.invalidateRamWrite(addr, PROTECTED_CALL_BYTES);
	setProtectedDepth(index + 1);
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
	if (currentFrame) m_running.registers = stack.subspan(m_running.stackBase(), m_running.registers.size());
	// A return in progress: its caller's view moves with the stack as well.
	if (m_handoverBound) m_handover.registers = stack.subspan(m_handover.stackBase(), m_handover.registers.size());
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

u32 Thread::reserveRegisterWindow(size_t base, size_t needed, Value root) {
	const size_t capacity = std::max<size_t>(8, nextPowerOfTwo(needed));
	reserveFrame(base + capacity, root);
	return static_cast<u32>(capacity);
}

void Thread::detachFrameViews() {
	currentFrame = nullptr;
	releaseFrameView(m_running);
	releaseFrameView(m_handover);
	m_handoverBound = false;
}

// No frame stores its base or extent: the record gives the running view its
// own (ThreadField::Base, StackTop). Frames below it have no view.
void Thread::bindFrameViews() {
	detachFrameViews();
	bindStack();
	if (!base()) return;
	const auto cursor = ThreadRecord::runningFrame(heap.memory, address);
	m_running.stackBaseSlot = static_cast<i32>(cursor.base);
	m_running.registers = stack.subspan(cursor.base, cursor.end - cursor.base);
	currentFrame = &m_running;
}

void Thread::discardFrames(u32 count) {
	FrameCursor frame = ThreadRecord::runningFrame(heap.memory, address);
	for (u32 left = count; left != 0u; --left) {
		const auto slot = static_cast<size_t>(frame.base) - 1u;
		// Follow the link before unlinking erases the caller and vararg distance.
		if (left > 1u) frame.toCaller();
		unlinkFrameSlot(slot);
	}
	// The survivor was bound as the hand-over (CPU::unwindToBase); none when every frame goes.
	if (!m_handoverBound) {
		currentFrame = nullptr;
		publishFrame(0, 0);
		releaseFrameView(m_running);
		return;
	}
	installHandover();
	publishFrame(m_running.stackBase() + static_cast<i32>(m_running.registers.size()), m_running.stackBase());
}

void Thread::closeUpvaluesAbove(u32 base) {
	if (const u32 head = read(ThreadField::OpenHead)) {
		// The lowest frame above that base: its window and everything above it.
		u32 first = 0u;
		if (this->base()) for (FrameCursor frame = ThreadRecord::runningFrame(heap.memory, address); frame.base > base; frame.toCaller()) first = frame.base;
		closeOpenPrefix(heap, address, head, stack.slotAddress() + first * sizeof(Value));
	}
}

void Thread::closeOpenPrefix(GcHeap& heap, u32 address, u32 head, u32 level) {
	auto& memory = heap.memory;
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

} // namespace bmsx
