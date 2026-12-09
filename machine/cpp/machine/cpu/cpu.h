#pragma once

#include "machine/cpu/jit/runtime/exit_trace.h"

#include "machine/cpu/gc_heap.h"
#include "machine/cpu/builtin_values.h"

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
#include <variant>
#include <vector>

#include "common/scratchbuffer.h"
#include "common/object_storage_pool.h"
#include "common/primitives.h"
#include "machine/cpu/call_state.h"
#include "machine/cpu/memory_operation.h"
#include "machine/cpu/run_result.h"
#include "machine/cpu/thread.h"
#include "machine/cpu/closure.h"
#include "machine/cpu/static_closure_index.h"
#include "machine/cpu/string_format.h"
#include "machine/cpu/string_pattern.h"
#include "machine/execution_address_space.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/global_bank.h"
#include "machine/cpu/heap_allocator.h"
#include "machine/cpu/lua_heap.h"
#include "spec/blua32/instruction_format.h"
#include "machine/cpu/execution_image.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/opcode.h"
#include "machine/cpu/table.h"
#include "machine/cpu/value.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/execution_domain.h"
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
#include "machine/cpu/diagnostic_gc_profile.h"
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#include "machine/cpu/diagnostic_execution_profile.h"
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/runtime/code_cache.h"
#include "machine/cpu/jit/runtime/compilation_profile.h"
#include "machine/cpu/jit/source.h"
#include "machine/cpu/jit/trace_recording.h"
#endif
#if defined(BMSX_NATIVE_GATE_PROFILE)
#include "machine/cpu/jit/runtime/gate_profile.h"
#endif

namespace bmsx {

class CPU;
class NativeCompilerWorker;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
enum class NativeBuiltinCallOutcome : u32;
struct NativeArithmeticFeedback;
struct NativeBlockExitSite;
struct NativeBlockRunState;
struct NativeCpuRunState;
#endif
struct NativeSourceWorkspace;
struct NativeCodeSource;
class GcHeap;
class IrqController;
class Memory;
struct MappedPageBinding;

class TableRecord;
class BuiltinResultsScratchScope {
public:
	BuiltinResultsScratchScope(CPU& cpu, BuiltinResults& out) noexcept;
	BuiltinResultsScratchScope(const BuiltinResultsScratchScope&) = delete;
	BuiltinResultsScratchScope& operator=(const BuiltinResultsScratchScope&) = delete;
	BuiltinResultsScratchScope(BuiltinResultsScratchScope&& other) noexcept;
	BuiltinResultsScratchScope& operator=(BuiltinResultsScratchScope&& other) = delete;
	~BuiltinResultsScratchScope();

	BuiltinResults& get() noexcept { return *m_out; }

private:
	CPU* m_cpu = nullptr;
	BuiltinResults* m_out = nullptr;
};

enum class AllocationRecovery : u32 { None, Current, RetryCurrent, Fresh, RetryFresh };
enum class PendingAllocationKind : u32 { TableAssignment, TableCreation, TemplateCopy };
struct PendingTableAssignment {
	u32 receiver;
	Value key, value;
	bool operator==(const PendingTableAssignment&) const = default;
};
struct PendingTableCreation {
	int destination, arraySize, hashSize;
	bool operator==(const PendingTableCreation&) const = default;
};
// TDUP of the frame's image template with this ordinal.
struct PendingTemplateCopy {
	int destination;
	u32 ordinal;
	bool operator==(const PendingTemplateCopy&) const = default;
};
struct PendingAllocation {
	using Operands = std::variant<PendingTableAssignment, PendingTableCreation, PendingTemplateCopy>;
	AllocationRecovery recovery = AllocationRecovery::None;
	u32 instructionPc = 0, lastPc = 0, nextPc = 0;
	Operands operands{};
	bool operator==(const PendingAllocation&) const = default;
};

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
	ExecutionDomainId programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	GlobalBankState systemGlobals;
	GlobalBankState globals;
	ExecutionDomainMask executionResidencyMask = 0;
	std::array<u32, EXECUTION_DOMAIN_COUNT> constantPoolBases{}, globalMapBases{};
	bool hardHalted = false;
	Value stringIndexTable = valueNil();
	u32 rootThreadAddress = 0;
	u32 activeThreadAddress = 0;
	u32 completionThreadAddress = 0;
	std::vector<Value> completionValues;
	ExecutionDomainId lastExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	u32 lastPc = 0;
	// HALT executed and no interrupt has been accepted since.
	bool waitingForInterrupt = false;
	bool interruptEventPending = false;
	bool memoryWriteBlocked = false;
	uint32_t memoryWriteBlockedAddress = 0;
	PendingMemoryOperation pendingMemory;
	PendingAllocation pendingAllocation;
	u32 statusWord = CPU_STATUS_CART_ENTRY;
	u32 causeWord = 0;
	u32 epcWord = 0;
	u32 badAddressWord = 0;
	u32 luaFaultReasonWord = 0;
	u32 exceptionDomainWord = 0;
	u32 nmiReturnCauseWord = 0;
	u32 nmiReturnEpcWord = 0;
	u32 nmiReturnBadAddressWord = 0;
	u32 nmiReturnLuaFaultReasonWord = 0;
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
	BMSX_TRACE_ONLY(void observeNativeTrace(NativeTraceObserver* observer) { m_traceObserver = observer; })
	void setNativeCompilationProfiling(bool enabled);
	NativeCompilationProfile readNativeCompilationProfile() const;
	// Host-only preparation after boot/reset and before guest execution.
	void prepareSystemNativeCode();
#endif
	void invalidateMappedWords(u64 key, u32 firstWord, u32 endWord) override;
	void bindPhysicalFrames(Thread& thread);
	void invalidateMappedRange(u64 firstKey, u64 endKey) override;

