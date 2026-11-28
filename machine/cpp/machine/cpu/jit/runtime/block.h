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
class Memory;
class NativeBlock;
class NativeBlockGate;
enum class NativeRetirement : u8;
class NativeLowering;
class NativeCompiler;
class NativeCodeCache;
struct DecodedInstructionPage;
struct DecodedInstruction;
struct NativeCpuRunState;
struct NativeBlockExitSite;

struct NativeBlockLink {
	void disconnect();
	std::uintptr_t patchAddress = 0;
	std::uintptr_t coldEntry = 0;
	std::intptr_t executableOffset = 0;
	u32 admittedSlots = 0;
	NativeBlock* target = nullptr;
	NativeBlockLink* previous = nullptr;
	NativeBlockLink* next = nullptr;
};

struct NativeBlockRunState {
	ConstValueSpan constants;
	CallFrame* frame = nullptr;
	Memory* memory = nullptr;
	const ValueSpan* globalValues = nullptr;
	const ValueSpan* systemGlobalValues = nullptr;
	u32* cop0Words = nullptr;
	int remainingCycles = 0;
	// Exclusive live extent relative to the unshifted frame origin.
	i32 physicalTop = 0;
	// Owns the selector during the grant. CallFrame is rebound only when
	// its physical projection is needed outside the generated code.
	i32 registerBase = 0;
	u32 closure = 0;
	i32 stackOrigin = 0;
	u32 frameDepth = 0;
	void* exitCode = nullptr;
	// Host base of guest main RAM; the gate pins it for the whole native frame.
	u8* ram = nullptr;
	u32 windowWidth = 0;
	void readWindow(const CallFrame& frame) noexcept;
	void publishRegisterBase() const noexcept;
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

struct NativeFixedCallPlan {
	u32 prototype, entryPc, capacity;
	int copied, padded;
	u32 codeFunction;
};

struct NativeFixedCallBinding {
	NativeFixedCallPlan plan;
	std::array<void* const*, CARTRIDGE_SLOT_COUNT> entryCells;
};


struct NativeBlockExitSite {
	NativeBlockExit exit = NativeBlockExit::Continue;
	mutable std::array<u8, CARTRIDGE_SLOT_COUNT> sideExitVisits{};
	mutable NativeCallStrategy callStrategy = NativeCallStrategy::Generic;
	NativeExitOperands operands{};
	int cycles = 0;
	int registerTop = 0;
	u32 nextPc = 0;
	u32 currentPc = 0;
	u32 lastPc = 0;
	// Only Continue edges can link to another native entry. Table side
	// exits instead use the same storage for their callsite prediction.
	union {
		mutable NativeBlockLink link{};
		mutable NativeTableSlotBinding tableRead;
		mutable NativeTableSlotBinding tableStore;
		mutable NativeFixedCallBinding fixedCall;
		DecodedInstruction* observingCall;
	};
	// Bound on CPU-side publication for CALL returns and same-frame helpers.
	// Image-lifetime cells survive retirement of the source or target region.
	std::array<void* const*, 2> continuationCells{};
};

// Entry descriptors share one executable allocation. Source invalidation retires
// every entry which can reach its internal labels before this storage is freed.
class NativeCodeRegion {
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
	u32 sourceInstructions = 0;
	// The main RAM the generated code addresses through the pinned RAM base.
	u8* ram = nullptr;
private:
	friend class NativeCompiler;
	friend class NativeCodeCache;
	friend struct DecodedInstructionPage;
	friend struct NativeBlockPage;
	void withdrawFromCache();
	void* m_code = nullptr;
	std::vector<NativeBlockExitSite> m_exitSites;
	NativeCodeCache* m_cache = nullptr;
	std::array<DecodedInstructionPage*, NATIVE_VERSION_REGION_MAX_PAGES> m_pages{};
	// One-based page-local entry chains; zero is the empty chain.
	std::array<u16, NATIVE_VERSION_REGION_MAX_PAGES> m_pageEntries{};
	u8 m_pageCount = 0;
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

	std::shared_ptr<NativeCodeRegion> region;
	u32 firstPc = 0;
	bool hasFusedJump = false;
	NativeBlockExitSite terminal;
	std::span<NativeBlockExitSite> sideExits;
	int admissionCycles = 0;
	// Dependency extent includes the linear successors admitted by this entry.
	u16 sourceWords = 0;

private:
	friend struct DecodedInstructionPage;
	friend class NativeCodeRegion;
	u16 m_nextPageEntry = 0;
	friend struct NativeBlockLink;
	friend class CPU;
	friend class NativeLowering;
	friend class NativeCompiler;
	void execute(NativeCpuRunState& state) const;
	NativeBlock() = default;
	void* m_body = nullptr;
	void* m_windowAdmittedBody = nullptr;
	u32 m_requiredSlots = 0;
	const NativeBlockGate* m_gate = nullptr;
	NativeBlockLink* m_incoming = nullptr;
};

} // namespace bmsx
