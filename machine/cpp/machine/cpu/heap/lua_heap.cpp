#include "machine/cpu/heap/lua_heap.h"

#include <algorithm>

#include "machine/cpu/cpu.h"
#include "machine/cpu/errors.h"

namespace bmsx {

namespace {
constexpr size_t MIN_GROWTH_BYTES = 256;
}

#if defined(BMSX_GC_STRESS)
// Defined by the stress runner. Only its allocator translation unit uses this
// seam; ordinary cores contain neither a callback nor a runtime mode check.
void stressHeapAllocation(LuaHeap& heap);
#endif

LuaHeap::LuaHeap(CPU& cpu)
	: m_cpu(cpu), m_targetAddress(cpu.heapAllocator().managementOffset() + HEAP_COLLECTION_TARGET_OFFSET),
	  m_occupiedAddress(cpu.heapAllocator().managementOffset() + HEAP_LOGICAL_OCCUPIED_OFFSET),
	  m_gcControlAddress(cpu.heapAllocator().managementOffset() + HEAP_GC_CONTROL_OFFSET) {
	setCollectionTarget(MIN_COLLECTION_BYTES);
}

u32 LuaHeap::collectionTarget() const {
	return m_cpu.memory().readRamRecordWord(m_targetAddress);
}

void LuaHeap::setCollectionTarget(u32 bytes) {
	m_cpu.memory().writeRamRecordWord(m_targetAddress, bytes);
}

size_t LuaHeap::usedBytes() const {
	return m_cpu.memory().readRamRecordWord(m_occupiedAddress);
}

bool LuaHeap::prepareAllocation(size_t byteCount, size_t reservation, Value root0, Value root1, Value root2, u32 growingThread) {
#if defined(BMSX_GC_STRESS)
	stressHeapAllocation(*this);
#endif
	const size_t nextBytes = usedBytes() + byteCount;
	const size_t limit = capacity();
	if (nextBytes > limit) return false;
	if (needsAssist(nextBytes, limit, reservation)) m_cpu.gcHeap().step(root0, root1, root2, growingThread);
	return true;
}

bool LuaHeap::needsAssist(size_t nextBytes, size_t limit, size_t reservation) const {
	// BIOS string keys precede the collector view. The phase latch is
	// already part of the arena. Only grant admission may enter atomic.
	const auto& memory = m_cpu.memory();
	const auto phase = static_cast<GcPhase>(memory.readRamRecordByte(m_gcControlAddress));
	if (phase == GcPhase::Atomic) return false;
	if (phase <= GcPhase::MarkAgain && nextBytes > collectionTarget()) return true;
	if (phase == GcPhase::Pause || !reservation) return false;
	const size_t occupied = m_cpu.heapAllocator().occupiedBytes() + reservation;
	return occupied > memory.readRamRecordWord(m_gcControlAddress + GC_PACE_PAY_AT) || occupied >= limit;
}

LuaAllocationRecovery LuaHeap::admit(size_t byteCount, size_t reservation, Value root0, Value root1, Value root2, u32 growingThread) {
	auto recovery = LuaAllocationRecovery::CurrentOrFresh;
	if (prepareAllocation(byteCount, reservation, root0, root1, root2, growingThread)) return recovery;
	if (byteCount > capacity()) throw LuaOutOfMemorySignal{};
	do {
		recovery = m_cpu.gcHeap().recoverAllocation(recovery, root0, root1, root2, growingThread);
	} while (usedBytes() + byteCount > capacity());
	return recovery;
}

u32 LuaHeap::reserveRecord(u32 bytes, bool object, u32 backingBytes, u32 backingField, u32 charged, u32 secondBytes, u32 secondField) {
	const u32 prefix = object ? GC_OBJECT_PREFIX : 0u;
	auto& arena = m_cpu.heapAllocator();
	const u32 block = arena.allocate(bytes + prefix, !object);
	if (!block) return 0u;
	const u32 backing = backingBytes ? arena.allocate(backingBytes, true) : 0u;
	if (backingBytes && !backing) {
		arena.free(block);
		return 0u;
	}
	const u32 second = secondBytes ? arena.allocate(secondBytes, true) : 0u;
	if (secondBytes && !second) {
		if (backing) arena.free(backing);
		arena.free(block);
		return 0u;
	}
	const u32 address = block + prefix;
	if (backingField) m_cpu.memory().writeRamRecordWord(address + backingField, backing);
	if (secondField) m_cpu.memory().writeRamRecordWord(address + secondField, second);
	accountAllocation(charged);
	return address;
}

u32 LuaHeap::allocateRecord(u32 bytes, bool object, u32 backingBytes, u32 backingField,
	Value root0, Value root1, Value root2, std::optional<u32> recordCharge, u32 secondBytes, u32 secondField) {
	const u32 charged = recordCharge.value_or(bytes + backingBytes + secondBytes);
	auto recovery = admit(charged, bytes + (object ? GC_OBJECT_PREFIX : 0u) + backingBytes + secondBytes, root0, root1, root2);
	for (;;) {
		if (const u32 address = reserveRecord(bytes, object, backingBytes, backingField, charged, secondBytes, secondField)) return address;
		recovery = m_cpu.gcHeap().recoverAllocation(recovery, root0, root1, root2);
	}
}

u32 LuaHeap::tryAllocateRecord(u32 bytes, bool object, u32 backingBytes, u32 backingField, u32 secondBytes, u32 secondField) {
#if defined(BMSX_GC_STRESS)
	// Every allocation requires a published stack in the stress runner.
	return 0;
#endif
	const u32 charged = bytes + backingBytes + secondBytes;
	const size_t nextBytes = usedBytes() + charged, limit = capacity();
	if (nextBytes > limit || needsAssist(nextBytes, limit, charged + (object ? GC_OBJECT_PREFIX : 0u))) return 0;
	return reserveRecord(bytes, object, backingBytes, backingField, charged, secondBytes, secondField);
}

u32 LuaHeap::tryAllocateChildObject(u32 bytes, u32 charge) {
	return usedBytes() + charge <= capacity() ? reserveRecord(bytes, true, 0, 0, charge, 0, 0) : 0u;
}

u32 LuaHeap::reserveBacking(u32 bytes, u32 logicalBytes, Value root0, Value root1, Value root2, u32 previous) {
	auto recovery = admit(logicalBytes, bytes, root0, root1, root2);
	for (;;) {
		if (const u32 block = previous ? m_cpu.heapAllocator().resizeBacking(previous, bytes) : m_cpu.heapAllocator().allocate(bytes, true)) return block;
		recovery = m_cpu.gcHeap().recoverAllocation(recovery, root0, root1, root2);
	}
}

u32 LuaHeap::allocateThreadRecord(Value entry) {
	constexpr u32 valueBytes = THREAD_INITIAL_VALUES * THREAD_STACK_SLOT_BYTES;
	const u32 charged = THREAD_HEAP_BYTES + valueBytes;
	auto recovery = admit(charged, charged + GC_OBJECT_PREFIX, entry);

	auto& arena = m_cpu.heapAllocator();
	for (;;) {
		if (const u32 block = arena.allocate(THREAD_HEAP_BYTES + GC_OBJECT_PREFIX, false)) {
			if (const u32 values = arena.allocate(valueBytes, true)) {
				const u32 address = block + GC_OBJECT_PREFIX;
				auto& gc = m_cpu.gcHeap();
				ThreadRecord::initialize(gc, address, values, entry);
				gc.publishObject(address);
				accountAllocation(charged);
				return address;
			}
			arena.free(block);
		}
		recovery = m_cpu.gcHeap().recoverAllocation(recovery, entry);
	}
}

u32 LuaHeap::reserveThreadProtected(u32 address, u32 capacity, u32 previous, Value root) {
	auto recovery = admit((capacity - previous) * PROTECTED_CALL_BYTES, capacity * PROTECTED_CALL_BYTES, root, valueNil(), valueNil(), address);
	for (;;) {
		if (const u32 block = ThreadRecord::growProtected(m_cpu.gcHeap(), address, capacity)) return block;
		recovery = m_cpu.gcHeap().recoverAllocation(recovery, root, valueNil(), valueNil(), address);
	}
}

void LuaHeap::reserveThreadStack(u32 address, u32 valueCapacity, Value root) {
	const u32 requested = valueCapacity * THREAD_STACK_SLOT_BYTES;
	const u32 previous = ThreadRecord::read(m_cpu.memory(), address, ThreadField::StackCapacity) * THREAD_STACK_SLOT_BYTES;
	auto recovery = admit(requested > previous ? requested - previous : 0u, requested, root, valueNil(), valueNil(), address);
	for (;;) {
		if (ThreadRecord::resizeStackBacking(m_cpu.gcHeap(), address, valueCapacity)) return;
		recovery = m_cpu.gcHeap().recoverAllocation(recovery, root, valueNil(), valueNil(), address);
	}
}

void LuaHeap::accountAllocation(u32 bytes) {
	auto& memory = m_cpu.memory();
	memory.writeRamRecordWord(m_occupiedAddress, memory.readRamRecordWord(m_occupiedAddress) + bytes);
}

void LuaHeap::releaseRecord(u32 address, u32 bytes) {
	m_cpu.heapAllocator().free(address);
	auto& memory = m_cpu.memory();
	memory.writeRamRecordWord(m_occupiedAddress, memory.readRamRecordWord(m_occupiedAddress) - bytes);
}

void LuaHeap::releaseObject(u32 address, u32 bytes) {
	m_cpu.memory().writeRamRecordByte(address, 0u);
	releaseRecord(address - GC_OBJECT_PREFIX, bytes);
}

void LuaHeap::replaceRecord(u32 oldAddress, u32 oldBytes, u32 newBytes) {
	if (oldAddress != 0u) m_cpu.heapAllocator().free(oldAddress);
	resizeRecordCharge(oldBytes, newBytes);
}

void LuaHeap::resizeRecordCharge(u32 oldBytes, u32 newBytes) {
	if (oldBytes != newBytes) {
		auto& memory = m_cpu.memory();
		memory.writeRamRecordWord(m_occupiedAddress, memory.readRamRecordWord(m_occupiedAddress) - oldBytes + newBytes);
	}
}

size_t LuaHeap::capacity() const {
	return m_cpu.heapAllocator().capacityBytes();
}

void LuaHeap::finishCollection(size_t liveBytes) {
	// Leave half the actual free arena for marking and reclamation. Logical
	// charges omit allocator headers and cannot predict physical headroom.
	const size_t growth = std::max<size_t>(MIN_GROWTH_BYTES, m_cpu.heapAllocator().unoccupiedBytes() >> 1u);
	setCollectionTarget(static_cast<u32>(std::min(liveBytes + growth, std::max(MIN_COLLECTION_BYTES, liveBytes * 2))));
}

} // namespace bmsx
