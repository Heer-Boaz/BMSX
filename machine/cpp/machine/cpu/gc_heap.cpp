#include "machine/cpu/gc_heap.h"
#include "machine/cpu/table.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/upvalue.h"
#include "machine/common/numeric.h"
#include "spec/blua32/image_format.h"
#include <algorithm>
#include <limits>
#include <utility>
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
#include <chrono>
#endif

namespace bmsx {

GcHeap::GcHeap(CPU& cpu, LuaHeap& budget, Memory& memory, HeapAllocator& arena, StringPool& strings)
	: budget(budget), memory(memory), arena(arena)
	, indexKey(strings.intern("__index")), newIndexKey(strings.intern("__newindex")), lengthKey(strings.intern("__len"))
	, callKey(strings.intern("__call")), closeKey(strings.intern("__close")), concatKey(strings.intern("__concat")), equalKey(strings.intern("__eq")), lessKey(strings.intern("__lt")), lessEqualKey(strings.intern("__le"))
	, metatableKey(strings.intern("__metatable")), toStringKey(strings.intern("__tostring")), nameKey(strings.intern("__name")), packCountKey(strings.intern("n"))
	, m_cpu(cpu), m_modeKey(strings.intern("__mode")), m_stringPool(strings)
	, m_controlOffset(arena.managementOffset() + HEAP_GC_CONTROL_OFFSET) {}

namespace {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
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
// one Value word plus a tag; both cursors fit one more bit than a gray index.
constexpr u32 TRACE_CURSOR_BITS = GC_GRAY_INDEX_BITS + 1u;
constexpr u32 TRACE_CURSOR_MASK = (1u << TRACE_CURSOR_BITS) - 1u;
// A root cursor addresses a bank, not a lane inside a heap record.
constexpr u32 ROOT_CURSOR_BITS = 28;
constexpr u32 ROOT_CURSOR_MASK = (1u << ROOT_CURSOR_BITS) - 1u;
static_assert(static_cast<u32>(GcRootBank::End) < (1u << (32 - ROOT_CURSOR_BITS)));
constexpr u32 TABLE_MODE_PENDING = 4u << TRACE_CURSOR_BITS;
// Only a retry reverses the hash scan; its cursor is saved by ordinary table tracing.
constexpr u8 kEphemeronReverse = 5;
constexpr u32 EPHEMERON_REVERSE = 1u << GC_GRAY_INDEX_BITS, EPHEMERON_MARKED = EPHEMERON_REVERSE << 1;
enum class ThreadTraceStage : u32 { Frames, Protected, Values, Clear };
}
bool GcHeap::markValue(Value v, u32 queue) {
	switch (valueTag(v)) {
		case ValueTag::Thread:
			return markThread(valuePayload(v), queue);
		case ValueTag::Table:
			return markTable(valuePayload(v), queue);
		case ValueTag::Closure:
			return markClosure(valuePayload(v), queue);
		case ValueTag::BuiltinFunction:
			return false;
		case ValueTag::String:
			markString(asStringId(v));
			return false;
		default:
			return false;
	}
}

void GcHeap::enqueue(u32 address, u32 link, u32 queue) {
	const u32 previous = indexWord(queue);
	const u32 otherBits = link == GC_RECORD_LINK ? memory.readRamRecordWord(address + link) & ~GC_GRAY_INDEX_MASK : 0u;
	const u32 head = (address & GC_RECORD_MASK) >> GC_RECORD_SHIFT;
	memory.writeRamRecordWord(address + link, otherBits | previous);
	color(address, 2);
	memory.writeRamRecordWord(m_controlOffset + queue, head);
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
	const auto stage = current == GcPhase::MarkAgain ? RemarkStage::Roots : remarkStage();
	// While remark is visiting owners, Changed has not yet been detached.
	// A mark in Trace then would be lost at the handoff.
	const bool beforeDetach = stage <= RemarkStage::Weak && (stage != RemarkStage::None || current == GcPhase::Atomic);
	markValue(reference, beforeDetach ? GC_CHANGED_HEAD : GC_TRACE_HEAD);
}

void GcHeap::writeBlackTableValue(u32 table, Value value) {
	if (phase() == GcPhase::MarkAgain && TableRecord(*this, table).metatableAddress() == 0u) {
		markValue(value);
		creditBarrierMarks();
	} else {
		enqueue(table, GC_RECORD_LINK, GC_CHANGED_HEAD);
	}
}

void GcHeap::writeTableEntry(u32 table, Value key, Value value) {
	if ((!valueTagHasGcEdge(valueTag(key)) && !valueTagHasGcEdge(valueTag(value))) || markColor(table) != 3u)
		return;
	if (phase() == GcPhase::MarkAgain && TableRecord(*this, table).metatableAddress() == 0u) {
		markValue(key);
		markValue(value);
		creditBarrierMarks();
	} else {
		enqueue(table, GC_RECORD_LINK, GC_CHANGED_HEAD);
	}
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
	memory.writeRamRecordPair(m_controlOffset + GC_MODE_META, 0u, 0u);
	memory.writeRamRecordWord(m_controlOffset + GC_MODE_REMAINING, 0u);
	if (markColor(table) == 3u) enqueue(table, GC_RECORD_LINK, GC_CHANGED_HEAD);
}

// The regular gray index occupies the low bits of +4. Tables and Threads
// also wire an independent visit link through its high bits and byte 3.
static constexpr u32 VISIT_LINK_LOW_BITS = 32u - GC_GRAY_INDEX_BITS;
static constexpr u8 VISIT_LINK_HIGH_MASK = GC_GRAY_INDEX_MASK >> VISIT_LINK_LOW_BITS;

void GcHeap::setVisitLink(u32 address, u8 meta, u32 index) {
	const u32 gray = memory.readRamRecordWord(address + GC_RECORD_LINK) & GC_GRAY_INDEX_MASK;
	memory.writeRamRecordWord(address + GC_RECORD_LINK, gray | (index << GC_GRAY_INDEX_BITS));
	memory.writeRamRecordByte(address + GC_VISIT_HEADER_BYTE,
		(meta & ~VISIT_LINK_HIGH_MASK) | (index >> VISIT_LINK_LOW_BITS));
}

void GcHeap::appendVisit(u32 list, u32 address, u8 flags) {
	const u8 meta = memory.readRamRecordByte(address + GC_VISIT_HEADER_BYTE);
	if (meta & GC_VISIT_MEMBER) {
		if ((meta & GC_VISIT_WEAK_VALUES) != flags)
			memory.writeRamRecordByte(address + GC_VISIT_HEADER_BYTE, (meta & ~GC_VISIT_WEAK_VALUES) | flags);
		return;
	}
	const u32 index = (address & GC_RECORD_MASK) >> GC_RECORD_SHIFT;
	const u32 tail = indexWord(list + GC_VISIT_TAIL);
	setVisitLink(address, flags | GC_VISIT_MEMBER, 0u);
	if (tail != 0u) {
		const u32 last = tail << GC_RECORD_SHIFT;
		setVisitLink(last, memory.readRamRecordByte(last + GC_VISIT_HEADER_BYTE), index);
	} else {
		memory.writeRamRecordWord(m_controlOffset + list, index);
	}
	memory.writeRamRecordWord(m_controlOffset + list + GC_VISIT_TAIL, index);
	const u32 count = indexWord(list + GC_VISIT_COUNT);
	memory.writeRamRecordWord(m_controlOffset + list + GC_VISIT_COUNT, (count + 1u) & GC_GRAY_INDEX_MASK);
}

template<u8 Kind, bool Drain, class Visitor>
size_t GcHeap::visitList(u32 list, Visitor&& visitor, size_t allowance, RemarkStage stage) {
	const bool resumeWeak = stage == RemarkStage::Weak;
	u32 index = indexWord(resumeWeak ? GC_REMARK_VISIT_INDEX : list);
	u32 remaining = indexWord(resumeWeak ? GC_REMARK_VISIT_STATE : list + GC_VISIT_COUNT);
	size_t visits = 0;
	while (index != 0u && remaining != 0u && visits < allowance) {
		const u32 address = RAM_BASE + (index << GC_RECORD_SHIFT);
		const u8 meta = memory.readRamRecordByte(address + GC_VISIT_HEADER_BYTE);
		// Only the matching, linked record clocks the list port.
		if (!(meta & GC_VISIT_MEMBER)) { index = 0u; break; }
		if constexpr (Kind == tableRecordKind) {
			if (tableRecordAddress(address) != address) { index = 0u; break; }
		} else {
			static_assert(Kind == THREAD_RECORD_KIND);
			if (threadRecordAddress(address) == 0u) { index = 0u; break; }
		}
		--remaining;
		++visits;
		const u32 low = memory.readRamRecordWord(address + GC_RECORD_LINK) >> GC_GRAY_INDEX_BITS;
		index = low | ((meta & VISIT_LINK_HIGH_MASK) << VISIT_LINK_LOW_BITS);
		if constexpr (Drain) setVisitLink(address, meta & ~GC_VISIT_MEMBER, 0u);
		visitor(address, meta);
	}
	if (index == 0u || remaining == 0u) index = remaining = 0u;
	if constexpr (Drain) {
		if (index == 0u) memory.writeRamRecordPair(m_controlOffset + list, 0u, 0u);
		else memory.writeRamRecordWord(m_controlOffset + list, index);
		memory.writeRamRecordWord(m_controlOffset + list + GC_VISIT_COUNT, remaining);
	} else if (resumeWeak) {
		memory.writeRamRecordPair(m_controlOffset + GC_REMARK_VISIT_INDEX,
			index, (static_cast<u32>(stage) << GC_GRAY_INDEX_BITS) | remaining);
	}
	return visits;
}

void GcHeap::requeueVisited(u32 address) {
	if (markColor(address) == 3u) enqueue(address, GC_RECORD_LINK, GC_CHANGED_HEAD);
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
	if (static_cast<u8>(header) != kind || !unmarked(static_cast<u8>(header >> 8u))) return false;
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
	if (cell == 0u || !unmarked(memory.readRamRecordByte(cell + GC_COLOR_OFFSET))) return 0;
	color(cell, 3);
	markValue(Upvalue::load(memory, cell));
	return UPVALUE_RECORD_BYTES / sizeof(u32);
}

size_t GcHeap::allocationBytes(u32 threadAddress) const {
	const auto layout = ThreadRecord::storageLayout(memory, threadAddress);
	return arena.allocationBytes(threadAddress - GC_OBJECT_PREFIX)
		+ arena.allocationBytes(layout.block) + arena.allocationBytes(layout.frameBlock)
		+ (layout.protectedBlock != 0u ? arena.allocationBytes(layout.protectedBlock) : 0u);
}
std::pair<int, size_t> GcHeap::probeTableMode(const TableRecord& table, size_t limit) {
	const u32 address = tableRecordAddress(table.metatableAddress());
	const u32 current = memory.readRamRecordWord(m_controlOffset + GC_MODE_META);
	u32 offset = 0, mode = 0;
	StringId text = 0;
	size_t work = 0;
	if (address != 0u) {
		const i32 node = address == current ? static_cast<i32>(memory.readRamRecordWord(m_controlOffset + GC_MODE_NODE)) : 0;
		if (node < 0) {
			offset = ~static_cast<u32>(node) & ~3u;
			mode = ~static_cast<u32>(node) & 3u;
			text = memory.readRamRecordWord(m_controlOffset + GC_MODE_REMAINING);
		} else {
			const TableRecord meta(*this, address);
			auto probe = address == current
				? TableStringProbe{node, memory.readRamRecordWord(m_controlOffset + GC_MODE_REMAINING)}
				: meta.beginStringProbe(m_modeKey);
			work = meta.advanceStringProbe(m_modeKey, probe, limit);
			if (probe.node >= 0 && probe.remaining != 0u) {
				memory.writeRamRecordPair(m_controlOffset + GC_MODE_META, address, static_cast<u32>(probe.node));
				memory.writeRamRecordWord(m_controlOffset + GC_MODE_REMAINING, probe.remaining);
				return {-1, work};
			}
			if (valueIsString(probe.value)) text = asStringId(probe.value);
		}
	}
	if (text != 0u) {
		const u32 length = static_cast<u32>(m_stringPool.byteLength(text));
		while (offset < length) {
			if (work == limit) {
				// One work word covers four bytes. At a yield the low two offset
				// bits are free for k/v; a negative node selects this continuation.
				memory.writeRamRecordPair(m_controlOffset + GC_MODE_META, address, ~(offset | mode));
				memory.writeRamRecordWord(m_controlOffset + GC_MODE_REMAINING, text);
				return {-1, work};
			}
			++work;
			const u32 end = std::min(length, offset + 4u);
			do {
				const u32 c = m_stringPool.byteAt(text, offset++);
				if (c == 'k') mode |= kTableWeakKeys;
				if (c == 'v') mode |= kTableWeakValues;
				if (c == 0u || mode == (kTableWeakKeys | kTableWeakValues)) { offset = length; break; }
			} while (offset < end);
		}
	}
	if (current != 0u) memory.writeRamRecordWord(m_controlOffset + GC_MODE_META, 0u);
	return {static_cast<int>(mode), work};
}

size_t GcHeap::trace(bool atomic, size_t limit) {
	const u32 index = indexWord(GC_TRACE_HEAD);
	const u32 offset = index << GC_RECORD_SHIFT, address = RAM_BASE + offset;
	const u8 kind = arena.issuedObjectStart(offset - GC_OBJECT_PREFIX) ? memory.readRamRecordByte(address) : 0u;
	const bool table = kind == tableRecordKind;
	const bool cell = kind == UPVALUE_RECORD_KIND && !Upvalue::isOpen(memory, address);
	const bool closure = kind == static_cast<u8>(ValueTag::Closure);
	const bool thread = kind == THREAD_RECORD_KIND;
	// A link is clocked only by a queued record. Consuming its color bounds
	// malformed cycles as well as preventing a duplicate scan.
	if ((!table && !cell && !closure && !thread) || markColor(address) != 2u) {
		memory.writeRamRecordWord(m_controlOffset + GC_TRACE_HEAD, 0u);
		return 0;
	}
	const u32 link = address + (cell ? UPVALUE_NEXT : GC_RECORD_LINK);
	const u32 packed = memory.readRamRecordWord(link);
	memory.writeRamRecordWord(m_controlOffset + GC_TRACE_HEAD, packed & GC_GRAY_INDEX_MASK);
	memory.writeRamRecordWord(link, cell ? 0u : packed & ~GC_GRAY_INDEX_MASK);
	color(address, 3);
	if (table) return traceTable(address, limit);
	if (cell) {
		markValue(Upvalue::load(memory, address));
		return UPVALUE_RECORD_BYTES / sizeof(u32);
	}
	if (closure) {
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
		if (!atomic) appendVisit(GC_THREAD_VISITS, address);
		else if (ThreadRecord::read(memory, address, ThreadField::OpenHead)) trackOpenThread(address);
		markThread(ThreadRecord::read(memory, address, ThreadField::Resumer));
		markClosure(ThreadRecord::read(memory, address, ThreadField::Entry));
		markValue(ThreadRecord::error(memory, address));
		work = THREAD_HEAP_BYTES / sizeof(u32) + m_stringPool.takeMarkWork();
	}
	const auto layout = ThreadRecord::storageLayout(memory, address);
	const u32 depth = ThreadRecord::count(memory, address, ThreadField::FrameDepth);
	auto stage = static_cast<ThreadTraceStage>(cursor >> TRACE_CURSOR_BITS);
	u32 next = cursor & TRACE_CURSOR_MASK;
	bool complete = false;
	// Rebind logical indices every time. The frame and value allocations can
	// move between grants, but neither a span nor a frame pointer is saved.
	if (stage == ThreadTraceStage::Frames) {
		while (next < depth && work < limit) {
			markClosure(memory.readRamRecordWord(layout.frameAddress(next++) + static_cast<u32>(FrameField::Closure)));
			work += FRAME_CONTROL_BYTES / sizeof(u32);
		}
		if (next >= depth) { stage = ThreadTraceStage::Protected; next = 0u; }
	}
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
		if (depth != 0u) {
			const u32 frame = layout.frameAddress(depth - 1u);
			const u32 base = memory.readRamRecordWord(frame + static_cast<u32>(FrameField::StackBase));
			const u32 top = memory.readRamRecordWord(frame + static_cast<u32>(FrameField::Top));
			const u32 capacity = memory.readRamRecordWord(frame + static_cast<u32>(FrameField::StackCapacity));
			liveTop = std::max(liveTop, base + std::min(top, capacity));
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
		if (cursor == TABLE_MODE_PENDING) return traceTable(record, limit, true);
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

size_t GcHeap::traceQuantum(bool atomic, size_t limit, size_t work) {
	if (const u32 record = memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD)) {
		work += resumeTrace(record, atomic, limit - work);
		if (memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD) != 0u) return work;
	}
	while (indexWord(GC_TRACE_HEAD) != 0u && work < limit) {
		work += trace(atomic, limit - work);
		work += m_stringPool.takeMarkWork();
	}
	return work;
}

size_t GcHeap::traceTable(u32 address, size_t limit, bool resumingMode) {
	const TableRecord table(*this, address);
	const u32 meta = table.metatableAddress();
	if (meta != 0u && !resumingMode) markTable(meta);
	size_t work = resumingMode ? 0u : TableRecord::HEADER_BYTES / sizeof(u32);
	int mode = 0;
	if (meta != 0u || resumingMode) {
		const auto [resolved, inspected] = probeTableMode(table, work < limit ? limit - work : 0u);
		mode = resolved;
		work += inspected;
	}
	if (mode < 0) {
		memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, address, TABLE_MODE_PENDING);
		return work;
	}
	const auto weakMode = static_cast<u8>(mode);
	if (weakMode != 0u) appendVisit(GC_WEAK_VISITS, address, weakMode & kTableWeakValues ? GC_VISIT_WEAK_VALUES : 0u);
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
	const u8* arrayWords = memory.ramData() + (table.arrayAddress() & RAM_RECORD_WORD_MASK);
	const u8* arrayTags = arrayWords + 4u * array;
	if (values) for (u32 slot = first; slot < std::min(array, end); ++slot) {
		const auto tag = static_cast<ValueTag>(arrayTags[slot]);
		// Scalars still consume scan work; only reference tags need payloads.
		// The implicit Integer array key never owns a collector edge.
		if (valueTagHasGcEdge(tag)) markValue(valueFromTag(tag, readLE32(arrayWords + slot * 4u)));
	}
	const u8* nodes = memory.ramData() + (table.hashAddress() & RAM_RECORD_WORD_MASK);
	const u32 start = std::max(first, array), last = std::min(array + hash, end);
	if (mode == kTableWeakKeys || mode == kEphemeronReverse) {
		bool unresolved = false;
		for (u32 i = start; i < last; ++i) {
			const u32 slot = mode == kEphemeronReverse ? array + hash - 1u - i : i - array;
			const u8* node = nodes + (slot << HASH_NODE_SHIFT);
			const auto tag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::ValueTag)]);
			if (!valueTagHasGcEdge(tag)) continue;
			const auto keyTag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::KeyTag)]);
			const Value key = valueFromTag(keyTag, readLE32(node + static_cast<u32>(HashNodeField::KeyWord)));
			const Value value = valueFromTag(tag, readLE32(node + static_cast<u32>(HashNodeField::ValueWord)));
			if (!mayClear(key)) markValue(value);
			else if (tag != ValueTag::String && !isAlive(valuePayload(value))) unresolved = true;
		}
		// During atomic the gray link is free once a table has been popped.
		// Its independent weak-visit link remains available for final clearing.
		if (unresolved && phase() == GcPhase::Atomic && markColor(table.address()) == 3u)
			enqueue(table.address(), GC_RECORD_LINK, GC_EPHEMERON_HEAD);
		return;
	}
	for (u32 slot = start; slot < last; ++slot) {
		const u8* node = nodes + ((slot - array) << HASH_NODE_SHIFT);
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

// Lua 5.5 convergeephemerons: propagate newly enabled values, then retry
// only tables that still had a white key -> white value. The mutator is stopped.
size_t GcHeap::convergeEphemerons(size_t work, size_t limit) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	GcPhaseMeasurement traceTime(m_cpu.m_diagnosticGcProfile.traceNanoseconds);
#endif
	u32 pass = memory.readRamRecordWord(m_controlOffset + GC_EPHEMERON_PASS);
	while (work < limit) {
		const u32 record = memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD);
		if (record != 0u) {
			work += resumeTrace(record, true, limit - work);
			if (work >= limit || memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD) != 0u) break;
		}
		if (indexWord(GC_TRACE_HEAD) != 0u) {
			pass |= EPHEMERON_MARKED;
			work = traceQuantum(true, limit, work);
			continue;
		}
		if (!(pass & GC_GRAY_INDEX_MASK)) {
			const u32 pending = indexWord(GC_EPHEMERON_HEAD);
			memory.writeRamRecordWord(m_controlOffset + GC_EPHEMERON_HEAD, 0u);
			if (!pending || !(pass & EPHEMERON_MARKED)) {
				setRemarkStage(RemarkStage::ClearWeak);
				break;
			}
			pass = pending | ((pass ^ EPHEMERON_REVERSE) & EPHEMERON_REVERSE);
		}
		const u32 address = RAM_BASE + ((pass & GC_GRAY_INDEX_MASK) << GC_RECORD_SHIFT);
		pass = (pass & ~GC_GRAY_INDEX_MASK) | (memory.readRamRecordWord(address + GC_RECORD_LINK) & GC_GRAY_INDEX_MASK);
		color(address, 3);
		const TableRecord table(*this, address);
		work = traceTableEntries(table, pass & EPHEMERON_REVERSE ? kEphemeronReverse : kTableWeakKeys,
			table.arrayCapacity(), work + 1, limit);
	}
	memory.writeRamRecordWord(m_controlOffset + GC_EPHEMERON_PASS, pass);
	return work;
}

