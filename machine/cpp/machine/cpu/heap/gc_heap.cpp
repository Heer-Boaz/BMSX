#include "machine/cpu/heap/gc_heap.h"
#include "machine/cpu/values/table.h"
#include "machine/cpu/builtins/join_buffer.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/frames/upvalue.h"
#include "machine/common/numeric.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/machine_strings.h"
#include <algorithm>
#include <limits>
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
#include <chrono>
#endif

namespace bmsx {

GcHeap::GcHeap(CPU& cpu, LuaHeap& budget, Memory& memory, HeapAllocator& arena, StringPool& strings)
	: budget(budget), memory(memory), arena(arena)
	, m_cpu(cpu), m_stringPool(strings)
	, m_controlOffset(arena.managementOffset() + HEAP_GC_CONTROL_OFFSET) {}

namespace {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
using GcProfileClock = std::chrono::steady_clock;

// Both enclosing and phase intervals close during exception unwinding, so
// failed collections remain attributable without any per-object clocks.
class GcPhaseMeasurement {
public:
	explicit GcPhaseMeasurement(u64& nanoseconds)
		: m_nanoseconds(&nanoseconds), m_start(GcProfileClock::now()) {}
	~GcPhaseMeasurement() {
		*m_nanoseconds += static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
			GcProfileClock::now() - m_start).count());
	}
	void phase(u64& nanoseconds) {
		const auto now = GcProfileClock::now();
		*m_nanoseconds += static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(now - m_start).count());
		m_start = now;
		m_nanoseconds = &nanoseconds;
	}
private:
	u64* m_nanoseconds;
	GcProfileClock::time_point m_start;
};

class GcStepMeasurement {
public:
	explicit GcStepMeasurement(DiagnosticGcProfile& profile)
		: m_profile(profile), m_start(GcProfileClock::now()) {
		++profile.steps;
	}
	~GcStepMeasurement() {
		const u64 elapsed = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(GcProfileClock::now() - m_start).count());
		m_profile.totalNanoseconds += elapsed;
		m_profile.maxStepNanoseconds = std::max(m_profile.maxStepNanoseconds, elapsed);
		if (elapsed > 2000000) ++m_profile.stepsOver2ms;
		if (elapsed > 8000000) ++m_profile.stepsOver8ms;
	}
private:
	DiagnosticGcProfile& m_profile;
	GcProfileClock::time_point m_start;
};
#endif

constexpr uint8_t kTableWeakKeys = 1, kTableWeakValues = 2;
constexpr u8 tableRecordKind = static_cast<u8>(ValueTag::Table);
// Dense capture lanes use four bytes each, and Table entries use at least
// one Value word plus a tag. At most 2^20 words fit in the RAM bank.
constexpr u32 TRACE_CURSOR_BITS = 20u;
constexpr u32 TRACE_CURSOR_MASK = (1u << TRACE_CURSOR_BITS) - 1u;
// A root cursor addresses a bank, not a lane inside a heap record.
constexpr u32 ROOT_CURSOR_BITS = 28;
constexpr u32 ROOT_CURSOR_MASK = (1u << ROOT_CURSOR_BITS) - 1u;
static_assert(static_cast<u32>(GcRootBank::End) < (1u << (32 - ROOT_CURSOR_BITS)));
constexpr u32 TABLE_MODE_PENDING = 4u << TRACE_CURSOR_BITS;
constexpr u8 EPHEMERON_MARKED = 1u, EPHEMERON_UNRESOLVED = 2u;
enum class ThreadTraceStage : u32 { Protected, Values, Clear };
}
bool GcHeap::markValue(Value v, u32 queue) {
	switch (valueTag(v)) {
		case ValueTag::Thread:
			return markThread(valuePayload(v), queue);
		case ValueTag::Table:
			return markTable(valuePayload(v), queue);
		case ValueTag::Closure:
			return markClosure(valuePayload(v), queue);
		case ValueTag::Buffer:
			if (markColor(valuePayload(v)) == white()) { color(valuePayload(v), 3u); return true; }
			return false;
		case ValueTag::String:
			markString(asStringId(v));
			return false;
		default:
			return false;
	}
}

void GcHeap::enqueue(u32 address, u32 link, u32 queue) {
	memory.writeRamRecordWord(address + link, memory.readRamRecordWord(m_controlOffset + queue));
	color(address, 2);
	memory.writeRamRecordWord(m_controlOffset + queue, address);
}

void GcHeap::creditBarrierMarks() {
	// String marks executed by the mutator must not carry host-only work
	// across a save or rewind boundary.
	if (const auto work = m_stringPool.takeMarkWork()) accountEpochWork(work);
}

void GcHeap::writeRoot(Value reference) {
	const auto current = phase();
	if (current < GcPhase::Mark || current > GcPhase::Atomic) return;
	if (valueTag(reference) == ValueTag::String) {
		markString(asStringId(reference));
		creditBarrierMarks();
		return;
	}
	// Atomic is pending until grant admission detaches the dirty list.
	markValue(reference, current == GcPhase::Atomic ? GC_CHANGED_HEAD : GC_TRACE_HEAD);
}

void GcHeap::writeBlackTableValue(u32 table, Value value, Value key) {
	if (phase() == GcPhase::MarkAgain && TableRecord(*this, table).metatableAddress() == 0u) {
		if (!isNil(key)) markValue(key);
		markValue(value);
		creditBarrierMarks();
	} else {
		enqueue(table, GC_RECORD_LINK, GC_CHANGED_HEAD);
	}
}

void GcHeap::writeTableEntry(u32 table, Value key, Value value) {
	if ((!valueTagHasGcEdge(valueTag(key)) && !valueTagHasGcEdge(valueTag(value))) || markColor(table) != 3u)
		return;
	writeBlackTableValue(table, value, key);
}

void GcHeap::writeBlackClosedValue(u32 cell, Value value) {
	if (phase() == GcPhase::MarkAgain) {
		markValue(value);
		creditBarrierMarks();
	} else {
		enqueue(cell, UPVALUE_NEXT, GC_CHANGED_HEAD);
	}
}

