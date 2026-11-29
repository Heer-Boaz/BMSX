#pragma once



#include <array>
#include <bitset>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <new>
#include <span>
#include <string>
#include <type_traits>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

#include "common/scratchbuffer.h"
#include "common/object_storage_pool.h"
#include "common/primitives.h"
#include "machine/cpu/call_state.h"
#include "machine/cpu/memory_operation.h"
#include "machine/cpu/run_result.h"
#include "machine/cpu/thread.h"
#include "machine/execution_address_space.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/string_pool.h"
#include "spec/blua32/instruction_format.h"
#include "machine/cpu/execution_image.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/opcode.h"
#include "machine/cpu/value.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/execution_domain.h"
#include "spec/bmsx/memory_map.h"
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#include "machine/cpu/diagnostic_execution_profile.h"
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/runtime/code_cache.h"
#include "machine/cpu/jit/runtime/compilation_profile.h"
#include "machine/cpu/jit/source.h"
#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/demand_queue.h"
#endif
#endif
#if defined(BMSX_NATIVE_GATE_PROFILE)
#include "machine/cpu/jit/runtime/gate_profile.h"
#endif

namespace bmsx {

namespace test { class GcHeap; }

class CPU;
class NativeCompilerWorker;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
struct NativeArithmeticFeedback;
struct NativeBlockExitSite;
struct NativeBlockRunState;
struct NativeCpuRunState;
#endif
struct NativeCompilationSource;
struct NativeCodeSourcePage;
struct NativeWarmupAdmission;
struct NativeWarmupPages;
class IrqController;
class Memory;
enum class RamAperture : u8;
class DeviceScheduler;
struct MappedPageBinding;


// Host-only configuration. Registers are borrowed; never retain them or execute guest code.
struct InstructionObserverBinding {
	std::array<std::unordered_set<u32>, EXECUTION_DOMAIN_COUNT> points;
	void (*observe)(void*, ExecutionDomainId, u32, ConstValueSpan) = nullptr;
	void* context = nullptr;
};

using ExecutionHook = bool (*)(void*, ExecutionDomainId, u32);

struct ExecutionHookBinding {
	ExecutionHook hook;
	void* context;
	ExecutionDomainMask domainMask;
	ExecutionDomainMask preMaskableInterruptDomainMask;
};

// Main RAM owns language heap and stack records. Only CPU latches live here.
struct CpuRuntimeState {
	ExecutionDomainId executionCartridgeSlot = SYSTEM_EXECUTION_DOMAIN_ID;
	ExecutionDomainMask executionResidencyMask = 0;
	bool hardHalted = false;
	u32 registerBacking = 0;
	u32 registerCapacity = 0;
	u32 registerBase = 0;
	bool nmiActive = false;
	ExecutionDomainId lastExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	u32 pc = 0;
	u32 lastPc = 0;
	bool haltedUntilIrq = false;
	bool exceptionActive = false;
	bool interruptEventPending = false;
	bool memoryWriteBlocked = false;
	uint32_t memoryWriteBlockedAddress = 0;
	PendingMemoryOperation pendingMemory;
	u32 statusWord = CPU_STATUS_CART_ENTRY;
	u32 systemVectorWord = 0u;
	u32 irqVectorWord = 0u;
	u32 previousRootContextWord = 0u;
	u32 causeWord = 0;
	u32 epcWord = 0;
	u32 badAddressWord = 0;
	u32 svcOperandsWord = 0;
	u32 windowRequestWord = 0;
	u32 stringIndexTableWord = 0;
	u32 exceptionDomainWord = 0;
	u32 exceptionBasis = 0;
	u32 exceptionBacking = 0;
	u32 exceptionCapacity = 0;
	u32 vectorBacking = 0;
	u32 vectorCapacity = 0;
	u32 nmiReturnCauseWord = 0;
	u32 nmiReturnEpcWord = 0;
	u32 nmiReturnBadAddressWord = 0;
	u32 nmiReturnExceptionDomainWord = 0;
	bool nonMaskableInterruptPending = false;
	bool yieldRequested = false;
	bool operator==(const CpuRuntimeState&) const = default;
};

enum class AcceptedInterruptKind : uint8_t {
	None = 0,
	Maskable = 1,
	NonMaskable = 2,
};


class CPU : public MappedPageInvalidator {
public:
	CPU(
		Memory& memory,
		IrqController& irqController,
		ExecutionAddressSpace& executionAddressSpace
	);
	~CPU() override;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	void setNativeCompilationProfiling(bool enabled);
	NativeCompilationProfile readNativeCompilationProfile() const;
	// Host-only preparation after boot/reset and before guest execution.
	void prepareSystemNativeCode();
#endif
	void invalidateMappedWords(u64 key, u32 firstWord, u32 endWord) override;
	void invalidateMappedRange(u64 firstKey, u64 endKey) override;

