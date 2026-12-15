#include "machine/cpu/frames/thread_record.h"

#include <algorithm>
#include <cstring>

#include "machine/cpu/heap/gc_heap.h"
#include "machine/cpu/heap/lua_heap.h"
#include "machine/cpu/builtins/builtin_values.h"
#include "machine/cpu/frames/upvalue.h"
#include "machine/cpu/values/value_arithmetic.h"

namespace bmsx::ThreadRecord {

void invokeDiagnostic(GcHeap& heap, FramePositions positions, BuiltinFunctionId id, BuiltinArgsView args, BuiltinResults& out) {
	auto& memory = heap.memory;
	if (!valueIsThread(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 thread = asThread(args[0], heap);
	const u32 depth = frameCount(memory, thread);
	if (id == BuiltinFunctionId::FrameCount) {
		out.push_back(valueInteger(depth));
		return;
	}

	const u32 index = static_cast<u32>(integerOperand(args[1]));
	if (index >= depth) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const auto layout = storageLayout(memory, thread);
	const FrameCursor frame = frameAt(memory, thread, index, depth);
	switch (id) {
		case BuiltinFunctionId::FrameHeader: {
			const u32 flags = frame.flags();
			const Value function = frame.function();
			out.push_back(valueInteger(functionPrototype(memory, valueTag(function), valuePayload(function))));
			out.push_back(valueInteger(positions.read(positions.owner, thread, index)));
			// The call site is the word before the caller's saved Pc; an exception
			// frame interrupted that Pc itself (CPU::readFrameCallSitePc).
			const u32 callerPc = index ? positions.read(positions.owner, thread, index - 1u) : 0u;
			out.push_back(valueInteger(!index || (flags & FRAME_EXCEPTION) != 0u ? callerPc : callerPc - INSTRUCTION_BYTES));
			out.push_back(valueBool((flags & FRAME_COMPLETION) != 0u));
			out.push_back(valueInteger(static_cast<u32>(functionDomain(memory, valueTag(function), valuePayload(function)))));
			out.push_back(valueBool((flags & FRAME_EXCEPTION) != 0u));
			out.push_back(valueBool((flags & FRAME_PROTECTED) != 0u));
			out.push_back(valueInteger(frame.end - frame.base));
			out.push_back(valueInteger(functionCaptureCount(memory, valueTag(function), valuePayload(function))));
			return;
		}
		case BuiltinFunctionId::GetFrameRegister:
		case BuiltinFunctionId::SetFrameRegister: {
			const u32 reg = static_cast<u32>(integerOperand(args[2]));
			if (reg >= frame.end - frame.base)
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const u32 slot = frame.base + reg;
			auto registers = layout.slots(memory);
			// A live frame slot reads as its function, without the link.
			if (id == BuiltinFunctionId::GetFrameRegister) out.push_back(valueFromTag(registers.tag(slot), registers.payload(slot)));
			else {
				if (args.size() < 4) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				// A later activation's frame and control slots are not this frame's
				// variables: they lie at or above this frame's end.
				registers.set(slot, args[3]);
			}
			return;
		}
		case BuiltinFunctionId::GetFrameUpvalue:
		case BuiltinFunctionId::SetFrameUpvalue: {
			const u32 capture = static_cast<u32>(integerOperand(args[2]));
			const Value function = frame.function();
			if (capture >= functionCaptureCount(memory, valueTag(function), valuePayload(function)))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const u32 cell = ClosureRecord::captureAddress(memory, valuePayload(function), capture);
			if (id == BuiltinFunctionId::GetFrameUpvalue) out.push_back(Upvalue::load(memory, cell));
			else {
				if (args.size() < 4) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				Upvalue::store(heap, cell, args[3]);
			}
			return;
		}
		default: BMSX_UNREACHABLE();
	}
}

void initialize(GcHeap& heap, u32 address, u32 valueBlock, Value entry) {
	auto& memory = heap.memory;
	const u32 offset = address & RAM_RECORD_WORD_MASK;
	auto* record = memory.ramData() + offset;
	std::fill_n(record, THREAD_HEAP_BYTES, u8{0});
	writeLE32(record, THREAD_RECORD_KIND | (static_cast<u32>(heap.white()) << 8u));
	writeLE32(record + static_cast<u32>(ThreadField::Entry), valuePayload(entry));
	writeLE32(record + static_cast<u32>(ThreadField::EntryTag), static_cast<u32>(valueTag(entry)));
	writeLE32(record + static_cast<u32>(ThreadField::OpenThreadsNext), address);
	writeLE32(record + static_cast<u32>(ThreadField::StackBlock), valueBlock);
	writeLE32(record + static_cast<u32>(ThreadField::StackCapacity), THREAD_INITIAL_VALUES);
	const ThreadStorageLayout layout{valueBlock, THREAD_INITIAL_VALUES, 0u, 0u};
	memory.invalidateRamWrite(offset, THREAD_HEAP_BYTES);
	layout.slots(memory).clear(0, THREAD_INITIAL_VALUES);
}

bool resizeStackBacking(GcHeap& heap, u32 address, u32 capacity) {
	auto& memory = heap.memory;
	const u32 old = read(memory, address, ThreadField::StackBlock);
	const u32 previous = read(memory, address, ThreadField::StackCapacity);
	const u32 bytes = capacity * THREAD_STACK_SLOT_BYTES;
	u32 block = old;
	if (capacity > previous) {
		block = heap.arena.resizeBacking(old, bytes);
		if (!block) return false;
	}
	const u32 offset = block & RAM_RECORD_WORD_MASK;
	auto* data = memory.ramData() + offset;
	// realloc keeps the slots; new ones are nil (the all-zero Value).
	if (capacity > previous) {
		std::memset(data + previous * sizeof(Value), 0, (capacity - previous) * sizeof(Value));
		memory.invalidateRamWrite(offset + previous * sizeof(Value), (capacity - previous) * sizeof(Value));
	}
	if (capacity < previous) heap.arena.shrinkInPlace(old, bytes);
	// A moved block moves the open cells' slots with it.
	if (block != old) {
		for (u32 cell = read(memory, address, ThreadField::OpenHead); cell; cell = memory.readRamRecordWord(cell + UPVALUE_NEXT)) {
			const u32 slot = (memory.readRamRecordWord(cell + UPVALUE_REF) - (old & RAM_RECORD_WORD_MASK)) / sizeof(Value);
			memory.writeRamRecordWord(cell + UPVALUE_REF, offset + slot * sizeof(Value));
		}
	}
	memory.writeRamRecordPair(address + static_cast<u32>(ThreadField::StackBlock), block, capacity);
	heap.budget.resizeRecordCharge(previous * THREAD_STACK_SLOT_BYTES, bytes);
	return true;
}

u32 growProtected(GcHeap& heap, u32 address, u32 capacity) {
	auto& memory = heap.memory;
	const u32 previous = count(memory, address, ThreadField::ProtectedCapacity);
	const u32 oldBlock = read(memory, address, ThreadField::ProtectedBlock);
	const u32 bytes = capacity * PROTECTED_CALL_BYTES;
	const u32 block = oldBlock ? heap.arena.resizeBacking(oldBlock, bytes) : heap.arena.allocate(bytes, true);
	if (!block) return 0;
	const u32 offset = block & RAM_RECORD_WORD_MASK;
	const u32 occupied = count(memory, address, ThreadField::ProtectedDepth) * PROTECTED_CALL_BYTES;
	std::memset(memory.ramData() + offset + occupied, 0, bytes - occupied);
	memory.invalidateRamWrite(offset + occupied, bytes - occupied);
	memory.writeRamRecordWord(address + static_cast<u32>(ThreadField::ProtectedBlock), block);
	memory.writeRamRecordWord(address + static_cast<u32>(ThreadField::ProtectedCapacity), capacity);
	heap.budget.resizeRecordCharge(previous * PROTECTED_CALL_BYTES, bytes);
	return block;
}

// The occupied prefix has no capacity-relative fields. Keep it in place,
// clearing the retained spare records just as on fresh reservation.
static u32 shrinkProtected(GcHeap& heap, u32 address, u32 block, u32 capacity, u32 depth) {
	constexpr u32 stride = PROTECTED_CALL_BYTES;
	if (capacity <= 4 || depth * 3 >= capacity) return 0;
	const u32 next = capacity / 2, bytes = next * stride;
	const u32 spare = (block & RAM_RECORD_WORD_MASK) + depth * stride;
	std::memset(heap.memory.ramData() + spare, 0, bytes - depth * stride);
	heap.memory.invalidateRamWrite(spare, bytes - depth * stride);
	heap.arena.shrinkInPlace(block, bytes);
	heap.memory.writeRamRecordWord(address + static_cast<u32>(ThreadField::ProtectedCapacity), next);
	heap.budget.resizeRecordCharge(capacity * stride, bytes);
	return bytes;
}

u32 shrinkStack(GcHeap& heap, u32 address, const ThreadStorageLayout& layout, FrameCapacities capacities) {
	auto& memory = heap.memory;
	u32 used = read(memory, address, ThreadField::StackTop);
	u32 retained = 0;
	if (layout.valueCapacity > 16) {
		// As lj_state_shrinkstack keeps the largest frame + framesize
		// (lj_gc.c gc_traverse_frames). The running frame ends at StackTop.
		if (read(memory, address, ThreadField::Base)) {
			FrameCursor frame = runningFrame(memory, address);
			for (frame.toCaller(); frame.base != 0u && static_cast<u64>(used) * 3 < layout.valueCapacity; frame.toCaller())
				used = std::max(used, frame.base + capacities.read(capacities.owner, frame.function()));
		}
		if (static_cast<u64>(used) * 3 < layout.valueCapacity && openSlotTop(memory, address) <= layout.valueCapacity / 2) {
			const u32 next = layout.valueCapacity / 2, bytes = next * THREAD_STACK_SLOT_BYTES;
			resizeStackBacking(heap, address, next);
			retained = bytes;
		}
	}
	retained += shrinkProtected(heap, address, layout.protectedBlock, layout.protectedCapacity,
		count(memory, address, ThreadField::ProtectedDepth));
	return retained;
}

} // namespace bmsx::ThreadRecord
