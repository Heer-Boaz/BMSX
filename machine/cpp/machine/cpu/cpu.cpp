#include "machine/cpu/cpu.h"
#include "machine/cpu/frames/frame_placement.h"
#include "machine/cpu/frames/upvalue.h"
#include "machine/cpu/builtins/string_library.h"

#include "common/compiler.h"
#include "common/endian.h"
#include "common/scope_exit.h"
#include "machine/common/numeric.h"
#include "machine/devices/irq/controller.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/cartridge.h"
#include "spec/blua32/machine_strings.h"
#include "machine/memory/memory.h"

#include <algorithm>
#include <stdexcept>

namespace bmsx {

// start repeated-sequence-acceptable -- CPU interpreter hot paths keep duplicated opcode/register statements inline.

CPU::LocalRootsScope::LocalRootsScope(CPU& cpu)
	: m_cpu(&cpu)
	, m_base(cpu.m_localRoots.size()) {
	cpu.m_stringPool.beginLocalRoots();
	cpu.m_localRootScopeDepth += 1;
}

CPU::LocalRootsScope::LocalRootsScope(LocalRootsScope&& other) noexcept
	: m_cpu(other.m_cpu)
	, m_base(other.m_base) {
	other.m_cpu = nullptr;
	other.m_base = 0;
}

CPU::LocalRootsScope::~LocalRootsScope() {
	if (m_cpu) {
		m_cpu->releaseLocalRoots(m_base);
	}
}

CPU::CPU(
	Memory& memory,
	IrqController& irqController,
	ExecutionAddressSpace& executionAddressSpace
)
	: m_memory(memory)
	, m_irqController(irqController)
	, m_executionAddressSpace(executionAddressSpace)
	, m_heapAllocator(memory)
	, m_luaHeap(*this)
	, m_stringPool(m_luaHeap, memory, m_heapAllocator)
	, m_imageValidator(memory, m_stringPool)
	, m_heap(*this, m_luaHeap, m_memory, m_heapAllocator, m_stringPool)
	, m_rootView(m_heap)
	, m_transferViews{Thread{m_heap}, Thread{m_heap}}
	, m_systemGlobalBank(memory, m_heap)
	, m_globalBank(memory, m_heap) {
	m_cop0Words[COP0_STATUS] = CPU_STATUS_CART_ENTRY;
	m_rootView.select(createThread(valueNil()));
	m_rootView.bindStack();
	m_rootView.setStatus(ThreadStatus::Running);
	m_activeThread = &m_rootView;
	m_completionThreadAddress = m_rootView.address;
}

Value CPU::createBuiltinFunction(BuiltinFunctionId id) {
	return valueBuiltinFunction(id);
}

TableRecord CPU::createTable(int arraySize, int hashSize) {
	const u32 address = TableRecord::create(m_heap, arraySize, hashSize);
	trackLocalRoot(valueTable(address));
	return TableRecord(m_heap, address);
}

// lj_func_newL: a closure of the prototype at `pc` with `count` upvalues,
// still unbound. `root` keeps a heap prototype alive across the allocation.
u32 CPU::allocateClosure(u32 pc, u32 count, Value root) {
	const u32 address = m_luaHeap.allocateRecord(closureRecordBytes(count), true, 0, 0, root);
	ClosureRecord::initialize(m_memory, address, pc, m_heap.white(), count);
	m_heap.publishObject(address);
	return address;
}

void CPU::reset() {
	const Blua32ExecutionBoot systemBoot =
		m_executionAddressSpace.resolveSystemDomain();
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
	clearCallStack();
	m_systemGlobalBank.clear();
	m_globalBank.clear();
	for (auto& view : m_transferViews) view.select(0u);
	m_interruptEventPending = false;
	m_runSignals = 0u;
	m_memoryWriteBlockedAddress = 0u;
	m_pendingMemory.kind = PendingMemoryKind::None;
	m_programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	m_cop0Words[COP0_STATUS] = CPU_STATUS_SYSTEM_ENTRY;
	m_cop0Words[COP0_CAUSE] = 0u;
	m_cop0Words[COP0_EPC] = 0u;
	m_cop0Words[COP0_BAD_ADDRESS] = 0u;
	m_cop0Words[COP0_LUA_FAULT_REASON] = 0u;
	m_exceptionDomainWord = 0u;
	m_nmiReturnCauseWord = 0u;
	m_nmiReturnEpcWord = 0u;
	m_nmiReturnBadAddressWord = 0u;
	m_nmiReturnLuaFaultReasonWord = 0u;
	m_nmiReturnExceptionDomainWord = 0u;
	if (!setProgramHeapFloor(systemBoot.staticEnd)) { hardHalt(); return; }
	for (auto& image : m_executionImagesByDomain) image.reset();
	m_stringPool.clearRomTables();
	// The previous session's Strings are garbage now: none can repeat a
	// String of the directories registered below.
	m_heap.collect();
	if (m_imageValidator.validate(systemBoot, m_globalBank, m_systemGlobalBank, false) != CARTRIDGE_FAULT_NONE)
		throw BMSX_RUNTIME_ERROR(m_imageValidator.fault.reason);
	m_systemImage = &installImage(systemBoot);
	m_systemExceptionFunctionAddress = systemBoot.exceptionFunctionAddress;
	// A cart that fails validation stays unpublished; the BIOS reads why.
	u32 cartFault = CARTRIDGE_FAULT_NONE, cartFaultAddress = 0u;
	if (const auto cartBoot = m_executionAddressSpace.resolveDomain(CART_EXECUTION_DOMAIN_ID)) {
		cartFault = m_imageValidator.validate(*cartBoot, m_globalBank, m_systemGlobalBank, false);
		if (cartFault == CARTRIDGE_FAULT_NONE) installImage(*cartBoot);
		else cartFaultAddress = m_imageValidator.fault.address;
	}
	m_memory.cartridgeController().latchImageFault(cartFault, cartFaultAddress);
	for (const LuaBootPrimitive& primitive : LUA_BOOT_PRIMITIVES)
		setSystemGlobalByKey(m_stringPool.intern(primitive.name), createBuiltinFunction(primitive.id));
	pushFrame(valueRomFunction(systemBoot.startupFunctionAddress), {}, {}, 0u);
}

/**
 * Publish the image the validator accepted, then register its String
 * directory and append its names to the banks.
 */
Blua32ExecutionImage& CPU::installImage(const Blua32ExecutionBoot& boot) {
	auto& validator = m_imageValidator;
	auto& image = publishImage(boot, m_globalBank.count());
	m_stringPool.registerRomDirectory(boot.executionDomainId, validator.stringBucketAddress, validator.stringBucketCount);
	registerNames(validator.globalNameTableAddress, validator.globalNameCount, m_globalBank);
	registerNames(validator.systemGlobalNameTableAddress, validator.systemGlobalNameCount, m_systemGlobalBank);
	return image;
}

// Validation proved the names new and distinct: each appends one slot.
void CPU::registerNames(u32 address, u32 count, GlobalBank& bank) {
	const u32* records = m_imageValidator.romWords(address);
	for (u32 index = 0; index < count; ++index) bank.registerName(records[index * (BLUA32_GLOBAL_NAME_RECORD_SIZE / 4u)]);
}

// A const name is assigned only by its declaration in its own image.
bool CPU::isConstGlobalSlot(u32 slot) const {
	for (const auto& image : m_executionImagesByDomain) {
		if (!image || slot < image->globalNameBase || slot - image->globalNameBase >= image->globalNameCount) continue;
		const u8* record = image->globalNames + (slot - image->globalNameBase) * BLUA32_GLOBAL_NAME_RECORD_SIZE;
		return (readLE32(record + BLUA32_GLOBAL_NAME_FLAGS_OFFSET) & BLUA32_GLOBAL_CONST) != 0u;
	}
	return false;
}

// Publishing copies and resolves nothing: code and constants are read in place.
Blua32ExecutionImage& CPU::publishImage(const Blua32ExecutionBoot& boot, u32 globalNameBase) {
	auto& validator = m_imageValidator;
	auto image = std::make_unique<Blua32ExecutionImage>();
	image->executionDomainId = boot.executionDomainId;
	image->irqFunctionAddress = boot.irqFunctionAddress;
	image->staticEnd = boot.staticEnd;
	image->globalNames = reinterpret_cast<const u8*>(validator.romWords(validator.globalNameTableAddress));
	image->globalNameBase = globalNameBase;
	image->globalNameCount = validator.globalNameCount;
	m_heap.romTables.bind(boot.executionDomainId != SYSTEM_EXECUTION_DOMAIN_ID, validator.rom());
	if (boot.executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID) {
		m_heap.romTables.stringIndex = validator.stringIndexAddress;
		validator.systemTextAddress = validator.textAddress;
		validator.systemTextByteCount = validator.textByteCount;
		validator.systemTableAddresses = validator.tableAddresses;
	}
	auto& slot = m_executionImagesByDomain[static_cast<size_t>(boot.executionDomainId + 1)];
	slot = std::move(image);
	return *slot;
}

Blua32ExecutionImage* CPU::executionImageForDomain(ExecutionDomainId executionDomainId) {
	return m_executionImagesByDomain[static_cast<size_t>(executionDomainId + 1)].get();
}

bool CPU::isExecutionDomainResident(ExecutionDomainId executionDomainId) const {
	return m_executionImagesByDomain[
		static_cast<size_t>(executionDomainId + 1)
	] != nullptr;
}

void CPU::setGlobalByKey(StringId key, const Value& value) {
	const u32 slot = m_globalBank.registerName(key, value);
#ifdef BMSX_ARM32_DISPATCH
	// A new name can relocate the bank while the ARM caller is live.
	if (m_armWindow) m_armWindow->globals = m_globalBank.values().slots();
#endif
	m_globalBank.writeSlot(slot, value);
}

void CPU::setSystemGlobalByKey(StringId key, const Value& value) {
	const auto slot = m_systemGlobalBank.find(key);
	if (!slot) {
		throw BMSX_RUNTIME_ERROR("System global '" + m_stringPool.toString(key) + "' has no register slot.");
	}
	m_systemGlobalBank.writeSlot(*slot, value);
}

Value CPU::getSystemGlobalByKey(StringId key) const {
	return m_systemGlobalBank.values().get(*m_systemGlobalBank.find(key));
}

Value CPU::getGlobalByKey(StringId key) const {
	const auto slot = m_globalBank.find(key);
	return slot ? m_globalBank.values().get(*slot) : valueNil();
}


Thread& CPU::bindThread(u32 address) {
	if (address == m_rootView.address) return m_rootView;
	for (auto& view : m_transferViews) if (view.address == address) return view;
	// A transfer may still borrow the current bank for arguments/results.
	auto& view = m_activeThread == &m_transferViews[0] ? m_transferViews[1] : m_transferViews[0];
	view.select(address);
	view.bindFrameViews();
	return view;
}

void CPU::retireThreadView(u32 address) {
	for (auto& view : m_transferViews) {
		if (view.address != address) continue;
		view.select(0u);
		return;
	}
}

void CPU::rebindRelocatedThread(u32 address) {
	visitThreadViews([&](Thread& thread) {
		if (thread.address != address) return;
		thread.bindStack();
#ifdef BMSX_ARM32_DISPATCH
		if (m_armWindow && thread.address == m_armWindow->threadAddress && thread.currentFrame) {
			m_armWindow->rebindStack(thread);
		}
#endif
	});
}

bool CPU::setProgramHeapFloor(u32 staticEnd) {
	if (m_heapAllocator.setFloor(staticEnd)) return true;
	m_heap.collect();
	return m_heapAllocator.setFloor(staticEnd);
}

// cop0.exec: start the program entry at `pc`, a prototype of a published ROM image.
void CPU::executeFunctionAddress(u32 pc) {
	// The target image's static storage must be free of live heap pages before
	// its activation or startup can write there.
	const auto domain = m_executionAddressSpace.domainIdOf(pc);
	const auto* image = domain ? executionImageForDomain(*domain) : nullptr;
	if (!image || !setProgramHeapFloor(image->staticEnd)
		|| (Proto::flags(m_memory.guestBase(), pc) & BLUA32_PROTO_PROGRAM_ENTRY) == 0u) {
		hardHalt();
		return;
	}
	clearCallStack();
	m_programExecutionDomainId = *domain;
	m_cop0Words[COP0_STATUS] = *domain >= 0 ? CPU_STATUS_CART_ENTRY : CPU_STATUS_SYSTEM_ENTRY;
	m_interruptEventPending = false;
	m_runSignals &= ~(RunMemoryBlocked | RunHardHalted | RunYield | RunWaitingInterrupt);
	m_memoryWriteBlockedAddress = 0u;
	m_pendingMemory.kind = PendingMemoryKind::None;
	pushFrame(valueRomFunction(pc), {}, {}, 0u);
}

void CPU::beginCompletionCall(Value callee, BuiltinArgsView args) {
	auto roots = acquireLocalRoots();
	trackLocalRoot(callee);
	for (size_t index = 0; index < args.size(); ++index) trackLocalRoot(args[index]);
	m_heap.finishFinalMark();
	// Call injection takes over the physical instruction stream. The suspended
	// frame retains its PC; an unaccepted endpoint access must not follow it.
	abortStalledMemoryWrite();
	// The input span may borrow the completion latch being cleared below.
	args = BuiltinArgsView(m_localRoots.data() + m_localRoots.size() - args.size(), args.size());
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
	m_completionThreadAddress = m_activeThread->address;
	// A host call runs the CPU: it ends a wait, as an exception entry does.
	m_runSignals &= ~(RunYield | RunWaitingInterrupt);
	pushFrame(callee, args, {}, FRAME_COMPLETION);
}

void CPU::requirePublishedState() const {
	if (m_grantActive)
		throw BMSX_RUNTIME_ERROR("CPU state is not published during an active execution grant.");
}

CpuRuntimeState CPU::captureRuntimeState(std::vector<Value> completionStorage) const {
	requirePublishedState();
	CpuRuntimeState state;
	state.rootThreadAddress = m_rootView.address;
	state.activeThreadAddress = m_activeThread->address;
	state.completionThreadAddress = m_completionThreadAddress;
	state.systemGlobals = m_systemGlobalBank.captureState();
	state.globals = m_globalBank.captureState();
	state.activeExecutionDomainId = activeExecutionDomain();
	state.programExecutionDomainId = m_programExecutionDomainId;
	completionStorage.resize(m_completionValueCount);
	for (size_t i = 0; i < m_completionValueCount; ++i)
		completionStorage[i] = m_completionValues.get(i);
	state.completionValues = std::move(completionStorage);
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if (m_executionImagesByDomain[index]) state.executionResidencyMask |= 1u << index;
	}
	state.hardHalted = (m_runSignals & RunHardHalted) != 0u;
	state.lastExecutionDomainId = pcDomain(lastPc);
	state.lastPc = lastPc;
	state.waitingForInterrupt = (m_runSignals & RunWaitingInterrupt) != 0u;
	state.interruptEventPending = m_interruptEventPending;
	state.memoryWriteBlocked = (m_runSignals & RunMemoryBlocked) != 0u;
	state.memoryWriteBlockedAddress = m_memoryWriteBlockedAddress;
	state.pendingMemory = m_pendingMemory;
	state.statusWord = m_cop0Words[COP0_STATUS];
	state.causeWord = m_cop0Words[COP0_CAUSE];
	state.epcWord = m_cop0Words[COP0_EPC];
	state.badAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
	state.luaFaultReasonWord = m_cop0Words[COP0_LUA_FAULT_REASON];
	state.exceptionDomainWord = m_exceptionDomainWord;
	state.nmiReturnCauseWord = m_nmiReturnCauseWord;
	state.nmiReturnEpcWord = m_nmiReturnEpcWord;
	state.nmiReturnBadAddressWord = m_nmiReturnBadAddressWord;
	state.nmiReturnLuaFaultReasonWord = m_nmiReturnLuaFaultReasonWord;
	state.nmiReturnExceptionDomainWord = m_nmiReturnExceptionDomainWord;
	state.nonMaskableInterruptPending = (m_runSignals & RunNonMaskableInterrupt) != 0u;
	state.yieldRequested = (m_runSignals & RunYield) != 0u;
	return state;
}

