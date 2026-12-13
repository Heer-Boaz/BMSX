#pragma once

#include "common/compiler.h"
#include "machine/cpu/values/string_pool.h"
#include "machine/cpu/heap/heap_allocator.h"
#include "machine/cpu/frames/thread.h"
#include "machine/cpu/frames/closure.h"
#include "machine/cpu/heap/lua_heap.h"
#include "machine/cpu/values/rom_table.h"

namespace bmsx {
class CPU;
class TableRecord;
// Collector work is measured in 32-bit pool words, not host time.
inline constexpr size_t GC_STEP_WORDS = 4096;
inline constexpr size_t GC_ASSIST_BYTES = 256;
// Allocation bytes one unit of collector work pays for: a unit covers four
// bytes at a two-times pace (lj_gc_step's stepmul).
inline constexpr u32 GC_WORK_CREDIT_BYTES = 2;
enum class GcPhase : u32 { Pause, Mark, MarkAgain, Atomic, Sweep, Strings };
// Bank numbers are stored in the RAM root cursor.
enum class GcRootBank : u32 { None, SystemGlobals, Globals, Completion, End };

inline constexpr u32 GC_TRACE_HEAD = 4u;
inline constexpr u32 GC_CHANGED_HEAD = 8u;
inline constexpr u32 GC_TRACE_RECORD = GC_CHANGED_HEAD + sizeof(u32);
inline constexpr u32 GC_TRACE_CURSOR = GC_TRACE_RECORD + sizeof(u32);
inline constexpr u32 GC_MODE_META = GC_TRACE_CURSOR + sizeof(u32);
inline constexpr u32 GC_ROOT_CURSOR = GC_MODE_META + sizeof(u32);
inline constexpr u32 GC_EPOCH_WORK = GC_ROOT_CURSOR + sizeof(u32);
inline constexpr u32 GC_LAST_EPOCH_WORK = GC_EPOCH_WORK + sizeof(u32);
inline constexpr u32 GC_PHYSICAL_OCCUPIED_AT_TICK = GC_LAST_EPOCH_WORK + sizeof(u32);
inline constexpr u32 GC_PHYSICAL_ASSIST = GC_PHYSICAL_OCCUPIED_AT_TICK + sizeof(u32);
inline constexpr u32 GC_OBJECTS = GC_PHYSICAL_ASSIST + sizeof(u32);
inline constexpr u32 GC_OBJECT_COUNT = GC_OBJECTS + sizeof(u32);
inline constexpr u32 GC_SWEEP_LINK = GC_OBJECT_COUNT + sizeof(u32);
static_assert((HEAP_GC_CONTROL_OFFSET + GC_OBJECTS) % (2 * sizeof(u32)) == 0u);
inline constexpr u32 GC_PACE_BASIS = GC_SWEEP_LINK + sizeof(u32);
inline constexpr u32 GC_PACE_ESTIMATE = GC_PACE_BASIS + sizeof(u32);
inline constexpr u32 GC_PACE_RUNWAY = GC_PACE_ESTIMATE + sizeof(u32);
inline constexpr u32 GC_PACE_PAID = GC_PACE_RUNWAY + sizeof(u32);
inline constexpr u32 GC_PACE_PAY_AT = GC_PACE_PAID + sizeof(u32);
inline constexpr u32 GC_OPEN_THREADS = GC_PACE_PAY_AT + sizeof(u32);
inline constexpr u32 GC_EPHEMERON_HEAD = GC_OPEN_THREADS + sizeof(u32);
inline constexpr u32 GC_WEAK_KEYS = GC_EPHEMERON_HEAD + sizeof(u32);
inline constexpr u32 GC_WEAK_VALUES = GC_WEAK_KEYS + sizeof(u32);
// lj_gc.c gc.estimate: logical bytes at the final mark, less what the sweep reclaimed.
inline constexpr u32 GC_LIVE_ESTIMATE = GC_WEAK_VALUES + sizeof(u32);
static_assert(HEAP_GC_CONTROL_OFFSET + GC_LIVE_ESTIMATE + sizeof(u32) <= HEAP_LOGICAL_OCCUPIED_OFFSET);
static_assert((HEAP_GC_CONTROL_OFFSET + GC_TRACE_RECORD) % (2 * sizeof(u32)) == 0u);
static_assert((HEAP_GC_CONTROL_OFFSET + GC_EPOCH_WORK) % (2 * sizeof(u32)) == 0u);
class GcHeap {
public:
	GcHeap(CPU& cpu, LuaHeap& budget, Memory& memory, HeapAllocator& arena, StringPool& strings);
	LuaHeap& budget;
	Memory& memory;
	HeapAllocator& arena;
	RomTables romTables;
	void trackOpenThread(u32 address);
	void publishObject(u32 address);
	using ObjectVisitor = void (*)(void*, u32);
	void visitObjectRecords(void* context, ObjectVisitor visit) const;
	u32 tableRecordAddress(u32 address) const;
	u32 cellRecordAddress(u32 address) const;
	u32 closureRecordAddress(u32 address) const;
	u32 threadRecordAddress(u32 address) const;
	// Incremental marking and reclamation price physical growth before a
	// reservation. Pause has no cycle and Atomic belongs to the stopped mutator.
	static bool pacedPhase(GcPhase phase) { return phase != GcPhase::Pause && phase != GcPhase::Atomic; }
	GcPhase phase() const { return static_cast<GcPhase>(memory.readRamRecordByte(m_controlOffset)); }
	u8 white() const { return memory.readRamRecordByte(m_controlOffset + 1u); }
	bool active() const { return phase() != GcPhase::Pause; }
	bool finalMarkPending() const { return phase() == GcPhase::Atomic; }
	bool sweepGarbage(u32 address) const {
		return phase() == GcPhase::Sweep && markColor(address) == (white() ^ 1u);
	}
	bool isAlive(u32 address) const { return markColor(address) != white(); }
	// Lua strings are values, not weak identities. Keep their pool bytes when encountered.
	bool mayClear(Value value) {
		switch (valueTag(value)) {
		case ValueTag::String: markString(asStringId(value)); return false;
		case ValueTag::Table: case ValueTag::Closure: case ValueTag::Thread: case ValueTag::Buffer: return !isAlive(valuePayload(value));
		default: return false;
		}
	}
	size_t allocationBytes(u32 threadAddress) const;
	size_t step(Value root0, Value root1, Value root2, u32 growingThread = 0u, bool compactThreads = false,
		size_t limit = GC_STEP_WORDS);
	void assistPhysicalPressureAtTick();
	void assistBeforeReservation(size_t requested, Value root0 = valueNil(), Value root1 = valueNil(), Value root2 = valueNil(), u32 growingThread = 0u);
	// Only the stopped mutator may advance the final pass.
	size_t finishFinalMark(Value root0 = valueNil(), Value root1 = valueNil(), Value root2 = valueNil());
	// The owner retries its actual request after each recovered epoch.
	LuaAllocationRecovery recoverAllocation(LuaAllocationRecovery next,
		Value root0 = valueNil(), Value root1 = valueNil(), Value root2 = valueNil(), u32 growingThread = 0u);
	void collect(Value root0 = valueNil(), Value root1 = valueNil(), Value root2 = valueNil(), u32 growingThread = 0u);
	void markString(StringId id) { m_stringPool.markReachable(id); }
	bool markValue(Value value, u32 queue = GC_TRACE_HEAD);
	bool markThread(u32 address, u32 queue = GC_TRACE_HEAD);
	// Insertion barrier for strong edges in global banks.
	void writeRoot(Value reference);
	void writeBarrier(u32 address, u32 link) {
		if (markColor(address) == 3u) enqueue(address, link, GC_CHANGED_HEAD);
	}
	void writeTableValue(u32 table, Value value) {
		if (valueTagHasGcEdge(valueTag(value)) && markColor(table) == 3u)
			writeBlackTableValue(table, value);
	}
	void writeTableEntry(u32 table, Value key, Value value);
	void writeClosedValue(u32 cell, Value value) {
		if (valueTagHasGcEdge(valueTag(value)) && markColor(cell) == 3u)
			writeBlackClosedValue(cell, value);
	}
	void tableEntriesMoved(u32 address);
private:
	void writeBlackTableValue(u32 table, Value value, Value key = valueNil());
	void writeBlackClosedValue(u32 cell, Value value);
	u8 markColor(u32 address) const { return memory.readRamRecordByte(address + GC_COLOR_OFFSET); }
	void color(u32 address, u8 mark) {
		const u32 lane = address + GC_COLOR_OFFSET;
		memory.writeRamRecordByte(lane, mark);
	}
	bool markClosure(u32 address, u32 queue = GC_TRACE_HEAD);
	void creditBarrierMarks();
	bool markTable(u32 address, u32 queue = GC_TRACE_HEAD);
	size_t traceTable(u32 address, size_t limit, i32 modeNode = -1);
	size_t convergeEphemerons();
	u8 traceEphemeronNodes(const TableRecord& table, u32 first, u32 end, bool reverse);
	void traceTableEdges(const TableRecord&, u8 mode, u32 first = 0u, u32 end = UINT32_MAX);
	size_t traceTableEntries(const TableRecord&, u8 mode, u32 next, size_t work, size_t limit);
	void enqueue(u32 address, u32 link, u32 queue);
	size_t markCell(u32 cell);
	size_t trace(u32 address, bool atomic, size_t limit);
	size_t traceRootBanks(size_t limit, size_t work);
	size_t traceCaptures(u32 closure, u32 next, u32 count, size_t work, size_t limit);
	size_t traceThread(u32 thread, bool atomic, size_t limit, u32 cursor, bool resumed);
	size_t resumeTrace(u32 record, bool atomic, size_t limit);
	size_t traceQuantum(bool atomic, size_t limit, size_t work);
	void prefetchGrayAhead(u32 address);
	void beginRemark();
	size_t drainGray();
	size_t accountEpochWork(size_t work);
	size_t stepWork(Value root0, Value root1, Value root2, u32 growingThread, bool compactThreads, size_t limit);
	size_t remarkOpenValues();
	size_t clearWeak(u32 queue);
	u32 objectRecordAddress(u32 address, u8 kind) const;
	bool markRecord(u32 address, u8 kind, u32 queue);
	size_t sweepObjects(size_t allowance, u32 growingThread, bool compactThreads);
	void beginPaceCredit(u32 estimate, u32 runway);
	void deductSwept(size_t usedBefore);
	void updatePaceCredit(u32 basis, u32 paid, u32 estimate, u32 runway);
	size_t sweepRecord(u32 address, u32 header, bool garbage, u8 white, u32 growingThread, bool compactThreads);
	CPU& m_cpu;
	void setPhase(GcPhase phase) { memory.writeRamRecordByte(m_controlOffset, static_cast<u8>(phase)); }
	StringPool& m_stringPool;
	const u32 m_controlOffset;
};

inline u32 asThread(Value value, const GcHeap& heap) { return heap.threadRecordAddress(valuePayload(value)); }
} // namespace bmsx