	void reset();
	void replaceExecutionImage(Blua32ExecutionBoot executionBoot);
	bool isExecutionDomainResident(ExecutionDomainId executionDomainId) const;
	bool isCartridgeExecutionActive() const { return m_activeExecutionDomainId >= 0; }
	ExecutionDomainId activeCartridgeSlot() const { return m_activeExecutionDomainId; }
	MappedBusSignals readExecutionBusSignals() const { return m_executionBusSignals; }
	StringPool& stringPool() { return m_stringPool; }
	const StringPool& stringPool() const { return m_stringPool; }
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	const DiagnosticExecutionProfile& diagnosticExecutionProfile() const { return m_diagnosticExecutionProfile; }
#endif
#if defined(BMSX_NATIVE_GATE_PROFILE)
	const NativeGateProfile& nativeGateProfile() const { return m_nativeGateProfile; }
#endif
	Memory& memory() { return m_memory; }
	const Memory& memory() const { return m_memory; }


	// The issuer is a settled, non-reset activation outside exception execution.
	bool fixedInterruptActive() const { return m_exceptionActive; }
	bool fixedInterruptDefersReset() const { return fixedInterruptActive() && (m_runSignals & RunHardHalted) == 0u; }
	bool systemResetInput() const { return m_systemResetInput; }
	void setSystemResetInput(bool requested) { m_systemResetInput = requested; }
	bool systemResetInhibited() const {
		return (m_cop0Words[COP0_STATUS] & CPU_STATUS_INHIBIT_RESET) != 0u || fixedInterruptDefersReset();
	}
	// Move an evicted snapshot here to reuse its storage without copying it.
	CpuRuntimeState captureRuntimeState() const;
	void restoreRuntimeState(const CpuRuntimeState& state);
	void requestYield();
	void haltUntilIrq();
	void clearHaltUntilIrq();
	bool isHaltedUntilIrq() const {
		return m_haltedUntilIrq;
	}
	bool isMemoryWriteBlocked() const { return (m_runSignals & RunMemoryBlocked) != 0u; }
	uint32_t stalledMemoryWriteAddress() const { return m_memoryWriteBlockedAddress; }
	void resumeMemoryWrite(uint32_t address);
	void abortStalledMemoryWrite() { m_runSignals &= ~RunMemoryBlocked; m_pendingMemory.kind = PendingMemoryKind::None; }
	bool isUserMode() const { return (m_cop0Words[COP0_STATUS] & CPU_STATUS_USER_MODE_CURRENT) != 0u; }
	void requestNonMaskableInterrupt();
	void cancelNonMaskableInterrupt() { m_runSignals &= ~RunNonMaskableInterrupt; }
	bool canAcceptMaskableInterruptLine() const;
	AcceptedInterruptKind peekPendingInterrupt() const;
	bool enterPendingInterrupt();
	void setInstructionObserver(InstructionObserverBinding binding);

	void setExecutionHook(ExecutionHookBinding binding);
	RunResult run(int instructionBudget,
		CpuRunKind kind = CpuRunKind::Direct, const DeviceScheduler* deviceClock = nullptr);

	ExecutionDomainId readLastExecutionDomain() const;
	// Instruction start (including WIDE), inspected only during CPU execution.
	u32 readCurrentInstructionPc() const;
	u32 readEpcWord() const;
	u32 readCauseWord() const;
	u32 readBadAddressWord() const;
	u32 readExceptionDomainWord() const;
	void writeEpcWord(u32 value);
	u32 readNmiReturnEpcWord() const;
	void writeNmiReturnEpcWord(u32 value);

	// Current runUntilDepth grant; consumed by the caller, not checkpoint state.
	int instructionBudgetRemaining = 0;
	u32 pc() const { return m_pc; }
	u32 lastPc = 0;

private:
	friend class test::GcHeap;
	using RunEntry = RunResult (*)(CPU&, int);
	enum class GrantAdmission : u8 { Admitted, Halted, RequestedYield, OutOfCycles };

