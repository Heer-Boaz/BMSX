#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <span>
#include <array>
#include <vector>

#include "common/primitives.h"
#include "machine/cpu/value_slots.h"
#include "machine/cpu/jit/exit_contract.h"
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
struct DecodedInstructionPage;
struct NativeRegionSource;
struct DecodedInstruction;
struct NativeCpuRunState;
struct NativeBlockExitSite;
struct NativeTableConstructor;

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

struct NativeBlockRunState {
	ConstValueSpan constants;
	CallFrame* frame = nullptr;
	GcHeap* heap = nullptr;
	const ValueSpan* globalValues = nullptr;
	const ValueSpan* systemGlobalValues = nullptr;
	u32* cop0Words = nullptr;
	StringId tableIndexKey = 0;
	int remainingCycles = 0;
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
	case NativeBlockExit::AllocateTable: case NativeBlockExit::Concat: case NativeBlockExit::ConcatRange:
		return true;
	default:
		return false;
	}
}

// Emission selects the binding from its compilation owner. Only installed
// code reaches the CPU gate, which always uses the decoded arm.
union NativeTableSlotBinding {
	i32* decoded;
	i32 standalone;
};

enum class NativeCallStrategy : u8 { Generic, Observe, Fixed };

struct NativeFixedCallBinding {
	NativeFixedCallPlan plan;
	std::array<void* const*, CARTRIDGE_SLOT_COUNT> entryCells;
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
struct NativeFrameHomes {
	std::array<int, NATIVE_INLINE_DEPTH + 1> tops;
	std::array<u32, NATIVE_INLINE_DEPTH> closures;
};

struct NativeBlockExitSite {
	NativeBlockExit exit = NativeBlockExit::Continue;
	mutable std::array<u8, CARTRIDGE_SLOT_COUNT> sideExitVisits{};
	mutable NativeCallStrategy callStrategy = NativeCallStrategy::Generic;
	NativeExitOperands operands{};
	int cycles = 0;
	NativeFrameTop top{};
	u32 nextPc = 0;
	u32 currentPc = 0;
	u32 lastPc = 0;
	// Branches and pre-CALL identity guards may link to native entries.
	// Table exits instead use the same storage for their callsite prediction.
	union {
		mutable NativeBlockLink link{};
		mutable NativeTableSlotBinding tableRead;
		mutable NativeTableSlotBinding tableStore;
		NativeTableConstructor* recordConstructor;
		mutable NativeFixedCallBinding fixedCall;
		DecodedInstruction* observingCall;
	};
	// Only a side exit inside an eliminated activation needs this frame map.
	const NativeInlineActivation* activation = nullptr;
	// Bound on CPU-side publication for CALL returns and same-frame helpers.
	// Image-lifetime cells survive retirement of the source or target region.
	std::array<void* const*, 2> continuationCells{};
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
	size_t codeBytes = 0;
	NativeTraceLink traceLink = NativeTraceLink::NotRecorded;
	size_t snapshotBytes() const { return m_snapshotMaps.capacity() * sizeof(u32) + m_guards.capacity() * sizeof(NativeTraceExit); }
	size_t metadataBytes() const { return snapshotBytes() + (m_constants ? m_constants->bytes() : 0); }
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
	friend struct DecodedInstructionPage;
	friend struct NativeBlockPage;
	void withdrawFromCache();
	void* m_code = nullptr;
	std::vector<NativeBlockExitSite> m_exitSites;
	std::span<NativeBlockExitSite> m_inheritedCalls;
	std::vector<u32> m_snapshotMaps;
	std::vector<NativeTraceExit> m_guards;
	std::vector<std::unique_ptr<NativeBlock>> m_sideTraces; // LuaJIT root's nextside chain, in attachment order.
	NativeCodeRegion* m_root = this;
	std::vector<NativeTableConstructor> m_constructors;
	std::unique_ptr<NativeTraceConstants> m_constants;
	std::vector<NativeInlineActivation> m_inlineFrames;
	std::vector<std::unique_ptr<NativeBlock>> m_privateBlocks;
	NativeCodeCache* m_cache = nullptr;
	// Only admitted source pages have descriptors. A page may own source
	// without owning a public entry into this region.
	std::vector<NativeRegionSource> m_sources;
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
	friend struct DecodedInstructionPage;
	friend class NativeCodeRegion;
	u16 m_nextPageEntry = 0;
	u8 m_scalarDispatch = 0;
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
