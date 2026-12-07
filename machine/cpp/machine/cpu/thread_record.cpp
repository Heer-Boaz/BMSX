#include "machine/cpu/thread_record.h"

#include <algorithm>
#include <cstring>

#include "machine/cpu/gc_heap.h"
#include "machine/cpu/lua_heap.h"
#include "machine/cpu/builtin_values.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/value_arithmetic.h"

namespace bmsx::ThreadRecord {

void invokeDiagnostic(GcHeap& heap, FramePositions positions, BuiltinFunctionId id, BuiltinArgsView args, BuiltinResults& out) {
	auto& memory = heap.memory;
	if (!valueIsThread(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 thread = asThread(args[0], heap);
	const u32 depth = count(memory, thread, ThreadField::FrameDepth);
	if (id == BuiltinFunctionId::FrameCount) {
		out.push_back(valueInteger(depth));
		return;
	}

	const u32 index = static_cast<u32>(integerOperand(args[1]));
	if (index >= depth) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const auto layout = storageLayout(memory, thread);
	const u32 frame = layout.frameAddress(index);
	const auto field = [&](FrameField lane) { return memory.readRamRecordWord(frame + static_cast<u32>(lane)); };
	switch (id) {
		case BuiltinFunctionId::FrameHeader: {
			const u32 flags = layout.frameFlags(memory, index);
			out.push_back(valueInteger(ClosureRecord::prototype(memory, layout.frameClosure(memory, index))));
			out.push_back(valueInteger(positions.read(positions.owner, thread, index)));
			// The call site is the word before the caller's saved Pc; an exception
			// frame interrupted that Pc itself (CPU::readFrameCallSitePc).
			const u32 callerPc = index ? positions.read(positions.owner, thread, index - 1u) : 0u;
			out.push_back(valueInteger(!index || (flags & FRAME_EXCEPTION) != 0u ? callerPc : callerPc - INSTRUCTION_BYTES));
			out.push_back(valueBool((flags & FRAME_COMPLETION) != 0u));
			out.push_back(valueInteger(static_cast<u32>(ClosureRecord::domain(memory, layout.frameClosure(memory, index)))));
			out.push_back(valueBool((flags & FRAME_EXCEPTION) != 0u));
			return;
		}
		case BuiltinFunctionId::GetFrameRegister:
		case BuiltinFunctionId::SetFrameRegister: {
			const u32 reg = static_cast<u32>(integerOperand(args[2]));
			const u32 end = layout.frameEnd(memory, index, depth, read(memory, thread, ThreadField::StackTop));
			if (reg >= end - field(FrameField::StackBase))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const u32 slot = field(FrameField::StackBase) + reg;
			auto registers = layout.slots(memory);
			// A live frame slot reads as its function, without the link.
			if (id == BuiltinFunctionId::GetFrameRegister) out.push_back(valueFromTag(registers.tag(slot), registers.payload(slot)));
			else {
				if (args.size() < 4) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				// A later activation's frame slot is not this frame's variable.
				for (u32 later = index + 1u; later < depth; ++later) {
					const u32 below = memory.readRamRecordWord(layout.frameAddress(later) + static_cast<u32>(FrameField::StackBase)) - 1u;
					if (slot == below || slot == below - layout.frameVarargDistance(memory, later))
						throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				registers.set(slot, args[3]);
			}
			return;
		}
		case BuiltinFunctionId::GetFrameUpvalue:
		case BuiltinFunctionId::SetFrameUpvalue: {
			const u32 capture = static_cast<u32>(integerOperand(args[2]));
			const u32 closure = layout.frameClosure(memory, index);
			if (capture >= ClosureRecord::captureCount(memory, closure))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const u32 cell = ClosureRecord::captureAddress(memory, closure, capture);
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

void initialize(GcHeap& heap, u32 address, u32 valueBlock, u32 frameBlock, u32 entry) {
	auto& memory = heap.memory;
	const u32 offset = address & RAM_RECORD_WORD_MASK;
	auto* record = memory.ramData() + offset;
	std::fill_n(record, THREAD_HEAP_BYTES, u8{0});
	writeLE32(record, THREAD_RECORD_KIND | (static_cast<u32>(heap.white()) << 8u));
	writeLE32(record + static_cast<u32>(ThreadField::Entry), entry);
	writeLE32(record + static_cast<u32>(ThreadField::OpenThreadsNext), address);
	writeLE32(record + static_cast<u32>(ThreadField::StackBlock), valueBlock);
	writeLE32(record + static_cast<u32>(ThreadField::FrameBlock), frameBlock);
	writeLE32(record + static_cast<u32>(ThreadField::StackCapacity), THREAD_INITIAL_VALUES);
	writeLE32(record + static_cast<u32>(ThreadField::FrameCapacity), THREAD_INITIAL_FRAMES);
	const ThreadStorageLayout layout{valueBlock, THREAD_INITIAL_VALUES, THREAD_INITIAL_FRAMES, 0u, frameBlock, 0u};
	const u32 control = layout.frameAddress(0);
	std::fill_n(memory.ramData() + control, layout.frameBytes(), u8{0});
	memory.invalidateRamWrite(control, layout.frameBytes());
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
	if (capacity < previous) heap.arena.shrinkBacking(old, bytes);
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

u32 growControls(GcHeap& heap, u32 address, ThreadField field, u32 capacity, u32 staged) {
	auto& memory = heap.memory;
	const bool frames = field == ThreadField::FrameBlock;
	const u32 stride = frames ? FRAME_CONTROL_BYTES : PROTECTED_CALL_BYTES;
	const auto capacityField = frames ? ThreadField::FrameCapacity : ThreadField::ProtectedCapacity;
	const auto depthField = frames ? ThreadField::FrameDepth : ThreadField::ProtectedDepth;
	const u32 previous = count(memory, address, capacityField);
	const u32 oldBlock = read(memory, address, field);
	const u32 bytes = capacity * stride;
	const u32 block = staged ? staged : (oldBlock ? heap.arena.resizeBacking(oldBlock, bytes) : heap.arena.allocate(bytes, true));
	if (!block) return 0;
	const u32 offset = block & RAM_RECORD_WORD_MASK;
	auto* destination = memory.ramData() + offset;
	const u32 occupied = count(memory, address, depthField) * stride;
	if (staged) std::memcpy(destination, memory.ramData() + (oldBlock & RAM_RECORD_WORD_MASK), occupied);
	std::memset(destination + occupied, 0, capacity * stride - occupied);
	const u32 dirty = staged ? 0u : occupied;
	memory.invalidateRamWrite(offset + dirty, bytes - dirty);
	memory.writeRamRecordWord(address + static_cast<u32>(field), block);
	memory.writeRamRecordWord(address + static_cast<u32>(capacityField), capacity);
	if (staged) heap.arena.free(oldBlock);
	heap.budget.resizeRecordCharge(previous * stride, bytes);
	return block;
}

// The occupied control prefix has no capacity-relative fields. Keep it in
// place, clearing the retained spare records just as on fresh reservation.
static u32 shrinkControls(GcHeap& heap, u32 address, ThreadField capacityField, u32 block,
	u32 capacity, u32 depth, u32 stride) {
	if (capacity <= 4 || depth * 3 >= capacity) return 0;
	const u32 next = capacity / 2, bytes = next * stride;
	const u32 spare = (block & RAM_RECORD_WORD_MASK) + depth * stride;
	std::memset(heap.memory.ramData() + spare, 0, bytes - depth * stride);
	heap.memory.invalidateRamWrite(spare, bytes - depth * stride);
	heap.arena.shrinkBacking(block, bytes);
	heap.memory.writeRamRecordWord(address + static_cast<u32>(capacityField), next);
	heap.budget.resizeRecordCharge(capacity * stride, bytes);
	return bytes;
}

u32 shrinkStack(GcHeap& heap, u32 address, const ThreadStorageLayout& layout, FrameCapacities capacities) {
	auto& memory = heap.memory;
	const u32 depth = count(memory, address, ThreadField::FrameDepth);
	u32 used = read(memory, address, ThreadField::StackTop);
	u32 retained = 0;
	if (layout.valueCapacity > 16) {
		// As lj_state_shrinkstack keeps the largest frame + framesize
		// (lj_gc.c gc_traverse_frames). The running frame ends at StackTop.
		for (u32 index = 0; index + 1u < depth && static_cast<u64>(used) * 3 < layout.valueCapacity; ++index) {
			const u32 base = memory.readRamRecordWord(layout.frameAddress(index) + static_cast<u32>(FrameField::StackBase));
			used = std::max(used, base + capacities.read(capacities.owner, layout.frameClosure(memory, index)));
		}
		if (static_cast<u64>(used) * 3 < layout.valueCapacity && openSlotTop(memory, address) <= layout.valueCapacity / 2) {
			const u32 next = layout.valueCapacity / 2, bytes = next * THREAD_STACK_SLOT_BYTES;
			resizeStackBacking(heap, address, next);
			retained = bytes;
		}
	}
	retained += shrinkControls(heap, address, ThreadField::FrameCapacity, layout.frameBlock, layout.frameCapacity, depth, FRAME_CONTROL_BYTES);
	retained += shrinkControls(heap, address, ThreadField::ProtectedCapacity, layout.protectedBlock, layout.protectedCapacity,
		count(memory, address, ThreadField::ProtectedDepth), PROTECTED_CALL_BYTES);
	return retained;
}

} // namespace bmsx::ThreadRecord