	void reset();
	void installBootPrimitives();
	void replaceExecutionImage(Blua32ExecutionBoot executionBoot);
	FunctionPrototype readClosureBinding(u32 closure);
	bool isExecutionDomainResident(ExecutionDomainId executionDomainId) const;
	void clearExecutionEnvironment();
	bool isCartridgeExecutionActive() const { return m_activeExecutionDomainId >= 0; }
	ExecutionDomainId activeCartridgeSlot() const { return m_activeExecutionDomainId; }
	MappedBusSignals readExecutionBusSignals() const { return m_executionBusSignals; }
	StringPool& stringPool() { return m_stringPool; }
	const StringPool& stringPool() const { return m_stringPool; }
	LuaHeap& luaHeap() { return m_luaHeap; }
	const LuaHeap& luaHeap() const { return m_luaHeap; }
	HeapAllocator& heapAllocator() { return m_heapAllocator; }
	const HeapAllocator& heapAllocator() const { return m_heapAllocator; }
	GcHeap& gcHeap() { return m_heap; }
	const GcHeap& gcHeap() const { return m_heap; }
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	const DiagnosticGcProfile& diagnosticGcProfile() const { return m_diagnosticGcProfile; }
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	const DiagnosticExecutionProfile& diagnosticExecutionProfile() const { return m_diagnosticExecutionProfile; }
#endif
#if defined(BMSX_NATIVE_GATE_PROFILE)
	const NativeGateProfile& nativeGateProfile() const { return m_nativeGateProfile; }
#endif
	Memory& memory() { return m_memory; }
	const Memory& memory() const { return m_memory; }
	void setGlobalByKey(StringId key, const Value& value);
	void setSystemGlobalByKey(StringId key, const Value& value);
	Value getSystemGlobalByKey(StringId key) const;
	Value getGlobalByKey(StringId key) const;
	size_t globalSlotCount() const { return m_globalBank.count(); }

	Value createBuiltinFunction(BuiltinFunctionId id);
	TableRecord createTable(int arraySize = 0, int hashSize = 0);

