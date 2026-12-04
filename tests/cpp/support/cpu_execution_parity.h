#pragma once

#include "machine/cpu/upvalue.h"
#include "value_bank.h"
#include <algorithm>
#include <chrono>
#include <cstring>
#include <initializer_list>
#include <span>
#include <stdexcept>
#include <thread>
#include <tuple>
#include <unordered_set>
#include <vector>

#include "machine/cpu/cpu.h"
#include "machine/cpu/execution_image.h"
#include "common/endian.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx::test {

// The preceding warm grant must have returned Yielded with no positive budget.
// A zero-instruction grant lets the CPU owner publish its pending worker result
// without changing the guest PC, registers, bus effects or remaining budget.
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#if defined(BMSX_NATIVE_COMPILER_WORKER)
// These fixtures enable profiling before running decoded, supported, fault-free
// code: each preparation request in them submits one worker job. prepareRequests
// is generally a preparation-attempt counter, not a universal submission counter.
// Publish their outstanding jobs without executing another guest instruction.
inline void waitForFixtureWorkerRequests(CPU& cpu) {
	if (cpu.instructionBudgetRemaining > 0) throw std::runtime_error("native publication requires an exhausted warm grant");
	const auto submitted = cpu.readNativeCompilationProfile().prepareRequests;
	const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(2);
	while (cpu.readNativeCompilationProfile().backgroundCompleted < submitted) {
		if (cpu.runUntilDepth(0, cpu.instructionBudgetRemaining) != RunResult::Yielded)
			throw std::runtime_error("native publication requires a runnable exhausted CPU");
		if (std::chrono::steady_clock::now() >= deadline) throw std::runtime_error("submitted native compilation was not published");
		std::this_thread::yield();
	}
}
#endif
template<class Ready> void waitForNativePublication(CPU& cpu, Ready ready) {
	if (cpu.instructionBudgetRemaining > 0) throw std::runtime_error("native publication requires an exhausted warm grant");
	const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(2);
	while (!ready()) {
		if (cpu.runUntilDepth(0, cpu.instructionBudgetRemaining) != RunResult::Yielded)
			throw std::runtime_error("native publication requires a runnable exhausted CPU");
		if (std::chrono::steady_clock::now() >= deadline) throw std::runtime_error("requested native entry was not published");
		std::this_thread::yield();
	}
}
inline void waitForNativeEntry(CPU& cpu, const DecodedInstructionPage& page, u32 word) {
	waitForNativePublication(cpu, [&] { return page.nativeBlocks && page.nativeBlocks->entry(word); });
}

#endif

// These CPU fixtures start with identical object identities. Compare their
// published logical records without imposing an allocator/backing-byte layout.
// Values (including Integer and raw Float bits) and reference identities remain
// exact; this is deliberately not a cross-layout graph-isomorphism oracle.
// Constructor tests with different identities assert their own observable roots.
// Open captures also keep their logical thread-slot numbering in these fixtures;
// this oracle does not infer a new correspondence between live activation graphs.
class PublishedFixtureValues {
public:
	PublishedFixtureValues(CPU& left, CPU& right) : left(left), right(right) {}