void GcHeap::tableEntriesMoved(u32 address) {
	const u32 table = memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD);
	if (table != address && memory.readRamRecordWord(m_controlOffset + GC_MODE_META) != address) return;
	// An unvisited entry may now be behind the cursor. Revisit the record in
	// the next pass rather than retrying it indefinitely under the mutator.
	memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, 0u, 0u);
	memory.writeRamRecordWord(m_controlOffset + GC_MODE_META, 0u);
	if (markColor(table) == 3u) enqueue(table, GC_RECORD_LINK, GC_CHANGED_HEAD);
}

void GcHeap::publishObject(u32 address) {
	const u32 head = m_controlOffset + GC_OBJECTS;
	const u32 link = address - GC_OBJECT_LINK_BEFORE;
	memory.writeRamRecordWord(link, memory.readRamRecordWord(head));
	// A new object is already current-white. Keep an untouched sweep
	// frontier on the old list rather than making it revisit new births.
	const u32 sweep = m_controlOffset + GC_SWEEP_LINK;
	if (memory.readRamRecordWord(sweep) == head) memory.writeRamRecordWord(sweep, link);
	memory.writeRamRecordPair(head, address, memory.readRamRecordWord(head + sizeof(u32)) + 1u);
}

void GcHeap::visitObjectRecords(void* context, ObjectVisitor visit) const {
	for (u32 address = memory.readRamRecordWord(m_controlOffset + GC_OBJECTS); address != 0u;
		address = memory.readRamRecordWord(address - GC_OBJECT_LINK_BEFORE)) {
		visit(context, address);
	}
}

u32 GcHeap::objectRecordAddress(u32 address, u8 kind) const {
	const u32 offset = address & GC_RECORD_MASK;
	return memory.readRamRecordByte(offset) == kind
		&& arena.issuedObjectStart(offset - GC_OBJECT_PREFIX) ? RAM_BASE + offset : 0u;
}

bool GcHeap::markRecord(u32 address, u8 kind, u32 queue) {
	const u32 offset = address & GC_RECORD_MASK;
	const u32 header = memory.readRamRecordWord(offset);
	if (static_cast<u8>(header) != kind || static_cast<u8>(header >> 8u) != white()) return false;
	if (!arena.issuedObjectStart(offset - GC_OBJECT_PREFIX)) return false;
	enqueue(RAM_BASE + offset, GC_RECORD_LINK, queue);
	return true;
}

u32 GcHeap::threadRecordAddress(u32 address) const {
	return objectRecordAddress(address, THREAD_RECORD_KIND);
}

bool GcHeap::markThread(u32 address, u32 queue) {
	return markRecord(address, THREAD_RECORD_KIND, queue);
}

u32 GcHeap::closureRecordAddress(u32 address) const {
	return objectRecordAddress(address, static_cast<u8>(ValueTag::Closure));
}

bool GcHeap::markClosure(u32 address, u32 queue) {
	return markRecord(address, static_cast<u8>(ValueTag::Closure), queue);
}

u32 GcHeap::tableRecordAddress(u32 address) const {
	return objectRecordAddress(address, tableRecordKind);
}

u32 GcHeap::cellRecordAddress(u32 address) const {
	return objectRecordAddress(address, UPVALUE_RECORD_KIND);
}

bool GcHeap::markTable(u32 address, u32 queue) {
	return markRecord(address, tableRecordKind, queue);
}

size_t GcHeap::markCell(u32 cell) {
	if (cell == 0u || markColor(cell) != white()) return 0;
	color(cell, 3);
	markValue(Upvalue::load(memory, cell));
	return UPVALUE_RECORD_BYTES / sizeof(u32);
}

size_t GcHeap::allocationBytes(u32 threadAddress) const {
	const auto layout = ThreadRecord::storageLayout(memory, threadAddress);
	return arena.allocationBytes(threadAddress - GC_OBJECT_PREFIX)
		+ arena.allocationBytes(layout.block)
		+ (layout.protectedBlock != 0u ? arena.allocationBytes(layout.protectedBlock) : 0u);
}
size_t GcHeap::trace(u32 address, bool atomic, size_t limit) {
	const u8 kind = memory.readRamRecordByte(address);
	// Only closed cells use their former open-list link for a barrier.
	const u32 link = kind == UPVALUE_RECORD_KIND ? UPVALUE_NEXT : GC_RECORD_LINK;
	const u32 next = memory.readRamRecordWord(address + link);
	prefetchGrayAhead(next);
	memory.writeRamRecordWord(m_controlOffset + GC_TRACE_HEAD, next);
	color(address, 3);
	if (kind == tableRecordKind) return traceTable(address, limit);
	if (kind == UPVALUE_RECORD_KIND) {
		markValue(Upvalue::load(memory, address));
		return UPVALUE_RECORD_BYTES / sizeof(u32);
	}
	if (kind == static_cast<u8>(ValueTag::Closure)) {
		const u32 count = ClosureRecord::captureCount(memory, address);
		// A capture word can discover a cell and one String.
		if (3u + (2u + UPVALUE_RECORD_BYTES / sizeof(u32)) * count > limit) return traceCaptures(address, 0u, count, 3u, limit);
		size_t work = 3u + count;
		for (u32 index = 0; index < count; ++index)
			work += markCell(ClosureRecord::captureAddress(memory, address, index));
		return work;
	}
	return traceThread(address, atomic, limit, 0u, false);
}