size_t GcHeap::traceRootBanks(size_t limit, size_t work) {
	const u32 cursor = memory.readRamRecordWord(m_controlOffset + GC_ROOT_CURSOR);
	u32 kind = cursor >> ROOT_CURSOR_BITS;
	size_t next = cursor & ROOT_CURSOR_MASK;
	for (; kind < static_cast<u32>(GcRootBank::End); ++kind, next = 0u) {
		const auto bank = static_cast<GcRootBank>(kind);
		const size_t end = m_cpu.rootBankSlots(bank);
		const bool fromTail = bank == GcRootBank::TraceConstants;
		// Native retirement moves the tail into the hole. Walk this bank
		// backwards: the moved root is still ahead or has already been
		// marked. The insertion barrier covers appends behind the cursor.
		const size_t cursorInBank = std::min(next, end);
		size_t left = fromTail ? (next ? cursorInBank : end) : end - cursorInBank;
		const bool globals = bank <= GcRootBank::Globals;
		const size_t words = globals ? 3u : 1u, worst = words + (globals ? 2u : 1u);
		while (left) {
			if (work >= limit) {
				const u32 resume = static_cast<u32>(fromTail ? left : end - left);
				memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, (kind << ROOT_CURSOR_BITS) | resume);
				return work;
			}
			const size_t count = std::min(left, std::max(size_t{1}, (limit - work) / worst));
			const size_t first = fromTail ? left - count : end - left;
			m_cpu.markRootBank(*this, bank, first, first + count);
			work += count * words + m_stringPool.takeMarkWork();
			left -= count;
		}
	}
	memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, 0u);
	m_cpu.markRootThreads(*this);
	return work;
}

