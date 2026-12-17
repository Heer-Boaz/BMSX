#pragma once


#include "machine/cpu/heap/gc_heap.h"
#include "machine/cpu/builtins/builtin_values.h"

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
#include "machine/cpu/frames/call_state.h"
#include "machine/cpu/interpreter/memory_operation.h"
#include "machine/cpu/interpreter/scalar_window.h"
#include "machine/cpu/run_result.h"
#include "machine/cpu/frames/thread.h"
#include "machine/cpu/frames/closure.h"
#include "machine/execution_address_space.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/global_bank.h"
#include "machine/cpu/heap/heap_allocator.h"
#include "machine/cpu/heap/lua_heap.h"
#include "spec/blua32/instruction_format.h"
#include "machine/cpu/image/execution_image.h"
#include "spec/blua32/bytecode.h"
#include "machine/cpu/image/image_validation.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/opcode.h"
#include "machine/cpu/values/table.h"
#include "machine/cpu/values/value.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/execution_domain.h"
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
#include "machine/cpu/heap/diagnostic_gc_profile.h"
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#include "machine/cpu/diagnostic_execution_profile.h"
#endif

namespace bmsx {

class CPU;
struct ArgumentPlacement;
class GcHeap;
class IrqController;
class Memory;

class TableRecord;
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
	ExecutionDomainId activeExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	ExecutionDomainId programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	GlobalBankState systemGlobals;
	GlobalBankState globals;
	ExecutionDomainMask executionResidencyMask = 0;
	bool hardHalted = false;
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


class CPU {
public:
	CPU(
		Memory& memory,
		IrqController& irqController,
		ExecutionAddressSpace& executionAddressSpace
	);

	void reset();
	bool isExecutionDomainResident(ExecutionDomainId executionDomainId) const;
	bool isCartridgeExecutionActive() const { return activeExecutionDomain() >= 0; }
	// The domain of the running frame's published position.
	ExecutionDomainId activeExecutionDomain() const {
		return m_activeThread->currentFrame ? pcDomain(m_activeThread->pc()) : SYSTEM_EXECUTION_DOMAIN_ID;
	}
	StringPool& stringPool() { return m_stringPool; }
	const StringPool& stringPool() const { return m_stringPool; }
	LuaHeap& luaHeap() { return m_luaHeap; }
	const LuaHeap& luaHeap() const { return m_luaHeap; }
	HeapAllocator& heapAllocator() { return m_heapAllocator; }
	const HeapAllocator& heapAllocator() const { return m_heapAllocator; }
	GcHeap& gcHeap() { return m_heap; }
	const GcHeap& gcHeap() const { return m_heap; }
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	const DiagnosticGcProfile& diagnosticGcProfile() const { return m_diagnosticGcProfile; }
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	const DiagnosticOpcodeCounts& diagnosticOpcodeCounts() const { return m_diagnosticOpcodeCounts; }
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

	void beginCompletionCall(Value callee, BuiltinArgsView args = {});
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
	bool hasPendingMemoryOperation() const { return m_pendingMemory.kind != PendingMemoryKind::None; }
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
	RunResult run(int instructionBudget);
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
	auto readCompletionValues() const -> ConstValueSpan;
	bool isExceptionFrame(int frameIndex) const;
	int readExceptionReturnFrameDepth() const;
	bool isNonMaskableExceptionFrame(int frameIndex) const;
	int getFrameRegisterCount(int frameIndex) const;
	Value readFrameRegister(int frameIndex, int registerIndex) const;
	int getFrameUpvalueCount(int frameIndex) const;
	Value readFrameUpvalue(int frameIndex, int upvalueIndex) const;
	Value readClosureUpvalue(Value closure, int upvalueIndex) const;
	u32 readEpcWord() const;
	u32 readCauseWord() const;
	u32 readBadAddressWord() const;
	u32 readLuaFaultReasonWord() const;
	u32 readExceptionDomainWord() const;

	// Current run grant; consumed by the caller, not checkpoint state.
	int instructionBudgetRemaining = 0;
	u32 lastPc = 0;

private:
	friend class GcHeap;
	friend class LuaHeap;
	enum class GrantAdmission : u8 { Admitted, Halted, Returned, RequestedYield, Yielded };