size_t GcHeap::traceThread(u32 address, bool atomic, size_t limit, u32 cursor, bool resumed) {
	size_t work = 0;
	if (!resumed) {
		if (!atomic) enqueue(address, GC_RECORD_LINK, GC_CHANGED_HEAD);
		else if (ThreadRecord::read(memory, address, ThreadField::OpenHead)) trackOpenThread(address);
		markThread(ThreadRecord::read(memory, address, ThreadField::Resumer));
		markValue(ThreadRecord::entry(memory, address));
		markValue(ThreadRecord::error(memory, address));
		work = THREAD_HEAP_BYTES / sizeof(u32) + m_stringPool.takeMarkWork();
	}
	const auto layout = ThreadRecord::storageLayout(memory, address);
	auto stage = static_cast<ThreadTraceStage>(cursor >> TRACE_CURSOR_BITS);
	u32 next = cursor & TRACE_CURSOR_MASK;
	bool complete = false;
	// Rebind logical indices every time. The frame and value allocations can
	// move between grants, but neither a span nor a frame pointer is saved.
	// No frame stage: a frame's function is the closure in its frame slot,
	// which the Values stage marks with every other slot (LuaJIT's two-slot
	// layout likewise marks no function from its frame walk, lj_gc.c
	// gc_traverse_frames).
	if (stage == ThreadTraceStage::Protected) {
		const u32 depth = ThreadRecord::count(memory, address, ThreadField::ProtectedDepth);
		while (next < depth && work < limit) {
			const u32 continuation = layout.protectedAddress(next++);
			const u32 flags = memory.readRamRecordWord(continuation + static_cast<u32>(ProtectedField::Flags));
			markValue(valueFromTag(static_cast<ValueTag>(flags >> PROTECTED_VALUE_TAG_SHIFT),
				memory.readRamRecordWord(continuation + static_cast<u32>(ProtectedField::ValueWord))));
			work += PROTECTED_CALL_BYTES / sizeof(u32);
		}
		if (next >= depth) { stage = ThreadTraceStage::Values; next = 0u; }
	}
	if (stage == ThreadTraceStage::Values) {
		u32 liveTop = ThreadRecord::openSlotTop(memory, address);
		if (ThreadRecord::read(memory, address, ThreadField::Base)) {
			// The stack is scanned to the running frame's end, StackTop, as
			// LuaJIT scans to th->top (lj_gc.c gc_traverse_thread) and PUC
			// Lua to ci->top. MULTRES (call_state.h) is not a live extent,
			// so the interpreter keeps no per-store extent. Safe
			// because the atomic pass below clears every slot above this
			// extent: a slot always holds a live value or nil, never a
			// reference to a swept object. A dead value in an unused register
			// survives until it is overwritten or its frame exits.
			liveTop = std::max(liveTop, ThreadRecord::read(memory, address, ThreadField::StackTop));
		}
		auto slots = layout.slots(memory);
		while (next < liveTop && work < limit) {
			// One five-byte slot costs at most two storage words and one String mark.
			const u32 stop = next + static_cast<u32>(std::min<size_t>(liveTop - next, std::max(size_t{1}, (limit - work) / 3u)));
			const u32 words = ceilDiv4(static_cast<int>(stop * THREAD_STACK_SLOT_BYTES))
				- ceilDiv4(static_cast<int>(next * THREAD_STACK_SLOT_BYTES));
			while (next < stop) markValue(slots.get(next++));
			work += words + m_stringPool.takeMarkWork();
		}
		if (next >= liveTop) {
			// Only the final pass has the stable complete open-capture frontier.
			if (atomic) {
				stage = ThreadTraceStage::Clear;
				next = liveTop;
			} else complete = true;
		}
	}
	if (stage == ThreadTraceStage::Clear) {
		while (next < layout.valueCapacity && work < limit) {
			const u32 stop = next + static_cast<u32>(std::min<size_t>(layout.valueCapacity - next,
				std::max(size_t{1}, (limit - work) / 2u)));
			layout.slots(memory).clear(next, stop - next);
			work += ceilDiv4(static_cast<int>(stop * THREAD_STACK_SLOT_BYTES))
				- ceilDiv4(static_cast<int>(next * THREAD_STACK_SLOT_BYTES));
			next = stop;
		}
		complete = next >= layout.valueCapacity;
	}
	if (complete) {
		if (resumed) {
			memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, 0u, 0u);
		}
		return work;
	}
	memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, address, (static_cast<u32>(stage) << TRACE_CURSOR_BITS) | next);
	return work;
}

size_t GcHeap::traceCaptures(u32 closure, u32 next, u32 count, size_t work, size_t limit) {
	while (next < count && work < limit) {
		work += 1u + markCell(ClosureRecord::captureAddress(memory, closure, next++));
		work += m_stringPool.takeMarkWork();
	}
	// The capture lanes do not move after construction. The saved position
	// and the queued edges share the same RAM snapshot as the values.
	memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD,
		next < count ? closure : 0u, next < count ? next : 0u);
	return work;
}

size_t GcHeap::resumeTrace(u32 record, bool atomic, size_t limit) {
	const u32 cursor = memory.readRamRecordWord(m_controlOffset + GC_TRACE_CURSOR);
	switch (memory.readRamRecordByte(record)) {
	case tableRecordKind: {
		if ((cursor & ~TRACE_CURSOR_MASK) == TABLE_MODE_PENDING) return traceTable(record, limit, cursor & TRACE_CURSOR_MASK);
		const TableRecord table(*this, record);
		return traceTableEntries(table, static_cast<u8>(cursor >> TRACE_CURSOR_BITS),
			cursor & TRACE_CURSOR_MASK, 0u, limit);
	}
	case THREAD_RECORD_KIND:
		return traceThread(record, atomic, limit, cursor, true);
	default:
		return traceCaptures(record, cursor, ClosureRecord::captureCount(memory, record), 0u, limit);
	}
}

// The gray list threads through the records it queues, and a table's nodes and
// the records they name are further loads behind each pop. On a live set
// larger than the host cache that serial memory latency is the cost of a mark
// pass, not the marking. While one record is traced, start the loads of the
// next pops: the edge targets of the next record, and the nodes and successor
// of the one after it. This reads no state the trace would not read and
// writes none, so the mark order and every observation stay the same. The
// TypeScript collector has no counterpart: its host exposes no prefetch.
void GcHeap::prefetchGrayAhead(u32 address) {
#if defined(__GNUC__) || defined(__clang__)
	constexpr u32 EDGE_NODES = 8;
	const u8* ram = memory.ramData();
	const u32 next = address & GC_RECORD_MASK;
	const u8* nextRecord = ram + next;
	// Only a Table carries its gray link at GC_RECORD_LINK with nodes behind it.
	if (next == 0u || nextRecord[0] != tableRecordKind) return;
	const TableRecord nextTable(*this, RAM_BASE + next);
	const u8* nodes = ram + (nextTable.hashAddress() & RAM_RECORD_WORD_MASK);
	const u32 slots = std::min(nextTable.hashSlots(), EDGE_NODES);
	for (u32 slot = 0; slot < slots; ++slot) {
		const u8* node = nodes + slot * HASH_NODE_BYTES;
		const auto tag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::ValueTag)]);
		if (valueTagHasGcEdge(tag) && tag != ValueTag::String)
			__builtin_prefetch(ram + (readLE32(node + static_cast<u32>(HashNodeField::ValueWord)) & GC_RECORD_MASK));
	}
	const u32 second = readLE32(nextRecord + GC_RECORD_LINK) & GC_RECORD_MASK;
	const u8* secondRecord = ram + second;
	if (second == 0u || secondRecord[0] != tableRecordKind) return;
	const u8* secondNodes = ram + (TableRecord(*this, RAM_BASE + second).hashAddress() & RAM_RECORD_WORD_MASK);
	__builtin_prefetch(secondNodes);
	__builtin_prefetch(secondNodes + 4u * HASH_NODE_BYTES - 1u);
	__builtin_prefetch(ram + (readLE32(secondRecord + GC_RECORD_LINK) & GC_RECORD_MASK));