size_t GcHeap::remarkVisits(size_t allowance) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	GcPhaseMeasurement measurement(m_cpu.m_diagnosticGcProfile.rootsNanoseconds);
#endif
	const auto requeue = [this](u32 address, u8) { requeueVisited(address); };
	auto stage = remarkStage();
	size_t visits = 0;
	if (stage == RemarkStage::Threads) {
		visits = visitList<THREAD_RECORD_KIND, true>(GC_THREAD_VISITS, requeue, allowance, stage);
		if (indexWord(GC_THREAD_VISITS) != 0u) return visits;
		stage = RemarkStage::Weak;
		memory.writeRamRecordPair(m_controlOffset + GC_REMARK_VISIT_INDEX, indexWord(GC_WEAK_VISITS),
			(static_cast<u32>(stage) << GC_GRAY_INDEX_BITS) | indexWord(GC_WEAK_VISITS + GC_VISIT_COUNT));
	}
	if (stage == RemarkStage::Weak) {
		visits += visitList<tableRecordKind, false>(GC_WEAK_VISITS, requeue, allowance - visits, stage);
		if (indexWord(GC_REMARK_VISIT_INDEX) != 0u || visits == allowance) return visits;
		// Transfer only after all visits. During the visit slices mutator
		// barriers still publish to Changed, and no allocation can sweep.
		memory.writeRamRecordPair(m_controlOffset + GC_TRACE_HEAD, indexWord(GC_CHANGED_HEAD), 0u);
		setRemarkStage(RemarkStage::Roots);
		m_cpu.markRootHead(*this);
		// Global banks were scanned once. Their mutation path retains new edges.
		memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, static_cast<u32>(GcRootBank::SystemConstants) << ROOT_CURSOR_BITS);
	}
	return visits;
}

