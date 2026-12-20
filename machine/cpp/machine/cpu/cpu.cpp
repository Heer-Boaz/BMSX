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
	m_supervisorThreadAddress = m_luaHeap.allocateThreadRecord(valueNil(), SUPERVISOR_STACK_SLOTS);
	bindThread(m_supervisorThreadAddress).setStatus(ThreadStatus::Normal);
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
	pushFrame(valueRomFunction(systemBoot.startupFunctionAddress), {}, 0u);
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
	if (boot.executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID) {
		m_systemExceptionFunctionAddress = boot.exceptionFunctionAddress;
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
	pushFrame(valueRomFunction(pc), {}, 0u);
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
	pushFrame(callee, args, FRAME_COMPLETION);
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
	state.waitingForInterrupt = (m_runSignals & RunWaitingInterrupt) != 0u;
	state.interruptEventPending = m_interruptEventPending;
	state.memoryWriteBlocked = (m_runSignals & RunMemoryBlocked) != 0u;
	state.memoryWriteBlockedAddress = m_memoryWriteBlockedAddress;
	state.pendingMemory = m_pendingMemory;
	state.statusWord = m_cop0Words[COP0_STATUS];
	state.causeWord = m_cop0Words[COP0_CAUSE];
	state.epcWord = m_cop0Words[COP0_EPC];
	state.supervisorThreadAddress = m_supervisorThreadAddress;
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
	m_interruptEventPending = state.interruptEventPending;
	m_memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
	m_pendingMemory = state.pendingMemory;
	m_cop0Words[COP0_STATUS] = state.statusWord;
	m_cop0Words[COP0_CAUSE] = state.causeWord;
	m_cop0Words[COP0_EPC] = state.epcWord;
	m_supervisorThreadAddress = state.supervisorThreadAddress;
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
	const u32 address = m_luaHeap.allocateThreadRecord(entry, THREAD_INITIAL_VALUES);
	trackLocalRoot(valueThread(address));
	return address;
}

bool CPU::coroutineYieldable(u32 address) const {
	if (address == m_rootView.address || address == m_supervisorThreadAddress) return false;
	for (FrameCursor frame = ThreadRecord::runningFrame(m_memory, address); frame.base; frame.toCaller()) {
		const Value* slot = frame.linkSlot();
		if ((valueHeader(*slot) & FRAME_TYPE_MASK) != FRAME_TYPE_DETACHED) continue;
		const u32 flags = frameDeltaSlot(*slot);
		if ((flags & (FRAME_COMPLETION | FRAME_EXCEPTION)) != 0u) return false;
		if ((flags & FRAME_IMPLICIT_RESULT) == 0u) continue;
		// A message handler and a thread close run to their end.
		const u32 kind = valuePayload(slot[-FrameControlSlot::Continuation]);
		if (kind == FrameCont::ErrHandler || kind == FrameCont::CloseThread) return false;
	}
	return true;
}

// The thread `from` stops running and hands `count` values at `src` of its
// stack, or its error, to its resumer. The resumer's running frame is the
// resume, wrap or close builtin that waits for them: they become that
// builtin's results, behind true or false (lib_base.c ffh_resume and
// vm_arm.dasc coroutine_resume_wrap). A count below zero: nothing to return.
CPU::Returning CPU::handToResumer(Thread& from, i32 src, int count, bool succeeded, Value error) {
	auto roots = acquireLocalRoots();
	trackLocalRoot(valueThread(from.address));
	trackLocalRoot(error);
	// The values stay rooted while the resumer's stack grows.
	if (succeeded && from.stackTop() < src + count) from.setStackTop(src + count);
	Thread& resumer = bindThread(from.resumer());
	from.setResumer(0u);
	m_activeThread = &resumer;
	resumer.setStatus(ThreadStatus::Running);
	const i32 base = static_cast<i32>(resumer.base());
	const Value link = resumer.stack.get(base - 1);
	if (static_cast<BuiltinFunctionId>(valuePayload(link)) == BuiltinFunctionId::CoroutineWrapAux) {
		if (!succeeded) {
			if (from.status() != ThreadStatus::Failed) throw LuaThrownValueError(from.error());
			// lj_ffh_coroutine_wrap_err: the BIOS function closes the coroutine
			// and raises its error, in the wrap's frame.
			resumer.stack.set(base - 1, frameSlotValue(m_systemGlobalBank.values().get(FF_COROUTINE_WRAP_ERR), valueHeader(link)));
			resumer.stack.set(base, valueThread(from.address));
			enterFrame(base - 1, 1);
			return {link, 0, 0, -1};
		}
		resumer.reserveFrame(static_cast<size_t>(base - 1 + count));
		resumer.stack.copyFrom(from.stack, base - 1, src, count);
		return {link, base - 1, base - 1, count};
	}
	const int values = succeeded ? count : 1;
	resumer.reserveFrame(static_cast<size_t>(base + values));
	resumer.stack.setPrimitive(base - 1, succeeded ? ValueTag::True : ValueTag::False);
	if (succeeded) resumer.stack.copyFrom(from.stack, base, src, count);
	else resumer.stack.set(base, error);
	return {link, base - 1, base - 1, values + 1};
}