void CPU::restoreRuntimeState(const CpuRuntimeState& state) {
	requirePublishedState();
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
	m_rootView.select(state.rootThreadAddress);
	for (auto& view : m_transferViews) view.select(0u);
	m_activeThread = &m_rootView;
	for (auto& image : m_executionImagesByDomain) {
		image.reset();
	}
	m_systemGlobalBank.bind(state.systemGlobals);
	m_globalBank.bind(state.globals);
	// The saved RAM holds the registered directories and bank names, in
	// image order.
	u32 globalNameBase = 0u;
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if ((state.executionResidencyMask & (1u << index)) != 0u) {
			const auto boot = m_executionAddressSpace.resolveDomain(static_cast<ExecutionDomainId>(index) - 1);
			if (m_imageValidator.validate(*boot, m_globalBank, m_systemGlobalBank, true) != CARTRIDGE_FAULT_NONE)
				throw BMSX_RUNTIME_ERROR(m_imageValidator.fault.reason);
			publishImage(*boot, globalNameBase);
			globalNameBase += m_imageValidator.globalNameCount;
		}
	}
	m_systemImage = m_executionImagesByDomain[static_cast<size_t>(SYSTEM_EXECUTION_DOMAIN_ID + 1)].get();

	m_rootView.bindFrameViews();
	m_activeThread = &bindThread(state.activeThreadAddress);
	m_completionThreadAddress = state.completionThreadAddress;

	m_completionValues.reserveCapacity(state.completionValues.size());
	for (Value value : state.completionValues) m_completionValues.set(m_completionValueCount++, value);
	m_programExecutionDomainId = state.programExecutionDomainId;
	lastPc = state.lastPc;
	m_interruptEventPending = state.interruptEventPending;
	m_memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
	m_pendingMemory = state.pendingMemory;
	m_cop0Words[COP0_STATUS] = state.statusWord;
	m_cop0Words[COP0_CAUSE] = state.causeWord;
	m_cop0Words[COP0_EPC] = state.epcWord;
	m_cop0Words[COP0_BAD_ADDRESS] = state.badAddressWord;
	m_cop0Words[COP0_LUA_FAULT_REASON] = state.luaFaultReasonWord;
	m_exceptionDomainWord = state.exceptionDomainWord;
	m_nmiReturnCauseWord = state.nmiReturnCauseWord;
	m_nmiReturnEpcWord = state.nmiReturnEpcWord;
	m_nmiReturnBadAddressWord = state.nmiReturnBadAddressWord;
	m_nmiReturnLuaFaultReasonWord = state.nmiReturnLuaFaultReasonWord;
	m_nmiReturnExceptionDomainWord = state.nmiReturnExceptionDomainWord;
	m_runSignals = (state.hardHalted ? RunHardHalted : 0u)
		| (state.waitingForInterrupt ? RunWaitingInterrupt : 0u)
		| (state.memoryWriteBlocked ? RunMemoryBlocked : 0u)
		| (state.nonMaskableInterruptPending ? RunNonMaskableInterrupt : 0u)
		| (state.yieldRequested ? RunYield : 0u);
}