size_t GcHeap::remarkRoots(Value root0, Value root1, Value root2, size_t limit, size_t work, bool final) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	GcPhaseMeasurement measurement(m_cpu.m_diagnosticGcProfile.rootsNanoseconds);
#endif
	markValue(root0); markValue(root1); markValue(root2);
	work += m_stringPool.takeMarkWork();
	if (work < limit) work = traceRootBanks(limit, work);
	if (memory.readRamRecordWord(m_controlOffset + GC_ROOT_CURSOR) == 0u) {
		if (final) memory.writeRamRecordPair(m_controlOffset + GC_OPEN_REMARK_LINK, m_controlOffset + GC_OPEN_THREADS, 0u);
		setRemarkStage(final ? RemarkStage::OpenValues : RemarkStage::None);
		if (!final) setPhase(GcPhase::MarkAgain);
	}
	return work;
}

size_t GcHeap::finishFinalMark(Value root0, Value root1, Value root2) {
	if (!finalMarkPending()) return 0u;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	auto& profile = m_cpu.m_diagnosticGcProfile;
	GcStepMeasurement total(profile);
	GcPhaseMeasurement atomicTime(profile.atomicNanoseconds);
#endif
	size_t work = 0;
	bool scopedRoots = true;
	do {
		work += finalMarkWork(root0, root1, root2, scopedRoots, GC_STEP_WORDS);
		scopedRoots = remarkStage() <= RemarkStage::Weak;
	} while (finalMarkPending());
	return accountEpochWork(work);
}

