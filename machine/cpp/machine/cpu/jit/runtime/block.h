#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <span>
#include <array>
#include <vector>

#include "common/primitives.h"
#include "machine/cpu/constant_words.h"
#include "machine/cpu/register_words.h"
#include "machine/cpu/value_slots.h"
#include "machine/cpu/jit/exit_contract.h"
#include "machine/cpu/jit/limits.h"
#include "spec/bmsx/cartridge.h"
#if defined(BMSX_NATIVE_PERF_MAP)
#include "spec/blua32/execution_domain.h"
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#include "machine/cpu/diagnostic_execution_profile.h"
#endif

namespace bmsx {

struct Thread;
class CPU;
class Memory;
class NativeBlock;
class NativeBlockGate;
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
	std::intptr_t executableOffset = 0;
	// Offset from the executable view of the patch to its inline cold stub.
	i32 coldEntryOffset = 0;
	u32 admittedSlots = 0;
	NativeBlock* target = nullptr;
	NativeBlockLink* previous = nullptr;
	NativeBlockLink* next = nullptr;
};

struct NativeBlockRunState {
	ConstantWords constants;
	const RegisterWords* registers = nullptr;
	Memory* memory = nullptr;
	u32* cop0Words = nullptr;
	int remainingCycles = 0;
	// Owns the selector during the grant. CallFrame is rebound only when
	// its physical projection is needed outside the generated code.
	i32 registerBase = 0;
	void* exitCode = nullptr;
	// Host base of guest main RAM; the gate pins it for the whole native frame.
	u8* ram = nullptr;
	u32 windowWidth = 0;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	DiagnosticNativeOpcodeCounts diagnosticOpcodes;
#endif
};

// The dispatch cell owns the executable pointer. Retirement clears that
// cell, so a jump site never retains a pointer into retired code.
struct NativeIndirectTarget {
	const void* root;
	void* const* cell;
	u32 pc;
};

struct NativeBlockExitSite {
	NativeBlockExit exit = NativeBlockExit::Continue;
	// The final word is either the instruction head or the word after WIDE.
	u8 lastWordOffset = 0;
	mutable std::array<u8, CARTRIDGE_SLOT_COUNT> sideExitVisits{};
	NativeExitOperands operands{};
	int cycles = 0;
	u32 nextPc = 0;
	u32 currentPc = 0;
	u32 lastPc() const { return currentPc + lastWordOffset; }
	union {
		NativeBlockLink* link = nullptr;
		NativeIndirectTarget* indirectTarget;
	};
};

static_assert(sizeof(NativeExitOperands) == 8u);
static_assert(sizeof(NativeBlockExitSite) == 6u * sizeof(u32) + sizeof(void*));

// Entry descriptors share one executable allocation. Source invalidation retires
// every entry which can reach its internal labels before this storage is freed.
class NativeCodeRegion {
public:
	NativeCodeRegion();
	// Synchronize on the receiving thread before entering worker-emitted code.
	void synchronizeInstructionStream() const;
	void retire();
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
	friend class NativeLowering;
	friend class NativeCodeCache;
	friend class CPU;
	friend struct DecodedInstructionPage;
	friend struct NativeBlockPage;
	void withdrawFromCache();
	void* m_code = nullptr;
	std::vector<NativeBlockExitSite> m_exitSites;
	std::vector<NativeBlockLink> m_externalLinks;
	std::vector<NativeIndirectTarget> m_indirectTargets;
	NativeCodeCache* m_cache = nullptr;
	u8* m_residentFunction = nullptr;
	struct SourcePage {
		DecodedInstructionPage* page;
		// One-based page-local entry chain.
		u16 head = 0;
	};
	std::vector<SourcePage> m_pages;
	bool m_immutableSource = false;
	NativeCodeRegion* m_older = nullptr;
	NativeCodeRegion* m_newer = nullptr;
};

class NativeBlock {
public:
	~NativeBlock();
	NativeBlock(const NativeBlock&) = delete;
	NativeBlock& operator=(const NativeBlock&) = delete;

	const NativeBlockExitSite* run(const RegisterWords& registers, NativeBlockRunState& state) const;
	void linkFrom(const NativeBlockExitSite& source);

	std::shared_ptr<NativeCodeRegion> region;
	u32 firstPc = 0;
	int admissionCycles = 0;
	NativeBlockExitSite terminal;
	std::span<NativeBlockExitSite> sideExits;
	// Dependency extent includes the linear successors admitted by this entry.
	u16 sourceWords = 0;
	bool hasFusedJump = false;

private:
	friend struct DecodedInstructionPage;
	friend class NativeCodeRegion;
	friend struct NativeBlockLink;
	friend class CPU;
	friend class NativeLowering;
	friend class NativeCompiler;
	void execute(NativeCpuRunState& state) const;
	NativeBlock() = default;
	void* m_body = nullptr;
	// The admitted label follows the guarded label by just its window check.
	u16 m_windowAdmissionBytes = 0;
	u16 m_nextPageEntry = 0;
	u32 m_requiredSlots = 0;
	NativeBlockLink* m_incoming = nullptr;
};

} // namespace bmsx