#else
	(void)address;
#endif
}

size_t GcHeap::traceQuantum(bool atomic, size_t limit, size_t work) {
	if (const u32 record = memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD)) {
		work += resumeTrace(record, atomic, limit - work);
		if (memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD) != 0u) return work;
	}
	while (work < limit) {
		const u32 address = memory.readRamRecordWord(m_controlOffset + GC_TRACE_HEAD);
		if (!address) break;
		work += trace(address, atomic, limit - work);
		work += m_stringPool.takeMarkWork();
	}
	return work;
}

size_t GcHeap::traceTable(u32 address, size_t limit, i32 modeNode) {
	const TableRecord table(*this, address);
	const u32 meta = table.metatableAddress();
	const bool resumingMode = modeNode >= 0;
	size_t work = resumingMode ? 0u : TableRecord::HEADER_BYTES / sizeof(u32);
	u8 weakMode = 0;
	if (meta) {
		const TableRecord metatable(*this, meta);
		const bool sameProbe = resumingMode && memory.readRamRecordWord(m_controlOffset + GC_MODE_META) == meta;
		if (!sameProbe) markTable(meta);
		auto probe = sameProbe ? TableStringProbe{modeNode} : metatable.beginStringProbe(MODE_KEY);
		work += metatable.advanceStringProbe(MODE_KEY, probe, work < limit ? limit - work : 0u);
		if (probe.node >= 0) {
			memory.writeRamRecordWord(m_controlOffset + GC_MODE_META, meta);
			memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, address, TABLE_MODE_PENDING | static_cast<u32>(probe.node));
			return work;
		}
		if (valueIsString(probe.value)) {
			// Lua 5.5 defines k, v and kv. No mode text needs a saved cursor.
			for (char c : m_stringPool.bytes(asStringId(probe.value)).substr(0, 2)) {
				if (c == 'k') weakMode |= kTableWeakKeys;
				else if (c == 'v') weakMode |= kTableWeakValues;
			}
		}
	}
	if (resumingMode) memory.writeRamRecordWord(m_controlOffset + GC_MODE_META, 0u);
	if (weakMode != 0u) {
		// A popped record owns its link. A barrier during a suspended mode
		// probe may already have put it on the next pass.
		if (phase() != GcPhase::Atomic) {
			if (markColor(address) == 3u) enqueue(address, GC_RECORD_LINK, GC_CHANGED_HEAD);
		} else if (weakMode == kTableWeakKeys) {
			// Trace the strong array now. Only the hash depends on key reachability.
			enqueue(address, GC_RECORD_LINK, GC_EPHEMERON_HEAD);
			const u32 array = table.arrayCapacity();
			traceTableEdges(table, 0u, 0u, array);
			if (resumingMode) memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, 0u, 0u);
			return work + array;
		} else enqueue(address, GC_RECORD_LINK, GC_WEAK_VALUES);
	}
	if (weakMode == (kTableWeakKeys | kTableWeakValues)) {
		if (resumingMode) memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, 0u, 0u);
		return work;
	}
	// Weak array values have no key edge. The final weak pass owns their visits.
	const bool weakValues = (weakMode & kTableWeakValues) != 0u;
	const u32 first = weakValues ? table.arrayCapacity() : 0u;
	const size_t slots = weakValues ? 2u * table.hashSlots() : table.scanSlots();
	if (resumingMode || work + slots * 2 > limit) return traceTableEntries(table, weakMode, first, work, limit);
	traceTableEdges(table, weakMode, first);
	return work + slots;
}

void GcHeap::traceTableEdges(const TableRecord& table, u8 mode, u32 first, u32 end) {
	const bool values = mode != kTableWeakValues;
	const u32 array = table.arrayCapacity(), hash = table.hashSlots();
	const auto elements = table.values(array);
	// A wide array names records in slot order: start each header load ahead.
	constexpr u32 ARRAY_PREFETCH_SLOTS = 8;
	if (values) for (u32 slot = first; slot < std::min(array, end); ++slot) {
#if defined(__GNUC__) || defined(__clang__)
		if (slot + ARRAY_PREFETCH_SLOTS < array)
			__builtin_prefetch(memory.ramData() + (valuePayload(elements[slot + ARRAY_PREFETCH_SLOTS]) & GC_RECORD_MASK));
#endif
		if (valueTagHasGcEdge(valueTag(elements[slot]))) markValue(elements[slot]);
	}
	const u8* nodes = memory.ramData() + (table.hashAddress() & RAM_RECORD_WORD_MASK);
	const u32 start = std::max(first, array), last = std::min(array + hash, end);
	if (mode == kTableWeakKeys) {
		if (start < last) traceEphemeronNodes(table, start - array, last - array, false);
		return;
	}
	for (u32 slot = start; slot < last; ++slot) {
		const u8* node = nodes + ((slot - array) * HASH_NODE_BYTES);
		const auto tag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::ValueTag)]);
		if (tag == ValueTag::Nil) continue;
		const auto keyTag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::KeyTag)]);
		if (valueTagHasGcEdge(keyTag))
			markValue(valueFromTag(keyTag, readLE32(node + static_cast<u32>(HashNodeField::KeyWord))));
		if (values && valueTagHasGcEdge(tag))
			markValue(valueFromTag(tag, readLE32(node + static_cast<u32>(HashNodeField::ValueWord))));
	}
}