size_t GcHeap::stepFinalMark(size_t limit) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	auto& profile = m_cpu.m_diagnosticGcProfile;
	GcStepMeasurement total(profile);
	GcPhaseMeasurement atomicTime(profile.atomicNanoseconds);
#endif
	return accountEpochWork(finalMarkWork(valueNil(), valueNil(), valueNil(), false, limit));
}

size_t GcHeap::finalMarkWork(Value root0, Value root1, Value root2, bool scopedRoots, size_t limit) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	auto& profile = m_cpu.m_diagnosticGcProfile;
#endif
	size_t work = 0;
	if (remarkStage() == RemarkStage::None) setRemarkStage(RemarkStage::Threads);
	if (remarkStage() <= RemarkStage::Weak) {
		work += remarkVisits(limit);
		if (remarkStage() != RemarkStage::Roots) return work;
	}
	// Only a synchronous final pass can run inside a temporary host scope.
	// Before final tracing these values need neither marking nor a cursor:
	// the collector cannot reclaim this epoch until the mutator stops.
	if (scopedRoots && remarkStage() < RemarkStage::ClearWeak) {
		m_cpu.markScopedRoots(*this);
		m_stringPool.markLocalRoots();
		markValue(root0); markValue(root1); markValue(root2);
		work += m_stringPool.takeMarkWork();
	}
	if (work >= limit) return work;
	if (remarkStage() == RemarkStage::Roots) {
		work = remarkRoots(valueNil(), valueNil(), valueNil(), limit, work, true);
		if (remarkStage() == RemarkStage::Roots || work >= limit) return work;
	}
	if (remarkStage() == RemarkStage::OpenValues) {
		work += remarkOpenValues(limit - work);
		if (remarkStage() == RemarkStage::OpenValues || work >= limit) return work;
	}
	if (remarkStage() == RemarkStage::Trace) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
		GcPhaseMeasurement traceTime(profile.traceNanoseconds);