	GrantAdmission admitGrant(const Thread&, int remainingCycles);
	friend struct ScalarWindow;
#ifdef BMSX_ARM32_DISPATCH
	ArmState m_arm;
	ScalarWindow* m_armWindow = nullptr;
	void fixArmStack();
#endif
	void publishScalarFrontier(const ScalarWindow& window, const u32* ip, int budget);
	RunResult runLoop(int instructionBudget);
	bool dispatchIns(const CallFrame& frame);
	void updateDispatch();
	// The values of a frame being left: its link and the slot that held it,
	// and `count` values at stack slot `src`. A count below zero: none.
	struct Returning { Value link; i32 slot, src; int count; };
	struct DetachedLink { i32 slot, arguments; };
	void returnValues(Returning);
	void settle();
	void runBuiltin(BuiltinFunctionId id, i32 base, int nargs);
	void startProtectedCall(bool handled, i32 base, int nargs);
	void runCoroutineTransfer(BuiltinFunctionId id, i32 base, int nargs);
	Returning handToResumer(Thread& from, i32 src, int count, bool succeeded, Value error);
	void enterCoroutine(Thread& target);
	void enterFrame(i32 slot, int nargs);
	CallFrame* enterLuaFrame(i32 slot, int argCount);
	DetachedLink linkDetached(Value function, int argCount, u32 continuation, u32 flags, Value saved, i32 top, u32 pc);
	bool unwindError(u32 reason, Value error, bool handled);
	void unwindToCatch(u32 pcallBase, Value error);
	void closeThread(Value error);
	void invokeClose(u32 continuation, Value value, Value error);
	int callBuiltinFunction(BuiltinFunctionId id, BuiltinArgsView args, BuiltinResults& out);
	void runBuiltinNextValue(Value target, Value key, BuiltinResults& out);
	void runBuiltinRawSet(BuiltinArgsView args, BuiltinResults& out);
	void runBuiltinTableJoin(BuiltinArgsView args, BuiltinResults& out);
	template<BuiltinFunctionId op> static StringId putString(CPU& cpu, StringId id);
	void runBuiltinStringChar(BuiltinArgsView args, BuiltinResults& out);
	Value propagatedError(Value error) const;
	void unwindToBase(u32 base);
	Blua32ExecutionImage& installImage(const Blua32ExecutionBoot& boot);
	void registerNames(u32 address, u32 count, GlobalBank& bank);
	bool isConstGlobalSlot(u32 slot) const;
	Blua32ExecutionImage& publishImage(const Blua32ExecutionBoot& boot, u32 globalNameBase);
	Blua32ExecutionImage* executionImageForDomain(ExecutionDomainId executionDomainId);
	void executeFunctionAddress(u32 pc);
	bool setProgramHeapFloor(u32 staticEnd);
	void executeControlWrite(CallFrame& frame, int source, int field);
	u32 frameResumePc(const Value* slot) const;
	u32 readThreadFramePc(u32 thread, u32 index) const;
	FrameCursor activeFrame(int frameIndex) const;
	CallFrame* publishCaller(Thread& thread, i32 slot);
	void leaveFrame(Thread& thread);
	// `function` is a Closure or a RomFunction.
	CallFrame* pushFrame(CallFrame& caller, Value function, int argBase, int argCount, bool tail);
	CallFrame* pushFrame(Value function, BuiltinArgsView args, u32 flags);
	u32 allocateClosure(u32 pc, u32 count, Value root);
	static Value newLuaFunction(CPU& cpu, u32 proto, const ValueSpan& registers);
	u32 buildPrototype(Value description);
	void runBuiltinClosure(BuiltinArgsView args, BuiltinResults& out);
	bool concatOperands(ValueSpan& registers, int dest, int base, int end, Value left, Value right);
	static bool executeConcat(CPU& cpu, ValueSpan& registers, u32 word);
	bool executeCall(CallFrame& frame, u32 word, int argCount);
	bool executeReturn(CallFrame& frame, int first, int produced);
	u32 enterLuaCall(Thread& thread, ValueSpan& regs, u32 a, u32 nargs, u32 link);
	void completeEntry(CallFrame& frame);
	u32 leaveLuaCall(Thread& thread, ValueSpan& regs, u32 a, u32 count, const u8*& kbase);
	void executeVararg(CallFrame& frame, int first, int operand, u32 numParams);
	ValueSpan& ensureRegisterCapacity(CallFrame& frame, int index, Value root = valueNil());
#ifdef BMSX_ARM32_DISPATCH
	size_t armTopSlot(const ScalarWindow& window, const u32* at) const;
#endif
	bool executeWordStores(CallFrame& frame, u32 address, int source, int count);
	bool continueWordStores(CallFrame& frame, u32 address, int source, int count);
	void executeMemoryLoad(CallFrame& frame, int destination, MemoryAccessKind kind, u32 address);
	bool executeMemoryStore(CallFrame& frame, int source, MemoryAccessKind kind, u32 address);
	bool continueMemoryStore(CallFrame& frame, int source, MemoryAccessKind kind, u32 address);
	Value callMetamethod(Value table, unsigned depth);
	int prepareTableCall(CallFrame& frame, int a, int b);
	void invokeImplicit(ImplicitCall, Value method, std::span<const Value> args);
	static void finishTableRead(CPU& cpu, int destination, const Value& key, const TableLookupResult& result);
	void executeSetMulti(CallFrame& frame, int first, u32 index);
	static bool storeTableIndex(CPU& cpu, const Value& base, const Value& key, const Value& value, i32 ownSlot);
	static u32 executeDeferredComparison(CPU& cpu, const Value& left, const Value& right, Bc bc);
	static bool executeLength(CPU& cpu, ValueSpan& registers, int destination, const Value& operand);
	static bool executeArithmetic(CPU& cpu, ValueSpan& registers, const Value& left, const Value& right, OpCode operation, int destination);