void CPU::requestYield() {
	m_runSignals |= RunYield;
}

void CPU::haltUntilIrq() {
	if (m_interruptEventPending) {
		m_interruptEventPending = false;
		return;
	}
	m_runSignals = (m_runSignals & ~RunYield) | RunWaitingInterrupt;
}

void CPU::hardHalt() {
#ifdef BMSX_ARM32_DISPATCH
	if (m_armWindow) fixArmStack();
#endif
	m_runSignals = (m_runSignals & ~(RunYield | RunWaitingInterrupt)) | RunHardHalted;
}


u32 CPU::createThread(Value entry) {
	const u32 address = m_luaHeap.allocateThreadRecord(entry);
	trackLocalRoot(valueThread(address));
	return address;
}

bool CPU::coroutineYieldable(u32 address) const {
	if (address == m_rootView.address) return false;
	if (ThreadRecord::hasFrameKind(m_memory, address, FRAME_COMPLETION | FRAME_EXCEPTION)) return false;
	const auto layout = ThreadRecord::storageLayout(m_memory, address);
	const u32 depth = ThreadRecord::count(m_memory, address, ThreadField::ProtectedDepth);
	for (u32 i = 0; i < depth; ++i) {
		const u32 flags = m_memory.readRamRecordWord(layout.protectedAddress(i) + static_cast<u32>(ProtectedField::Flags));
		const auto kind = static_cast<ProtectedCallKind>(flags & PROTECTED_CALL_KIND_MASK);
		if (kind == ProtectedCallKind::XPCallHandler || kind == ProtectedCallKind::CloseThread) return false;
	}
	return true;
}

void CPU::returnToResumer(const CallValueSource& source, bool succeeded) {
	Thread* thread = m_activeThread;
	auto roots = acquireLocalRoots();
	trackLocalRoot(valueThread(thread->address));
	Thread* resumer = &bindThread(thread->resumer());
	m_activeThread = resumer;
	resumer->setStatus(ThreadStatus::Running);
	CallFrame& caller = *resumer->currentFrame;
	auto result = resumer->transferResult();
	if (result.word & CallResultPlacement::wrapBit) {
		thread->setResumer(0u);
		result.word &= ~CallResultPlacement::wrapBit;
		if (!succeeded) {
			if (thread->status() != ThreadStatus::Failed) throw LuaThrownValueError(thread->error());
			const Value co = valueThread(thread->address);
			pushFrame(m_systemGlobalBank.values().get(FF_COROUTINE_WRAP_ERR), BuiltinArgsView(&co, 1), CallResultPlacement::discard());
		} else if (source.frame) {
			writeReturnValuesFromRegisters(caller, result, *source.frame, source.base, source.count);
		} else {
			writeReturnValues(caller, result, source.values());
		}
		return;
	}
	if (result.isProtected()) {
		// vm_returnp follows coroutine_resume_wrap: the resume status
		// is the first result of the protected function, not its success.
		thread->setResumer(0u);
		finishProtectedResults(result.base, source.count, [&] { return source.values(); }, false, valueNil(), valueBool(succeeded));
		return;
	}
	const int count = result.selected(source.count + 1);
	if (result.isOperator()) finishOperatorResult(caller, result, valueBool(succeeded));
	else if (count > 0) {
		ensureRegisterCapacity(caller, result.base + count - 1);
		const auto values = source.values();
		caller.registers.setPrimitive(result.base, succeeded ? ValueTag::True : ValueTag::False);
		const int copied = std::min(source.count, count - 1);
		values.placeInto(caller.registers, result.base + 1, copied, count - 1 - copied);
	}
	if (!result.isOperator()) caller.placeResultTop(result, count);
	thread->setResumer(0u);
}

// Publish the resumer link before the new stack can grow and collect.
void CPU::enterCoroutine(Thread& target, CallResultPlacement result) {
	m_activeThread->setTransferResult(result);
	m_activeThread->setStatus(ThreadStatus::Normal);
	target.setResumer(m_activeThread->address);
	target.setStatus(ThreadStatus::Running);
	m_activeThread = &target;
}