size_t GcHeap::traceTableEntries(const TableRecord& table, u8 mode, u32 next, size_t work, size_t limit) {
	const u32 array = table.arrayCapacity(), end = static_cast<u32>(table.storedSlotCount());
	while (next < end && work < limit) {
		const bool arrayEntry = next < array;
		const u32 entryWords = arrayEntry ? 1u : 2u;
		const size_t worst = 2u * entryWords; // at most one String mark per Value
		const u32 span = static_cast<u32>(std::max(size_t{1}, (limit - work) / worst));
		const u32 stop = std::min(arrayEntry ? array : end, next + span);
		traceTableEdges(table, mode, next, stop);
		work += (stop - next) * entryWords + m_stringPool.takeMarkWork();
		next = stop;
	}
	memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, next < end ? table.address() : 0u,
		next < end ? (u32{mode} << TRACE_CURSOR_BITS) | next : 0u);
	return work;
}

u8 GcHeap::traceEphemeronNodes(const TableRecord& table, u32 first, u32 end, bool reverse) {
	const u8* nodes = memory.ramData() + (table.hashAddress() & RAM_RECORD_WORD_MASK);
	u8 result = 0;
	for (u32 i = first; i < end; ++i) {
		const u32 slot = reverse ? end - 1u - i : i;
		const u8* node = nodes + slot * HASH_NODE_BYTES;
		const auto tag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::ValueTag)]);
		if (!valueTagHasGcEdge(tag)) continue;
		const auto keyTag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::KeyTag)]);
		const Value key = valueFromTag(keyTag, readLE32(node + static_cast<u32>(HashNodeField::KeyWord)));
		const Value value = valueFromTag(tag, readLE32(node + static_cast<u32>(HashNodeField::ValueWord)));
		if (!mayClear(key)) {
			if (markValue(value)) result |= EPHEMERON_MARKED;
		} else if (tag != ValueTag::String && !isAlive(valuePayload(value))) result |= EPHEMERON_UNRESOLVED;
	}
	return result;
}

// Lua 5.5 convergeephemerons. Each table is on exactly one chain: pending
// another pass or ready for clearing. New weak tables join the next pass.
size_t GcHeap::convergeEphemerons() {
	size_t work = 0;
	bool reverse = false;
	const u32 head = m_controlOffset + GC_EPHEMERON_HEAD;
	while (u32 address = memory.readRamRecordWord(head)) {
		memory.writeRamRecordWord(head, 0u);
		bool marked = false;
		do {
			const u32 next = memory.readRamRecordWord(address + GC_RECORD_LINK);
			const TableRecord table(*this, address);
			const u32 slots = table.hashSlots();
			const u8 result = traceEphemeronNodes(table, 0u, slots, reverse);
			work += 1u + 2u * slots + m_stringPool.takeMarkWork();
			enqueue(address, GC_RECORD_LINK, result & EPHEMERON_UNRESOLVED ? GC_EPHEMERON_HEAD : GC_WEAK_KEYS);
			if (result & EPHEMERON_MARKED) {
				marked = true;
				work += drainGray();
			}
			address = next;
		} while (address);
		if (!marked) break;
		reverse = !reverse;
	}
	return work;
}

size_t GcHeap::traceRootBanks(size_t limit, size_t work) {
	const u32 cursor = memory.readRamRecordWord(m_controlOffset + GC_ROOT_CURSOR);
	u32 kind = cursor >> ROOT_CURSOR_BITS;
	size_t next = cursor & ROOT_CURSOR_MASK;
	for (; kind < static_cast<u32>(GcRootBank::End); ++kind, next = 0u) {
		const auto bank = static_cast<GcRootBank>(kind);
		const size_t end = m_cpu.rootBankSlots(bank);
		const bool globals = bank <= GcRootBank::Globals;
		const size_t words = globals ? 3u : 1u, worst = words + (globals ? 2u : 1u);
		while (next < end) {
			if (work >= limit) {
				memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, (kind << ROOT_CURSOR_BITS) | static_cast<u32>(next));
				return work;
			}
			const size_t count = std::min(end - next, std::max(size_t{1}, (limit - work) / worst));
			m_cpu.markRootBank(*this, bank, next, next + count);
			work += count * words + m_stringPool.takeMarkWork();
			next += count;
		}
	}
	memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, 0u);
	m_cpu.markRootThreads(*this);
	return work;
}

// Threads, weak tables and barriered owners are already gray. Detach in
// constant time. Global banks have insertion barriers; completion does not.
void GcHeap::beginRemark() {
	memory.writeRamRecordPair(m_controlOffset + GC_TRACE_HEAD, memory.readRamRecordWord(m_controlOffset + GC_CHANGED_HEAD), 0u);
	memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, static_cast<u32>(GcRootBank::Completion) << ROOT_CURSOR_BITS);
}

size_t GcHeap::drainGray() {
	size_t work = 0;
	while (memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD) || memory.readRamRecordWord(m_controlOffset + GC_TRACE_HEAD))
		work += traceQuantum(true, GC_STEP_WORDS, 0u);
	return work;
}

