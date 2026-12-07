#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <span>
#if defined(BMSX_NATIVE_DECISION_MAP)
#include <source_location>
#endif
#include <array>
#include <vector>

#include "common/primitives.h"
#include "machine/cpu/value_slots.h"
#include "machine/cpu/jit/exit_contract.h"
#include "machine/cpu/jit/runtime/exit_trace.h"
#include "machine/cpu/jit/limits.h"
#include "machine/cpu/jit/runtime/trace_constants.h"
#include "machine/cpu/table_lookup.h"
#include "spec/bmsx/cartridge.h"
#if defined(BMSX_NATIVE_PERF_MAP)
#include "spec/blua32/execution_domain.h"
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#include "machine/cpu/diagnostic_execution_profile.h"
#endif

namespace bmsx {

struct CallFrame;
struct Thread;
class CPU;
class GcHeap;
class NativeBlock;
class NativeCodeRegion;
struct NativeTraceExit;
class NativeBlockGate;
enum class NativeRetirement : u8;
class NativeLowering;
class NativeCompiler;
class NativeCodeCache;
struct NativeRegionSource;
struct PreparedCode;
struct NativeCpuRunState;
struct NativeBlockExitSite;
struct NativeRecordTemplate;

struct NativeBlockLink {
	void disconnect();
	std::uintptr_t patchAddress = 0;
	std::uintptr_t coldEntry = 0;
	std::intptr_t executableOffset = 0;
	NativeBlock* target = nullptr;
	NativeTraceExit* guard = nullptr; // A snapshot edge cannot enter a public slot ABI.
	NativeBlockLink* previous = nullptr;
	NativeBlockLink* next = nullptr;
};

class NativeTraceGrant;
struct NativeBlockRunState {
	ConstValueSpan constants;
	CallFrame* frame = nullptr;
	GcHeap* heap = nullptr;
	const ValueSpan* globalValues = nullptr;
	const ValueSpan* systemGlobalValues = nullptr;
	u32* cop0Words = nullptr;
	StringId tableIndexKey = 0;
	int remainingCycles = 0;
	// The running frame's MULTRES (ThreadField::Multres), held here while native
	// code owns the frame and published to the Top word on exit. Written only
	// by open producers (open CALL/VARARG/builtin results, RET) and by
	// statically placed NativeFrameTop values; read only by open consumers
	// (open-argument CALL, open RET, open SETLIST). It is NOT a register
	// extent: ordinary stores never raise it (CPU::runLoop rule 7).
	int registerTop = 0;
	u32 closure = 0;
	i32 stackBase = 0;
	u32 frameDepth = 0;
	void* exitCode = nullptr;
	// Host base of guest main RAM; the gate pins it for the whole native frame.
	u8* ram = nullptr;
	size_t registerCapacity = 0;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	DiagnosticNativeOpcodeCounts diagnosticOpcodes;
#endif
#if defined(BMSX_NATIVE_EXIT_TRACE)
	NativeTraceGrant* traceGrant = nullptr;
	NativeStopReason coldCheck = NativeStopReason::GuardReplay;
#endif
};

// Semantic exits with a fixed physical successor. The CPU uses it only if
// the path taken retained the frame and image. Pure edges branch directly.
inline constexpr bool nativeBlockExitResumesFrame(NativeBlockExit exit) {
	switch (exit) {
	case NativeBlockExit::ReadField: case NativeBlockExit::WriteField:
	case NativeBlockExit::ReadIndex: case NativeBlockExit::WriteIndex:
	case NativeBlockExit::ReadInteger: case NativeBlockExit::WriteInteger:
	case NativeBlockExit::Length:
	case NativeBlockExit::ReadUpvalue: case NativeBlockExit::WriteUpvalue: case NativeBlockExit::Vararg:
	case NativeBlockExit::RegisterClosingSlot: case NativeBlockExit::CloseJump:
	case NativeBlockExit::AllocateTable: case NativeBlockExit::SetList: case NativeBlockExit::Concat: case NativeBlockExit::ConcatRange:
		return true;
	default:
		return false;
	}
}

enum class NativeCallStrategy : u8 { Generic, Observe, Fixed };

struct NativeFixedCallBinding {
	NativeFixedCallPlan plan;
	PreparedCode* code;
	void* const* entryCell;
};

// The code region owns the lexical exit map; the shared native frame owns
// only dynamic operands which cannot be reconstructed from a snapshot.
struct NativeInlineActivation {
	const NativeInlineActivation* parent;
	const NativeBlockExitSite* call;
	NativeFixedCallPlan target;
	u16 depth, base;
	NativeClosureIdentity closure;
};

struct NativeBlockExitSite {
	NativeBlockExit exit = NativeBlockExit::Continue;
	mutable NativeCallStrategy callStrategy = NativeCallStrategy::Generic;
	NativeExitOperands operands{};
	int cycles = 0;
	NativeFrameTop top{};
	u32 nextPc = 0;
	u32 currentPc = 0;
	u32 lastPc = 0;
	// Replay has not issued the guarded operation: nextPc names it even
	// at entry, where no completed instruction supplies currentPc.
	u32 instructionPc() const { return exit == NativeBlockExit::ScalarBoundary ? nextPc : currentPc; }
	// Branches and pre-CALL identity guards may link to native entries.
	union {
		mutable NativeBlockLink link{};
		mutable NativeFixedCallBinding fixedCall;
	};
	// Only a side exit inside an eliminated activation needs this frame map.
	const NativeInlineActivation* activation = nullptr;
	// Bound on CPU-side publication for CALL returns and same-frame helpers.
	// Image-lifetime cells survive retirement of the source or target region.
	void* const* continuationCell = nullptr;
};

// Parent identity is (region, guard), never a guest PC. The allocation and
// map are immutable after emission; the CPU alone owns heat and patching.
struct NativeTraceExit {
	NativeCodeRegion* parent;
	NativeBlockExitSite* site;
	NativeTraceSnapshot snapshot;
	u8 visits = 0;
};

struct NativeSideOrigin {
	std::shared_ptr<NativeCodeRegion> parent;
	const NativeTraceExit* exit = nullptr;
};

// Entry descriptors share one executable allocation. Source invalidation retires
// every entry which can reach its internal labels before this storage is freed.
class NativeCodeRegion : public std::enable_shared_from_this<NativeCodeRegion> {
public:
	NativeCodeRegion();
	// Synchronize on the receiving thread before entering worker-emitted code.
	void synchronizeInstructionStream() const;
	void retire(NativeRetirement reason);
#if defined(BMSX_NATIVE_PERF_MAP)
	void recordPerfMap(ExecutionDomainId domain, u32 slot, u32 firstPc) const;
#endif
	~NativeCodeRegion();
	NativeCodeRegion(const NativeCodeRegion&) = delete;
	NativeCodeRegion& operator=(const NativeCodeRegion&) = delete;
#if defined(BMSX_NATIVE_DECISION_MAP)
	struct Decision {
		const char* kind;
		std::uintptr_t instruction, cold;
		u32 guestPc;
		NativeBlockExit exit;
		std::source_location origin;
		const char* reason = "";
	};
	std::vector<Decision> decisions;
#endif
	size_t codeBytes = 0;
	NativeTraceLink traceLink = NativeTraceLink::NotRecorded;
	size_t snapshotBytes() const { return m_snapshotMaps.capacity() * sizeof(u32) + m_guards.capacity() * sizeof(NativeTraceExit); }
	size_t metadataBytes() const;
	// Side entries are private to guards, not independent code at their PC.
	std::span<const std::unique_ptr<NativeBlock>> sideTraces() const { return m_sideTraces; }
	u32 traceStartPc = 0;
	u32 sourceInstructions = 0;
	// The main RAM the generated code addresses through the pinned RAM base.
	u8* ram = nullptr;
private:
	friend class NativeCompiler;
	friend class CPU;
	friend class NativeCodeCache;
	friend class NativeFunctionCode;
	void withdrawFromCache();
	void* m_code = nullptr;
	std::vector<NativeBlockExitSite> m_exitSites;
	std::span<NativeBlockExitSite> m_inheritedCalls;
	std::vector<u32> m_snapshotMaps;
	std::vector<NativeTraceExit> m_guards;
	std::vector<std::unique_ptr<NativeBlock>> m_sideTraces; // LuaJIT root's nextside chain, in attachment order.
	NativeCodeRegion* m_root = this;
	std::vector<NativeRecordTemplate> m_constructors;
	std::unique_ptr<NativeTraceConstants> m_constants;
	std::vector<NativeInlineActivation> m_inlineFrames;
	std::vector<std::unique_ptr<NativeBlock>> m_privateBlocks;
	NativeCodeCache* m_cache = nullptr;
	// Only functions used by this region have a source descriptor.
	std::vector<NativeRegionSource> m_sources;
	PreparedCode* m_entryCode = nullptr;
	u32 m_entryWord = 0;
	NativeCodeRegion* m_older = nullptr;
	NativeCodeRegion* m_newer = nullptr;
};

class NativeBlock {
public:
	~NativeBlock();
	NativeBlock(const NativeBlock&) = delete;
	NativeBlock& operator=(const NativeBlock&) = delete;

	const NativeBlockExitSite* run(const ValueSpan& registers, NativeBlockRunState& state) const;
	void linkFrom(const NativeBlockExitSite& source);
	void* entryAddress() const { return m_body; }

	std::shared_ptr<NativeCodeRegion> region;
	u32 firstPc = 0;
	bool hasFusedJump = false;
	NativeBlockExitSite terminal;
	std::span<NativeBlockExitSite> sideExits;
	// Dependency extent includes the linear successors admitted by this entry.
	u16 sourceWords = 0;

private:
	friend class NativeFunctionCode;
	friend class NativeCodeRegion;
	friend struct NativeBlockLink;
	friend class CPU;
	friend class NativeLowering;
	friend class NativeCompiler;
	// General bus descriptors return to their C++ owner outside the guest FP
	// environment; null means that native dispatch completed normally.
	const NativeBlockExitSite* execute(NativeCpuRunState& state) const;
	NativeBlock() = default;
	void* m_body = nullptr;
	const NativeBlockGate* m_gate = nullptr;
	NativeBlockLink* m_incoming = nullptr;
};

} // namespace bmsx