void CPU::runCoroutineTransfer(BuiltinFunctionId id, CallFrame& caller, CallResultPlacement result, const CallValueSource& arguments) {
	Thread* thread = m_activeThread;
	if (id == BuiltinFunctionId::CoroutineYield) {
		if (!coroutineYieldable(thread->address)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		thread->setTransferResult(result);
		thread->setStatus(ThreadStatus::Suspended);
		returnToResumer(arguments, true);
		return;
	}
	const Value targetValue = arguments.values()[0];
	const bool closing = id == BuiltinFunctionId::CoroutineClose;
	const bool selfClose = closing && !arguments.count;
	if (!selfClose && !valueIsThread(targetValue)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 targetAddress = selfClose ? thread->address : asThread(targetValue, m_heap);
	if (targetAddress == 0u) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (closing && targetAddress == thread->address) {
		if (thread == &m_rootView || ThreadRecord::hasFrameKind(m_memory, thread->address, FRAME_EXCEPTION))
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		unwindLuaScopes(-1, valueNil());
		return;
	}
	const auto status = static_cast<ThreadStatus>(ThreadRecord::read(m_memory, targetAddress, ThreadField::Status));
	if (closing && status == ThreadStatus::Normal) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const bool exceptionActive = !closing && ThreadRecord::hasFrameKind(m_memory, thread->address, FRAME_EXCEPTION);
	if (!closing && (exceptionActive || (status != ThreadStatus::New && status != ThreadStatus::Suspended))) {
		const auto message = valueString(machineString(exceptionActive ? MachineString::ResumeAcrossException : MachineString::ResumeNonSuspended));
		if (id == BuiltinFunctionId::CoroutineWrapAux) throw LuaThrownValueError(message);
		const std::array out{valueBool(false), message};
		if (result.isProtected()) finishProtectedCall(result.base, {nullptr, out.data(), 0, 2}, true);
		else writeReturnValues(caller, result, BuiltinArgsView(out.data(), out.size()));
		return;
	}
	Thread* target = &bindThread(targetAddress);
	if (id == BuiltinFunctionId::CoroutineWrapAux) result.word |= CallResultPlacement::wrapBit;
	enterCoroutine(*target, result);
	if (closing) {
		unwindLuaScopes(-1, target->error());
		return;
	}
	const auto supplied = arguments.tail(1);
	if (status == ThreadStatus::New) {
		const Value entry = target->entry();
		// vm_resume -> vm_call_dispatch. A builtin has no guest PC.
		// Its shared ROM entry takes the callable in place of the thread.
		if (valueIsBuiltinFunction(entry)) {
			const auto fn = m_systemGlobalBank.values().get(FF_COROUTINE_ENTRY);
			const auto placement = enterDetachedFrame(fn, arguments.count, {}, 0u);
			placement.placeDetached(target->stack, arguments.values());
			target->currentFrame->registers.set(0, entry);
		} else {
			const auto placement = enterDetachedFrame(entry, supplied.count, {}, 0u);
			// A collection during reservation may have moved either stack.
			placement.placeDetached(target->stack, supplied.values());
		}
		target->setEntry(valueNil());
	} else {
		CallFrame& frame = *target->currentFrame;
		const auto receiver = target->transferResult();
		if (receiver.isProtected()) finishProtectedCall(receiver.base, supplied);
		else if (supplied.frame) writeReturnValuesFromRegisters(frame, receiver, *supplied.frame, supplied.base, supplied.count);
		else writeReturnValues(frame, receiver, supplied.values());
	}
}

void CPU::deliverLuaFault(u32 reason, Value error) {
	for (;;) {
		try {
			if (!handleProtectedCallError(reason, error)) {
				error = propagatedError(error);
				if (!returnThreadError(error)) { enterLuaFaultException(reason, error); return; }
			}
			if (m_returnedConcat.base) finishConcatReturns();
			return;
		}
		catch (const LuaExecutionError& e) { reason = e.reason; error = valueString(luaFaultMessageString(reason)); }
		catch (const LuaThrownValueError& e) { reason = LUA_FAULT_REASON_EXPLICIT_ERROR; error = e.value; }
		catch (const LuaOutOfMemorySignal&) { reason = LUA_FAULT_REASON_OUT_OF_MEMORY; error = valueString(luaFaultMessageString(reason)); }
	}
}

bool CPU::returnThreadError(Value error) {
	Thread* thread = m_activeThread;
	if (thread->resumer() == 0u) return false;
	if (ThreadRecord::hasFrameKind(m_memory, thread->address, FRAME_EXCEPTION | FRAME_COMPLETION)) return false;
	thread->setStatus(ThreadStatus::Failed);
	thread->setError(error);
	returnToResumer({nullptr, &error, 0, 1}, false);
	return true;
}

// Only these builtins can leave the issuing activation before returning.
static constexpr bool protectedBuiltin(BuiltinFunctionId id) {
	return id == BuiltinFunctionId::PCall || id == BuiltinFunctionId::XPCall;
}

static constexpr bool coroutineTransfer(BuiltinFunctionId id) {
	return id == BuiltinFunctionId::CoroutineResume || id == BuiltinFunctionId::CoroutineWrapAux
		|| id == BuiltinFunctionId::CoroutineYield || id == BuiltinFunctionId::CoroutineClose;
}

int CPU::runBuiltinFunction(BuiltinFunctionId id, CallFrame& frame, CallResultPlacement result, const CallValueSource& arguments) {
	instructionBudgetRemaining -= BUILTIN_CYCLES[static_cast<size_t>(id)];
	if (protectedBuiltin(id)) return startProtectedCall(id, result, arguments);
	if (coroutineTransfer(id)) {
		runCoroutineTransfer(id, frame, result, arguments);
		return 0;
	}
	if (id == BuiltinFunctionId::StringByte) {
		const auto slice = StringRange::bytes(m_stringPool, arguments.values(), result.limit() == 0);
		if (result.isProtected()) {
			finishProtectedResults(result.base, slice.count, [&]() -> const StringRange& { return slice; }, true, valueString(slice.id));
			return 0;
		}
		// lib_string.c string_byte: return the open slice at BASE-1.
		const int extent = result.selected(slice.count);
		if (arguments.frame && frame.registers.containsRange(result.base, extent)) {
			slice.placeInto(frame.registers, result.base, std::min(slice.count, extent), 0);
			return slice.count + 1;
		}
		writeReturnValues(frame, result, slice, valueString(slice.id));
		return 0;
	}
	// Fixed tuples may exceed the incoming callable + arguments.
	const int base = result.base;
	const int extent = result.selected(id == BuiltinFunctionId::FrameHeader ? BuiltinResults::frameHeaderCount
		: id == BuiltinFunctionId::CoroutineRunning ? 2 : id == BuiltinFunctionId::Pairs ? 4
		: id == BuiltinFunctionId::IPairs ? 3 : arguments.count + 1);
	if (arguments.frame && !result.isProtected() && frame.registers.containsRange(base, extent)) {
		BuiltinResults out(frame.registers, base, extent);
		const int forwarded = callBuiltinFunction(id, arguments.values(), out);
		if (forwarded == FFH_TAILCALL) {
			const Value fn = m_systemGlobalBank.values().get(size_t(id) - size_t(BuiltinFunctionId::Min));
			pushFrame(frame, fn, arguments.base, arguments.count);
			return 0;
		}
		if (forwarded) {
			const auto tail = arguments.tail(arguments.count - forwarded);
			tail.values().placeInto(frame.registers, base, std::min(forwarded, extent), 0);
		}
		return 1 + (forwarded ? forwarded : out.count()); // lj_lib.h FFH_RES
	}
	DetachedValues detached(*this);
	BuiltinResults out(detached.slots);
	const int forwarded = callBuiltinFunction(id, arguments.values(), out);
	if (forwarded == FFH_TAILCALL) {
		const Value fn = m_systemGlobalBank.values().get(size_t(id) - size_t(BuiltinFunctionId::Min));
		if (result.isProtected()) invokeProtectedTarget(base, fn, arguments);
		else if (arguments.frame) pushFrame(frame, fn, arguments.base, arguments.count);
		else pushFrame(fn, arguments.values(), result);
		return 0;
	}
	const auto source = forwarded ? arguments.tail(arguments.count - forwarded)
		: CallValueSource{nullptr, detached.slots.data(), 0, out.count()};
	if (result.isProtected()) finishProtectedCall(base, source, true);
	else if (source.frame) writeReturnValuesFromRegisters(frame, result, *source.frame, source.base, source.count);
	else writeReturnValues(frame, result, source.values());
	return 0;
}

int CPU::startProtectedCall(BuiltinFunctionId id, CallResultPlacement result,
	const CallValueSource& arguments) {
	Value handler = valueNil();
	if (id == BuiltinFunctionId::XPCall) {
		handler = arguments.values()[1];
		if (!valueTagIsFunction(valueTag(handler))) {
			throw LuaExecutionError(LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION);
		}
	}
	const auto kind = id == BuiltinFunctionId::PCall ? ProtectedCallKind::PCall : ProtectedCallKind::XPCallBody;
	Value target = arguments.values()[0];
	auto args = arguments.tail(id == BuiltinFunctionId::PCall ? 1 : 2);
	// ff_pcall / ff_xpcall. A Lua body carries its own protection.
	// A synchronous primitive has no resumable state at all. Only
	// faults without a link need to materialize the catch here.
	if (args.frame && !result.implicit()) {
		try {
			if (valueIsTable(target)) {
				// ff_xpcall swaps the handler below the target before
				// vm_call_dispatch. Keep it rooted while __call grows BASE.
				auto& registers = args.frame->registers;
				if (id == BuiltinFunctionId::XPCall) {
					registers.set(args.base - 2, handler);
					registers.set(args.base - 1, target);
				}
				args.count = prepareTableCall(*args.frame, args.base - 1, args.count + 1) - 1;
				target = registers.get(args.base - 1);
			}
			if (valueTagIsLuaFunction(valueTag(target))) {
				pushFrame(*args.frame, target, args.base, args.count, &handler);
				return 0;
			}
			if (valueIsBuiltinFunction(target)) {
				const auto fn = asBuiltinFunctionId(target);
				if (!protectedBuiltin(fn) && !coroutineTransfer(fn)
					&& !(fn >= BuiltinFunctionId::Min && fn <= BuiltinFunctionId::ToString)) {
					// vm_returnp: leave room for true and prepend it last.
					// An open receiver stays open; a discard stays a discard.
					const CallResultPlacement tail{result.base + 1, result.word > 1 ? result.word - 1 : result.word};
					const int nres = runBuiltinFunction(fn, *args.frame, tail, args);
					if (result.word != 1) args.frame->registers.setPrimitive(result.base, ValueTag::True);
					return nres ? nres + 1 : 0;
				}
			}
		} catch (const LuaThrownValueError&) {
			m_activeThread->pushProtectedCall(kind, false, result, handler);
			throw;
		} catch (const LuaExecutionError&) {
			m_activeThread->pushProtectedCall(kind, false, result, handler);
			throw;
		} catch (const LuaOutOfMemorySignal&) {
			m_activeThread->pushProtectedCall(kind, false, result, handler);
			throw;
		}
	}
	const bool nested = result.isProtected();
	if (nested) {
		const auto parent = m_activeThread->protectedResult(result.base);
		const auto flags = m_activeThread->protectedWord(result.base, ProtectedField::Flags);
		const bool implicit = parent.implicit() || (flags & PROTECTED_CALL_KIND_MASK) == static_cast<u32>(ProtectedCallKind::XPCallHandler);
		result = implicit ? CallResultPlacement{result.base, CallResultPlacement::discard().word}
			: CallResultPlacement::call(parent.base, -1);
	}
	const u32 continuation = m_activeThread->pushProtectedCall(kind, nested, result, handler);
	invokeProtectedTarget(continuation, target, args);
	return 0;
}

void CPU::invokeProtectedTarget(u32 continuationIndex, Value target, const CallValueSource& arguments) {
	if (valueTagIsLuaFunction(valueTag(target))) {
		if (arguments.frame) {
			const auto control = valueInteger(continuationIndex);
			pushFrame(*arguments.frame, target, arguments.base, arguments.count, &control);
		} else pushFrame(target, arguments.values(), {static_cast<i32>(continuationIndex), 0}, FRAME_PROTECTED);
		return;
	}
	if (valueIsBuiltinFunction(target)) {
		runBuiltinFunction(asBuiltinFunctionId(target), *m_activeThread->currentFrame,
			CallResultPlacement::protectedCall(continuationIndex), arguments);
		return;
	}
	if (valueIsTable(target)) {
		// The invocation happens in the running frame. Register arguments are
		// the issuer's, and the issuer then runs (startProtectedCall); a
		// handler takes detached arguments above frames an error has not
		// discarded yet, so its issuer may lie below them and has no view.
		CallFrame* const running = m_activeThread->currentFrame;
		if (!running) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		invokeCallableTable(*running, {}, target, arguments, continuationIndex);
		return;
	}
	throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

void CPU::finishProtectedCall(u32 continuationIndex, const CallValueSource& source, bool inIssuer) {
	// Source stack windows can move when the result window grows.
	finishProtectedResults(continuationIndex, source.count, [&] { return source.values(); }, inIssuer);
}

template<class Read>
void CPU::finishProtectedResults(u32 continuationIndex, int produced, Read read, bool inIssuer, Value root, Value resumeStatus) {
	const auto kind = static_cast<ProtectedCallKind>(m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK);
	if (kind >= ProtectedCallKind::XPCallHandler) {
		if (inIssuer && kind != ProtectedCallKind::XPCallHandler) { m_activeThread->setProtectedDepth(continuationIndex); return; }
		const auto first = kind == ProtectedCallKind::XPCallHandler && produced && isNil(resumeStatus) ? read()[0] : resumeStatus;
		finishUnwindMethod(continuationIndex, kind, first);
		return;
	}
	if (finishImplicitProtectedHandler(continuationIndex, true, inIssuer)) return;
	CallFrame& caller = protectedCaller(continuationIndex);
	const auto result = m_activeThread->protectedResult(continuationIndex);
	const int count = result.selected(produced + (isNil(resumeStatus) ? 1 : 2));
	if (result.isOperator()) {
		finishOperatorResult(caller, result, valueBool(true));
		finishProtectedContinuation(continuationIndex, count, inIssuer);
		return;
	}
	if (count > 0) {
		auto& registers = ensureRegisterCapacity(caller, result.base + count - 1, root);
		const int prefix = count > 1 && !isNil(resumeStatus) ? 2 : 1;
		const int copied = std::min(produced, count - prefix);
		// A nested continuation may consume the caller's own result window.
		// Move it before publishing the status over the first source slot.
		read().placeInto(registers, result.base + prefix, copied, count - prefix - copied);
		if (prefix == 2) registers.set(result.base + 1, resumeStatus);
		registers.setPrimitive(result.base, ValueTag::True);
	}
	caller.placeResultTop(result, count);
	finishProtectedContinuation(continuationIndex, count, inIssuer);
}

void CPU::finishProtectedCallWithError(i32 target, Value errorValue) {
	if (target < 0) {
		CallFrame& caller = *m_activeThread->currentFrame;
		const auto result = callReceiver(readLE32(m_memory.guestBase() + caller.pc() - INSTRUCTION_BYTES));
		const std::array values{valueBool(false), errorValue};
		writeReturnValues(caller, result, BuiltinArgsView(values.data(), 2), errorValue);
		return;
	}
	const u32 continuationIndex = target;
	if (finishImplicitProtectedHandler(continuationIndex, false)) return;
	CallFrame& caller = protectedCaller(continuationIndex);
	const auto result = m_activeThread->protectedResult(continuationIndex);
	const i32 callBase = result.base;
	const int resultCount = result.selected(2);
	m_activeThread->setProtectedDepth(continuationIndex);
	auto roots = acquireLocalRoots();
	trackLocalRoot(errorValue);
	if (result.isOperator()) {
		finishOperatorResult(caller, result, valueBool(false));
		finishProtectedContinuation(continuationIndex, resultCount);
		return;
	}
	if (resultCount > 0) {
		ValueSpan& registers = ensureRegisterCapacity(caller, callBase + resultCount - 1);
		registers.setPrimitive(callBase, ValueTag::False);
		if (resultCount > 1) {
			registers.set(static_cast<size_t>(callBase + 1), errorValue);
			registers.clear(callBase + 2, resultCount - 2);
		}
	}
	caller.placeResultTop(result, resultCount);
	finishProtectedContinuation(continuationIndex, resultCount);
}

bool CPU::finishImplicitProtectedHandler(u32 continuationIndex, bool succeeded, bool inIssuer) {
	const u32 flags = m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags);
	if ((flags & PROTECTED_CALL_PARENT) == 0u || !m_activeThread->protectedResult(continuationIndex).implicit()) return false;
	// The enclosing implicit xpcall receives only its handler's first value.
	// A nested protected builtin delivers its status directly, without staging
	// it in the caller's live operand window or charging a write not performed.
	m_activeThread->setProtectedDepth(continuationIndex);
	const Value status = valueBool(succeeded);
	finishProtectedCall(m_activeThread->protectedResult(continuationIndex).base, {nullptr, &status, 0, 1}, inIssuer);
	return true;
}

CallFrame& CPU::protectedCaller(u32 continuationIndex) {
	if (auto* frame = m_activeThread->protectedCaller(continuationIndex)) return *frame;
	throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
}

void CPU::finishProtectedContinuation(u32 continuationIndex, int resultCount, bool inIssuer) {
	const u32 flags = m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags);
	m_activeThread->setProtectedDepth(continuationIndex);
	if ((flags & PROTECTED_CALL_PARENT) != 0) {
		const i32 callBase = static_cast<i32>(m_activeThread->protectedWord(continuationIndex, ProtectedField::Base));
		finishProtectedCall(continuationIndex - 1, {&protectedCaller(continuationIndex), nullptr, callBase, resultCount}, inIssuer);
	}
}

void CPU::clearHaltUntilIrq() {
	m_runSignals &= ~(RunYield | RunWaitingInterrupt);
}

void CPU::requestNonMaskableInterrupt() {
	// NMI is an edge latch and can preempt the supervisor IRQ root reached
	// immediately before a system-request fence.
	m_runSignals |= RunNonMaskableInterrupt;
}

bool CPU::canAcceptMaskableInterruptLine() const {
	return (m_cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) != 0u
		&& m_irqController.hasAssertedMaskableInterruptLine();
}

AcceptedInterruptKind CPU::peekPendingInterrupt() const {
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		return AcceptedInterruptKind::NonMaskable;
	}
	if (canAcceptMaskableInterruptLine()) {
		return AcceptedInterruptKind::Maskable;
	}
	return AcceptedInterruptKind::None;
}