size_t GcHeap::finishFinalMark(Value root0, Value root1, Value root2) {
	if (!finalMarkPending()) return 0u;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	auto& profile = m_cpu.m_diagnosticGcProfile;
	GcStepMeasurement total(profile);
	GcPhaseMeasurement atomicTime(profile.atomicNanoseconds);
#endif
	// The mutator cannot run or snapshot inside atomic. Only incremental
	// tracing needs a saved cursor; final-pass control is ordinary stack state.
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	GcPhaseMeasurement measure(profile.rootsNanoseconds);
#endif
	beginRemark();
	m_cpu.markScopedRoots(*this);
	m_stringPool.markLocalRoots();
	markValue(root0); markValue(root1); markValue(root2);
	size_t work = m_stringPool.takeMarkWork();
	do { work += traceRootBanks(GC_STEP_WORDS, 0u); } while (memory.readRamRecordWord(m_controlOffset + GC_ROOT_CURSOR));
	work += remarkOpenValues();
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	measure.phase(profile.traceNanoseconds);
#endif
	work += drainGray();
	work += convergeEphemerons();
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	measure.phase(profile.weakNanoseconds);
#endif
	work += clearWeak(GC_WEAK_VALUES);
	work += clearWeak(GC_WEAK_KEYS);
	work += clearWeak(GC_EPHEMERON_HEAD);
	memory.writeRamRecordByte(m_controlOffset + 1u, white() ^ 1u);
	memory.writeRamRecordWord(m_controlOffset + GC_SWEEP_LINK, m_controlOffset + GC_OBJECTS);
	memory.writeRamRecordWord(m_controlOffset + GC_LIVE_ESTIMATE, static_cast<u32>(budget.usedBytes()));
	// Reclamation makes the room it would be priced against: charge it per
	// allocated byte at the assist rate (lj_gc_step), so the sweep finishes
	// within a small growth instead of across the remaining room.
	const u32 estimate = memory.readRamRecordWord(m_controlOffset + GC_OBJECT_COUNT) + m_stringPool.estimateSweepWork();
	beginPaceCredit(estimate, std::max(std::min(arena.unoccupiedBytes(), estimate * GC_WORK_CREDIT_BYTES), 1u));
	setPhase(GcPhase::Sweep);
	return accountEpochWork(work);
}

// Weak list, as in Lua 5.5's twups. These links never mark the thread.
void GcHeap::trackOpenThread(u32 address) {
	const u32 link = address + static_cast<u32>(ThreadField::OpenThreadsNext);
	if (memory.readRamRecordWord(link) != address) return;
	const u32 head = m_controlOffset + GC_OPEN_THREADS;
	memory.writeRamRecordWord(link, memory.readRamRecordWord(head));
	memory.writeRamRecordWord(head, address);
}

size_t GcHeap::remarkOpenValues() {
	u32 link = m_controlOffset + GC_OPEN_THREADS;
	size_t work = 0;
	while (const u32 thread = memory.readRamRecordWord(link)) {
		const u32 next = thread + static_cast<u32>(ThreadField::OpenThreadsNext);
		u32 cell = ThreadRecord::read(memory, thread, ThreadField::OpenHead);
		++work;
		if (cell && isAlive(thread)) { link = next; continue; } // Its stack is remarked.
		memory.writeRamRecordWord(link, memory.readRamRecordWord(next));
		memory.writeRamRecordWord(next, thread);
		while (cell) {
			if (isAlive(cell)) markValue(Upvalue::load(memory, cell));
			cell = memory.readRamRecordWord(cell + UPVALUE_NEXT);
			++work;
		}
	}
	return work + m_stringPool.takeMarkWork();
}

size_t GcHeap::clearWeak(u32 queue) {
	const u32 head = m_controlOffset + queue;
	u32 address = memory.readRamRecordWord(head);
	size_t work = 0;
	if (address) memory.writeRamRecordWord(head, 0u);
	while (address) {
		TableRecord table(*this, address);
		const u32 first = queue == GC_WEAK_VALUES ? 0u : table.arrayCapacity();
		table.clearWeakEntries(first, static_cast<u32>(table.storedSlotCount()));
		work += 1u + table.scanSlots() - first + m_stringPool.takeMarkWork();
		address = memory.readRamRecordWord(address + GC_RECORD_LINK);
	}
	return work;
}

size_t GcHeap::sweepObjects(size_t allowance, u32 growingThread, bool compactThreads) {
	const u32 cursor = m_controlOffset + GC_SWEEP_LINK;
	u32 link = memory.readRamRecordWord(cursor);
	if (link == 0u) return 0;
	u32 address = memory.readRamRecordWord(link);
	const u8 currentWhite = white();
	size_t work = 0;
	u32 removed = 0;
	while (address != 0u && work < allowance) {
		// The cursor names the link to the next unvisited object. Unlink
		// garbage before freeing it, so the cursor always remains live.
		const u32 nextLink = address - GC_OBJECT_LINK_BEFORE;
		const u32 next = memory.readRamRecordWord(nextLink);
		const u32 header = memory.readRamRecordWord(address);
		const bool garbage = static_cast<u8>(header >> 8u) == (currentWhite ^ 1u);
		if (garbage) {
			memory.writeRamRecordWord(link, next);
			++removed;
		} else link = nextLink;
		work += sweepRecord(address, header, garbage, currentWhite, growingThread, compactThreads);
		address = next;
	}
	if (removed != 0u) {
		const u32 count = m_controlOffset + GC_OBJECT_COUNT;
		memory.writeRamRecordWord(count, memory.readRamRecordWord(count) - removed);
	}
	memory.writeRamRecordWord(cursor, address != 0u ? link : 0u);
	return work;
}

size_t GcHeap::sweepRecord(u32 address, u32 header, bool garbage, u8 currentWhite, u32 growingThread, bool compactThreads) {
	const u8 kind = static_cast<u8>(header);
	// A cell is born after its thread. The newest-first census visits it before the stack can be freed.
	if (!garbage) color(address, currentWhite);
	if (kind == UPVALUE_RECORD_KIND && (header & (u32(UPVALUE_OPEN) << (8 * UPVALUE_FLAGS)))) {
		if (garbage) Upvalue::unlinkOpen(memory, address);
		else if (markColor(memory.readRamRecordWord(address + UPVALUE_OWNER)) == (currentWhite ^ 1u)) {
			Upvalue::unlinkOpen(memory, address);
			Upvalue::close(*this, address);
		}
	}
	if (!garbage) {
		if (kind != THREAD_RECORD_KIND || !compactThreads || address == growingThread) return 1;
		const auto layout = ThreadRecord::storageLayout(memory, address);
		const u32 retained = ThreadRecord::shrinkStack(*this, address, layout,
			{&m_cpu, [](const void* cpu, Value function) { return static_cast<const CPU*>(cpu)->functionValueRegisterCapacity(function); }});
		if (retained != 0u) m_cpu.rebindRelocatedThread(address);
		return 1 + 2 * ceilDiv4(retained);
	}
	if (kind == static_cast<u8>(ValueTag::Buffer)) {
		JoinBuffer::release(*this, address);
		budget.releaseObject(address, JoinBuffer::HeaderBytes);
		return 1;
	}
	if (kind == tableRecordKind) {
		TableRecord(*this, address).freeRecord();
		return 1;
	}
	if (kind != THREAD_RECORD_KIND) {
		const u32 bytes = kind == UPVALUE_RECORD_KIND ? UPVALUE_HEAP_BYTES
			: closureRecordBytes(ClosureRecord::captureCount(memory, address),
				(header & (CLOSURE_LATCHED_PROTOTYPE << (8u * CLOSURE_BINDING_FLAGS))) != 0u);
		budget.releaseObject(address, bytes);
		return 1;
	}
	// Clear any selected execution view before its old record or backing can
	// be reused. View residency does not contribute a root or collector work.
	const auto layout = ThreadRecord::storageLayout(memory, address);
	m_cpu.retireThreadView(address);
	budget.releaseRecord(layout.block, layout.valueBytes());
	if (layout.protectedBlock != 0u) budget.releaseRecord(layout.protectedBlock, layout.protectedBytes());
	budget.releaseObject(address, THREAD_HEAP_BYTES);
	return 1;
}