	GrantAdmission admitGrant(int remainingCycles) const;
	static RunResult runNormal(CPU& cpu, int instructionBudget);
	static RunResult runInstrumented(CPU& cpu, int instructionBudget);
	template <bool Instrumented>
	RunResult runLoop(
		int instructionBudget
	);
	void decodeConstantPool(Blua32ExecutionImage& image, Span<const u8> records);
	void bindConstantStrings(Blua32ExecutionImage& image, u32 stringBinding);
	enum class ExecutionImageUpdate { Restore, Select, UseInstalled };
	std::unique_ptr<Blua32ExecutionImage> activateExecutionImage(Blua32ExecutionBoot boot,
		ExecutionImageUpdate update);
	Blua32ExecutionImage* executionImageForDomain(ExecutionDomainId executionDomainId);
	Blua32ExecutionImage* instructionImage(u32 pc) const;
	static MappedBusSignals executionBusSignalsForDomain(ExecutionDomainId executionDomainId);
	void latchActiveExecutionImage(ExecutionDomainId domain, Blua32ExecutionImage* image);
	void invalidateDecodedWords(u64 key, u32 firstWord, u32 endWord);
	DecodedInstructionPage& pageForPc(Blua32ExecutionImage& image, u32 pc);
	void refreshDecodedFusion(Blua32ExecutionImage& image, DecodedInstructionPage& page, u32 pageOffset, u32 pc);
	bool decodeInstruction(Blua32ExecutionImage& image, DecodedInstructionPage& page, u32 pageOffset, u32 pc, bool allowFusion);
	void decodeInstructionWords(Blua32ExecutionImage& image, DecodedInstructionPage& page, u32 pageOffset,
		u32 pc, u32 sourceWord, u32 bodyWord, bool instructionCacheable, DecodedInstructionPage* bodyPage);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	bool decodeBackedInstruction(Blua32ExecutionImage& image, DecodedInstructionPage& page, u32 pageOffset,
		u32 pc, MappedBusSignals busSignals, NativeWarmupPages* requested = nullptr);
#endif
	bool readFunctionRecord(
		Blua32ExecutionImage& image,
		u32 address,
		MappedBusSignals busSignals
	);
	bool readFunctionRecordOnBus(
		Blua32ExecutionImage& ambientExecutionImage,
		u32 address,
		MappedBusSignals busSignals
	);
	void executeControlWrite(int source, int field);
	bool executeWordStores(u32 address, int source, int count);
	bool continueWordStores(u32 address, int source, int count);
	RamAperture dataAperture(u32 address, u32 bytes) const;
	void executeMemoryLoad(int destination, MemoryAccessKind kind, u32 address);
	bool executeMemoryStore(int source, MemoryAccessKind kind, u32 address);
	bool continueMemoryStore(int source, MemoryAccessKind kind, u32 address);
	static u32 readRKPayload(const Blua32ExecutionImage& image, const ValueSpan& registers, int rk) {
		return rk < 0 ? image.constPool.payload(-1 - rk) : registers.payload(rk);
	}
	static Value readRK(const Blua32ExecutionImage& image, const ValueSpan& registers, int rk) {
		if (rk < 0) {
			return image.constPool.get(static_cast<size_t>(-1 - rk));
		}
		return registers.get(static_cast<size_t>(rk));
	}