bool CPU::enterPendingInterrupt() {
	if (m_pendingMemory.kind != PendingMemoryKind::None) return false;
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		m_runSignals &= ~RunNonMaskableInterrupt;
		const bool hadHaltLatch = isHaltedUntilIrq();
		const u32 returnCauseWord = m_cop0Words[COP0_CAUSE];
		const u32 returnEpcWord = m_cop0Words[COP0_EPC];
		const u32 returnBadAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
		const u32 returnLuaFaultReasonWord = m_cop0Words[COP0_LUA_FAULT_REASON];
		const u32 returnExceptionDomainWord = m_exceptionDomainWord;
		enterException(
			m_systemExceptionFunctionAddress,
			CPU_CAUSE_NMI,
			m_activeThread->currentFrame->pc()
		);
		m_nmiReturnCauseWord = returnCauseWord;
		m_nmiReturnEpcWord = returnEpcWord;
		m_nmiReturnBadAddressWord = returnBadAddressWord;
		m_nmiReturnLuaFaultReasonWord = returnLuaFaultReasonWord;
		m_nmiReturnExceptionDomainWord = returnExceptionDomainWord;
		if (!hadHaltLatch) m_interruptEventPending = true;
		return true;
	}
	if (canAcceptMaskableInterruptLine()) {
		Blua32ExecutionImage& image = isUserMode() ? *executionImageForDomain(m_programExecutionDomainId) : *m_systemImage;
		const bool hadHaltLatch = isHaltedUntilIrq();
		enterException(image.irqFunctionAddress, CPU_CAUSE_IRQ, m_activeThread->currentFrame->pc());
		if (!hadHaltLatch) m_interruptEventPending = true;
		return true;
	}
	return false;
}