	void beginCompletionCall(u32 closure, BuiltinArgsView args = {});
	void beginCompletionCallInExecutionDomain(
		ExecutionDomainId executionDomainId,
		u32 functionAddress
	);
	void requirePublishedState() const;
	// Move an evicted snapshot here to reuse its storage without copying it.
	CpuRuntimeState captureRuntimeState(std::vector<Value> completionStorage = {}) const;
	void restoreRuntimeState(const CpuRuntimeState& state);
	void requestYield();
	void haltUntilIrq();
	void clearHaltUntilIrq();
	// HALT is a state of the CPU, as WFI is on a conventional one: it ends
	// when an exception is entered or a host call begins, whichever frame
	// executed it. Guest code re-tests its condition after HALT returns.
	bool isHaltedUntilIrq() const { return (m_runSignals & RunWaitingInterrupt) != 0u; }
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
	// Run the active thread until its grant is spent or it stops. There is no
	// target depth: a run ends where a boundary frame returns, as LuaJIT leaves
	// the VM at a FRAME_C link (vm_arm.dasc ->vm_return). Halted: the thread has
	// no frame, or the CPU halted. Returned: a completion frame returned to a
	// live caller.
	RunResult run(int instructionBudget, CpuRunKind kind = CpuRunKind::Direct);
	bool allocationParked() const { return m_pendingAllocation.recovery != AllocationRecovery::None; }
	bool allocationReady() const {
		return m_pendingAllocation.recovery == AllocationRecovery::RetryCurrent
			|| m_pendingAllocation.recovery == AllocationRecovery::RetryFresh;
	}
	bool advanceAllocationRecovery();
	void resumeAllocation();
	void collectHeap(Value root0 = valueNil(), Value root1 = valueNil(), Value root2 = valueNil(), u32 growingThread = 0u);
	size_t stepHeap(Value root0, Value root1, Value root2, u32 growingThread = 0u);
	bool collecting() const { return m_heap.active(); }
	class LocalRootsScope {
	public:
		LocalRootsScope(const LocalRootsScope&) = delete;
		LocalRootsScope& operator=(const LocalRootsScope&) = delete;
		LocalRootsScope(LocalRootsScope&& other) noexcept;
		LocalRootsScope& operator=(LocalRootsScope&& other) = delete;
		~LocalRootsScope();

	private:
		friend class CPU;

		explicit LocalRootsScope(CPU& cpu);

		CPU* m_cpu = nullptr;
		size_t m_base = 0;
	};
	LocalRootsScope acquireLocalRoots();

	Thread* activeThread() const { return m_activeThread; }
	Thread* rootThread() { return &m_rootView; }
	const Thread* rootThread() const { return &m_rootView; }
	// Whether the active thread has a frame to run (ThreadField::Base is not 0).
	bool hasFrame() const { return m_activeThread->currentFrame != nullptr; }
	// How many frames the active thread has: a walk of its links, for debugger readers.
	int getFrameDepth() const { return static_cast<int>(m_activeThread->frameDepth()); }
	ExecutionDomainId readFrameExecutionDomain(int frameIndex) const;
	ExecutionDomainId readLastExecutionDomain() const;
	// Instruction start (including WIDE), inspected only during CPU execution.
	u32 readCurrentInstructionPc() const;
	u32 readFrameFunctionAddress(int frameIndex) const;
	u32 readFramePc(int frameIndex) const;
	u32 readFrameCallSitePc(int childFrameIndex) const;
	bool completionCallPending() const;
	bool readFrameReturnsToCompletionLatch(int frameIndex) const;
	void abortCompletionCall(int frameIndex);
	auto readCompletionValues() const -> ConstValueSpan;
	bool isExceptionFrame(int frameIndex) const;
	int readExceptionReturnFrameDepth() const;
	bool isNonMaskableExceptionFrame(int frameIndex) const;
	int getFrameRegisterCount(int frameIndex) const;
	Value readFrameRegister(int frameIndex, int registerIndex) const;
	int getFrameUpvalueCount(int frameIndex) const;
	Value readFrameUpvalue(int frameIndex, int upvalueIndex) const;
	Value readClosureUpvalue(u32 closure, int upvalueIndex) const;
	u32 readEpcWord() const;
	u32 readCauseWord() const;
	u32 readBadAddressWord() const;
	u32 readLuaFaultReasonWord() const;
	u32 readExceptionDomainWord() const;
	void writeEpcWord(u32 value);
	u32 readNmiReturnEpcWord() const;
	void writeNmiReturnEpcWord(u32 value);
	void writeFrameExecution(
		int frameIndex,
		ExecutionDomainId executionDomainId,
		u32 functionAddress,
		u32 pc
	);

	// Current run grant; consumed by the caller, not checkpoint state.
	int instructionBudgetRemaining = 0;
	u32 lastPc = 0;

private:
	// Scalar-loop branch tracking for an exact lastPc (cpu.cpp rule 2): the
	// first prepared word of the current straight-line run, and the word that
	// jumped to it (null: the run started at a published frame PC, so lastPc
	// is its predecessor). Members, not loop locals: written only by taken
	// transfers, read only when publishing, so they must not hold registers
	// that the per-instruction state (ip, word, op) needs.
	const u32* m_runStart = nullptr;
	const u32* m_runSource = nullptr;

	friend class BuiltinResultsScratchScope;
	friend class GcHeap;
	friend class LuaHeap;
	using RunEntry = RunResult (*)(CPU&, int);
	enum class GrantAdmission : u8 { Admitted, Halted, Returned, RequestedYield, Yielded };