	void skipNextInstruction();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	friend class NativeBlockGate;
	friend struct NativeCpuRunState;
	friend class NativeLowering;
	static void* dispatchNativeExit(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept;
	static void retireNativeRegisterJump(NativeCpuRunState* run, const NativeBlockExitSite* exit, u32 target) noexcept;
	void compileNativeRoot(Blua32ExecutionImage&, u32 functionAddress, DecodedInstructionPage&, u32 pc, MappedBusSignals);
	void prepareNativeBlock(Blua32ExecutionImage&, DecodedInstructionPage&, u32 pc, MappedBusSignals);
	bool prepareNativeFunction(Blua32ExecutionImage&, const Blua32RomFunctionVersion&, u32 rootPc,
		MappedBusSignals, NativeWarmupAdmission* = nullptr);
	void observeNativeArithmeticReplay(DecodedInstructionPage&, u32 word, NativeArithmeticFeedback assumption, Value left, Value right);
	void retireNativeInstructionUsers(DecodedInstructionPage&, u32 word);
	void recompileNativeSource(DecodedInstructionPage&, u32 changedWord, u32 sourcePc);
	void prepareNativeImageCode(Blua32ExecutionImage& image, std::optional<u32> entryPc);
	void discoverNativeSource(Blua32ExecutionImage& image, NativeCompilationSource& source, std::vector<u32>* outgoing,
		NativeWarmupPages* requested = nullptr);
	void prepareNativeSources(Blua32ExecutionImage&, std::span<NativeCompilationSource* const>, u32 rootPc, NativeWarmupPages* = nullptr);
	void synchronizeNativeHistoryWrites();
	bool installNativeRegion(Blua32ExecutionImage& image, std::span<const NativeCodeSourcePage>, u32 slot,
		std::vector<std::unique_ptr<NativeBlock>> blocks, NativeCodeAdmission);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	void publishNativeCompilation();
	void serviceNativeDemand();
	NativeDemandQueue m_nativeDemand;
	void discardNativeCompilation();
	std::unique_ptr<NativeCompilerWorker> m_nativeCompilerWorker;
	struct PendingNativeCompilation {
		Blua32ExecutionImage* image = nullptr;
		std::array<NativeCodeSourcePage, NATIVE_VERSION_REGION_MAX_PAGES> pages;
		// Feedback belongs to a decoded instruction head, not to all its
		// backing words or the rest of the physical page.
		std::array<std::bitset<DECODED_PAGE_WORDS>, NATIVE_VERSION_REGION_MAX_PAGES> feedbackHeads;
		u32 pageCount = 0, slot = 0, rootPc = 0;
		bool invalidated = false;
		std::span<const NativeCodeSourcePage> sources() const { return std::span(pages).first(pageCount); }
	} m_pendingNativeCompilation;
#endif
	NativeCodeCache m_nativeCode;
	NativeCompiler m_nativeCompiler;
	NativeSourceWorkspace m_nativeSourceWorkspace;
	bool m_nativeHistoryWrites = false;
	bool m_nativeCompilationProfiling = false;
	NativeCompilationProfile m_nativeCompilationProfile;
#endif
	void executeSupervisorCall(int source, int width);
	void enterSynchronousException(u32 causeWord);
	void returnFromException();
	void enterSynchronousAddressException(u32 causeWord, u32 address);
	void enterInstructionFetchException(u32 causeWord, u32 pc);
	void enterException(Blua32ExecutionImage& vectorImage, u32 functionAddress, u32 causeWord, u32 epcWord);
	bool supervisorSystemInstruction() const {
		return !isUserMode() && m_activeExecutionDomainId == SYSTEM_EXECUTION_DOMAIN_ID
			&& m_currentInstructionPc - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE;
	}
	void selectRamEnd(u32 address);
	void installSystemVector(u32 address, int field);
	bool selectBacking(u32 address, u32 capacity, u32 basis);
	void faultRegisterExtent(u32 count);
	void hardHalt();
	void blockMappedWrite(uint32_t address);
	void resumePendingMemoryOperation();

	std::array<
		std::unique_ptr<Blua32ExecutionImage>,
		EXECUTION_DOMAIN_COUNT
	> m_executionImagesByDomain;
	ExecutionDomainMask m_unpublishedRomMask = 0u;
	Blua32ExecutionImage* m_systemImage = nullptr;
	Blua32ExecutionImage* m_activeExecutionImage = nullptr;
	ExecutionDomainId m_activeExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	MappedBusSignals m_executionBusSignals = MAPPED_BUS_MASTER_CPU;
	bool m_haltedUntilIrq = false;
	bool m_exceptionActive = false;
	bool m_interruptEventPending = false;
	bool m_systemResetInput = false; // Board latch, serialized by SystemController.
	// One set of live CPU stop signals for the interpreter and native grants.
	enum RunSignal : u32 {
		RunMemoryBlocked = 1u << 0, RunHardHalted = 1u << 1, RunNonMaskableInterrupt = 1u << 2,
		RunYield = 1u << 3, RunThreadSwitch = 1u << 4,
	};
	u32 m_runSignals = 0u;
	uint32_t m_memoryWriteBlockedAddress = 0;
	PendingMemoryOperation m_pendingMemory;
	int remainingDeviceCycles() const;
	CpuRunKind m_runKind = CpuRunKind::Idle;
	const DeviceScheduler* m_deviceClock = nullptr;
	DecodedInstructionPage* m_decodedPage = nullptr;
	bool m_compilationEntry = true;
	ValueSpan m_registers, m_backingSlots;
	u32 m_registerBase = 0;
	bool m_nmiActive = false;
	u32 m_pc = 0;
	u32 m_currentInstructionPc = 0;
	ExecutionDomainId m_lastExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	std::array<u32, COP0_STRING_INDEX_TABLE + 1u> m_cop0Words{};
	u32 m_nmiReturnCauseWord = 0;
	u32 m_nmiReturnEpcWord = 0;
	u32 m_nmiReturnBadAddressWord = 0;
	u32 m_nmiReturnExceptionDomainWord = 0;
	ExecutionHookBinding m_executionHookBinding{nullptr, nullptr, 0u, 0u};
	InstructionObserverBinding m_instructionObserver;
	RunEntry m_runEntry = &CPU::runNormal;
	Memory& m_memory;
	IrqController& m_irqController;
	ExecutionAddressSpace& m_executionAddressSpace;
	Span<const u8> m_executionReadView;
	Blua32FunctionRecordLatch m_functionRecordLatch;
	StringPool m_stringPool;


#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	DiagnosticExecutionProfile m_diagnosticExecutionProfile;
#endif
#if defined(BMSX_NATIVE_GATE_PROFILE)
	NativeGateProfile m_nativeGateProfile;
#endif
};

} // namespace bmsx