	bool same() {
		const u32 floor = left.heapAllocator().floorAddress();
		if (floor != right.heapAllocator().floorAddress()
			|| std::memcmp(left.memory().ramData(), right.memory().ramData(), floor - RAM_BASE) != 0) return false;
		const auto a = left.captureRuntimeState(), b = right.captureRuntimeState();
		if (!installedImageBanks(a, b)
			|| !reference(ValueTag::Thread, a.rootThreadAddress, b.rootThreadAddress)
			|| !reference(ValueTag::Thread, a.activeThreadAddress, b.activeThreadAddress)
			|| !reference(ValueTag::Thread, a.completionThreadAddress, b.completionThreadAddress)
			|| !reference(ValueTag::Thread, a.haltedUntilIrqThreadAddress, b.haltedUntilIrqThreadAddress)
			|| !value(a.stringIndexTable, b.stringIndexTable)
			|| !globals(a.systemGlobals, b.systemGlobals) || !globals(a.globals, b.globals)
			|| a.completionValues.size() != b.completionValues.size()) return false;
		for (size_t i = 0; i < a.completionValues.size(); ++i)
			if (!value(a.completionValues[i], b.completionValues[i])) return false;
		if (!reference(ValueTag::Table, a.rebuild.record, b.rebuild.record)) return false;
		if (a.rebuild.record && (!value(a.rebuild.key, b.rebuild.key) || !value(a.rebuild.value, b.rebuild.value))) return false;
		if (a.concat.active() != b.concat.active()) return false;
		if (a.concat.active()) {
			if (a.concat.source != b.concat.source || a.concat.sources.size() != b.concat.sources.size()) return false;
			for (size_t i = a.concat.source; i < a.concat.sources.size(); ++i)
				if (!value(a.concat.sources[i].value, b.concat.sources[i].value)) return false;
		}
		if (a.pendingAllocation.recovery != AllocationRecovery::None || b.pendingAllocation.recovery != AllocationRecovery::None) {
			const auto* x = std::get_if<PendingTableAssignment>(&a.pendingAllocation.operands);
			const auto* y = std::get_if<PendingTableAssignment>(&b.pendingAllocation.operands);
			if ((x == nullptr) != (y == nullptr)) return false;
			if (x && (!reference(ValueTag::Table, x->receiver, y->receiver)
				|| !value(x->key, y->key) || !value(x->value, y->value))) return false;
		}
		if (a.stringComparison.remaining || b.stringComparison.remaining) {
			if (!value(valueString(a.stringComparison.left), valueString(b.stringComparison.left))
				|| !value(valueString(a.stringComparison.right), valueString(b.stringComparison.right))) return false;
		}
		for (size_t i = 0; i < pending.size(); ++i) if (!record(pending[i])) return false;
		return true;
	}

private:
	bool value(Value a, Value b) {
		if (!samePublishedValue(a, b)) return false;
		if (valueTagHasGcEdge(valueTag(a)) && visited.insert(a).second) pending.push_back(a);
		return true;
	}
	bool reference(ValueTag kind, u32 a, u32 b) {
		return a == b && (a == 0u || value(valueFromTag(kind, a), valueFromTag(kind, b)));
	}
	bool cell(u32 a, u32 b) {
		if (a != b) return false;
		const Value key = valueFromTag(static_cast<ValueTag>(UPVALUE_RECORD_KIND), a);
		if (a != 0u && visited.insert(key).second) pending.push_back(key);
		return true;
	}
	bool words(u32 a, u32 b, u32 bytes) const {
		for (u32 offset = 0; offset < bytes; offset += sizeof(u32))
			if (left.memory().readRamRecordWord(a + offset) != right.memory().readRamRecordWord(b + offset)) return false;
		return true;
	}
	bool slots(ConstValueSpan a, ConstValueSpan b, size_t count) {
		for (size_t i = 0; i < count; ++i) if (!value(a.get(i), b.get(i))) return false;
		return true;
	}
	bool installedImageBanks(const CpuRuntimeState& a, const CpuRuntimeState& b) {
		if (a.executionResidencyMask != b.executionResidencyMask) return false;
		ExecutionAddressSpace x(left.memory()), y(right.memory());
		for (u32 index = 0; index < EXECUTION_DOMAIN_COUNT; ++index) {
			if ((a.executionResidencyMask & (1u << index)) == 0u) continue;
			// Use the same resident-image metadata as restoreRuntimeState. A
			// retained image owns these live banks even without an active frame.
			const auto domain = static_cast<ExecutionDomainId>(index) - 1;
			const auto ab = x.resolveDomain(domain), bb = y.resolveDomain(domain);
			if (!ab || !bb) return false;
			Span<const u8> ah, bh;
			x.bindReadOnlyView(domain, ab->imageAddress, BLUA32_IMAGE_HEADER_SIZE, ah);
			y.bindReadOnlyView(domain, bb->imageAddress, BLUA32_IMAGE_HEADER_SIZE, bh);
			for (u32 offset : {BLUA32_IMAGE_CONSTANT_COUNT_OFFSET, BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET,
				BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET})
				if (readLE32(ah.data() + offset) != readLE32(bh.data() + offset)) return false;
			const u32 count = readLE32(ah.data() + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET);
			const u32 names = readLE32(ah.data() + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET)
				+ readLE32(ah.data() + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET);
			if (!slots(ConstValueSpan(left.memory(), a.constantPoolBases[index], a.constantPoolBases[index] + 4u * count, count),
				ConstValueSpan(right.memory(), b.constantPoolBases[index], b.constantPoolBases[index] + 4u * count, count), count)
				|| !words(a.globalMapBases[index], b.globalMapBases[index], 4u * names)) return false;
		}
		return true;
	}
	bool globals(GlobalBankState a, GlobalBankState b) {
		if (a.count != b.count) return false;
		GlobalBank x(left.memory(), left.gcHeap()), y(right.memory(), right.gcHeap());
		x.bind(a); y.bind(b);
		for (u32 i = 0; i < a.count; ++i)
			if (!value(valueString(x.name(i)), valueString(y.name(i))) || !value(x.readSlot(i), y.readSlot(i))) return false;
		return true;
	}
	bool table(u32 address) {
		TableRecord a(left.gcHeap(), address), b(right.gcHeap(), address);
		if (!reference(ValueTag::Table, a.metatableAddress(), b.metatableAddress())) return false;
		// The mapping is public, not a length hint or the order of pairs/next.
		// Check each own mapping and both cardinalities; do not sort references
		// or normalize the actual key/value bits to hide a different object.
		size_t countA = 0, countB = 0;
		bool equal = true;
		a.forEachEntry([&](Value key, Value item) {
			++countA;
			equal &= value(key, key) && value(item, b.get(key));
		});
		b.forEachEntry([&](Value, Value) { ++countB; });
		return equal && countA == countB;
	}
	bool closure(u32 address) {
		const auto& a = left.memory(); const auto& b = right.memory();
		const u8 binding = a.readRamRecordByte(address + CLOSURE_BINDING_FLAGS);
		const u32 count = ClosureRecord::captureCount(a, address);
		if (binding != b.readRamRecordByte(address + CLOSURE_BINDING_FLAGS)
			|| count != ClosureRecord::captureCount(b, address)
			|| !words(address + CLOSURE_PROTOTYPE_ADDRESS, address + CLOSURE_PROTOTYPE_ADDRESS, sizeof(u32))) return false;
		if ((binding & CLOSURE_LATCHED_PROTOTYPE) != 0u
			&& !words(ClosureRecord::captureWordAddress(address, count), ClosureRecord::captureWordAddress(address, count), CLOSURE_LATCHED_PROTOTYPE_BYTES)) return false;
		for (u32 i = 0; i < count; ++i)
			if (!cell(ClosureRecord::captureAddress(a, address, i), ClosureRecord::captureAddress(b, address, i))) return false;
		return true;
	}
	bool upvalue(u32 address) {
		const auto& a = left.memory(); const auto& b = right.memory();
		if (Upvalue::isOpen(a, address) != Upvalue::isOpen(b, address) || !value(Upvalue::load(a, address), Upvalue::load(b, address))) return false;
		if (!Upvalue::isOpen(a, address)) return true;
		return words(address + UPVALUE_VALUE_WORD, address + UPVALUE_VALUE_WORD, sizeof(u32))
			&& reference(ValueTag::Thread, a.readRamRecordWord(address + UPVALUE_OWNER), b.readRamRecordWord(address + UPVALUE_OWNER))
			&& cell(a.readRamRecordWord(address + UPVALUE_NEXT), b.readRamRecordWord(address + UPVALUE_NEXT));
	}
	bool thread(u32 address) {
		auto& a = left.memory(); auto& b = right.memory();
		for (const auto field : {ThreadField::Status, ThreadField::CallBase,
			ThreadField::ReturnCount, ThreadField::FrameDepth, ThreadField::ProtectedDepth})
			if (ThreadRecord::read(a, address, field) != ThreadRecord::read(b, address, field)) return false;
		if (!reference(ValueTag::Thread, ThreadRecord::read(a, address, ThreadField::Resumer), ThreadRecord::read(b, address, ThreadField::Resumer))
			|| !reference(ValueTag::Closure, ThreadRecord::read(a, address, ThreadField::Entry), ThreadRecord::read(b, address, ThreadField::Entry))
			|| !value(ThreadRecord::error(a, address), ThreadRecord::error(b, address))) return false;
		const auto x = ThreadRecord::storageLayout(a, address), y = ThreadRecord::storageLayout(b, address);
		const u32 depth = ThreadRecord::count(a, address, ThreadField::FrameDepth);
		for (u32 i = 0; i < depth; ++i) {
			const u32 af = x.frameAddress(i), bf = y.frameAddress(i);
			// These controls describe the activation and its continuation. Window
			// bases and reservation capacities only locate each owner's storage.
			for (const auto field : {FrameField::Function, FrameField::CallSite, FrameField::Protected,
				FrameField::Flags, FrameField::Pc, FrameField::ReturnBase, FrameField::ReturnCount})
				if (a.readRamRecordWord(af + static_cast<u32>(field)) != b.readRamRecordWord(bf + static_cast<u32>(field))) return false;
			if (!reference(ValueTag::Closure, a.readRamRecordWord(af + static_cast<u32>(FrameField::Closure)), b.readRamRecordWord(bf + static_cast<u32>(FrameField::Closure)))
				|| !cell(a.readRamRecordWord(af + static_cast<u32>(FrameField::OpenHead)), b.readRamRecordWord(bf + static_cast<u32>(FrameField::OpenHead)))) return false;
			for (const auto& [baseField, countField] : {std::pair{FrameField::StackBase, FrameField::Top}, std::pair{FrameField::VarargBase, FrameField::VarargCount}}) {
				const u32 count = a.readRamRecordWord(af + static_cast<u32>(countField));
				if (count != b.readRamRecordWord(bf + static_cast<u32>(countField))) return false;
				const u32 abase = a.readRamRecordWord(af + static_cast<u32>(baseField));
				const u32 bbase = b.readRamRecordWord(bf + static_cast<u32>(baseField));
				if (!slots(x.slots(a).subspan(abase, count), y.slots(b).subspan(bbase, count), count)) return false;
			}
		}
		const u32 protectedDepth = ThreadRecord::count(a, address, ThreadField::ProtectedDepth);
		for (u32 i = 0; i < protectedDepth; ++i) {
			const u32 ap = x.protectedAddress(i), bp = y.protectedAddress(i);
			if (!words(ap, bp, PROTECTED_CALL_BYTES)) return false;
			const u32 flags = a.readRamRecordWord(ap + static_cast<u32>(ProtectedField::Flags));
			if ((flags & PROTECTED_CALL_KIND_MASK) != static_cast<u32>(ProtectedCallKind::PCall) && (flags & PROTECTED_CALL_HANDLER_BUILTIN) == 0u
				&& !reference(ValueTag::Closure, a.readRamRecordWord(ap + static_cast<u32>(ProtectedField::Handler)), b.readRamRecordWord(bp + static_cast<u32>(ProtectedField::Handler)))) return false;
		}
		return true;
	}
	bool record(Value item) {
		const u32 address = valuePayload(item);
		if (valueTag(item) == static_cast<ValueTag>(UPVALUE_RECORD_KIND)) {
			if (left.gcHeap().cellRecordAddress(address) != right.gcHeap().cellRecordAddress(address)) return false;
			return left.gcHeap().cellRecordAddress(address) == 0u || upvalue(address);
		}
		switch (valueTag(item)) {
		// Fixtures share immutable ROM bytes. Some guard tests deliberately
		// use a non-string ROM address as a tagged operand: do not dereference
		// it merely to compare the rejected Value. Only RAM strings live here.
		case ValueTag::String: return !isRamStringId(address)
			|| left.stringPool().toString(address) == right.stringPool().toString(address);
		case ValueTag::Table:
			if (left.gcHeap().tableRecordAddress(address) != right.gcHeap().tableRecordAddress(address)) return false;
			return left.gcHeap().tableRecordAddress(address) == 0u || table(address);
		case ValueTag::Closure:
			if (left.gcHeap().closureRecordAddress(address) != right.gcHeap().closureRecordAddress(address)) return false;
			return left.gcHeap().closureRecordAddress(address) == 0u || closure(address);
		case ValueTag::Thread:
			if (left.gcHeap().threadRecordAddress(address) != right.gcHeap().threadRecordAddress(address)) return false;
			return left.gcHeap().threadRecordAddress(address) == 0u || thread(address);
		default: return false;
		}
	}
	CPU& left;
	CPU& right;
	std::unordered_set<Value> visited;
	std::vector<Value> pending;
};