	GrantAdmission admitGrant(const Thread&, int remainingCycles);
	static RunResult runNormal(CPU& cpu, int instructionBudget);
	static RunResult runInstrumented(CPU& cpu, int instructionBudget);
	void publishScalarFrontier(CallFrame& frame, u32 pc, u32 nextPc, int budget);
	static u8 singleStepOp(const PreparedCode& code, u32 index, u8 op);
	template <bool Instrumented>
	RunResult runLoop(int instructionBudget);
	// Ordinary CALL arguments borrow frame slots by index so backing growth can
	// rebind them. Detached implicit calls carry complete Values until admission.
	struct CallValueSource {
		CallFrame* frame;
		const Value* detached;
		int base, count;
		BuiltinArgsView values() const {
			if (count == 0) return {};
			return frame
				? BuiltinArgsView(frame->thread->stack.subspan(frame->stackBase() + base, count))
				: BuiltinArgsView(detached, count);
		}
		CallValueSource tail(int skip) const {
			return frame ? CallValueSource{frame, nullptr, base + skip, std::max(count - skip, 0)}
				: CallValueSource{nullptr, detached + std::min(skip, count), 0, std::max(count - skip, 0)};
		}
	};
	bool runBuiltinFunction(BuiltinFunctionId id, CallFrame& frame, CallResultPlacement, const CallValueSource&);
	void callBuiltinFunction(BuiltinFunctionId id, BuiltinArgsView args, BuiltinResults& out, int resultLimit);
	void runBuiltinNextValue(Value target, Value key, BuiltinResults& out);
	bool stepTableIterator(ValueSpan& registers, int base, int destination, int count);
	bool executeBuiltinLeaf(BuiltinFunctionId id, BuiltinArgsView args, Value& result) noexcept;
	void runBuiltinRawSet(BuiltinArgsView args, BuiltinResults& out);
	std::optional<int> selectArgumentStart(Value selector, int count, bool scanStrings) const;
	void runBuiltinSelect(BuiltinArgsView args, BuiltinResults& out, int resultLimit);
	void runBuiltinTableJoin(BuiltinArgsView args, BuiltinResults& out);
	void runBuiltinStringChar(BuiltinArgsView args, BuiltinResults& out);
	void startProtectedCall(BuiltinFunctionId id, CallResultPlacement, const CallValueSource&, bool returnsToProtectedParent);
	void invokeProtectedTarget(u32 continuationIndex, Value target, const CallValueSource&);
	template<class Read> void finishProtectedResults(u32 continuationIndex, int produced, Read read, bool inIssuer, Value root = valueNil());
	void finishProtectedCall(u32 continuationIndex, const CallValueSource& source, bool inIssuer = false);
	void finishProtectedCallWithError(u32 continuationIndex, Value errorValue);
	bool finishImplicitProtectedHandler(u32 continuationIndex, bool succeeded, bool inIssuer = false);
	CallFrame& protectedCaller(u32 continuationIndex);
	void finishProtectedContinuation(u32 continuationIndex, int resultCount, bool inIssuer = false);
	bool handleProtectedCallError(u32 reason, Value error);
	Value propagatedError(Value error) const;
	void unwindToDepth(int targetDepth);
	void unwindToBase(u32 base);
	void decodeConstantPool(ExecutionDomainId executionDomainId, u32 tableAddress, ValueSpan constants);
	void installTableTemplates(Blua32ExecutionImage& image, u32 address, u32 count, bool restoring);
	void releaseImageData(Blua32ExecutionImage& image);
	void registerGlobalNames(ExecutionDomainId domain, u32 tableAddress, u32 nameCount, GlobalBank& bank, u32 destination);
	enum class ExecutionImageUpdate { Install, Replace };
	std::unique_ptr<Blua32ExecutionImage> activateExecutionImage(Blua32ExecutionBoot boot,
		std::optional<std::array<u32, 2>> restoredBases = std::nullopt,
		ExecutionImageUpdate update = ExecutionImageUpdate::Install);
	void admitImageReplacement(const Blua32ExecutionImage& image, std::vector<u32>& retainedCaptures);
	Blua32ExecutionImage* executionImageForDomain(ExecutionDomainId executionDomainId);
	static MappedBusSignals executionBusSignalsForDomain(ExecutionDomainId executionDomainId);
	void latchActiveExecutionImage(ExecutionDomainId domain, Blua32ExecutionImage* image);
	void resumeFrameBank() {
		if (auto* frame = m_activeThread->currentFrame) resumeFrameBank(*frame);
	}
	// A return within one execution domain keeps the latched image: one
	// compare, like every other LuaJIT return that never leaves its VM. An
	// image is latched together with its domain, so the pointer decides.
	void resumeFrameBank(CallFrame& frame) {
		if (frame.executionImage != m_activeExecutionImage) switchFrameBank(frame);
	}
	void switchFrameBank(CallFrame& frame);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	void clearNativeContinuationBindings();
#endif
	PreparedCode& romCode(Blua32ExecutionImage& image, u32 version) {
		auto& prepared = image.romFunctions.prepared[version];
		return prepared ? *prepared : prepareRomCode(image, version);
	}
	PreparedCode& prepareRomCode(Blua32ExecutionImage& image, u32 version);
	PreparedCode& ramCode(Blua32ExecutionImage& image, u32 functionAddress, const FunctionEntry& entry);
	PreparedCode& codeForFrame(CallFrame& frame);
	PreparedCode& codeForClosure(Blua32ExecutionImage& image, u32 closure);
	bool refreshWord(Blua32ExecutionImage& image, PreparedCode& code, u32 index, bool fuse);
	CallResultPlacement callReceiver(CallFrame& caller, PreparedCode& code, u32 resume);
	u32 refreshCallWord(CallFrame& caller, PreparedCode& code, u32 index);
	u8 selectDispatchOp(Blua32ExecutionImage& image, PreparedCode& code, u32 index, u32 pc, u32 word, bool fuse);
	void refreshCodeWords(PreparedCode& code, u32 first, u32 end);
	void refreshAllCode(Blua32ExecutionImage& image);
	void invalidateRamCode(u32 address, u32 end);
	bool frameAdmitsPc(CallFrame& frame, u32 pc);
	u32 staticClosureForRecord(const FunctionPrototype& record);
	FunctionPrototype decodePrototype(const Blua32FunctionRecordLatch& record) const;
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
	void executeFunctionAddress(u32 functionAddress);
	bool setProgramHeapFloor(u32 staticEnd);
	void executeControlWrite(CallFrame& frame, int source, int field);
	u32 callerResumeIndex();
	u32 closureCodeAddress(u32 closure) const;
	u32 readThreadFramePc(u32 thread, u32 index) const;
	FrameCursor activeFrame(int frameIndex) const;
	CallFrame* publishCaller(CallFrame& frame, Value link);
	void leaveFrame(Thread& thread);
	void writeDetachedFrameSlots(size_t slot, u32 closure, CallResultPlacement result, u32 flags);
	void restoreEntryMultres(const Value* linkSlot);
	CallFrame* pushFrame(CallFrame& caller, u32 closure, int argBase, int argCount);
	CallFrame* pushFrame(u32 closure, BuiltinArgsView args,
		CallResultPlacement result, u32 flags = 0u);
	u32 allocateClosure(const FunctionPrototype&, u32 count, bool canonical);
	u32 createClosure(CallFrame& frame);
	void executeClosure(CallFrame& frame, int destination, u32 functionAddress);
	void finishConcatReturns();
	bool concatOperands(CallFrame& frame, int dest, int base, int end, Value left, Value right);
	bool executeConcat(CallFrame& frame, int destination, int left, int right);
	bool executeConcatRange(CallFrame& frame, int destination, int base, int count);
	bool executeCall(CallFrame& frame, int callee, int supplied, int requested);
	bool executeReturn(CallFrame& frame, int first, int produced);
	PreparedCode* activeRomCode(u32 closure);
	bool enterLuaCall(Thread& thread, Value* base, u32 a, u32 word, u32 resume);
	u32 leaveLuaCall(Thread& thread, Value* base, size_t capacity, u32 a, u32 d);
	bool executeSpecialReturn(CallFrame& frame, int first, int count, u32 flags);
	void executeVararg(CallFrame& frame, int first, int requested);
	void writeReturnValuesFromRegisters(CallFrame& frame, CallResultPlacement, const CallFrame& source, int sourceBase, int sourceCount);
	template<class Values> void writeReturnValues(CallFrame& frame, CallResultPlacement, const Values& values, Value root = valueNil());
	void setRegister(CallFrame& frame, int index, Value value);
	ValueSpan& ensureRegisterCapacity(CallFrame& frame, int index, Value root = valueNil());
	bool executeWordStores(CallFrame& frame, u32 address, int source, int count);
	bool continueWordStores(CallFrame& frame, u32 address, int source, int count);
	void executeMemoryLoad(CallFrame& frame, int destination, MemoryAccessKind kind, u32 address);
	bool executeMemoryStore(CallFrame& frame, int source, MemoryAccessKind kind, u32 address);
	bool continueMemoryStore(CallFrame& frame, int source, MemoryAccessKind kind, u32 address);
	static Value readRK(const Blua32ExecutionImage& image, const ValueSpan& registers, int rk) {
		if (rk < 0) {
			return image.constPool.get(static_cast<size_t>(-1 - rk));
		}
		return registers.get(static_cast<size_t>(rk));
	}
	bool invokeCallableTable(CallFrame& frame, CallResultPlacement result, Value table, const CallValueSource& args,
		int continuation, bool adjacent);
	bool invokeImplicit(CallFrame& frame, CallResultPlacement, Value method, std::span<const Value> args);
	bool finishTableRead(CallFrame& frame, int destination, Value key, const TableLookupResult& result);
	bool loadTableIndex(CallFrame& frame, int destination, Value base, Value key);
	bool finishTableAssignment(CallFrame& frame, Value key, Value value, const TableLookupResult& result);
	bool parkTableWrite(CallFrame&, u32 receiver, Value key, Value value);
	void parkAllocation(CallFrame&, PendingAllocation::Operands);
	u32 reserveTableRecord(u32 arraySize, u32 hashNodes, LuaAllocationMode);
	u32 allocateTable(int arraySize, int hashSize, LuaAllocationMode);
	u32 allocateTemplateTable(const TableTemplate&, LuaAllocationMode);
	void executeSetList(CallFrame& frame, int table, u32 offset);
	u32 reserveNewTable(CallFrame&, int destination, int arraySize, int hashSize);
	u32 reserveTemplateTable(CallFrame&, int destination, u32 ordinal);
	void retireNewTable(CallFrame&, int destination, u32 address);
	void markPendingAllocationRoots(GcHeap& heap);
	bool storeTableIndex(CallFrame&, Value base, Value key, Value value);
	bool storeTableIntegerIndex(CallFrame&, Value base, int index, Value value);
	bool storeTableFieldIndex(CallFrame&, Value base, StringId key, Value value, i32 ownSlot = TABLE_HASH_UNPROBED);
	void finishOperatorResult(CallFrame& caller, CallResultPlacement result, Value first);
	void executeDeferredComparison(CallFrame& frame, OpCode op, bool expected, const Value (&operands)[2]);
	bool executeLength(CallFrame& frame, int destination, Value operand);