#endif
		work = traceQuantum(true, limit, work);
		if (memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD) != 0u || indexWord(GC_TRACE_HEAD) != 0u)
			return work;
		if (const u32 pending = indexWord(GC_EPHEMERON_HEAD)) {
			memory.writeRamRecordWord(m_controlOffset + GC_EPHEMERON_HEAD, 0u);
			memory.writeRamRecordWord(m_controlOffset + GC_EPHEMERON_PASS, pending);
			setRemarkStage(RemarkStage::Ephemerons);
		} else setRemarkStage(RemarkStage::ClearWeak);
		if (work >= limit) return work;
	}
	if (remarkStage() == RemarkStage::Ephemerons) {
		work = convergeEphemerons(work, limit);
		if (remarkStage() != RemarkStage::ClearWeak || work >= limit) return work;
	}
	work += clearWeakQuantum(limit - work);
	if (memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD) != 0u || indexWord(GC_WEAK_VISITS) != 0u) return work;
	memory.writeRamRecordByte(m_controlOffset + 1u, white() ^ 1u);
	memory.writeRamRecordWord(m_controlOffset + GC_SWEEP_LINK, m_controlOffset + GC_OBJECTS);
	setRemarkStage(RemarkStage::None);
	// Reprice the remaining runway against the post-mark reclamation work.
	beginPaceCredit(memory.readRamRecordWord(m_controlOffset + GC_OBJECT_COUNT) + m_stringPool.estimateSweepWork(), 0u);
	setPhase(GcPhase::Sweep);
	return work;
}