// Compare CPU controls at an authored common observation point. These fixtures
// share reference identities, as required by PublishedFixtureValues above.
// Installed banks are compared there through each CPU's own bases. Allocation
// recovery and table rebuilding may use different storage and work frontiers;
// only their retained operation and eventual result placement belong here.
// String/concat continuations retain their guest-charged byte/operand progress:
// fixtures comparing those must declare that work or finish the operation.
inline bool samePublishedCpuState(const CpuRuntimeState& a, const CpuRuntimeState& b) {
	if (std::tie(a.executionCartridgeSlot, a.programExecutionDomainId, a.executionResidencyMask,
		a.systemGlobals.count, a.globals.count, a.hardHalted,
		a.rootThreadAddress, a.activeThreadAddress, a.completionThreadAddress,
		a.lastExecutionDomainId, a.lastPc, a.haltedUntilIrqFrameDepth, a.haltedUntilIrqThreadAddress,
		a.interruptEventPending, a.memoryWriteBlocked, a.statusWord, a.causeWord, a.epcWord,
		a.badAddressWord, a.luaFaultReasonWord, a.exceptionDomainWord, a.nmiReturnCauseWord,
		a.nmiReturnEpcWord, a.nmiReturnBadAddressWord, a.nmiReturnLuaFaultReasonWord,
		a.nmiReturnExceptionDomainWord, a.nonMaskableInterruptPending, a.yieldRequested)
		!= std::tie(b.executionCartridgeSlot, b.programExecutionDomainId, b.executionResidencyMask,
		b.systemGlobals.count, b.globals.count, b.hardHalted,
		b.rootThreadAddress, b.activeThreadAddress, b.completionThreadAddress,
		b.lastExecutionDomainId, b.lastPc, b.haltedUntilIrqFrameDepth, b.haltedUntilIrqThreadAddress,
		b.interruptEventPending, b.memoryWriteBlocked, b.statusWord, b.causeWord, b.epcWord,
		b.badAddressWord, b.luaFaultReasonWord, b.exceptionDomainWord, b.nmiReturnCauseWord,
		b.nmiReturnEpcWord, b.nmiReturnBadAddressWord, b.nmiReturnLuaFaultReasonWord,
		b.nmiReturnExceptionDomainWord, b.nonMaskableInterruptPending, b.yieldRequested)) return false;
	if (!samePublishedValue(a.stringIndexTable, b.stringIndexTable)
		|| !std::equal(a.completionValues.begin(), a.completionValues.end(),
			b.completionValues.begin(), b.completionValues.end(), samePublishedValue)) return false;
	if (a.memoryWriteBlocked && a.memoryWriteBlockedAddress != b.memoryWriteBlockedAddress) return false;
	const auto& am = a.pendingMemory; const auto& bm = b.pendingMemory;
	if (am.kind != bm.kind) return false;
	if (am.kind != PendingMemoryKind::None
		&& std::tie(am.instructionPc, am.nextPc, am.address, am.accessKind, am.registerIndex, am.wordCount)
			!= std::tie(bm.instructionPc, bm.nextPc, bm.address, bm.accessKind, bm.registerIndex, bm.wordCount)) return false;
	const auto& as = a.stringComparison; const auto& bs = b.stringComparison;
	if ((as.remaining != 0u) != (bs.remaining != 0u)) return false;
	if (as.remaining && std::tie(as.left, as.right, as.offset, as.remaining, as.order, as.skipLess, as.skipTie)
		!= std::tie(bs.left, bs.right, bs.offset, bs.remaining, bs.order, bs.skipLess, bs.skipTie)) return false;
	const auto& ac = a.concat; const auto& bc = b.concat;
	if (ac.active() != bc.active()) return false;
	if (ac.active()) {
		if (std::tie(ac.length, ac.instructionPc, ac.destination, ac.source, ac.offset, ac.hash,
			ac.nextRegister, ac.registersLeft, ac.bytes)
			!= std::tie(bc.length, bc.instructionPc, bc.destination, bc.source, bc.offset, bc.hash,
			bc.nextRegister, bc.registersLeft, bc.bytes) || ac.sources.size() != bc.sources.size()) return false;
		for (size_t i = ac.source; i < ac.sources.size(); ++i)
			if (!samePublishedValue(ac.sources[i].value, bc.sources[i].value) || ac.sources[i].bytes != bc.sources[i].bytes) return false;
	}
	const auto& ar = a.rebuild; const auto& br = b.rebuild;
	if (ar.record != br.record) return false;
	if (ar.record && (!samePublishedValue(ar.key, br.key) || !samePublishedValue(ar.value, br.value)
		|| std::tie(ar.result, ar.destination, ar.wanted, ar.instructionPc)
			!= std::tie(br.result, br.destination, br.wanted, br.instructionPc))) return false;
	const auto& aa = a.pendingAllocation; const auto& ba = b.pendingAllocation;
	if ((aa.recovery != AllocationRecovery::None) != (ba.recovery != AllocationRecovery::None)) return false;
	if (aa.recovery != AllocationRecovery::None) {
		if (std::tie(aa.instructionPc, aa.lastPc, aa.nextPc) != std::tie(ba.instructionPc, ba.lastPc, ba.nextPc)
			|| aa.operands.index() != ba.operands.index()) return false;
		if (const auto* x = std::get_if<PendingTableAssignment>(&aa.operands)) {
			const auto& y = std::get<PendingTableAssignment>(ba.operands);
			if (x->receiver != y.receiver || !samePublishedValue(x->key, y.key) || !samePublishedValue(x->value, y.value)) return false;
		} else {
			const auto& createA = std::get<PendingTableCreation>(aa.operands);
			const auto& createB = std::get<PendingTableCreation>(ba.operands);
			if (std::tie(createA.destination, createA.arraySize, createA.hashSize)
				!= std::tie(createB.destination, createB.arraySize, createB.hashSize)) return false;
		}
	}
	return true;
}