	void clearCallStack();
	struct ClosureActivation { Blua32ExecutionImage* image; PreparedCode* code; };
	ClosureActivation resolveClosureActivation(u32 closure);
	BuiltinResultsScratchScope acquireBuiltinResultScratch();
	void releaseLocalRoots(size_t base);
	void trackLocalRoot(Value value);
	BMSX_TRACE_ONLY(NativeTraceObserver* m_traceObserver = nullptr; u32 m_recordingWitnessPc = 0; const char* m_recordingWitnessReason = nullptr;)

	void skipNextInstruction(CallFrame& frame);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	friend class NativeBlockGate;
	friend struct NativeCpuRunState;
	static void* tryCallNativeFrame(NativeCpuRunState*, const NativeBlockExitSite*) noexcept;
	static void* tryCallNativeFixedFrame(NativeCpuRunState*, const NativeBlockExitSite*) noexcept;
	static void* resumeScalarAfterNativeTransfer(NativeCpuRunState&, const NativeBlockExitSite&, u32 pc) noexcept;
	std::optional<NativeFixedCallPlan> captureNativeFixedCall(Blua32ExecutionImage&, u32 prototype, int supplied) const;
	static void* tryReturnNativeFrame(NativeCpuRunState*, const NativeBlockExitSite*) noexcept;
	static u32 allocateNativeTable(CPU*, u32 array, u32 hash);
	static u32 allocateNativeTemplate(CPU*, const TableTemplate*);
	static u32 readNativeLength(GcHeap*, const StringPool*, Value* operand) noexcept;
	static int placeNativeVarargs(NativeBlockRunState*, int first, int requested) noexcept;
	friend class NativeLowering;
	static void* dispatchNativeExit(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept;
	static NativeBuiltinCallOutcome runNativeBuiltinLeaf(CPU* cpu, NativeBlockRunState* state, const NativeBlockExitSite* exit, u32 builtinWord) noexcept;
	static void* tryRunNativeBuiltinLeaf(NativeCpuRunState* run, const NativeBlockExitSite* exit, u32 builtinWord) noexcept;
	void startNativeRecording(CallFrame&, u32 pc, u32 slot, NativeSideOrigin, NativeTraceAnchor);
	void hotNativeRoot(CallFrame&, NativeTraceAnchor);
	void abortNativeRecording(NativeTraceHotCounts::Abort);
	void retireNativeInstructionUsers(PreparedCode&, u32 first, u32 end, NativeRetirement);
	NativeCodeSource discoverNativeSource(Blua32ExecutionImage&, PreparedCode&, NativeSourceWorkspace&, u32 limit);
	void captureNativeTrace(NativeTraceRecording&, NativeSourceWorkspace&, std::vector<NativeCodeSource>&);
	void compileNativeSources(Blua32ExecutionImage&, PreparedCode&, NativeSourceWorkspace&,
		std::vector<NativeCodeSource>, u32 rootPc, u32 slot, NativeTraceRecording*);
	void synchronizeNativeHistoryWrites();
	NativeTraceRootBank m_nativeTraceRoots;
	bool installNativeRegion(Blua32ExecutionImage& image, PreparedCode&, std::span<const NativeCodeSource>, u32 slot,
		std::vector<std::unique_ptr<NativeBlock>> blocks, NativeCodeAdmission, const NativeSideOrigin& = {});
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	void publishNativeCompilation();
	void discardNativeCompilation();
	std::unique_ptr<NativeCompilerWorker> m_nativeCompilerWorker;
	struct PendingNativeCompilation {
		Blua32ExecutionImage* image = nullptr;
		PreparedCode* root = nullptr;
		std::vector<NativeCodeSource> sources;
		u32 slot = 0, rootPc = 0;
		bool invalidated = false;
		NativeSideOrigin origin;
		std::unique_ptr<NativeTraceConstants> constants;
	} m_pendingNativeCompilation;
#endif
	NativeCodeCache m_nativeCode;
	NativeCompiler m_nativeCompiler;
	NativeSourceWorkspace m_nativeSourceWorkspace;
	NativeTraceRecording m_nativeTrace;
	NativeTraceHotCounts m_nativeHotCounts;
	u8 recordNativeInstruction(CallFrame&, PreparedCode&, u32 pc, u8 dispatch);
	void finishNativeRecording(NativeTraceLink = NativeTraceLink::Interpreter);
	void submitNativeRecording();
	bool m_nativeHistoryWrites = false;
	bool m_nativeCompilationProfiling = false;
	NativeCompilationProfile m_nativeCompilationProfile;
#endif
	void clearHaltAfterAcceptedInterrupt();
	CallFrame* enterSynchronousException(CallFrame& interruptedFrame, u32 causeWord);
	void returnFromException(CallFrame& frame);
	void enterSynchronousAddressException(CallFrame& interruptedFrame, u32 causeWord, u32 address);
	void enterInstructionFetchException(CallFrame& interruptedFrame, u32 causeWord, u32 pc);
	CallFrame* enterException(Blua32ExecutionImage& vectorImage, u32 functionAddress, u32 causeWord, u32 epcWord);
	void enterLuaFaultException(u32 reason, Value errorValue);
	void hardHalt();
	void blockMappedWrite(CallFrame& frame, uint32_t address);
	void resumePendingMemoryOperation();
	void markRootHead(GcHeap& heap);
	void markScopedRoots(GcHeap& heap);
	void markRootThreads(GcHeap& heap);
	size_t rootBankSlots(GcRootBank bank) const;
	void markRootBank(GcHeap& heap, GcRootBank bank, size_t first, size_t end);
	void retireStaticClosure(u32 address);

	std::array<
		std::unique_ptr<Blua32ExecutionImage>,
		EXECUTION_DOMAIN_COUNT
	> m_executionImagesByDomain;
	ExecutionDomainMask m_unpublishedRomMask = 0u;
	Blua32ExecutionImage* m_systemImage = nullptr;
	Blua32ExecutionImage* m_activeExecutionImage = nullptr;
	ExecutionDomainId m_activeExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	ExecutionDomainId m_programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	MappedBusSignals m_executionBusSignals = MAPPED_BUS_MASTER_CPU;
	bool m_interruptEventPending = false;
	// One set of live CPU stop signals for the interpreter and native grants.
	enum RunSignal : u32 {
		RunMemoryBlocked = 1u << 0, RunHardHalted = 1u << 1, RunNonMaskableInterrupt = 1u << 2,
		RunYield = 1u << 3, RunThreadSwitch = 1u << 4,
		// A completion frame returned to a live caller: the run ends (executeSpecialReturn).
		RunReturned = 1u << 5,
		// HALT executed: nothing runs until an interrupt is accepted.
		RunWaitingInterrupt = 1u << 6,
	};
	u32 m_runSignals = 0u;
	uint32_t m_memoryWriteBlockedAddress = 0;
	PendingMemoryOperation m_pendingMemory;
	// Return scratch between placing a method result and leaving its call frame.
	CallResultPlacement m_returnedConcat{};
	std::string m_concatBuffer;
	PendingAllocation m_pendingAllocation;
	CpuRunKind m_runKind = CpuRunKind::Idle;
	u32 m_currentInstructionPc = 0;
	ExecutionDomainId m_lastExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	std::array<u32, COP0_EXEC + 1u> m_cop0Words{};
	u32 m_exceptionDomainWord = 0;
	u32 m_nmiReturnCauseWord = 0;
	u32 m_nmiReturnEpcWord = 0;
	u32 m_nmiReturnBadAddressWord = 0;
	u32 m_nmiReturnLuaFaultReasonWord = 0;
	u32 m_nmiReturnExceptionDomainWord = 0;
	u32 m_systemExceptionFunctionAddress = 0;
	Thread* m_activeThread = nullptr;
	u32 m_completionThreadAddress = 0u;
	u32 createThread(u32 entry);
	Thread& bindThread(u32 address);
	void retireThreadView(u32 address);
	void rebindRelocatedThread(u32 address);
	u32 closureRegisterCapacity(u32 closure) const;
	template<class Visitor> void visitThreadViews(Visitor&& visitor) {
		if (m_rootView.address != 0u) visitor(m_rootView);
		for (auto& view : m_transferViews) if (view.address != 0u) visitor(view);
	}
	bool coroutineYieldable(u32 address) const;
	void returnToResumer(const CallValueSource& values, bool succeeded);
	void runCoroutineTransfer(BuiltinFunctionId id, CallFrame& caller, CallResultPlacement, const CallValueSource&);
	void deliverLuaFault(u32 reason, Value error);
	bool returnThreadError(Value error);
	void registerClosingSlot(CallFrame& frame, int base, Value value);
	void closeJump(CallFrame& frame, u32 index, u32 level);
	bool invokeUnwindMethod(ProtectedCallKind kind, i32 target, Value error, Value method, Value self);
	void finishUnwindMethod(u32 index, ProtectedCallKind kind, Value result);
	void unwindLuaScopes(i32 target, Value error);

	ExecutionHookBinding m_executionHookBinding{nullptr, nullptr, 0u, 0u};
	InstructionObserverBinding m_instructionObserver;
	RunEntry m_runEntry = &CPU::runNormal;
	Memory& m_memory;
	IrqController& m_irqController;
	ExecutionAddressSpace& m_executionAddressSpace;
	Span<const u8> m_executionReadView;
	Span<const u8> m_executionTableView;
	Blua32FunctionRecordLatch m_functionRecordLatch;
	HeapAllocator m_heapAllocator;
	LuaHeap m_luaHeap;
	StringPool m_stringPool;
	GcHeap m_heap;
	PatternMatcher m_patternMatcher;
	StringFormatter m_stringFormatter;
	Thread m_rootView;
	std::array<Thread, 2> m_transferViews;
	std::array<Value, LUA_FAULT_REASON_INDEX_NAN + 1u> m_luaFaultErrorValues;
	Value m_errorInErrorHandlingValue;
	StaticClosureIndex m_staticClosuresByAddress;

	ScratchBuffer<BuiltinResults> m_builtinResultScratch;
	size_t m_builtinResultScratchIndex = 0;
	ValueSlots m_completionValues{8};
	size_t m_completionValueCount = 0;
	std::vector<Value> m_localRoots;
	int m_localRootScopeDepth = 0;

	GlobalBank m_systemGlobalBank;
	GlobalBank m_globalBank;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	DiagnosticGcProfile m_diagnosticGcProfile;
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	DiagnosticExecutionProfile m_diagnosticExecutionProfile;
#endif
#if defined(BMSX_NATIVE_GATE_PROFILE)
	NativeGateProfile m_nativeGateProfile;
#endif
};

} // namespace bmsx