size_t GcHeap::accountEpochWork(size_t work) {
	const u32 epochWork = memory.readRamRecordWord(m_controlOffset + GC_EPOCH_WORK) + static_cast<u32>(work);
	if (active()) {
		memory.writeRamRecordWord(m_controlOffset + GC_EPOCH_WORK, epochWork);
	} else {
		memory.writeRamRecordPair(m_controlOffset + GC_EPOCH_WORK, 0u, epochWork);
		memory.writeRamRecordWord(m_controlOffset + GC_PHYSICAL_ASSIST, 0u);
	}
	return work;
}


void GcHeap::assistPhysicalPressureAtTick() {
	const u32 occupied = arena.occupiedBytes();
	const u32 previousOccupied = memory.readRamRecordWord(m_controlOffset + GC_PHYSICAL_OCCUPIED_AT_TICK);
	if (occupied != previousOccupied) memory.writeRamRecordWord(m_controlOffset + GC_PHYSICAL_OCCUPIED_AT_TICK, occupied);
	// Grant admission finishes the final mark: it owns atomic work.
	const auto current = phase();
	if (current == GcPhase::Atomic) return;
	if (memory.readRamRecordWord(m_controlOffset + GC_PHYSICAL_ASSIST) == 0u) {
		if (occupied <= previousOccupied) return;
		const u32 demand = occupied - previousOccupied;
		const u32 completed = memory.readRamRecordWord(m_controlOffset + GC_EPOCH_WORK);
		const u32 previous = memory.readRamRecordWord(m_controlOffset + GC_LAST_EPOCH_WORK);
		const u32 remaining = std::max(previous, completed) - completed;
		// Allow the two phase handoffs at atomic entry and exit, plus the
		// next interval's growth. This is an estimate, not a reservation.
		const u64 quanta = remaining / GC_STEP_WORDS + (remaining % GC_STEP_WORDS != 0u) + 3u;
		if (arena.unoccupiedBytes() > demand * quanta) return;
		memory.writeRamRecordWord(m_controlOffset + GC_PHYSICAL_ASSIST, 1u);
	}
	// The interrupt wait lends bandwidth to an existing mark pass, not a new cycle.
	const bool idleMark = (current == GcPhase::Mark || current == GcPhase::MarkAgain) && m_cpu.isHaltedUntilIrq();
	step(valueNil(), valueNil(), valueNil(), 0u, false, idleMark ? 4u * GC_STEP_WORDS : GC_STEP_WORDS);
}

void GcHeap::beginPaceCredit(u32 estimate, u32 runway) {
	// Proportional assists: price real allocation growth from this frontier.
	// The estimated work is due by the time occupancy has grown by the runway.
	const u32 occupied = arena.occupiedBytes();
	memory.writeRamRecordWord(m_controlOffset + GC_PACE_ESTIMATE, estimate);
	memory.writeRamRecordWord(m_controlOffset + GC_PACE_RUNWAY, runway);
	updatePaceCredit(occupied, 0u, estimate, runway);
}

void GcHeap::updatePaceCredit(u32 basis, u32 paid, u32 estimate, u32 runway) {
	// Carry fractional debt until there is a batch worth stepping. Keep the
	// division on the collector, not the ordinary reservation path.
	constexpr u32 minimumBatch = 512;
	const u32 batch = paid < estimate ? std::min(minimumBatch, estimate - paid) : minimumBatch;
	const u64 product = static_cast<u64>(paid + batch) * runway;
	const i64 next = toSignedWord(basis) + static_cast<i64>((product + estimate - 1u) / estimate);
	memory.writeRamRecordWord(m_controlOffset + GC_PACE_BASIS, basis);
	memory.writeRamRecordWord(m_controlOffset + GC_PACE_PAID, paid);
	memory.writeRamRecordWord(m_controlOffset + GC_PACE_PAY_AT, static_cast<u32>(std::clamp<i64>(next, 0, MAIN_RAM_SIZE)));
}


void GcHeap::assistBeforeReservation(size_t requested, Value root0, Value root1, Value root2, u32 growingThread) {
	// Only a published mutator reservation in a paced phase reaches here.
	const size_t occupiedAfterRequest = arena.occupiedBytes() + requested;
	const size_t capacity = arena.capacityBytes();
	if (occupiedAfterRequest < memory.readRamRecordWord(m_controlOffset + GC_PACE_PAY_AT)
		&& occupiedAfterRequest < capacity) return;
	size_t allowance = GC_STEP_WORDS;
	if (occupiedAfterRequest < capacity) {
		const auto growth = static_cast<i64>(occupiedAfterRequest)
			- toSignedWord(memory.readRamRecordWord(m_controlOffset + GC_PACE_BASIS));
		const u64 work = static_cast<u64>(growth) * memory.readRamRecordWord(m_controlOffset + GC_PACE_ESTIMATE);
		const u32 paid = memory.readRamRecordWord(m_controlOffset + GC_PACE_PAID);
		const u32 runway = memory.readRamRecordWord(m_controlOffset + GC_PACE_RUNWAY);
		allowance = std::min<u64>(GC_STEP_WORDS, work / runway - paid);
	}
	step(root0, root1, root2, growingThread, false, allowance);
}