// Same-backend checkpoint/history tests retain their byte-exact comparisons.
inline bool sameLanguageRam(CPU& left, CPU& right) { return PublishedFixtureValues(left, right).same(); }

inline u32 allocatedObjectRecords(CPU& cpu) {
	struct Counter { Memory& memory; u32 count = 0; } records{cpu.memory()};
	cpu.gcHeap().visitObjectRecords(&records, [](void* context, u32 address) {
		auto& records = *static_cast<Counter*>(context);
		switch (records.memory.readRamRecordByte(address)) {
			case static_cast<u8>(ValueTag::Table):
			case static_cast<u8>(ValueTag::Closure):
			case THREAD_RECORD_KIND:
			case UPVALUE_RECORD_KIND:
				++records.count;
				break;
		}
	});
	return records.count;
}

// For fixtures with an explicitly chosen common endpoint. Each CPU receives
// exactly the stated offer. Tests own their expected charges and observations;
// this helper neither advances either CPU again nor changes published state.
inline RunResult runFixedOffer(CPU& generated, CPU& reference, int grant, int depth = 0, CpuRunKind kind = CpuRunKind::Direct) {
	const auto result = generated.runUntilDepth(depth, grant, 0u, kind);
	const auto referenceResult = reference.runUntilDepth(depth, grant, 0u, kind);
	if (referenceResult != result)
		throw std::runtime_error("the fixed fixture offer reaches different outcomes");
	return result;
}

struct FixtureExecution {
	RunResult result;
	int consumed;
};

// The fixture declares funding before either backend runs. Carry this CPU's
// actual credit/debt between offers, just as its caller must; never derive an
// offer or a stopping point from another CPU's reported work.
inline FixtureExecution runFixtureSchedule(CPU& cpu, std::span<const int> funding,
	int depth = 0, CpuRunKind kind = CpuRunKind::Direct) {
	int supplied = 0, remaining = 0;
	RunResult result = RunResult::Yielded;
	for (const int offer : funding) {
		supplied += offer;
		remaining += offer;
		if (remaining <= 0) continue;
		result = cpu.runUntilDepth(depth, remaining, 0u, kind);
		remaining = cpu.instructionBudgetRemaining;
		if (result != RunResult::Yielded) break;
	}
	return {result, supplied - remaining};
}

inline FixtureExecution runFixtureSchedule(CPU& cpu, std::initializer_list<int> funding,
	int depth = 0, CpuRunKind kind = CpuRunKind::Direct) {
	return runFixtureSchedule(cpu, std::span<const int>{funding.begin(), funding.size()}, depth, kind);
}

} // namespace bmsx::test