// Weak list, as in Lua 5.5's twups. These links never mark the thread.
void GcHeap::trackOpenThread(u32 address) {
	const u32 link = address + static_cast<u32>(ThreadField::OpenThreadsNext);
	if (memory.readRamRecordWord(link) != address) return;
	const u32 head = m_controlOffset + GC_OPEN_THREADS;
	memory.writeRamRecordWord(link, memory.readRamRecordWord(head));
	memory.writeRamRecordWord(head, address);
}

size_t GcHeap::remarkOpenValues(size_t limit) {
	u32 link = memory.readRamRecordWord(m_controlOffset + GC_OPEN_REMARK_LINK);
	u32 cell = memory.readRamRecordWord(m_controlOffset + GC_OPEN_REMARK_CELL);
	size_t work = 0;
	while (work < limit) {
		if (cell) {
			if (isAlive(cell)) markValue(Upvalue::load(memory, cell));
			cell = memory.readRamRecordWord(cell + UPVALUE_NEXT);
			work += 1u + m_stringPool.takeMarkWork();
		} else {
			const u32 thread = memory.readRamRecordWord(link);
			if (!thread) { setRemarkStage(RemarkStage::Trace); break; }
			const u32 next = thread + static_cast<u32>(ThreadField::OpenThreadsNext);
			const u32 head = ThreadRecord::read(memory, thread, ThreadField::OpenHead);
			++work;
			if (head && isAlive(thread)) { link = next; continue; } // Its stack is remarked.
			memory.writeRamRecordWord(link, memory.readRamRecordWord(next));
			memory.writeRamRecordWord(next, thread);
			cell = head;
		}
	}
	memory.writeRamRecordPair(m_controlOffset + GC_OPEN_REMARK_LINK, link, cell);
	return work;
}