size_t GcHeap::step(Value root0, Value root1, Value root2, u32 growingThread, bool compactThreads, size_t limit) {
	// Only explicit and space-exhausted collection enters a synchronous final pass.
	if (finalMarkPending()) return finishFinalMark(root0, root1, root2);
	const u32 occupied = arena.occupiedBytes();
	const size_t work = stepWork(root0, root1, root2, growingThread, compactThreads, limit);
	if (active()) {
		// Every quantum, whichever assist ran it, pays the current pace,
		// including the first one after a cycle priced its runway.
		// Swept bytes are not a refund of allocation work already paid.
		const u32 basis = memory.readRamRecordWord(m_controlOffset + GC_PACE_BASIS);
		const u32 paid = memory.readRamRecordWord(m_controlOffset + GC_PACE_PAID);
		updatePaceCredit(basis + arena.occupiedBytes() - occupied, paid + static_cast<u32>(work),
			memory.readRamRecordWord(m_controlOffset + GC_PACE_ESTIMATE), memory.readRamRecordWord(m_controlOffset + GC_PACE_RUNWAY));
	}
	return accountEpochWork(work);
}

size_t GcHeap::stepWork(Value root0, Value root1, Value root2, u32 growingThread, bool compactThreads, size_t limit) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	auto& profile = m_cpu.m_diagnosticGcProfile;
	GcStepMeasurement total(profile);
#endif
	size_t work = 0;
	if (phase() <= GcPhase::MarkAgain) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
		GcPhaseMeasurement roots(profile.rootsNanoseconds);
#endif
		if (phase() == GcPhase::Pause) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
			++profile.collections;
#endif
			setPhase(GcPhase::Mark);
			m_stringPool.beginReachabilityEpoch();
			memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, static_cast<u32>(GcRootBank::SystemGlobals) << ROOT_CURSOR_BITS);
			// Pace the whole cycle by the previous one's work, or one unit per
			// occupied word before a cycle has completed. Half of the room
			// stays for growth across the final mark and for reclamation.
			const u32 previous = memory.readRamRecordWord(m_controlOffset + GC_LAST_EPOCH_WORK);
			beginPaceCredit(previous != 0u ? previous : std::max(arena.occupiedBytes() >> 2u, 1u),
				std::max(arena.unoccupiedBytes() >> 1u, 1u));
		}
		if (memory.readRamRecordWord(m_controlOffset + GC_ROOT_CURSOR) != 0u) {
			work += m_stringPool.takeMarkWork();
			if (work < limit) work = traceRootBanks(limit, work);
		}
		markValue(root0); markValue(root1); markValue(root2);
		work += m_stringPool.takeMarkWork();
	}
	while (work < limit && active()) {
		switch (phase()) {
			case GcPhase::Mark:
			case GcPhase::MarkAgain: {
				{
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
					GcPhaseMeasurement traceTime(phase() == GcPhase::Mark ? profile.traceNanoseconds : profile.markAgainNanoseconds);
#endif
					work = traceQuantum(false, limit, work);
				}
				if (work < limit) {
					if (phase() == GcPhase::Mark) {
						beginRemark();
						setPhase(GcPhase::MarkAgain);
						work = traceRootBanks(limit, work);
					} else {
						setPhase(GcPhase::Atomic);
						return work;
					}
				}
				break;
			}
			case GcPhase::Atomic: return work;
			case GcPhase::Sweep: {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
				GcPhaseMeasurement sweepTime(profile.sweepNanoseconds);
#endif
				const size_t used = budget.usedBytes();
				work += sweepObjects(limit - work, growingThread, compactThreads);
				deductSwept(used);
				if (work < limit && memory.readRamRecordWord(m_controlOffset + GC_SWEEP_LINK) == 0u) {
					memory.writeRamRecordWord(m_controlOffset + GC_CHANGED_HEAD, 0u);
					setPhase(GcPhase::Strings);
					m_stringPool.beginSweep();
				}
				break;
			}
			case GcPhase::Strings: {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
				GcPhaseMeasurement strings(profile.stringReclaimNanoseconds);
#endif
				const size_t used = budget.usedBytes();
				work += m_stringPool.sweepStep(limit - work);
				deductSwept(used);
				if (!m_stringPool.sweeping()) {
					setPhase(GcPhase::Pause);
					budget.finishCollection(memory.readRamRecordWord(m_controlOffset + GC_LIVE_ESTIMATE));
				}
				return work;
			}
			case GcPhase::Pause: break;
		}
	}
	return work;
}

// lj_gc.c gc_onestep: a sweep quantum takes what it reclaimed off the
// estimate. The mutator's allocations between quanta never enter it.
void GcHeap::deductSwept(size_t usedBefore) {
	const u32 estimate = m_controlOffset + GC_LIVE_ESTIMATE;
	memory.writeRamRecordWord(estimate, static_cast<u32>(memory.readRamRecordWord(estimate) + budget.usedBytes() - usedBefore));
}

LuaAllocationRecovery GcHeap::recoverAllocation(LuaAllocationRecovery next, Value root0, Value root1, Value root2, u32 growingThread) {
	if (next == LuaAllocationRecovery::Exhausted) throw LuaOutOfMemorySignal{};
	const bool first = next == LuaAllocationRecovery::CurrentOrFresh;
	const bool continueCurrent = first && active();
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	if (first) ++m_cpu.m_diagnosticGcProfile.fullCollections;
#endif
	// Recovery finishes just this epoch, without allocating to shrink live stacks.
	do { step(root0, root1, root2, growingThread, false, GC_STEP_WORDS); } while (active());
	return continueCurrent ? LuaAllocationRecovery::Fresh : LuaAllocationRecovery::Exhausted;
}

void GcHeap::collect(Value root0, Value root1, Value root2, u32 growingThread) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	++m_cpu.m_diagnosticGcProfile.fullCollections;
#endif
	// An explicit/full collection also removes floating garbage from an active cycle.
	while (active()) step(root0, root1, root2, growingThread, true);
	do { step(root0, root1, root2, growingThread, true); } while (active());
}
} // namespace bmsx