	void clearCallStack();
	void releaseLocalRoots(size_t base);
	void trackLocalRoot(Value value);

	void skipNextInstruction(CallFrame& frame);
	void clearHaltAfterAcceptedInterrupt();
	CallFrame* enterSynchronousException(CallFrame& interruptedFrame, u32 causeWord);
	void returnFromException(CallFrame& frame);
	void enterSynchronousAddressException(CallFrame& interruptedFrame, u32 causeWord, u32 address);
	CallFrame* enterException(u32 pc, u32 causeWord, u32 epcWord);
	void enterLuaFaultException(u32 reason, Value errorValue);
	void hardHalt();
	void blockMappedWrite(CallFrame& frame, uint32_t address);
	void resumePendingMemoryOperation();
	void markScopedRoots(GcHeap& heap);
	void markRootThreads(GcHeap& heap);
	size_t rootBankSlots(GcRootBank bank) const;
	void markRootBank(GcHeap& heap, GcRootBank bank, size_t first, size_t end);

	std::array<
		std::unique_ptr<Blua32ExecutionImage>,
		EXECUTION_DOMAIN_COUNT
	> m_executionImagesByDomain;
	Blua32ExecutionImage* m_systemImage = nullptr;
	ExecutionDomainId m_programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	bool m_interruptEventPending = false;
	enum RunSignal : u32 {
		RunMemoryBlocked = 1u << 0, RunHardHalted = 1u << 1, RunNonMaskableInterrupt = 1u << 2,
		RunYield = 1u << 3,
		// A completion frame returned to a live caller: the run ends (executeSpecialReturn).
		RunReturned = 1u << 4,
		// HALT executed: nothing runs until an interrupt is accepted.
		RunWaitingInterrupt = 1u << 5,
	};
	u32 m_runSignals = 0u;
	uint32_t m_memoryWriteBlockedAddress = 0;
	PendingMemoryOperation m_pendingMemory;
	// Return scratch between placing a method result and leaving its call frame.
	std::string m_concatBuffer;
	bool m_grantActive = false;
	u32 m_currentInstructionPc = 0;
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
	u32 createThread(Value entry);
	Thread& bindThread(u32 address);
	void retireThreadView(u32 address);
	void rebindRelocatedThread(u32 address);
	u32 functionValueRegisterCapacity(Value function) const;
	template<class Visitor> void visitThreadViews(Visitor&& visitor) {
		if (m_rootView.address != 0u) visitor(m_rootView);
		for (auto& view : m_transferViews) if (view.address != 0u) visitor(view);
	}
	bool coroutineYieldable(u32 address) const;
	void deliverLuaFault(u32 reason, Value error);
	bool returnThreadError(Value error);
	void registerClosingSlot(CallFrame& frame, int base, Value value);
	void closeScope(CallFrame& frame);
	void unwindLuaScopes(i32 target, Value error);

	ExecutionHookBinding m_executionHookBinding{nullptr, nullptr, 0u, 0u};
	InstructionObserverBinding m_instructionObserver;
	// A hook is bound or the observer has points: every word dispatches
	// through lj_dispatch_ins first.
	bool m_hooked = false;
	Memory& m_memory;
	IrqController& m_irqController;
	ExecutionAddressSpace& m_executionAddressSpace;
	HeapAllocator m_heapAllocator;
	LuaHeap m_luaHeap;
	StringPool m_stringPool;
	ExecutionImageValidator m_imageValidator;
	GcHeap m_heap;
	Thread m_rootView;
	std::array<Thread, 2> m_transferViews;

	ValueSlots m_completionValues{8};
	size_t m_completionValueCount = 0;
	std::vector<Value> m_localRoots;
	int m_localRootScopeDepth = 0;

	GlobalBank m_systemGlobalBank;
	GlobalBank m_globalBank;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	DiagnosticGcProfile m_diagnosticGcProfile;
#endif
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	DiagnosticOpcodeCounts m_diagnosticOpcodeCounts;
#endif
};

} // namespace bmsx