size_t GcHeap::clearWeakQuantum(size_t limit) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	GcPhaseMeasurement weakTime(m_cpu.m_diagnosticGcProfile.weakNanoseconds);
#endif
	size_t work = 0;
	while (work < limit) {
		u32 record = memory.readRamRecordWord(m_controlOffset + GC_TRACE_RECORD);
		if (record == 0u) {
			if (indexWord(GC_WEAK_VISITS) == 0u) break;
			work += visitList<tableRecordKind, true>(GC_WEAK_VISITS, [&](u32 address, u8 flags) {
				record = address;
				// Strong hash edges have already been marked; only weak values require an array scan.
				const u32 first = flags & GC_VISIT_WEAK_VALUES ? 0u : TableRecord(*this, address).arrayCapacity();
				memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, address, first);
			}, 1u);
			if (record == 0u || work == limit) break;
		}
		TableRecord table(*this, record);
		const u32 array = table.arrayCapacity(), end = static_cast<u32>(table.storedSlotCount());
		u32 next = memory.readRamRecordWord(m_controlOffset + GC_TRACE_CURSOR);
		while (next < end && work < limit) {
			const u32 entryWords = next < array ? 1u : 2u;
			const u32 stop = std::min(next < array ? array : end,
				next + static_cast<u32>(std::max(size_t{1}, (limit - work) / (2u * entryWords))));
			table.clearWeakEntries(next, stop);
			work += (stop - next) * entryWords + m_stringPool.takeMarkWork();
			next = stop;
		}
		memory.writeRamRecordPair(m_controlOffset + GC_TRACE_RECORD, next < end ? record : 0u,
			next < end ? next : 0u);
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
		const bool garbage = ((header >> 8u) & GC_COLOR_MASK) == (currentWhite ^ 1u);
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
		const u32 retained = ThreadRecord::shrinkStack(*this, address, layout);
		if (retained != 0u) m_cpu.rebindRelocatedThread(address);
		return 1 + 2 * ceilDiv4(retained);
	}
	if (kind == tableRecordKind) {
		TableRecord(*this, address).freeRecord();
		return 1;
	}
	if (kind != THREAD_RECORD_KIND) {
		if (kind == static_cast<u8>(ValueTag::Closure)
			&& (header & (CLOSURE_CANONICAL << (8u * CLOSURE_BINDING_FLAGS))) != 0u)
			m_cpu.retireStaticClosure(address);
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
	budget.releaseRecord(layout.frameBlock, layout.frameBytes());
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
	// The existing maintenance boundary owns atomic work.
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

void GcHeap::beginPaceCredit(u32 estimate, u32 runwayShift) {
	// Proportional assists: price real allocation growth against the
	// estimated work and a share of the physical room at this frontier.
	// This is not a contiguous-space guarantee.
	const u32 occupied = arena.occupiedBytes();
	const u32 runway = std::max((arena.capacityBytes() - occupied) >> runwayShift, 1u);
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

bool GcHeap::reservationAssistDue(size_t requested) const {
	if (!pacedPhase(phase())) return false;
	const size_t occupiedAfterRequest = arena.occupiedBytes() + requested;
	return occupiedAfterRequest >= memory.readRamRecordWord(m_controlOffset + GC_PACE_PAY_AT)
		|| occupiedAfterRequest >= arena.capacityBytes();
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
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	auto& profile = m_cpu.m_diagnosticGcProfile;
	GcStepMeasurement total(profile);
#endif
	size_t work = 0;
	if (remarkStage() != RemarkStage::None) {
		work += remarkVisits(limit);
		if (remarkStage() != RemarkStage::Roots) return work;
		work = remarkRoots(root0, root1, root2, limit, work, false);
		if (phase() == GcPhase::Mark) return work;
	} else if (phase() == GcPhase::Pause || phase() == GcPhase::Mark || phase() == GcPhase::MarkAgain) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
		GcPhaseMeasurement roots(profile.rootsNanoseconds);
#endif
		if (phase() == GcPhase::Pause) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
			++profile.collections;
#endif
			setPhase(GcPhase::Mark);
			m_stringPool.beginReachabilityEpoch();
			m_stringPool.markReachable(m_modeKey);
			m_cpu.markRootHead(*this);
			memory.writeRamRecordWord(m_controlOffset + GC_ROOT_CURSOR, static_cast<u32>(GcRootBank::SystemGlobals) << ROOT_CURSOR_BITS);
			// Pace the whole cycle by the previous one's work, or one unit per
			// occupied word before a cycle has completed. Half of the room
			// stays for growth across the final mark and for reclamation.
			const u32 previous = memory.readRamRecordWord(m_controlOffset + GC_LAST_EPOCH_WORK);
			beginPaceCredit(previous != 0u ? previous : std::max(arena.occupiedBytes() >> 2u, 1u), 1u);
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
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
					GcPhaseMeasurement traceTime(phase() == GcPhase::Mark ? profile.traceNanoseconds : profile.markAgainNanoseconds);
#endif
					work = traceQuantum(false, limit, work);
				}
				if (work < limit) {
					if (phase() == GcPhase::Mark) {
						setRemarkStage(RemarkStage::Threads);
						work += remarkVisits(limit - work);
						if (remarkStage() != RemarkStage::Roots) return work;
						work = remarkRoots(root0, root1, root2, limit, work, false);
						if (phase() == GcPhase::Mark) return work;
					} else {
						setPhase(GcPhase::Atomic);
						return work;
					}
				}
				break;
			}
			case GcPhase::Atomic: return work;
			case GcPhase::Sweep: {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
				GcPhaseMeasurement sweepTime(profile.sweepNanoseconds);
#endif
				work += sweepObjects(limit - work, growingThread, compactThreads);
				if (work < limit && memory.readRamRecordWord(m_controlOffset + GC_SWEEP_LINK) == 0u) {
					memory.writeRamRecordWord(m_controlOffset + GC_CHANGED_HEAD, 0u);
					setPhase(GcPhase::Strings);
					m_stringPool.beginSweep();
				}
				break;
			}
			case GcPhase::Strings: {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
				GcPhaseMeasurement strings(profile.stringReclaimNanoseconds);
#endif
				work += m_stringPool.sweepStep(limit - work);
				if (!m_stringPool.sweeping()) {
					setPhase(GcPhase::Pause);
					budget.finishCollection();
				}
				return work;
			}
			case GcPhase::Pause: break;
		}
	}
	return work;
}

LuaAllocationRecovery GcHeap::recoverAllocation(LuaAllocationRecovery next, Value root0, Value root1, Value root2, u32 growingThread) {
	if (next == LuaAllocationRecovery::Exhausted) throw LuaOutOfMemorySignal{};
	const bool first = next == LuaAllocationRecovery::CurrentOrFresh;
	const bool continueCurrent = first && active();
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	if (first) ++m_cpu.m_diagnosticGcProfile.fullCollections;
#endif
	// Recovery finishes just this epoch, without allocating to shrink live stacks.
	do { step(root0, root1, root2, growingThread, false, GC_STEP_WORDS); } while (active());
	return continueCurrent ? LuaAllocationRecovery::Fresh : LuaAllocationRecovery::Exhausted;
}

void GcHeap::collect(Value root0, Value root1, Value root2, u32 growingThread) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	++m_cpu.m_diagnosticGcProfile.fullCollections;
#endif
	// An explicit/full collection also removes floating garbage from an active cycle.
	while (active()) step(root0, root1, root2, growingThread, true);
	do { step(root0, root1, root2, growingThread, true); } while (active());
}
} // namespace bmsx