CallFrame* CPU::enterSynchronousException(CallFrame& interruptedFrame, u32 causeWord) {
	interruptedFrame.setPc(m_currentInstructionPc);
	return enterException(m_systemExceptionFunctionAddress, causeWord, m_currentInstructionPc);
}

void CPU::enterSynchronousAddressException(CallFrame& interruptedFrame, u32 causeWord, u32 address) {
	m_cop0Words[COP0_BAD_ADDRESS] = address;
	enterSynchronousException(interruptedFrame, causeWord);
}

void CPU::enterLuaFaultException(u32 reason, Value errorValue) {
	m_cop0Words[COP0_LUA_FAULT_REASON] = reason;
	if (auto* frame = enterSynchronousException(*m_activeThread->currentFrame, CPU_CAUSE_CODE_TRAP))
		frame->registers.set(0, errorValue);
}

void CPU::returnFromException(CallFrame& frame) {
	if (isUserMode()) {
		enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	if (!frame.hasControlFlag(FRAME_EXCEPTION)) {
		hardHalt();
		return;
	}
	const bool returnFromNmi = frame.hasControlFlag(FRAME_NMI);
	const u32 returnPc = m_cop0Words[COP0_EPC];
	m_activeThread->setMultres(frame.entryMultres());
	frame.thread->closeUpvalues(frame.stackBase());
	leaveFrame(*m_activeThread);
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_RFE_RESTORE_MASK)
		| ((m_cop0Words[COP0_STATUS] >> 2u) & CPU_STATUS_RFE_RESTORE_MASK);
	if (auto* caller = m_activeThread->currentFrame) caller->setPc(returnPc);
	if (returnFromNmi) {
		m_cop0Words[COP0_CAUSE] = m_nmiReturnCauseWord;
		m_cop0Words[COP0_EPC] = m_nmiReturnEpcWord;
		m_cop0Words[COP0_BAD_ADDRESS] = m_nmiReturnBadAddressWord;
		m_cop0Words[COP0_LUA_FAULT_REASON] = m_nmiReturnLuaFaultReasonWord;
		m_exceptionDomainWord = m_nmiReturnExceptionDomainWord;
	}
}

// `pc` is a vector of a published ROM image: a prototype without upvalues.
CallFrame* CPU::enterException(u32 pc, u32 causeWord, u32 epcWord) {
	m_exceptionDomainWord = static_cast<u32>(activeExecutionDomain());
	m_cop0Words[COP0_EPC] = epcWord;
	m_cop0Words[COP0_CAUSE] = causeWord;
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
		| ((m_cop0Words[COP0_STATUS] << 2u) & CPU_STATUS_MODE_STACK_MASK);
	clearHaltAfterAcceptedInterrupt();
	try {
		return pushFrame(valueRomFunction(pc), {}, {}, FRAME_EXCEPTION | (causeWord == CPU_CAUSE_NMI ? FRAME_NMI : 0));
	} catch (const LuaOutOfMemorySignal&) {
		// Failure to admit an exception vector cannot recursively trap.
		hardHalt();
		return nullptr;
	}
}

void CPU::clearHaltAfterAcceptedInterrupt() {
	m_runSignals &= ~(RunYield | RunWaitingInterrupt);
}

void CPU::blockMappedWrite(CallFrame& frame, uint32_t address) {
	frame.setPc(m_currentInstructionPc);
	m_runSignals = (m_runSignals & ~RunYield) | RunMemoryBlocked;
	m_memoryWriteBlockedAddress = address;
}

void CPU::resumeMemoryWrite(uint32_t address) {
	// A device-ready edge releases only the instruction stalled on that raw MMIO target.
	if ((m_runSignals & RunMemoryBlocked) != 0u && m_memoryWriteBlockedAddress == address) {
		m_runSignals &= ~RunMemoryBlocked;
	}
}

void CPU::setInstructionObserver(InstructionObserverBinding binding) {
	m_instructionObserver = std::move(binding);
	m_observing = false;
	for (const auto& points : m_instructionObserver.points) m_observing |= !points.empty();
}

void CPU::setExecutionHook(ExecutionHookBinding binding) {
	m_executionHookBinding = binding;
}

RunResult CPU::run(int instructionBudget, bool singleStep) {
	m_grantActive = true;
	ScopeExit endGrant([this] { m_grantActive = false; });
	// lj_dispatch_update: stepping, hooks and observers select the instrumented loop.
	return singleStep || m_executionHookBinding.hook || m_observing ? runLoop<true>(instructionBudget) : runLoop<false>(instructionBudget);
}