// Publish the resumer link before the new stack can grow and collect.
void CPU::enterCoroutine(Thread& target) {
	m_activeThread->setStatus(ThreadStatus::Normal);
	target.setResumer(m_activeThread->address);
	target.setStatus(ThreadStatus::Running);
	m_activeThread = &target;
}

// resume, wrap, yield and close. Their frame stays where it is while another
// thread runs: the values that come back are its results (returnValues).
void CPU::runCoroutineTransfer(BuiltinFunctionId id, i32 base, int nargs) {
	Thread* thread = m_activeThread;
	if (id == BuiltinFunctionId::CoroutineYield) {
		if (!coroutineYieldable(thread->address)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		thread->setStatus(ThreadStatus::Suspended);
		returnValues(handToResumer(*thread, base, nargs, true, valueNil()));
		return;
	}
	const Value targetValue = nargs ? thread->stack.get(base) : valueNil();
	const bool closing = id == BuiltinFunctionId::CoroutineClose;
	const bool selfClose = closing && !nargs;
	if (!selfClose && !valueIsThread(targetValue)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 targetAddress = selfClose ? thread->address : valuePayload(targetValue);
	if (closing && targetAddress == thread->address) {
		if (thread == &m_rootView || ThreadRecord::hasFrameKind(m_memory, thread->address, FRAME_EXCEPTION))
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		closeThread(valueNil());
		return;
	}
	const auto status = static_cast<ThreadStatus>(ThreadRecord::read(m_memory, targetAddress, ThreadField::Status));
	const bool exceptionActive = ThreadRecord::hasFrameKind(m_memory, thread->address, FRAME_EXCEPTION);
	if (closing && (exceptionActive || status == ThreadStatus::Normal)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (!closing && (exceptionActive || (status != ThreadStatus::New && status != ThreadStatus::Suspended))) {
		const auto message = valueString(machineString(exceptionActive ? MachineString::ResumeAcrossException : MachineString::ResumeNonSuspended));
		if (id == BuiltinFunctionId::CoroutineWrapAux) throw LuaThrownValueError(message);
		const Value link = thread->stack.get(base - 1);
		thread->reserveFrame(static_cast<size_t>(base + 1));
		thread->stack.setPrimitive(base - 1, ValueTag::False);
		thread->stack.set(base, message);
		returnValues({link, base - 1, base - 1, 2});
		return;
	}
	Thread* target = &bindThread(targetAddress);
	enterCoroutine(*target);
	if (closing) {
		closeThread(target->error());
		return;
	}
	const int count = nargs - 1;
	if (status == ThreadStatus::New) {
		// vm_resume -> vm_call_dispatch: the function's frame is the thread's first.
		const Value entry = target->entry();
		auto roots = acquireLocalRoots();
		trackLocalRoot(entry);
		const auto placed = linkDetached(entry, count, FrameCont::Nop, 0u, valueNil(), target->stackTop(), 0u);
		// A collection during reservation may have moved either stack.
		target->stack.copyFrom(thread->stack, placed.arguments, base + 1, count);
		target->setEntry(valueNil());
		enterFrame(placed.slot, placed.arguments - placed.slot - 1 + count);
		return;
	}
	// The suspended thread's running frame is its yield: the arguments are its results.
	const i32 yielded = static_cast<i32>(target->base());
	const Value link = target->stack.get(yielded - 1);
	target->reserveFrame(static_cast<size_t>(yielded - 1 + count));
	target->stack.copyFrom(thread->stack, yielded - 1, base + 1, count);
	returnValues({link, yielded - 1, yielded - 1, count});
}

void CPU::deliverLuaFault(u32 reason, Value error) {
	for (;;) {
		try {
			if (!unwindError(reason, error, false)) {
				error = propagatedError(error);
				if (!returnThreadError(error)) {
					// RFE cannot resume a builtin: the fault is its caller's.
					Thread& thread = *m_activeThread;
					if (thread.currentFrame && frameIsBuiltin(thread.stack.get(thread.base() - 1))) leaveFrame(thread);
					enterLuaFaultException(reason, error);
					return;
				}
			}
			settle();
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
	returnValues(handToResumer(*thread, 0, 0, false, error));
	return true;
}

static constexpr bool protectedBuiltin(BuiltinFunctionId id) {
	return id == BuiltinFunctionId::PCall || id == BuiltinFunctionId::XPCall;
}

static constexpr bool coroutineTransfer(BuiltinFunctionId id) {
	return id == BuiltinFunctionId::CoroutineResume || id == BuiltinFunctionId::CoroutineWrapAux
		|| id == BuiltinFunctionId::CoroutineYield || id == BuiltinFunctionId::CoroutineClose;
}

// The running frame of the active thread is a builtin's until a Lua function
// runs (or nothing does). Returns, unwinds and implicit calls only enter
// frames; a builtin frame they leave on top runs here, one after another and
// never on the host stack.
void CPU::settle() {
	for (;;) {
		Thread& thread = *m_activeThread;
		if (!thread.currentFrame) return;
		const i32 base = static_cast<i32>(thread.base());
		const Value slot = thread.stack.get(base - 1);
		if (!frameIsBuiltin(slot)) return;
		runBuiltin(static_cast<BuiltinFunctionId>(valuePayload(slot)), base, thread.stackTop() - base);
	}
}

// A fast function (vm_arm.dasc ff_*, fff_fallback): BASE is its arguments.
// Its results leave through its frame's link.
void CPU::runBuiltin(BuiltinFunctionId id, i32 base, int nargs) {
	instructionBudgetRemaining -= BUILTIN_CYCLES[static_cast<size_t>(id)];
	if (protectedBuiltin(id)) { startProtectedCall(id == BuiltinFunctionId::XPCall, base, nargs); return; }
	if (coroutineTransfer(id)) { runCoroutineTransfer(id, base, nargs); return; }
	Thread& thread = *m_activeThread;
	const Value link = thread.stack.get(base - 1);
	if (id == BuiltinFunctionId::StringByte) {
		// lib_string.c string_byte: the slice is the result list.
		const auto slice = StringRange::bytes(m_stringPool, BuiltinArgsView(thread.stack.subspan(base, nargs)), false);
		thread.reserveFrame(static_cast<size_t>(base - 1 + slice.count), valueString(slice.id));
		slice.placeInto(thread.stack, base - 1, slice.count, 0);
		returnValues({link, base - 1, base - 1, slice.count});
		return;
	}
	// The most results: a fixed tuple may exceed the callable and its arguments.
	const int extent = id == BuiltinFunctionId::FrameHeader ? BuiltinResults::frameHeaderCount
		: id == BuiltinFunctionId::CoroutineRunning ? 2 : id == BuiltinFunctionId::Pairs ? 4
		: id == BuiltinFunctionId::IPairs ? 3 : nargs + 1;
	const i32 top = base + nargs;
	thread.reserveFrame(static_cast<size_t>(top + extent));
	thread.setStackTop(top + extent);
	BuiltinResults out(thread.stack, top);
	const int forwarded = callBuiltinFunction(id, BuiltinArgsView(thread.stack.subspan(base, nargs)), out);
	if (forwarded == FFH_TAILCALL) {
		// lj_lib.h FFH_TAILCALL: the BIOS function takes over the frame.
		const Value fn = m_systemGlobalBank.values().get(size_t(id) - size_t(BuiltinFunctionId::Min));
		thread.stack.set(base - 1, frameSlotValue(fn, valueHeader(link)));
		enterFrame(base - 1, nargs);
		return;
	}
	// lib_base.c assert/select: the trailing arguments are the results.
	if (forwarded) returnValues({link, base - 1, base + nargs - forwarded, forwarded});
	else returnValues({link, base - 1, top, out.count()});
}

// vm_arm.dasc ff_pcall / ff_xpcall: the target becomes a frame on the pcall
// frame's own slots, linked by the distance down to it.
void CPU::startProtectedCall(bool handled, i32 base, int nargs) {
	Thread& thread = *m_activeThread;
	CallFrame& frame = *thread.currentFrame;
	int first = 0;
	if (handled) {
		if (nargs < 2 || !valueTagIsFunction(frame.registers.tag(1))) throw LuaExecutionError(LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION);
		// ff_xpcall: the handler goes below the function.
		const Value function = frame.registers.get(0);
		frame.registers.set(0, frame.registers.get(1));
		frame.registers.set(1, function);
		first = 1;
	} else if (nargs < 1) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	int count = nargs - first - 1;
	u32 reason = LUA_FAULT_REASON_CALL_NON_FUNCTION;
	Value target = frame.registers.get(first);
	if (valueIsTable(target)) {
		try {
			count = prepareTableCall(frame, first, count + 1) - 1;
			target = frame.registers.get(first);
		} catch (const LuaExecutionError& e) { reason = e.reason; target = valueNil(); }
	}
	const i32 slot = base + first;
	const u32 link = framePcallLink(static_cast<u32>(first + 1));
	if (!valueTagIsFunction(valueTag(target))) {
		// lj_err_optype_call: what cannot be called still gets the frame, so
		// that this pcall catches the error.
		thread.stack.set(slot, frameSlotValue(valueBuiltinFunction(BuiltinFunctionId::PCall), link));
		thread.enterBuiltin(slot, 0);
		throw LuaExecutionError(reason);
	}
	thread.stack.set(slot, frameSlotValue(target, link));
	enterFrame(slot, count);
}

// The frame slot at `slot` is linked and `nargs` arguments lie above it.
void CPU::enterFrame(i32 slot, int nargs) {
	Thread& thread = *m_activeThread;
	thread.setStackTop(slot + 1 + nargs);
	if (frameIsBuiltin(thread.stack.get(slot))) thread.enterBuiltin(slot, nargs);
	else enterLuaFrame(slot, nargs);
}

// lj_vm_call: the frame slot is linked and the arguments lie above it. The
// window is the arguments (its size is NARGS) and the function's bc[0]
// completes the entry, as after ins_call.
CallFrame* CPU::enterLuaFrame(i32 slot, int argCount) {
	Thread& thread = *m_activeThread;
	thread.setPc(functionPc(m_memory, frameSlotFunction(thread.stack.get(slot))));
	auto* frame = thread.acquireFrame();
	frame->bindWindow(slot + 1, static_cast<size_t>(argCount));
	thread.enterFrame(frame, slot + 1 + argCount);
	return frame;
}

// lj_meta.c mmcall: [saved][cont|PC][function|delta] from `top` of the active
// thread up, with room for `argCount` arguments above. A callable table gives
// way to its __call and becomes the first argument (lj_meta_call). The caller
// roots the function and stores the arguments from `arguments` on.
CPU::DetachedLink CPU::linkDetached(Value function, int argCount, u32 continuation, u32 flags, Value saved, i32 top, u32 pc) {
	Thread& thread = *m_activeThread;
	std::array<Value, 16> receivers;
	unsigned depth = 0;
	for (; valueIsTable(function); ++depth) {
		receivers[depth] = function;
		function = callMetamethod(function, depth);
	}
	if (!valueTagIsFunction(valueTag(function))) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	const i32 slot = top + static_cast<i32>(FRAME_DETACHED_SLOTS);
	thread.reserveFrame(static_cast<size_t>(slot + 1) + depth + static_cast<size_t>(argCount), function);
	const u32 callerBase = thread.currentFrame ? thread.base() : 0u;
	writeFrameControl(thread.stack, static_cast<size_t>(slot), continuation, pc, saved);
	thread.stack.set(slot, frameDetachedSlotValue(function, flags, callerBase ? static_cast<u32>(slot) - callerBase : 0u));
	for (unsigned index = 0; index < depth; ++index) thread.stack.set(slot + 1 + index, receivers[depth - 1 - index]);
	return {slot, slot + 1 + static_cast<i32>(depth)};
}

// A host entry: a program or a completion call.
CallFrame* CPU::pushFrame(Value function, BuiltinArgsView args, u32 flags) {
	Thread& thread = *m_activeThread;
	const int count = static_cast<int>(args.size());
	const auto placed = linkDetached(function, count, FrameCont::Nop, flags, valueInteger(thread.multres()), thread.stackTop(),
		thread.currentFrame ? thread.pc() : 0u);
	args.placeInto(thread.stack, placed.arguments, count, 0);
	enterFrame(placed.slot, placed.arguments - placed.slot - 1 + count);
	return thread.currentFrame;
}

// vm_arm.dasc ->vm_return, ->vm_returnp, ->cont_dispatch and ->fff_res in one
// loop over the link of the frame being left, the running frame at first.
// `count` values at `src` are its results. They only ever move down, so no
// return grows the stack. Nothing here runs a function: a frame it enters is
// the interpreter's, or settle's.
void CPU::returnValues(Returning r) {
	while (r.count >= 0) {
		Thread& thread = *m_activeThread;
		Value* const stack = thread.stack.slots();
		const u32 header = valueHeader(r.link);
		const u32 type = header & FRAME_TYPE_MASK;
		if (type == 0u) {
			// BC_RET / fff_res: the CALL word below the return address selects the results.
			const u8* const guest = m_memory.guestBase();
			const u32 resume = header & ~FRAME_MARK;
			const u32 site = readLE32(guest + resume - INSTRUCTION_BYTES);
			const i32 receiver = static_cast<i32>(instructionA(site)), callerBase = r.slot - receiver;
			const u32 frameSize = Proto::frameSize(guest, functionPc(m_memory, frameSlotFunction(stack[callerBase - 1])));
			const int wanted = static_cast<int>(instructionB(site));
			const int placed = wanted ? wanted - 1 : r.count, copied = std::min(r.count, placed);
			for (int index = 0; index < copied; ++index) stack[r.slot + index] = stack[r.src + index];
			for (int index = copied; index < placed; ++index) stack[r.slot + index] = valueNil();
			if (!wanted) thread.setMultres(placed);
			thread.setPc(resume);
			thread.bindHandover(callerBase, std::max<size_t>(frameSize, static_cast<size_t>(receiver + placed)));
			thread.leaveFrame();
			return;
		}
		if (type == FRAME_TYPE_PROTECTED) {
			// vm_returnp: go on with the pcall frame's own link. true may land
			// on that frame's slot, so its link is read first.
			const i32 slot = r.slot - static_cast<i32>(frameLinkDelta(r.link));
			r.link = stack[slot];
			r.slot = slot;
			stack[--r.src] = valueFromTag(ValueTag::True);
			++r.count;
			continue;
		}
		const u32 flags = frameDeltaSlot(r.link);
		if ((flags & FRAME_IMPLICIT_RESULT) == 0u) {
			const bool first = frameLinkDelta(r.link) == 0u;
			if (first && (flags & FRAME_COMPLETION) == 0u && thread.resumer() != 0u) {
				// vm_resume returns: the coroutine's function is done.
				thread.setStatus(ThreadStatus::Dead);
				r = handToResumer(thread, r.src, r.count, true, valueNil());
				thread.releaseHandover();
				thread.leaveFrame();
				continue;
			}
			if ((flags & FRAME_EXCEPTION) == 0u) {
				// FRAME_C: the host takes the values.
				m_completionValues.reserveCapacity(r.count);
				m_completionValues.view().copyFrom(thread.stack, 0, r.src, r.count);
				m_completionValueCount = r.count;
			}
			if (flags != 0u) thread.setMultres(static_cast<i32>(valuePayload(stack[r.slot - FrameControlSlot::EntryMultres])));
			// A builtin's results lie over its frame slot: the walk down needs the link.
			stack[r.slot] = r.link;
			const bool resumes = publishCaller(thread, r.slot) != nullptr;
			thread.leaveFrame();
			if (resumes && (flags & FRAME_COMPLETION) != 0u) m_runSignals |= RunReturned;
			return;
		}
		// cont_dispatch.
		const u32 kind = valuePayload(stack[r.slot - FrameControlSlot::Continuation]);
		const Value value = r.count ? stack[r.src] : valueNil();
		const Value saved = stack[r.slot - FrameControlSlot::EntryMultres];
		const u32 pc = frameContPc(stack + r.slot);
		const i32 top = r.slot - static_cast<i32>(FRAME_DETACHED_SLOTS);
		stack[r.slot] = r.link;
		publishCaller(thread, r.slot);
		thread.leaveFrame();
		CallFrame* const caller = thread.currentFrame;
		switch (kind) {
			case FrameCont::ErrHandler: unwindError(LUA_FAULT_REASON_EXPLICIT_ERROR, value, true); return;
			case FrameCont::CloseUnwind: unwindError(LUA_FAULT_REASON_EXPLICIT_ERROR, saved, true); return;
			case FrameCont::CloseThread: closeThread(saved); return;
			default: break;
		}
		thread.setMultres(static_cast<i32>(valuePayload(saved)));
		const u32 ins = readLE32(m_memory.guestBase() + pc - INSTRUCTION_BYTES);
		switch (kind) {
			case FrameCont::Ra: caller->registers.set(instructionA(ins), value); break;
			case FrameCont::CondT:
			case FrameCont::CondF:
				// The comparison's JMP is the caller's next word: step over it
				// when the method's answer does not take it.
				if (isTruthy(value) != (kind == FrameCont::CondT)) skipNextInstruction(*caller);
				break;
			case FrameCont::Cat: {
				// cont_cat: the result replaces the operand pair; CAT goes on with the prefix.
				const int right = top - caller->stackBase(), left = static_cast<int>(instructionB(ins));
				caller->registers.set(right, value);
				if (right == left) caller->registers.set(instructionA(ins), value);
				else concatOperands(caller->registers, instructionA(ins), left, right - 1, caller->registers.get(right - 1), value);
				break;
			}
			default: break;
		}
		return;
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
		enterException(m_systemExceptionFunctionAddress, CPU_CAUSE_NMI, m_activeThread->currentFrame->pc());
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

void CPU::enterSynchronousException(CallFrame& interruptedFrame, u32 causeWord, Value error) {
	// The frame goes back to the instruction; EPC names it.
	const u32 pc = interruptedFrame.pc() - INSTRUCTION_BYTES;
	interruptedFrame.setPc(pc);
	enterException(m_systemExceptionFunctionAddress, causeWord, pc, error);
}

void CPU::enterSynchronousAddressException(CallFrame& interruptedFrame, u32 causeWord, u32 address) {
	m_cop0Words[COP0_BAD_ADDRESS] = address;
	enterSynchronousException(interruptedFrame, causeWord);
}

void CPU::enterLuaFaultException(u32 reason, Value errorValue) {
	m_cop0Words[COP0_LUA_FAULT_REASON] = reason;
	// The error value is the vector's argument.
	enterSynchronousException(*m_activeThread->currentFrame, CPU_CAUSE_CODE_TRAP, errorValue);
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
	const Value saved = frame.linkSlot()[-FrameControlSlot::EntryMultres];
	frame.thread->closeUpvalues(frame.stackBase());
	leaveFrame(*m_activeThread);
	if (valueIsThread(saved)) {
		m_activeThread->setStatus(ThreadStatus::Normal);
		m_activeThread = &bindThread(valuePayload(saved));
		m_activeThread->setStatus(ThreadStatus::Running);
	} else m_activeThread->setMultres(static_cast<i32>(valuePayload(saved)));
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
void CPU::enterException(u32 pc, u32 causeWord, u32 epcWord, Value error) {
	auto& interrupted = *m_activeThread;
	const u32 supervisor = m_supervisorThreadAddress;
	m_exceptionDomainWord = static_cast<u32>(activeExecutionDomain());
	m_cop0Words[COP0_EPC] = epcWord;
	m_cop0Words[COP0_CAUSE] = causeWord;
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
		| ((m_cop0Words[COP0_STATUS] << 2u) & CPU_STATUS_MODE_STACK_MASK);
	clearHaltAfterAcceptedInterrupt();
	try {
		// MULTRES stays on the interrupted stack. Root the RFE target in its
		// unused control slot: the debugger can overwrite both argument registers.
		const bool banked = causeWord != CPU_CAUSE_IRQ && interrupted.address != supervisor;
		if (banked) {
			interrupted.setStatus(ThreadStatus::Normal);
			m_activeThread = &bindThread(supervisor);
			m_activeThread->setStatus(ThreadStatus::Running);
		}
		auto& thread = *m_activeThread;
		const int count = causeWord == CPU_CAUSE_IRQ ? 0 : 2;
		const u32 flags = FRAME_EXCEPTION | (causeWord == CPU_CAUSE_NMI ? FRAME_NMI : 0);
		const auto placed = linkDetached(valueRomFunction(pc), count, FrameCont::Nop, flags,
			banked ? valueThread(interrupted.address) : valueInteger(thread.multres()), thread.stackTop(), banked ? 0u : epcWord);
		if (count) {
			thread.stack.set(placed.arguments, error);
			thread.stack.set(placed.arguments + 1, valueThread(interrupted.address));
		}
		enterFrame(placed.slot, count);
		auto* frame = thread.currentFrame;
		completeEntry(*frame);
		frame->setPc(pc + INSTRUCTION_BYTES);
	} catch (const LuaOutOfMemorySignal&) {
		hardHalt();
	}
}

void CPU::clearHaltAfterAcceptedInterrupt() {
	m_runSignals &= ~(RunYield | RunWaitingInterrupt);
}

void CPU::blockMappedWrite(CallFrame& frame, uint32_t address) {
	// The frame waits at the store.
	frame.setPc(frame.pc() - INSTRUCTION_BYTES);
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
	updateDispatch();
}

void CPU::setExecutionHook(ExecutionHookBinding binding) {
	m_executionHookBinding = binding;
	updateDispatch();
}

// lj_dispatch.c lj_dispatch_update: a hook or an observer with points puts
// lj_vm_inshook in front of every word.
void CPU::updateDispatch() {
	m_hooked = m_executionHookBinding.hook != nullptr;
	for (const auto& points : m_instructionObserver.points) m_hooked |= !points.empty();
#ifdef BMSX_ARM32_DISPATCH
	m_arm.hook(m_hooked);
#endif
}

// lj_dispatch.c lj_dispatch_ins: the published frame stands before its next
// word. True: the hook stops the run there.
bool CPU::dispatchIns(const CallFrame& frame) {
	const u32 pc = frame.pc();
	const auto domain = pcDomain(pc);
	const auto& hook = m_executionHookBinding;
	if ((hook.domainMask & executionDomainBit(domain)) != 0u && hook.hook(hook.context, domain, pc)) return true;
	const auto& observer = m_instructionObserver;
	if (observer.points[static_cast<size_t>(domain + 1)].contains(pc)) observer.observe(observer.context, domain, pc, frame.registers);
	return false;
}

RunResult CPU::run(int instructionBudget) {
	m_grantActive = true;
	ScopeExit endGrant([this] { m_grantActive = false; });
	return runLoop(instructionBudget);
}

// Discard every frame above the one with this base (0: every frame), and the
// to-be-closed entries they own.
void CPU::unwindToBase(u32 base) {
	Thread& thread = *m_activeThread;
	// The lowest frame to discard, found from the running frame down.
	FrameCursor first{};
	bool any = false;
	if (thread.currentFrame) {
		for (FrameCursor frame = ThreadRecord::runningFrame(m_memory, thread.address); frame.base > base; frame.toCaller()) {
			first = frame; any = true;
		}
	}
	if (any) {
		abortStalledMemoryWrite();
		thread.closeUpvalues(first.base);
		// Only the surviving frame goes on: its view comes from the link of
		// the lowest discarded frame.
		if (!publishCaller(thread, static_cast<i32>(first.linkIndex()))) thread.releaseHandover();
		thread.discardFrames();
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
	return pcDomain(activeFrame(frameIndex).code());
}

u32 CPU::readFrameFunctionAddress(int frameIndex) const {
	return activeFrame(frameIndex).code();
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
	return frameResumePc(slot);
}

// The frame whose real slot is `slot` hands the thread's position back to
// its caller, from its link, before any result is placed (LuaJIT's BC_RET
// loads PC from the frame slot before it copies results, vm_arm.dasc).
// The caller's registers are set here as well, because no control word
// stores them. LuaJIT's caller resumes with base + framesize (curr_topL,
// lj_obj.h). A detached activation interrupted its caller at any instruction,
// possibly between an open producer and its consumer, so it was placed above
// the caller's whole extent and hands exactly that back. Before FUNCF/FUNCV
// this is just NARGS, which can be smaller than framesize. A builtin caller
// (a pcall's frame under its target) is never resumed: it has no position.
CallFrame* CPU::publishCaller(Thread& thread, i32 slot) {
	const Value* const stack = thread.stack.slots();
	const Value link = stack[slot];
	const u32 type = valueHeader(link) & FRAME_TYPE_MASK;
	const bool detached = type == FRAME_TYPE_DETACHED;
	// frame_prevd and frame_prevl (lj_frame.h).
	const i32 delta = static_cast<i32>(detached ? frameLinkDelta(link) : type == FRAME_TYPE_PROTECTED ? frameLinkDelta(link) - 1u
		: instructionA(frameInstruction(m_memory, link)));
	const i32 base = detached && !delta ? 0 : slot - delta;
	// A thread's first frame: nothing to hand over to.
	if (base == 0) { thread.releaseHandover(); return nullptr; }
	const Value function = frameSlotFunction(stack[base - 1]);
	thread.setPc(frameResumePc(stack + slot));
	// A detached frame starts at the caller's top, a __concat frame on its operands.
	const size_t extent = detached && !frameIsConcat(stack + slot) ? static_cast<size_t>(slot - base) - FRAME_DETACHED_SLOTS
		: valueIsBuiltinFunction(function) ? static_cast<size_t>(slot - base) : functionValueRegisterCapacity(function);
	return &thread.bindHandover(base, extent);
}

// Leave the running frame without results.
void CPU::leaveFrame(Thread& thread) {
	publishCaller(thread, static_cast<i32>(thread.currentFrame->linkSlot() - thread.stack.slots()));
	thread.leaveFrame();
}

u32 CPU::readFramePc(int frameIndex) const {
	return readThreadFramePc(m_activeThread->address, static_cast<u32>(frameIndex));
}

u32 CPU::readFrameCallSitePc(int childFrameIndex) const {
	FrameCursor frame = activeFrame(childFrameIndex);
	const bool exception = (frame.flags() & FRAME_EXCEPTION) != 0u;
	const Value* slot = frame.linkSlot();
	const u32 callerPc = frameResumePc(slot);
	// A builtin caller has no position.
	return callerPc == 0u || exception ? callerPc : callerPc - INSTRUCTION_BYTES;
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
	// Count only the frames below the lowest exception root on this stack.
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
	return static_cast<int>(activeFrame(frameIndex).captureCount());
}

Value CPU::readFrameUpvalue(int frameIndex, int upvalueIndex) const {
	const u32 closure = valuePayload(activeFrame(frameIndex).function());
	return Upvalue::load(m_memory, m_memory.readRamRecordWord(ClosureRecord::captureWordAddress(closure, static_cast<u32>(upvalueIndex))));
}

Value CPU::readClosureUpvalue(Value closure, int upvalueIndex) const {
	return Upvalue::load(m_memory, ClosureRecord::captureAddress(m_memory, valuePayload(closure), static_cast<u32>(upvalueIndex)));
}

u32 CPU::interruptedThreadAddress() const {
	return m_activeThread->address == m_supervisorThreadAddress
		? valuePayload(m_activeThread->stack.get(FRAME_DETACHED_SLOTS - FrameControlSlot::EntryMultres)) : m_activeThread->address;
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
// Where the caller of the frame with this real slot goes on: frame_pc, or
// frame_contpc. A pcall's frame under its target has no position.
u32 CPU::frameResumePc(const Value* slot) const {
	const u32 link = valueHeader(*slot);
	if (!(link & FRAME_DELTA)) return link & ~FRAME_MARK;
	return (link & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED ? frameContPc(slot) : 0u;
}

// vm_arm.dasc ins_call / BC_CALLT into a Lua function: link the frame, then
// its entry. A tail call moves the function and its arguments down over the
// caller's frame, which keeps its link.
CallFrame* CPU::pushFrame(CallFrame& caller, Value function, int argBase, int argCount, bool tail) {
	Thread& thread = *m_activeThread;
	const i32 source = caller.stackBase() + argBase;
	i32 slot = source - 1;
	if (tail) {
		slot = caller.stackBase() - static_cast<i32>(caller.varargDistance()) - 1;
		replaceTailFrame(thread.stack, caller.stackBase(), slot + 1, source, argCount, function);
	} else thread.stack.set(slot, frameSlotValue(function, FRAME_MARK | caller.pc()));
	return enterLuaFrame(slot, argCount);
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
		const bool supervisor = m_activeThread->address == m_supervisorThreadAddress;
		const u32 next = supervisor ? interruptedThreadAddress() : m_activeThread->resumer();
		m_activeThread->setProtectedDepth(0);
		m_activeThread->closeUpvalues(0u);
		m_activeThread->dropFrames();
		m_activeThread->stack.clear(0, m_activeThread->stackCapacity);
		m_activeThread->setStackTop(0);
		Thread* thread = m_activeThread;
		thread->setStatus(supervisor ? ThreadStatus::Normal : ThreadStatus::Dead);
		thread->setEntry(valueNil());
		thread->setError(valueNil());
		if (thread == &m_rootView) break;
		thread->setResumer(0u);
		m_activeThread = next == 0u ? &m_rootView : &bindThread(next);
	}
	m_rootView.setStatus(ThreadStatus::Running);
	m_completionThreadAddress = m_rootView.address;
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
	heap.markRecord(m_supervisorThreadAddress);
	heap.markRecord(m_rootView.address);
	if (m_activeThread) heap.markRecord(m_activeThread->address);
	heap.markRecord(m_completionThreadAddress);
}

// end repeated-sequence-acceptable

} // namespace bmsx
