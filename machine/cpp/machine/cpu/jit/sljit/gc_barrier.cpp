#include "machine/cpu/jit/sljit/lowering.h"

#include "machine/cpu/gc_heap.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/table.h"

namespace bmsx {
namespace {

void SLJIT_FUNC writeNativeTableReference(GcHeap* heap, u32 owner, u32 word, u32 tag) {
	heap->writeBlackTableValue(owner, valueFromTag(static_cast<ValueTag>(tag), word));
}

void SLJIT_FUNC writeNativeHashEntry(GcHeap* heap, u32 owner, const u8* node) {
	heap->writeBlackTableValue(owner,
		valueFromTag(static_cast<ValueTag>(node[u32(HashNodeField::ValueTag)]), readLE32(node + u32(HashNodeField::ValueWord))),
		valueFromTag(static_cast<ValueTag>(node[u32(HashNodeField::KeyTag)]), readLE32(node + u32(HashNodeField::KeyWord))));
}

void SLJIT_FUNC writeNativeClosedReference(GcHeap* heap, u32 owner, u32 word, u32 tag) {
	heap->writeBlackClosedValue(owner, valueFromTag(static_cast<ValueTag>(tag), word));
}

void SLJIT_FUNC markNativeGlobalReference(GcHeap* heap, u32 word, u32 tag) {
	heap->writeRoot(valueFromTag(static_cast<ValueTag>(tag), word));
}

// The first four words belong to live array-store temporaries. Returning
// barriers use the remaining helper space without changing the shared frame.
constexpr auto savedOwner = (NativeBlockAbi::helperResultOffset + 4 * sizeof(u32) + sizeof(sljit_sw) - 1)
	& ~(sizeof(sljit_sw) - 1);
constexpr auto savedField = savedOwner + sizeof(sljit_sw);
static_assert(savedField + sizeof(sljit_sw) <= NativeBlockAbi::coldExitOffset);

} // namespace

void NativeLowering::emitStoreBarrier(int source, NativeGcBarrier barrier, StoreBarrierRecord record) {
	const bool global = record == StoreBarrierRecord::Global;
	if (barrier == NativeGcBarrier::None || (global && !m_bindings.gcPhase)) return;
	auto* c = m_compiler;
	const bool cell = record == StoreBarrierRecord::ClosedUpvalue;
	const auto flags = global ? SLJIT_R1 : cell ? SLJIT_R0 : SLJIT_R2;
	std::array<sljit_jump*, 2> scalar{};
	if (barrier == NativeGcBarrier::Dynamic) {
		// Match valueTagHasGcEdge, including the non-reference Builtin tag.
		// A global store has just committed R1; a dynamic field value has
		// just passed its Nil guard in R2. Reuse those live tag lanes.
		if (!global && record != StoreBarrierRecord::TableField) emitTag(source, flags);
		constexpr auto first = static_cast<u8>(ValueTag::String);
		sljit_emit_op2(c, SLJIT_SUB32, flags, 0, flags, 0, SLJIT_IMM, first);
		scalar = {
			sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, flags, 0,
				SLJIT_IMM, static_cast<u8>(ValueTag::Buffer) - first),
			sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, flags, 0,
				SLJIT_IMM, static_cast<u8>(ValueTag::BuiltinFunction) - first),
		};
	}
	sljit_jump* mutation;
	if (global) {
		sljit_emit_op1(c, SLJIT_MOV_U8, flags, 0, SLJIT_MEM0(), reinterpret_cast<sljit_sw>(m_bindings.gcPhase));
		sljit_emit_op2(c, SLJIT_SUB32, flags, 0, flags, 0, SLJIT_IMM, static_cast<u8>(GcPhase::Mark));
		mutation = sljit_emit_cmp(c, SLJIT_LESS_EQUAL | SLJIT_32, flags, 0,
			SLJIT_IMM, static_cast<u8>(GcPhase::Atomic) - static_cast<u8>(GcPhase::Mark));
	} else {
		sljit_emit_op1(c, SLJIT_MOV_U8, flags, 0, SLJIT_MEM1(cell ? SLJIT_R2 : SLJIT_R0), GC_COLOR_OFFSET);
		mutation = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, flags, 0, SLJIT_IMM, 3);
	}
	auto* resume = sljit_emit_label(c);
	for (auto* skip : scalar) if (skip) sljit_set_label(skip, resume);
	m_workspace.storeBarriers.push_back({mutation, resume, m_cache.state(), record, source});
}

void NativeLowering::emitStoreBarriers() {
	auto* c = m_compiler;
	for (const auto& barrier : m_workspace.storeBarriers) {
		sljit_set_label(barrier.mutation, sljit_emit_label(c));
		m_cache.setState(barrier.registers);
		const bool global = barrier.record == StoreBarrierRecord::Global;
		const bool cell = barrier.record == StoreBarrierRecord::ClosedUpvalue;
		const bool entry = barrier.record == StoreBarrierRecord::HashEntry;
		const bool field = entry || barrier.record == StoreBarrierRecord::TableField;
		const auto owner = cell ? SLJIT_R2 : SLJIT_R0;
		if (!global) sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), savedOwner, owner, 0);
		if (field) sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), savedField, SLJIT_R1, 0);
		if (!entry) emitRawLoad(barrier.source, global ? SLJIT_R1 : SLJIT_R2, global ? SLJIT_R2 : SLJIT_R3);
		// These leaves only mark/enqueue this exact edge. They neither trace
		// roots nor allocate, step the collector or inspect live activations.
		// Preserve caller-clobbered cache lanes, without publishing VM frames.
		m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
		NativeBlockAbi::loadState(c, SLJIT_R0);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), offsetof(NativeBlockRunState, heap));
		if (global) {
			sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS3V(P, 32, 32), SLJIT_IMM, SLJIT_FUNC_ADDR(&markNativeGlobalReference));
		} else {
			sljit_emit_op2(c, SLJIT_SUB, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), savedOwner, NativeBlockAbi::ram, 0);
			if (entry) {
				sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_SP), savedField);
				sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS3V(P, 32, P), SLJIT_IMM, SLJIT_FUNC_ADDR(&writeNativeHashEntry));
			} else sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS4V(P, 32, 32, 32), SLJIT_IMM,
				cell ? SLJIT_FUNC_ADDR(&writeNativeClosedReference) : SLJIT_FUNC_ADDR(&writeNativeTableReference));
		}
		m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
		if (!global) sljit_emit_op1(c, SLJIT_MOV_P, owner, 0, SLJIT_MEM1(SLJIT_SP), savedOwner);
		if (field) sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), savedField);
		sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), barrier.resume);
	}
}

} // namespace bmsx