// Discard every frame above the one with this base (0: every frame), and the protected
// records they issued.
void CPU::unwindToBase(u32 base) {
	Thread& thread = *m_activeThread;
	// The lowest frame to discard, found from the running frame down.
	FrameCursor first{};
	int count = 0;
	if (thread.currentFrame) {
		for (FrameCursor frame = ThreadRecord::runningFrame(m_memory, thread.address); frame.base > base; frame.toCaller()) {
			first = frame; ++count;
		}
	}
	if (count > 0) {
		abortStalledMemoryWrite();
		// Leaving a detached activation puts back the MULTRES it interrupted.
		restoreEntryMultres(first.linkSlot());
		thread.closeUpvalues(first.base);
		// Only the surviving frame resumes: the discarded ones need no position or registers.
		// Its view comes from the link of the lowest discarded frame.
		FrameCursor survivor = first;
		survivor.toCaller();
		if (survivor.base == 0u) thread.releaseHandover();
		else {
			const Value* slot = first.linkSlot();
			const bool detached = (valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED;
			const Value function = survivor.function();
			thread.setPc(frameResumePc(slot, function));
			const size_t extent = detached ? survivor.end - survivor.base : functionValueRegisterCapacity(function);
			thread.bindHandover(static_cast<i32>(survivor.base), extent);
		}
		thread.discardFrames(static_cast<u32>(count));
	}
	u32 depth = thread.protectedDepth();
	while (depth > 0 && thread.protectedWord(depth - 1, ProtectedField::Caller) > thread.base()) --depth;
	thread.setProtectedDepth(depth);
}

void CPU::collectHeap(Value root0, Value root1, Value root2, u32 growingThread) {
	m_heap.collect(root0, root1, root2, growingThread);
}

size_t CPU::stepHeap(Value root0, Value root1, Value root2, u32 growingThread) {
	return m_heap.step(root0, root1, root2, growingThread);
}

// A frame of the active thread by index, read from the stack as any other
// thread's (ThreadRecord::frameAt): observers run on published state.
FrameCursor CPU::activeFrame(int frameIndex) const {
	return ThreadRecord::frameAt(m_memory, m_activeThread->address, static_cast<u32>(frameIndex), static_cast<u32>(m_activeThread->frameDepth()));
}

ExecutionDomainId CPU::readFrameExecutionDomain(int frameIndex) const {
	return pcDomain(functionPc(m_memory, activeFrame(frameIndex).function()));
}

ExecutionDomainId CPU::readLastExecutionDomain() const {
	return pcDomain(lastPc);
}

u32 CPU::readCurrentInstructionPc() const {
	return m_currentInstructionPc;
}

u32 CPU::readFrameFunctionAddress(int frameIndex) const {
	return functionPc(m_memory, activeFrame(frameIndex).function());
}

// The registers a function runs in: its prototype's framesize.
u32 CPU::functionValueRegisterCapacity(Value function) const {
	return Proto::frameSize(m_memory.guestBase(), functionPc(m_memory, function));
}

// A frame's position. The running frame publishes it in its thread; a
// suspended frame resumes at the link of the activation above it (frame_pc).
u32 CPU::readThreadFramePc(u32 thread, u32 index) const {
	const u32 depth = ThreadRecord::frameCount(m_memory, thread);
	if (index + 1u == depth) return ThreadRecord::read(m_memory, thread, ThreadField::Pc);
	FrameCursor frame = ThreadRecord::frameAt(m_memory, thread, index + 1u, depth);
	const Value* slot = frame.linkSlot();
	frame.toCaller();
	return frameResumePc(slot, frame.function());
}

// A leaving frame first hands the thread's position back to its caller, from
// its link, before any result is placed (LuaJIT's BC_RET loads PC from the
// frame slot before it copies results, vm_arm.dasc): an ordinary CALL's first
// result lands on the frame slot itself, and a predicate result skips an
// instruction of the caller.
// The caller's registers are set here as well, because no control word
// stores them. LuaJIT's caller resumes with base + framesize (curr_topL,
// lj_obj.h): open values above that were consumed by the CALL. A detached
// activation interrupted its caller at any instruction, possibly between an
// open producer and its consumer, so it was placed above the caller's whole
// extent and hands exactly that back. Before FUNCF/FUNCV this is just NARGS,
// which can be smaller than framesize.
CallFrame* CPU::publishCaller(CallFrame& frame, Value link) {
	Thread& thread = *frame.thread;
	// The caller's base, as FrameCursor::toCaller reads it (LuaJIT frame_prevl
	// and frame_prevd, lj_frame.h).
	const Value* slot = frame.linkSlot();
	const bool detached = (valueHeader(link) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED;
	const i32 linkIndex = static_cast<i32>(slot - thread.stack.slots());
	const i32 delta = static_cast<i32>(detached ? frameLinkDelta(link) : frameLinkRegister(m_memory, link));
	const i32 base = detached && !delta ? 0 : linkIndex - delta;
	// A thread's first frame: nothing to hand over to.
	if (base == 0) { thread.releaseHandover(); return nullptr; }
	const Value function = frameSlotFunction(thread.stack.slots()[base - 1]);
	thread.setPc(frameResumePc(slot, function));
	const size_t extent = detached ? static_cast<size_t>(linkIndex - base) - FRAME_DETACHED_SLOTS : functionValueRegisterCapacity(function);
	return &thread.bindHandover(base, extent);
}

// Leave the running frame without results.
void CPU::leaveFrame(Thread& thread) {
	CallFrame& frame = *thread.currentFrame;
	publishCaller(frame, *frame.linkSlot());
	thread.leaveFrame();
}

u32 CPU::readFramePc(int frameIndex) const {
	return readThreadFramePc(m_activeThread->address, static_cast<u32>(frameIndex));
}

u32 CPU::readFrameCallSitePc(int childFrameIndex) const {
	FrameCursor frame = activeFrame(childFrameIndex);
	const bool exception = (frame.flags() & FRAME_EXCEPTION) != 0u;
	const Value* slot = frame.linkSlot();
	frame.toCaller();
	const u32 callerPc = frameResumePc(slot, frame.function());
	return exception ? callerPc : callerPc - INSTRUCTION_BYTES;
}

bool CPU::completionCallPending() const {
	return ThreadRecord::hasFrameKind(m_memory, m_completionThreadAddress, FRAME_COMPLETION);
}

bool CPU::readFrameReturnsToCompletionLatch(int frameIndex) const {
	return (activeFrame(frameIndex).flags() & FRAME_COMPLETION) != 0u;
}

auto CPU::readCompletionValues() const -> ConstValueSpan {
	return m_completionValues.view().subspan(0, m_completionValueCount);
}

bool CPU::isExceptionFrame(int frameIndex) const {
	return (activeFrame(frameIndex).flags() & FRAME_EXCEPTION) != 0u;
}

// Frame depth reached after all currently active exception roots return.
int CPU::readExceptionReturnFrameDepth() const {
	// Count only the frames below the lowest exception root.
	int root = -1;
	ThreadRecord::forEachFrame(m_memory, m_activeThread->address, [&](const FrameCursor& frame) {
		if (frame.flags() & FRAME_EXCEPTION) root = 0;
		else if (root >= 0) ++root;
	});
	return root;
}

bool CPU::isNonMaskableExceptionFrame(int frameIndex) const {
	return (activeFrame(frameIndex).flags() & FRAME_NMI) != 0u;
}

int CPU::getFrameRegisterCount(int frameIndex) const {
	// The frame's register window. MULTRES is not a live extent.
	const FrameCursor frame = activeFrame(frameIndex);
	return static_cast<int>(frame.end - frame.base);
}

Value CPU::readFrameRegister(int frameIndex, int registerIndex) const {
	const FrameCursor frame = activeFrame(frameIndex);
	// A live frame slot reads as its function, without the link.
	const Value value = frame.stack[frame.base + static_cast<u32>(registerIndex)];
	return stackSlotValue(value);
}

int CPU::getFrameUpvalueCount(int frameIndex) const {
	const Value function = activeFrame(frameIndex).function();
	return static_cast<int>(functionCaptureCount(m_memory, valueTag(function), valuePayload(function)));
}

Value CPU::readFrameUpvalue(int frameIndex, int upvalueIndex) const {
	const u32 closure = valuePayload(activeFrame(frameIndex).function());
	return Upvalue::load(m_memory, m_memory.readRamRecordWord(ClosureRecord::captureWordAddress(closure, static_cast<u32>(upvalueIndex))));
}

Value CPU::readClosureUpvalue(Value closure, int upvalueIndex) const {
	return Upvalue::load(m_memory, ClosureRecord::captureAddress(m_memory, valuePayload(closure), static_cast<u32>(upvalueIndex)));
}

u32 CPU::readEpcWord() const {
	return m_cop0Words[COP0_EPC];
}

u32 CPU::readCauseWord() const {
	return m_cop0Words[COP0_CAUSE];
}

u32 CPU::readBadAddressWord() const {
	return m_cop0Words[COP0_BAD_ADDRESS];
}

u32 CPU::readLuaFaultReasonWord() const {
	return m_cop0Words[COP0_LUA_FAULT_REASON];
}

u32 CPU::readExceptionDomainWord() const {
	return m_exceptionDomainWord;
}

// lj_func_newL_gc: the closure of the child prototype at `proto` (a kgc
// entry of the running function), with its upvalues taken from the running
// frame or from the running function. A ROM prototype without upvalues is
// its own function value. The parent may still be in the interpreter's
// BASE, not the published thread view. Only indices survive allocation.
Value CPU::newLuaFunction(CPU& cpu, u32 proto, const ValueSpan& registers) {
	const u8* const guest = cpu.m_memory.guestBase();
	const u32 pc = proto + BLUA32_PROTO_SIZE;
	const u32 count = Proto::sizeUv(guest, pc);
	const bool heapProto = proto - RAM_BASE < MAIN_RAM_SIZE;
	if (!count && !heapProto) return valueRomFunction(pc);
	const u32 parent = valuePayload(registers.slots()[-1]);
	const u32 base = registers.slots() - cpu.m_activeThread->stack.slots();
	const u32 thread = cpu.m_activeThread->address;
	// The running function keeps `proto` alive: it is a constant of its prototype.
	const u32 closure = cpu.allocateClosure(pc, count, valueNil());
	const u8* const uv = Proto::uv(guest, pc);
	for (u32 i = 0; i < count; ++i) {
		const u32 word = readLE16(uv + i * BLUA32_UV_SIZE);
		const u32 index = word & BLUA32_UV_INDEX_MASK;
		const u32 cell = (word & BLUA32_UV_LOCAL) != 0u
			? Upvalue::capture(cpu.m_heap, thread, base + index, (word & BLUA32_UV_IMMUTABLE) != 0u, closure)
			: ClosureRecord::captureAddress(cpu.m_memory, parent, index);
		ClosureRecord::setCaptureAddress(cpu.m_memory, closure, i, cell);
	}
	return valueClosure(closure);
}

// The position the frame below resumes at, from the real slot of the frame
// above it (LuaJIT frame_pc, frame_contpc).
u32 CPU::frameResumePc(const Value* slot, Value function) const {
	const u32 link = valueHeader(*slot);
	if (!(link & FRAME_DELTA)) return link & ~FRAME_MARK;
	if ((link & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED) return frameContPc(slot);
	const u32 first = functionPc(m_memory, function);
	return first + frameLinkIndex(*slot, first) * INSTRUCTION_BYTES;
}

// The MULTRES a detached activation interrupted is put back when it is left.
// A protected target on a callee register saved none (FRAME_TYPE_PROTECTED).
void CPU::restoreEntryMultres(const Value* slot) {
	if ((valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED && (frameLinkFlags(*slot) & FRAME_SPECIAL_RETURN) != 0u)
		m_activeThread->setMultres(static_cast<i32>(valuePayload(slot[-FrameControlSlot::EntryMultres])));
}

CallFrame* CPU::pushFrame(CallFrame& caller, Value function, int argBase, int argCount, const Value* protection, bool tail) {
	const u32 pc = functionPc(m_memory, function);
	const int source = caller.stackBase() + argBase;
	const int callerArgBase = tail ? caller.stackBase() - caller.varargDistance() : source;
	const auto admitted = ArgumentPlacement::forEntry(callerArgBase, argCount, m_memory.guestBase(), pc);
	if (!admitted) throw LuaOutOfMemorySignal{};
	const auto& placement = *admitted;
	// A capture still open on the callee register (or on a variadic window's
	// frame slot) could store to a live frame slot, so such a CALL is refused.
	// Both compilers call through a temporary above every live local. LuaJIT
	// has no check: its frame slots are safe only because its own compiler
	// emits every instruction.
	if (m_activeThread->capturesFrameSlot(placement.argumentBase, placement.frameSlot())
		|| (protection && m_activeThread->hasOpenCapture(placement.argumentBase - 1 - FrameControlSlot::Protected))) [[unlikely]]
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	auto* frame = m_activeThread->acquireFrame();
	m_activeThread->reserveFrame(placement.stackEnd(), function);
	// Install the real link once, below the arguments even for a vararg frame.
	const u32 slot = placement.argumentBase - 1;
	if (tail) {
		replaceTailFrame(m_activeThread->stack, caller.stackBase(), callerArgBase, source, argCount, function);
	} else {
		if (protection) m_activeThread->stack.set(slot - FrameControlSlot::Protected, *protection);
		m_activeThread->stack.set(slot, frameSlotValue(function, frameCallLink(caller.pc(),
			protection ? caller.functionPc() : 0u, argBase - 1, protection ? FRAME_TYPE_PROTECTED : 0u)));
	}
	if (placement.relocatesFormals) m_activeThread->stack.set(placement.frameSlot(), frameVarargSlotValue(function, placement.varargDistance()));
	// The entry is complete here, as after BC_FUNCF/BC_FUNCV: run from bc[1].
	m_activeThread->setPc(pc + INSTRUCTION_BYTES);
	frame->bindWindow(placement.stackBase, placement.capacity);
	const auto [copied, padded] = placement.formals;
	if (placement.relocatesFormals) {
		frame->registers.copyFrom(caller.thread->stack, 0, callerArgBase, copied, padded);
		m_activeThread->stack.clear(placement.argumentBase, copied);
	} else frame->registers.clear(copied, padded);
	m_activeThread->enterFrame(frame, static_cast<int>(placement.stackEnd()));
	return frame;
}

ArgumentPlacement CPU::enterDetachedFrame(Value function, int argCount, CallResultPlacement result, u32 flags) {
	const u32 pc = functionPc(m_memory, function);
	auto* frame = m_activeThread->acquireFrame();
	// Detached arguments have no callee register: the control slots and the
	// frame slot are reserved at the old top.
	const int argumentBase = m_activeThread->stackTop() + 1 + static_cast<int>(FRAME_DETACHED_SLOTS);
	const auto admitted = ArgumentPlacement::forEntry(argumentBase, argCount, m_memory.guestBase(), pc);
	if (!admitted) throw LuaOutOfMemorySignal{};
	const auto& placement = *admitted;
	m_activeThread->reserveFrame(placement.stackEnd(), function);
	// The link reads the caller's base and position from the running view,
	// which the callee's window then takes over in place.
	const u32 slot = placement.argumentBase - 1;
	auto& stack = m_activeThread->stack;
	const CallFrame* caller = m_activeThread->currentFrame;
	const u32 callerBase = caller ? static_cast<u32>(m_activeThread->base()) : 0u;
	const bool implicit = result.implicit();
	writeFrameControl(stack, slot, (flags & FRAME_PROTECTED) != 0u ? static_cast<u32>(result.base) : result.continuation(),
		caller ? caller->pc() : 0u, m_activeThread->multres());
	stack.set(slot, frameDetachedSlotValue(function, flags | (implicit ? FRAME_IMPLICIT_RESULT : 0u), callerBase ? slot - callerBase : 0u));
	frame->bindWindow(placement.stackBase, placement.capacity);
	if (placement.relocatesFormals) m_activeThread->stack.set(placement.frameSlot(), frameVarargSlotValue(function, placement.varargDistance()));
	m_activeThread->setPc(pc + INSTRUCTION_BYTES);
	m_activeThread->enterFrame(frame, static_cast<int>(placement.stackEnd()));
	return placement;
}

CallFrame* CPU::pushFrame(Value function, BuiltinArgsView args, CallResultPlacement result, u32 flags) {
	const auto placement = enterDetachedFrame(function, static_cast<int>(args.size()), result, flags);
	placement.placeDetached(m_activeThread->stack, args);
	return m_activeThread->currentFrame;
}

void CPU::writeReturnValuesFromRegisters(CallFrame& frame, CallResultPlacement result, const CallFrame& source, int sourceBase, int sourceCount) {
	if (result.isOperator()) {
		finishOperatorResult(frame, result, sourceCount ? source.registers.get(sourceBase) : valueNil());
		return;
	}
	const int base = result.base;
	const auto placement = ValuePlacement::fit(sourceCount, result.selected(sourceCount));
	if (placement.count() > 0) {
		ValueSpan& registers = ensureRegisterCapacity(frame, base + placement.count() - 1);
		// Backing growth can relocate both views; their stack offsets stay fixed.
		registers.copyFrom(source.registers, base, sourceBase, placement.copied, placement.padded);
	}
	frame.placeResultTop(result, placement.count());
}

template<class Values>
void CPU::writeReturnValues(CallFrame& frame, CallResultPlacement result, const Values& values, Value root) {
	const int valueCount = static_cast<int>(values.size());
	if (result.isOperator()) {
		finishOperatorResult(frame, result, valueCount ? values[0] : valueNil());
		return;
	}
	const int base = result.base;
	const int targetCount = result.selected(valueCount);
	if (targetCount > 0) {
		ValueSpan& registers = ensureRegisterCapacity(frame, base + targetCount - 1, root);
		const int copiedCount = std::min(valueCount, targetCount);
		values.placeInto(registers, base, copiedCount, targetCount - copiedCount);
	}
	frame.placeResultTop(result, targetCount);
}

ValueSpan& CPU::ensureRegisterCapacity(CallFrame& frame, int index, Value root) {
	if (static_cast<size_t>(index) < frame.registers.size()) {
		return frame.registers;
	}
	const size_t needed = static_cast<size_t>(index) + 1;
	frame.growRegisterWindow(frame.thread->reserveRegisterWindow(frame.stackBase(), needed, root));
	return frame.registers;
}

void CPU::clearCallStack() {
	abortStalledMemoryWrite();
	for (;;) {
		m_activeThread->setProtectedDepth(0);
		m_activeThread->closeUpvalues(0u);
		m_activeThread->dropFrames();
		m_activeThread->stack.clear(0, m_activeThread->stackCapacity);
		m_activeThread->setStackTop(0);
		Thread* thread = m_activeThread;
		thread->setStatus(ThreadStatus::Dead);
		thread->setEntry(valueNil());
		thread->setError(valueNil());
		if (thread == &m_rootView) break;
		const u32 resumer = thread->resumer();
		thread->setResumer(0u);
		m_activeThread = resumer == 0u ? &m_rootView : &bindThread(resumer);
	}
	m_rootView.setStatus(ThreadStatus::Running);
	m_completionThreadAddress = m_rootView.address;
}


CPU::DetachedValues::DetachedValues(CPU& cpu)
	: cpu(cpu), slots(cpu.m_detachedValues.get(cpu.m_detachedDepth)) {
	++cpu.m_detachedDepth;
}

CPU::DetachedValues::~DetachedValues() {
	slots.clear();
	--cpu.m_detachedDepth;
}

CPU::LocalRootsScope CPU::acquireLocalRoots() {
	return LocalRootsScope(*this);
}

void CPU::releaseLocalRoots(size_t base) {
	m_localRoots.resize(base);
	m_localRootScopeDepth -= 1;
	m_stringPool.endLocalRoots();
}

void CPU::trackLocalRoot(Value value) {
	if (m_localRootScopeDepth > 0) {
		m_localRoots.push_back(value);
	}
}

void CPU::markScopedRoots(GcHeap& heap) {
	for (size_t scratchIndex = 0; scratchIndex < m_detachedDepth; ++scratchIndex) {
		const auto& scratch = m_detachedValues.get(scratchIndex);
		for (size_t valueIndex = 0; valueIndex < scratch.size(); ++valueIndex) {
			heap.markValue(scratch[valueIndex]);
		}
	}
	for (const Value value : m_localRoots) {
		heap.markValue(value);
	}
}

size_t CPU::rootBankSlots(GcRootBank bank) const {
	if (bank == GcRootBank::SystemGlobals) return m_systemGlobalBank.count();
	if (bank == GcRootBank::Globals) return m_globalBank.count();
	return m_completionValueCount;
}

void CPU::markRootBank(GcHeap& heap, GcRootBank bank, size_t first, size_t end) {
	if (bank <= GcRootBank::Globals) {
		const auto& names = bank == GcRootBank::SystemGlobals ? m_systemGlobalBank : m_globalBank;
		const auto slots = names.values();
		for (size_t slot = first; slot < end; ++slot) {
			heap.markString(names.name(slot));
			heap.markValue(slots.get(slot));
		}
		return;
	}
	for (size_t slot = first; slot < end; ++slot) heap.markValue(m_completionValues.get(slot));
}

void CPU::markRootThreads(GcHeap& heap) {
	heap.markThread(m_rootView.address);
	if (m_activeThread) heap.markThread(m_activeThread->address);
	heap.markThread(m_completionThreadAddress);
}

// end repeated-sequence-acceptable

} // namespace bmsx
