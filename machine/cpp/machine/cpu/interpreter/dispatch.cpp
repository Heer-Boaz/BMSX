#include "machine/cpu/cpu.h"
#include "machine/cpu/frames/frame_placement.h"
#include "machine/cpu/interpreter/scalar_window.h"

#include <bit>
#include "machine/cpu/frames/upvalue.h"
#include "machine/cpu/values/numeral.h"
#include "machine/cpu/values/value_arithmetic.h"
#include "machine/cpu/interpreter/numeric_for.h"
#include "machine/cpu/values/value_comparison.h"

#include "common/compiler.h"
#include "common/endian.h"
#include "machine/common/numeric.h"
#include "spec/blua32/numeric.h"
#include "spec/blua32/pow.h"
#include "machine/devices/irq/controller.h"
#include "spec/blua32/image_format.h"
#include "machine/memory/memory.h"
#include <algorithm>
#include "spec/blua32/machine_strings.h"

namespace bmsx {

// start repeated-sequence-acceptable -- CPU interpreter hot paths keep duplicated opcode/register statements inline.

// The guest address identifies the source, including for a refreshed
// observer word. Only prepared dispatch words are private to a prototype.
const u8* CPU::instructionSource(const Blua32ExecutionImage& image, u32 pc) const {
	if (pc >= RAM_BASE && pc < CART_ROM_BASE) return m_memory.ramData() + (pc - RAM_BASE);
	return image.romFunctions.text + (pc - image.romFunctions.textAddress);
}

#ifdef BMSX_ARM32_DISPATCH
// Like LuaJIT ISNEXT, specialize the dispatch byte, not the guest word.
// The second ARM row holds register chains, fixed windows and bound captures.
// Only the private copy of ROM words is patched. Observer changes reset it.
static constexpr u8 ARM_SPECIAL = dispatchByte(DispatchOp::IFUNCV) + 1;
static_assert(ARM_SPECIAL + u8(Bc::CALL) < 256);
#endif

// Consecutive non-faulting register operations form a block, bounded by
// 16-word lines in the function. No bus access, control transfer, possible
// metamethod or heap mutation may move across a device deadline.
static constexpr u32 REGISTER_BLOCK_WORDS = 16;
static constexpr bool registerOp(u8 op) {
#ifdef BMSX_ARM32_DISPATCH
	if (op >= ARM_SPECIAL) op -= ARM_SPECIAL;
#endif
	switch (static_cast<Bc>(op)) {
	case Bc::MOV: case Bc::LOADK: case Bc::KSMI: case Bc::KBOOL:
	case Bc::LOADNIL: case Bc::GETGL: case Bc::GETSGL: case Bc::NOT:
		return true;
	default: return false;
	}
}

// A return and a fetch can both read guest text. Only a fetch
// installs a dispatch word and needs a RAM write watch.
static bool instructionBacked(const Memory& memory, ExecutionDomainMask unpublished, ExecutionDomainId domain, u32 pc) {
	return pc >= RAM_BASE && pc < CART_ROM_BASE ? memory.isRamRange(pc, INSTRUCTION_BYTES)
		: !(unpublished & executionDomainBit(domain));
}

// A word no longer on the bus selects no results. The caller's
// own fetch takes the bus fault, not the returning instruction.
CallResultPlacement CPU::unpreparedReceiver(const PreparedCode& code, u32 index) {
	const u32 pc = code.entry.codeAddress + index * INSTRUCTION_BYTES;
	const auto domain = code.executionDomainId;
	if (!instructionBacked(m_memory, m_unpublishedRomMask, domain, pc)) return CallResultPlacement::call(0, 0);
	const u32 word = readLE32(instructionSource(*executionImageForDomain(domain), pc));
	return {static_cast<i32>(instructionA(word)), instructionC(word)};
}

// Prepare one word for dispatch: verify the guest word against its function,
// then select its dispatch op. Fails when the word's source is no longer
// backed: unpublished ROM or RAM beyond the bus end.
bool CPU::refreshWord(Blua32ExecutionImage& image, PreparedCode& code, u32 index) {
	const u32 pc = code.entry.codeAddress + index * INSTRUCTION_BYTES;
	if (!instructionBacked(m_memory, m_unpublishedRomMask, image.executionDomainId, pc)) return false;
	if (pc >= RAM_BASE && pc < CART_ROM_BASE) {
		const u32 offset = pc - RAM_BASE;
		m_memory.ramWriteWatches().armWord(offset >> MAPPED_PAGE_BYTE_SHIFT, (offset & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	}
	const u32 word = verifyInstructionWord(image, code, readLE32(instructionSource(image, pc)), pc);
	const auto& observed = m_instructionObserver.points[static_cast<size_t>(image.executionDomainId + 1)];
	const u8 op = instructionOp(word);
	u8 dispatch = op;
	if (observed.contains(pc))
		dispatch = dispatchByte(op < BC_COUNT ? DispatchOp::Observe : DispatchOp::ObserveFault);
	// BC_RET0/1 keep the guest operands for continuations. Only RET1
	// with a statically addressable result can skip the source check.
	else if (op == u8(Bc::RET)) {
		if (instructionD(word) == 1) dispatch = dispatchByte(DispatchOp::RET0);
		else if (instructionD(word) == 2 && instructionA(word) < instructionA(code.header))
			dispatch = dispatchByte(DispatchOp::RET1);
	}
#ifdef BMSX_ARM32_DISPATCH
	else if (pc < RAM_BASE || pc >= CART_ROM_BASE) {
		// In the fixed CALL1 form the function, arguments and sole receiver fit.
		if (op == u8(Bc::CALL) && instructionC(word) == 2 && instructionB(word) != 0
			&& instructionA(word) + instructionB(word) <= instructionA(code.header)) {
			dispatch += ARM_SPECIAL;
		} else if (op == u8(Bc::GETUP) || op == u8(Bc::SETUP)) {
			// A ROM closure binds the record's entire uvptr array. A
			// load() function instead takes its count from the live binding.
			const auto& rom = image.romFunctions;
			const auto record = rom.findRecord(code.functionAddress);
			if (instructionD(word) < readLE32(record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET))
				dispatch += ARM_SPECIAL;
		} else if (index % REGISTER_BLOCK_WORDS != 0 && registerOp(op)
			&& registerOp(instructionOp(code.words()[index - 1]))) {
			code.words()[index - 1] += ARM_SPECIAL;
		}
	}
#endif
	code.words()[index] = withDispatchOp(word, dispatch);
	return true;
}

void CPU::skipNextInstruction(CallFrame& frame) {
	frame.setPc(frame.pc() + INSTRUCTION_BYTES);
}

// ITERN's traversal: `count` results at `destination`; the table and its position lie below.
#include "machine/cpu/interpreter/calls.inl"
#include "machine/cpu/interpreter/memory.inl"
#include "machine/cpu/interpreter/control.inl"
#include "machine/cpu/interpreter/comparison.inl"

inline CPU::GrantAdmission CPU::admitGrant(const Thread& thread, int remainingCycles) {
	// A thread without a frame has nothing to run: its first frame returned.
	if (!thread.currentFrame) return GrantAdmission::Halted;
	constexpr u32 stops = RunHardHalted | RunMemoryBlocked | RunReturned | RunWaitingInterrupt;
	if ((m_runSignals & stops) != 0u) {
		// A completion frame returned to this frame. A caller that is halted or
		// blocked reports that instead.
		const bool returned = (m_runSignals & stops) == RunReturned;
		m_runSignals &= ~RunReturned;
		return returned ? GrantAdmission::Returned : GrantAdmission::Halted;
	}
	if ((m_runSignals & RunYield) != 0u) return GrantAdmission::RequestedYield;
	if (remainingCycles <= 0) return GrantAdmission::Yielded;
	// Finish any pending atomic remark with the stack published, before issuing guest work.
	m_heap.finishFinalMark();
	return GrantAdmission::Admitted;
}

#ifdef BMSX_ARM32_DISPATCH
extern "C" const u16 bmsx_bc_ofs[];

// lj_dispatch.c: lj_dispatch_init. Build absolute entries once from the
// host assembler's halfword offsets; no per-handler ELF relocations.
ArmState::ArmState() {
	const auto base = reinterpret_cast<uintptr_t>(&bmsx_vm_arm);
	for (size_t i = 0; i < std::size(dispatch); ++i) dispatch[i] = base + bmsx_bc_ofs[i];
}

// DISPATCH addresses the live ARM window. A collecting call saves the
// issuing instruction there. Publish it once, even when recovery takes
// several GC steps; the frame is now authoritative, including after a
// stack move. The same saved PC is the fault site on exception unwind.
void CPU::fixArmStack() {
	auto& window = *m_armWindow;
	if (!window.next) return;
	window.image = executionImageForDomain(PreparedCode::fromPc(window.entryPc)->executionDomainId);
	publishScalarFrontier(window, window.next, window.remaining);
	// A continuation is still part of RET. Keep that predecessor for
	// lastPc, but attribute a fault in the unread prefix to CONCATN.
	if (window.runStart) {
		m_currentInstructionPc = PreparedCode::fromPc(window.entryPc)->pcOf(window.next - 1);
		window.runStart = nullptr;
	}
	window.next = nullptr;
}

// lj_dispatch_ins. Observe the word already admitted, even if the
// observer invalidates that address. A signal takes effect after it.
void ScalarWindow::dispatchIns(ScalarWindow& window) {
	CPU& cpu = *window.cpu;
	const u32* next = window.next;
	cpu.fixArmStack();
	const u32 pc = cpu.lastPc;
	window.observedWord = readLE32(cpu.instructionSource(*window.image, pc));
	cpu.m_instructionObserver.observe(cpu.m_instructionObserver.context, window.image->executionDomainId, pc, window.regs);
	window.rebindStack(*window.thread);
	window.exitRequested = cpu.m_runSignals != 0u || cpu.canAcceptMaskableInterruptLine()
		|| cpu.m_heap.finalMarkPending() || instructionOp(next[-1]) != dispatchByte(DispatchOp::Observe);
}

void ScalarWindow::bindThread(Thread& active) {
	thread = &active;
	threadAddress = active.address;
	threadRecord = active.nativeRecord;
	stackEnd = active.stack.slots() + active.stackCapacity;
}

// A stack resize moves BASE and maxstack together, and invalidates
// the previous rewind admission even if the executing frame is unchanged.
void ScalarWindow::rebindStack(Thread& active) {
	regs = active.currentFrame->registers;
	stackEnd = active.stack.slots() + active.stackCapacity;
	active.recordWindowWrites(cpu->m_memory.ramWriteWatches());
}

// A detached method or resumed guest has an installed frame. Reload
// BASE, KBASE and PC without starting another interpreter invocation.
void ScalarWindow::resumeFrame(Thread& active) {
	active.recordWindowWrites(cpu->m_memory.ramWriteWatches());
	bindThread(active);
	auto& frame = *active.currentFrame;
	regs = frame.registers;
	// A synchronous builtin may have returned into another method.
	remaining = cpu->instructionBudgetRemaining;
	image = frame.executionImage;
	entryPc = frame.code ? &frame.code->header : nullptr;
	// A restored thread may not have a prepared instruction stream. Fetch
	// at the published PC in that case, just as on entry to a new grant.
	runStart = nullptr;
	if (entryPc && !cpu->m_heap.finalMarkPending()) {
		runStart = frame.code->words() + (frame.pc() - frame.code->entry.codeAddress) / INSTRUCTION_BYTES;
		runSource = nullptr;
	}
}

// The guest resumer link replaces the live C frame of lj_vm_resume.
// A new thread can collect while reserving its first frame, so link the
// stacks first and return the source BASE only after both are stable.
const Value* ScalarWindow::switchThread(ScalarWindow& window, u32 address, ThreadStatus leaving, u32 produced) {
	CPU& cpu = *window.cpu;
	address = cpu.m_heap.threadRecordAddress(address);
	if (!address) return nullptr;
	const auto status = static_cast<ThreadStatus>(ThreadRecord::read(cpu.m_memory, address, ThreadField::Status));
	if (leaving == ThreadStatus::Normal && status != ThreadStatus::Suspended && status != ThreadStatus::New) return nullptr;
	Thread& target = cpu.bindThread(address);
	size_t end = 0;
	if (status == ThreadStatus::New) {
		if (valueIsBuiltinFunction(target.entry())) return nullptr; // ROM entry in runCoroutineTransfer.
	} else {
		const auto result = target.transferResult();
		if (result.implicit()) return nullptr;
		end = result.base + result.selected(produced - ((result.word & CallResultPlacement::wrapBit) != 0));
		// coroutine_resume_wrap checks maxstack before moving arguments.
		if (leaving == ThreadStatus::Normal && end > target.currentFrame->registers.size()) return nullptr;
	}

	const u32* next = window.next;
	cpu.fixArmStack();
	if (leaving == ThreadStatus::Suspended && !cpu.coroutineYieldable(window.threadAddress)) return nullptr;
	if (leaving == ThreadStatus::Normal && ThreadRecord::hasFrameKind(cpu.m_memory, window.threadAddress, FRAME_EXCEPTION)) return nullptr;
	if (status == ThreadStatus::New) {
		// The CALL's destination and result count are invariant under
		// __call. The supplied count, including any receiver, is live.
		const u32 word = next[-1];
		const auto base = instructionA(word);
		const bool wrapped = asBuiltinFunctionId(window.regs.get(base)) == BuiltinFunctionId::CoroutineWrapAux;
		cpu.enterCoroutine(target, {static_cast<i32>(base), instructionC(word) | (wrapped ? CallResultPlacement::wrapBit : 0u)});
		cpu.enterDetachedFrame(target.entry(), produced, {}, 0u);
		target.setEntry(valueNil());
	} else {
		cpu.m_activeThread = &target;
		cpu.resumeFrameBank();
		if (leaving != ThreadStatus::Normal) {
			// coroutine_resume_wrap, label 9. A growing receiver can collect
			// or fault. Publish the transfer before reservation and keep the
			// source stack live until the result pointers are stable.
			if (leaving == ThreadStatus::Suspended) {
				const u32 word = next[-1];
				window.thread->setTransferResult({static_cast<i32>(instructionA(word)), instructionC(word)});
			}
			window.thread->setStatus(leaving);
			target.setStatus(ThreadStatus::Running);
			if (end > target.currentFrame->registers.size())
				cpu.ensureRegisterCapacity(*target.currentFrame, static_cast<int>(end) - 1, valueThread(window.threadAddress));
			if (leaving == ThreadStatus::Dead) {
				window.thread->releaseHandover();
				window.thread->leaveFrame();
			}
		}
	}
	const Value* source = window.regs.slots();
	window.resumeFrame(target);
	return source;
}

// lj_meta_call. CALL and ITERN have already put the arguments in
// place. Re-enter check_call with the effective B, leaving guest code alone.
u32 ScalarWindow::metaCall(ScalarWindow& window, u32 word) {
	CPU& cpu = *window.cpu;
	window.remaining -= BC_CYCLES[instructionOp(word)];
	cpu.fixArmStack();
	Thread& thread = *window.thread;
	CallFrame& frame = *thread.currentFrame;
	const u32 count = cpu.prepareTableCall(frame, instructionA(word), instructionB(word));
	// A full MULTRES list plus receivers need not fit the byte operand.
	// Finish this call on the published frame without repeating resolution.
	if (count > MAX_INSTRUCTION_B || cpu.m_heap.finalMarkPending()) {
		if (cpu.executeCall(frame, word, count - 1)) window.resumeFrame(thread);
		return 0;
	}
	window.rebindStack(thread);
	return count;
}

// vm_call_dispatch for a protected Lua target. The handler is still
// in the argument window until the real link can replace it. A RAM
// pool fault or stack overflow must unwind to this call, not its parent.
Value* ScalarWindow::protectedEntry(ScalarWindow& window, u32 word, u32* callee, u32 nargs) {
	auto& cpu = *window.cpu;
	auto& thread = *window.thread;
	const int a = instructionA(word);
	const auto id = asBuiltinFunctionId(window.regs.get(a));
	const bool xp = id == BuiltinFunctionId::XPCall;
	const Value target = window.regs.get(a + 1);
	const auto kind = xp ? ProtectedCallKind::XPCallBody : ProtectedCallKind::PCall;
	const Value handler = xp ? window.regs.get(a + 2) : valueNil();
	window.remaining -= BC_CYCLES[u8(Bc::CALL)] + BUILTIN_CYCLES[static_cast<size_t>(id)];
	try {
		window.targetPc = callee ? callee : &cpu.codeForFunction(target)->header;
		const int base = static_cast<int>(window.regs.slots() - thread.stack.slots()) + a + (xp ? 3 : 2);
		const auto placement = ArgumentPlacement::forEntry(base, nargs - 1, *PreparedCode::fromPc(window.targetPc));
		if (!placement) throw LuaOutOfMemorySignal{};
		if (placement->stackEnd() > thread.stackCapacity) {
			cpu.fixArmStack();
			thread.reserveFrame(placement->stackEnd(), target);
			window.rebindStack(thread);
			if (cpu.m_heap.finalMarkPending()) return nullptr;
		}
		return thread.stack.slots() + placement->stackBase;
	} catch (const LuaExecutionError&) {
		cpu.fixArmStack();
		thread.pushProtectedCall(kind, false, {a, instructionC(word)}, handler);
		throw;
	} catch (const LuaOutOfMemorySignal&) {
		cpu.fixArmStack();
		thread.pushProtectedCall(kind, false, {a, instructionC(word)}, handler);
		throw;
	}
}

// lj_state_growstack. BASE still names the issuing frame. The fault
// site needs the debit here; ARM charges its live budget on completion.
// Pass the new BASE as a slot delta, separately from the full u32
// frame size. Return the admitted extent, or zero at an atomic boundary.
u32 ScalarWindow::growStack(ScalarWindow& window, u32 extent, u32 word, i32 baseDelta) {
	const u8 op = instructionOp(word);
	window.remaining -= BC_CYCLES[op];
	// A fast function grows its own result window, not a Lua callee.
	// An allocation fault must include its tariff, just as on entry to C.
	bool builtin = false;
	if (op == u8(Bc::CALL)) {
		const Value fn = window.regs.get(instructionA(word));
		builtin = valueIsBuiltinFunction(fn);
		if (builtin) window.remaining -= BUILTIN_CYCLES[static_cast<size_t>(asBuiltinFunctionId(fn))];
	}
	window.cpu->fixArmStack();
	Thread& thread = *window.thread;
	CallFrame& frame = *thread.currentFrame;
	if (op == u8(Bc::RET)) {
		// The caller has no live view yet. Its base can move along with ours.
		extent = thread.reserveRegisterWindow(frame.stackBase() + baseDelta, extent, valueNil());
	} else if (op == u8(Bc::VARARG) || builtin) {
		extent = window.cpu->ensureRegisterCapacity(frame, static_cast<int>(extent) - 1).size();
	} else {
		const u32 base = frame.stackBase() + baseDelta;
		if (base > MAX_THREAD_VALUE_SLOTS || extent > MAX_THREAD_VALUE_SLOTS - base) throw LuaOutOfMemorySignal{};
		thread.reserveFrame(base + extent, frame.registers.get(instructionA(word)));
	}
	window.rebindStack(thread);
	return window.cpu->m_heap.finalMarkPending() ? 0 : extent;
}
#endif

// Like LuaJIT saving BASE and PC before entering the runtime (vm_arm.dasc),
// publish the live window here, not on every Lua-to-Lua transfer. The same
// base can be reused by a sibling and the same function can recurse. Open
// results may also have extended a published window beyond the entry frame size.
BMSX_NOINLINE void CPU::publishScalarFrontier(const ScalarWindow& window, const u32* ip, int budget) {
	PreparedCode* const code = PreparedCode::fromPc(window.entryPc);
	const ValueSpan& regs = window.regs;
	CallFrame& frame = *m_activeThread->currentFrame;
	if (frame.code != code || frame.registers.slots() != regs.slots() || frame.registers.size() != regs.size()) {
		Thread& thread = *frame.thread;
		const i32 base = static_cast<i32>(regs.slots() - thread.stack.slots());
		frame.code = code;
		frame.bindWindow(base, regs.size());
		thread.enterFrame(&frame, base + static_cast<i32>(regs.size()));
	}
	instructionBudgetRemaining = budget;
	// Only publication needs a guest PC. CALL/RET can leave a source
	// in another prototype, just as a jump can leave one in this one.
	if (ip != window.runStart) {
		lastPc = code->pcOf(ip - 1);
		m_lastExecutionDomainId = window.image->executionDomainId;
	} else if (window.runSource) {
		lastPc = PreparedCode::fromPc(window.sourcePc)->pcOf(window.runSource);
		// At an exact CALL/RET grant boundary the issuing image can
		// differ from the resumed image. RAM runs in its latched bank.
		m_lastExecutionDomainId = PreparedCode::fromPc(window.sourcePc)->executionDomainId;
	}
	if (window.image != m_activeExecutionImage) {
		frame.executionImage = window.image;
		latchActiveExecutionImage(window.image->executionDomainId, window.image);
	}
	m_currentInstructionPc = lastPc;
	frame.setPc(code->pcOf(ip));
}

// ============================================================================
// The scalar dispatch loop: performance contract (read before editing)
// ============================================================================
//
// This loop is shaped after LuaJIT's ARM interpreter (third_party/luajit/src/
// vm_arm.dasc: fixed registers PC/BASE/KBASE/DISPATCH, macro ins_NEXT1..3) and
// its mode switching (lj_dispatch.c: lj_dispatch_update, ->vm_inshook).
// A deadline ends a slice at a register block boundary. Charge every
// instruction, including the tail, and publish its actual successor.
//
// The hot path of an ordinary handler is:
//     label:  budget -= <constant tariff>          (DISPATCH_CHARGE)
//             <operate on registers, admitted stores>
//             if (budget > 0) goto dispatch_word   (DISPATCH_NEXT)
//     dispatch_word:
//             word = *ip++; goto *row[op(word)]    (LuaJIT ins_NEXT)
// Nothing else may run per instruction. In particular, DO NOT add back:
//
//  1. Per-instruction PC bookkeeping. There is no `pc`, `nextPc`, `previousPc`
//     or word index updated on each dispatch. `ip` points at the word after
//     the issuing one, as LuaJIT's PC does; guest PCs are derived from it only
//     where they are published (PreparedCode::pcOf, publishScalarFrontier). The old
//     shuffle cost five stack spills per instruction on Thumb-2.
//
//  2. A per-instruction store of the previously issued PC. lastPc stays exact
//     through branch tracking: a control transfer (TRANSFER_WORDS) records the
//     issuing word in window.runSource and the first word of the new straight-line
//     run in window.runStart.
//     Within a run, the predecessor of word w is w - 1; at the start of a run
//     it is window.runSource, or lastPc after ENTER_PUBLISHED_PC.
//     The portable loop starts runs in TRANSFER_WORDS, ENTER_PUBLISHED_PC
//     and dispatch_enter_window. ARM keeps the source in PC until the target
//     is fetched. Only a stop or Refresh at that target needs a saved run.
//
//  3. A per-instruction flag test for leaving the loop (the old
//     `canReuseFrame`). An exit request (observer, pending final GC mark)
//     selects an exit dispatch row instead, exactly as lj_dispatch_update fills
//     the dynamic table with vm_inshook. DISPATCH_NEXT tests only the grant.
//     Only switch builds (no computed goto, i.e. non-GNU compilers) keep a
//     flag, because a switch has no row to swap.
//
//  4. A table lookup of the issue tariff at dispatch. Each handler label
//     subtracts its own constexpr BC_CYCLES entry (DISPATCH_CHARGE), so the
//     charge is an immediate.
//
//  5. A rewind-history test on each register store. The thread's whole window
//     is recorded once per history epoch (Thread::recordWindowWrites, at fetch
//     and at every RESUME), and fast stores use the admitted ValueSpan stores
//     (STORE_REGISTER / STORE_PRIMITIVE / SET_REGISTER_FAST).
//
//  6. Byte or memcpy stores into registers on the hot path. A char-typed store
//     may modify any object, which forces GCC to reload the grant
//     (instructionBudgetRemaining) and the register-plane pointers after every
//     register write. Admitted stores go through AdmittedWord/AdmittedTag
//     (value_slots.h), whose type-based aliasing lets the compiler keep them.
//
//  7. A live register extent ("register top") maintained on stores. The loop
//     has no registerTop: ThreadField::Multres is LuaJIT's MULTRES, written only by
//     open producers (CALL/VARARG/RET into an open receiver) inside helpers
//     and read only by the open consumer that follows. The GC scans the
//     running frame up to its capacity, as LuaJIT scans to framesize
//     (lj_gc.c gc_traverse_frames), and clears everything above in the atomic
//     phase, so every slot always holds a live value or nil. The old
//     max-tracking cost a compare and select on every register write.
//
//  8. The grant in memory. The scalar loop charges a loop-local `budget`
//     (CHARGE_BUDGET/BUDGET), which on ARM lives in a callee-saved register
//     (fp): a charge is one subtract, and no store (rule 6 or not) can alias
//     it. On x86-64 GCC spills it (one memory RMW, as the member was). The member
//     instructionBudgetRemaining is its published copy, with the same
//     discipline as the frame PC: publishScalarFrontier stores it, fetch and
//     RESUME load it. Every path that lets a helper read or debit the grant
//     (builtins, metamethods, CALL/RET, STWORDS, faults)
//     publishes first, so the member is current exactly while the loop holds
//     no frontier. The instrumented loop charges the member directly.
//     Rejected earlier on Thumb-2 (the eight callee-saved registers were taken,
//     the local spilled); kept since the loop is ARM code (CMakeLists.txt):
//     Cortex-A7 actor_update_calls 7.31 -> 7.24 s, field_loop 2.78 -> 2.73 s
//     (3 interleaved runs each, identical). It replaced the per-handler
//     `charged` copy and DISPATCH_NEXT_CHARGED.
//
// Measured and rejected: dropping the `word` local and letting handlers
// re-read their word as ip[-1] (LuaJIT keeps INS in a register instead, and
// Thumb-2 has none to spare). It removes the `word` spill store per dispatch,
// but GCC then spilled ip itself: every fetch became a stack load plus store
// of ip, and every handler a stack load of ip plus a load of ip[-1].
// scalar_loop went 143,163 -> 153,924 host instructions, with more stores.
//
// Host instructions for one measured call, against the format before the
// LuaJIT-style cutover (guest cycles and checksums identical throughout):
//                        before     rules 1-6   + rule 7    + rule 8
//     scalar_loop        259,076    160,114     147,776     143,163  (-45%)
//     field_loop         987,452    727,688     689,754     682,069  (-31%)
//     actor_update_calls 28.08 M    24.34 M     23.18 M     23.14 M  (-18%)
// ============================================================================
template <bool Instrumented>
BMSX_DISPATCH_LOOP RunResult CPU::runLoop(int instructionBudget) {
	instructionBudgetRemaining = instructionBudget;
	// CALL, iterator calls and RET already attempted native admission
	// before an ARM handoff, except when an observer requested a stop.
#ifdef BMSX_ARM32_DISPATCH
	constexpr bool PortableTransfers = false;
	// An observed ITERN still needs to place the iterator call.
#define ARM_HANDOFF (!Instrumented && !SCALAR_EXIT_REQUESTED)
#else
	constexpr bool PortableTransfers = !Instrumented;
#define ARM_HANDOFF false
#endif
	ExecutionHookBinding hookBinding;
	if constexpr (Instrumented) {
		hookBinding = m_executionHookBinding;
	}
	CallFrame* frame = nullptr;
	ScalarWindow local{};
#ifdef BMSX_ARM32_DISPATCH
	ScalarWindow& window = Instrumented ? local : m_arm.window;
#else
	ScalarWindow& window = local;
#endif
	auto& image = window.image;
	auto& entryPc = window.entryPc;
	auto& regs = window.regs;
	// As LuaJIT's PC (vm_arm.dasc ins_NEXT2: `ldr INS, [PC], #4`): the word
	// AFTER the issuing instruction. While a handler runs, ip - 1 is its own
	// word, so CURRENT_PC/WORD_INDEX are derived from ip, never stored. Keep
	// this the only per-instruction state: dispatch_word is `word = *ip++`,
	// which compiles to one post-indexed load on ARM. Rule 1 above.
	const u32* ip = nullptr;
	// Branch tracking for an exact lastPc (rule 2 above) lives in
	// the window. Fetch, taken branches and calls set the start of a run.
	u32 word = 0;
	u8 op = 0;
	// The grant of the scalar loop (rule 8). LuaJIT's interpreter has no
	// per-instruction grant (count hooks swap the dispatch table instead,
	// lj_dispatch.c lj_dispatch_update); the BMSX grant is a guest tariff, so
	// its cheapest form is a register. The member is the published copy:
	// publishScalarFrontier stores it, fetch and RESUME load it.
	[[maybe_unused]] int budget = 0;
// Never through a pointer or reference: an address-taken local stays in memory.
#define BUDGET (Instrumented ? instructionBudgetRemaining : budget)
#define CHARGE_BUDGET(cycles) do { \
	if constexpr (Instrumented) instructionBudgetRemaining -= (cycles); \
	else budget -= (cycles); \
} while (0)
	bool pending = false;
	// A transfer changes regs directly, retaining code until CURRENT_PC
	// has identified the issuing instruction in the outgoing function.
	[[maybe_unused]] PreparedCode* enteredCode = nullptr;
	[[maybe_unused]] u32 enteredIndex = 0;
	// LuaJIT's BASE (vm_arm.dasc keeps it in a fixed register, and handlers
	// address slots off it, never through the frame): the executing frame's
	// register planes as loop locals. Loaded wherever ip is re-derived
	// (ENTER_PUBLISHED_PC: fetch, RESUME, frame continuation), which is also
	// the only place a helper's stack move becomes visible to the loop, so a
	// handler never reloads the planes through frame. The instrumented loop
	// does not RESUME after its helpers and keeps reading the frame.
#define REGS (Instrumented ? frame->registers : regs)
// Guest PC of a prepared word pointer. Cold: used only when publishing.
#define CODE (*PreparedCode::fromPc(entryPc))
#define PC_OF(word) CODE.pcOf(word)
// The issuing instruction, valid until its handler transfers control (after
// TRANSFER_WORDS, ip names the target, not the successor).
#define CURRENT_PC PC_OF(ip - 1)
#define WORD_INDEX static_cast<u32>(ip - 1 - CODE.words())
#ifdef BMSX_ARM32_DISPATCH
	// Rebind storage after helpers: a stack or global bank may have moved,
	// the active image changed or rewind history started a new epoch.
	window.cpu = this;
	window.rootThread = m_rootView.address;
	window.heap = &m_heap;
	window.strings = &m_stringPool;
	window.ram = m_memory.ramData();
	window.ramTextBias = reinterpret_cast<uintptr_t>(window.ram) - (RAM_BASE | FRAME_MARK);
	window.closurePages = m_closurePages.data();
	window.gcControl = m_heap.controlOffset();
	window.watches = m_memory.ramWriteWatches().groupData();
	window.bios = &m_memory.systemRomStorage();
	window.cart = &m_memory.cartridgeController().cpuRomStorage();
	// A ROM function brings its own constants and code, including when
	// the cart calls the BIOS. Both published directories live for the run.
	if constexpr (!Instrumented) {
		for (size_t i = 0; i < EXECUTION_DOMAIN_COUNT; ++i) {
			const auto& owner = m_executionImagesByDomain[i];
			if (!owner) continue;
			const auto& rom = owner->romFunctions;
			window.banks[i] = {reinterpret_cast<uintptr_t>(rom.functions.data()) - rom.tableAddress,
				reinterpret_cast<uintptr_t>(rom.text) - (rom.textAddress | FRAME_MARK),
				owner->constPool.slots(),
				static_cast<u32>(owner->constPool.size()), owner->tableTemplates.data()};
		}
	}
#define BIND_RUN() do { \
	window.bindThread(*thread); \
	window.ramEnd = m_memory.ramBusEnd(); \
	window.globals = m_globalBank.values().slots(); \
	window.systemGlobals = m_systemGlobalBank.values().slots(); \
	window.history = m_memory.ramWriteWatches().historyWritesArmed(); \
} while (0)
#else
#define BIND_RUN() ((void)0)
#endif
	// Continue at a published frame PC. The run starts there, and lastPc (the
	// member) is by contract the instruction issued before it, so it becomes
	// the branch source. Used at fetch and by every RESUME: a helper may have
	// changed the frame PC (calls, faults, observers), so ip is re-derived.
#define ENTER_PUBLISHED_PC() do { \
	ip = CODE.words() + (frame->pc() - CODE.entry.codeAddress) / INSTRUCTION_BYTES; \
	if constexpr (!Instrumented) { regs = frame->registers; BIND_RUN(); } \
	window.runStart = ip; \
	window.runSource = nullptr; \
} while (0)
	// Helpers, faults, observers and grant exits see a published frontier:
	// every instruction before ip was issued. Published lastPc is
	// the last issued word and the frame PC is ip's guest PC. Inside a handler
	// that is "this instruction issued, continue at its successor"; after
	// TRANSFER_WORDS it is "this instruction issued, continue at the target".
	// pending means "the loop holds unpublished state" (the
	// frontier); it is set only at fetch and RESUME, and every
	// PUBLISH in a handler is followed by DISPATCH_CONTINUE or a RESUME.
#define PUBLISH_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		if (pending) { \
			publishScalarFrontier(window, ip, budget); \
			pending = false; \
		} \
	} \
} while (0)
	// Take the frontier back after a helper published it. Re-derives ip and
	// the branch state from the frame (the helper may have moved the PC),
	// reloads Top, re-records the window for rewind history (the helper may
	// have moved the stack, which resets the thread's recorded epoch, or a
	// new history epoch may have started; admitted stores are only valid
	// after this, rule 5), and turns a pending final mark into an exit request
	// (rule 3) instead of testing it per instruction.
#define RESUME_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		ENTER_PUBLISHED_PC(); \
		budget = instructionBudgetRemaining; \
		pending = true; \
		frame->thread->recordWindowWrites(m_memory.ramWriteWatches()); \
		if (m_heap.finalMarkPending()) REQUEST_SCALAR_EXIT(); \
	} \
} while (0)
#if defined(__GNUC__) && !defined(_MSC_VER) && !defined(BMSX_ARM32_DISPATCH)
#define BMSX_COMPUTED_DISPATCH 1
	// Rule 3: an exit request selects a dispatch row whose every entry leaves
	// the loop before the next word issues (lj_dispatch_update installs
	// lj_vm_inshook in every dynamic entry the same way). DISPATCH_NEXT
	// therefore tests only the grant, and no handler ever polls a flag.
	//   REQUEST_SCALAR_EXIT   leave before the next fetched word issues.
	//   ENTER_SCALAR_DISPATCH back to the ordinary row; only at fetch, i.e.
	//                         after the loop has left and re-entered.
	//   SCALAR_EXIT_REQUESTED cold test (frame rebind) whether a request is
	//                         pending.
	const void* const* ordinaryTargets = nullptr;
	const void* const* exitTargets = nullptr;
	if constexpr (!Instrumented) {
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
#define BC(name) &&op_##name,
#define OP(name) &&op_##name,
		static constexpr std::array<const void*, DISPATCH_OP_COUNT> targets[] = {
			{
#include "spec/blua32/bytecode_list.inl"
#include "machine/cpu/interpreter/dispatch_op_list.inl"
			},
			[](const void* exit) constexpr {
				std::array<const void*, DISPATCH_OP_COUNT> row{};
				row.fill(exit);
				return row;
			}(&&dispatch_exit)
		};
		ordinaryTargets = targets[0].data();
#undef OP
#undef BC
#pragma GCC diagnostic pop
		exitTargets = targets[1].data();
	}
	const void* const* scalarDispatch = ordinaryTargets;
#define REQUEST_SCALAR_EXIT() (scalarDispatch = exitTargets)
#define ENTER_SCALAR_DISPATCH() (scalarDispatch = ordinaryTargets)
#define SCALAR_EXIT_REQUESTED (scalarDispatch == exitTargets)
#define DISPATCH_CONTINUES() (BUDGET > 0)
#else
#ifdef BMSX_ARM32_DISPATCH
	// vm_inshook hands the admitted word back to C++ on a stop.
	bool& scalarExitRequested = window.exitRequested;
#else
	bool scalarExitRequested = false;
#endif
#define REQUEST_SCALAR_EXIT() (scalarExitRequested = true)
#define ENTER_SCALAR_DISPATCH() (scalarExitRequested = false)
#define SCALAR_EXIT_REQUESTED scalarExitRequested
#define DISPATCH_CONTINUES() (!scalarExitRequested && BUDGET > 0)
#endif
	auto publishFault = [&] {
#ifdef BMSX_ARM32_DISPATCH
		if (m_armWindow) {
			fixArmStack();
			m_armWindow = nullptr;
			pending = false;
			return;
		}
#endif
		PUBLISH_SCALAR_FRONTIER();
	};
	for (;;) {
		try {
			// A coroutine transfer selects another stack, not another
			// processor grant. Reload L at the normal admission point.
			Thread* thread = m_activeThread;
			auto admission = admitGrant(*thread, instructionBudgetRemaining);
			if (admission == GrantAdmission::Admitted && m_pendingMemory.kind != PendingMemoryKind::None) {
				resumePendingMemoryOperation();
				admission = admitGrant(*thread, instructionBudgetRemaining);
			}
			switch (admission) {
				case GrantAdmission::Admitted: break;
				case GrantAdmission::Halted: return RunResult::Halted;
				case GrantAdmission::Returned: return RunResult::Returned;
				case GrantAdmission::RequestedYield:
					m_runSignals &= ~RunYield;
					return RunResult::Yielded;
				case GrantAdmission::Yielded: return RunResult::Yielded;
			}
			frame = thread->currentFrame;
			image = frame->executionImage;
			if (image && image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);

			if constexpr (Instrumented) {
				if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
					enterPendingInterrupt();
					continue;
				}
				if ((m_cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) != 0u
					&& m_irqController.hasAssertedMaskableInterruptLine()) {
					CallFrame* interruptedFrame = thread->currentFrame;
					if ((hookBinding.preMaskableInterruptDomainMask
						& executionDomainBit(m_activeExecutionDomainId)) != 0u
						&& hookBinding.hook(
							hookBinding.context,
							m_activeExecutionDomainId,
							interruptedFrame->pc()
						)) {
						return RunResult::ExecutionStopped;
					}
					enterPendingInterrupt();
					continue;
				}
			} else {
				if ((m_runSignals & RunNonMaskableInterrupt) != 0u
					|| ((m_cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) != 0u
						&& m_irqController.hasAssertedMaskableInterruptLine())) {
					enterPendingInterrupt();
					continue;
				}
			}

dispatch_fetch: {
			const u32 pc = frame->pc();
			if constexpr (Instrumented) {
				if ((hookBinding.domainMask & executionDomainBit(m_activeExecutionDomainId)) != 0u
					&& hookBinding.hook(hookBinding.context, m_activeExecutionDomainId, pc)) {
					return RunResult::ExecutionStopped;
				}
			}
			if ((pc & (INSTRUCTION_BYTES - 1u)) != 0u) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(*frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, pc);
				continue;
			}
			if (!image) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(*frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
				continue;
			}
			entryPc = &(frame->code ? *frame->code : codeForFrame(*frame)).header;
			ENTER_PUBLISHED_PC();
			if constexpr (!Instrumented) {
				budget = instructionBudgetRemaining;
				pending = true;
				// Rule 5: record this thread's whole window for rewind history
				// once per epoch, so the handlers' register stores need no
				// history test. This is a cheap epoch compare when nothing
				// changed. It stays valid until a helper runs: helpers that can
				// move the stack (resetting Thread::recordedWriteEpoch) or start
				// a history epoch return through RESUME, which records again.
				frame->thread->recordWindowWrites(m_memory.ramWriteWatches());
				ENTER_SCALAR_DISPATCH();
			}
			if constexpr (Instrumented) m_lastExecutionDomainId = image->executionDomainId;
			}

// Reached only from scalar handlers; the instrumented instantiation has none.
dispatch_word: __attribute__((unused));
#ifdef BMSX_ARM32_DISPATCH
			if constexpr (!Instrumented) {
				// The ARM row owns fetch and dispatch. Only a grant stop or
				// an unissued runtime operation reaches C++ from here.
				m_armWindow = &window;
				word = bmsx_vm_arm(m_arm.dispatch, budget, ip);
				m_armWindow = nullptr;
				if (!window.next) {
					// A runtime call consumed the saved PC: collection,
					// transfer to a method, or HALT. Re-enter on the live frame.
					pending = false;
					goto dispatch_continue;
				}
				ip = window.next;
				budget = window.remaining;
				// vm_resume can change the active thread. Its RAM code retains
				// the selected bank; ROM transfers select their own.
				thread = window.thread;
				frame = thread->currentFrame;
				image = executionImageForDomain(CODE.executionDomainId);
				if (budget <= 0) goto dispatch_block_end;
				op = instructionOp(word);
			} else
#endif
			{
				word = *ip++;
				op = instructionOp(word);
				if constexpr (Instrumented) {
					m_currentInstructionPc = lastPc = CURRENT_PC;
					frame->setPc(PC_OF(ip));
				}
			}

#define FRAME (*frame)
#define IMAGE (*image)
#define REG(index) REGS.get(static_cast<size_t>(index))
// Rules 5 and 6: register stores of the scalar loop are admitted stores. They
// skip the rewind-history test (the window was recorded for this epoch by
// Thread::recordWindowWrites at fetch/RESUME) and they store through
// AdmittedWord/AdmittedTag, so GCC may keep instructionBudgetRemaining and the
// register-plane pointers in registers across them. Do not replace them with
// frame->registers.set() on a hot path: set() tests the history mode and uses
// memcpy/byte stores, which alias everything. An instrumented run records each
// store instead (it never takes the admitted path).
// Stores made inside helpers (calls, tables, numeric for, ...) still use set();
// that is correct, only slower.
#define STORE_REGISTER(index, valueExpr) do { \
	if constexpr (Instrumented) frame->registers.set(static_cast<size_t>(index), (valueExpr)); \
	else regs.setAdmitted(static_cast<size_t>(index), (valueExpr)); \
} while (0)
#define STORE_PRIMITIVE(index, tag) do { \
	if constexpr (Instrumented) frame->registers.setPrimitive(static_cast<size_t>(index), (tag)); \
	else regs.setPrimitiveAdmitted(static_cast<size_t>(index), (tag)); \
} while (0)
// No register extent is tracked per store (rule 7): ThreadField::Multres is MULTRES.
#define SET_REGISTER_FAST(index, valueExpr) STORE_REGISTER(index, valueExpr)
// Rule 2: every taken transfer must go through here. It records the issuing
// PC as the predecessor of the new straight-line run, which is what keeps the
// published lastPc exact without a per-instruction store. J counts words from
// the successor (lj_bc.h), which ip already names, so the target is ip + J.
// Do not assign ip anywhere else in a handler.
#define TRANSFER_WORDS(words) do { \
	window.sourcePc = entryPc; \
	window.runSource = ip - 1; \
	ip += (words); \
	window.runStart = ip; \
	if constexpr (Instrumented) FRAME.setPc(PC_OF(ip)); \
} while (0)
#define DISPATCH_JUMP() TRANSFER_WORDS(instructionJ(word))
// The successor of a skipping instruction exists: the word was verified.
#define DISPATCH_SKIP_NEXT() do { \
	TRANSFER_WORDS(1); \
	DISPATCH_NEXT(); \
} while (0)
#define DISPATCH_CONTINUE() do { goto dispatch_continue; } while (0)
// Rules 3 and 4: the only per-instruction test is the grant. An exit request
// is a dispatch-row swap (dispatch_exit), never a flag tested here (except in
// switch builds, which have no row; see DISPATCH_CONTINUES).
#define DISPATCH_NEXT() do { \
	if constexpr (!Instrumented) { \
		if (DISPATCH_CONTINUES()) goto dispatch_word; \
		goto dispatch_block_end; \
	} \
	goto dispatch_continue; \
} while (0)
#define DISPATCH_BLOCKED() do { return RunResult::Halted; } while (0)
// Rule 4: the issue tariff is a constant of the handler (an immediate), not a
// table lookup by opcode at dispatch. It is charged at the handler label,
// before the handler's work, so helpers and faults see the charged grant.
#define DISPATCH_CHARGE(name) CHARGE_BUDGET(BC_CYCLES[static_cast<size_t>(Bc::name)])
#define DISPATCH_REBIND_FRAME() do { \
	goto dispatch_rebind_frame; \
} while (0)

dispatch_select:
#ifdef BMSX_ARM32_DISPATCH
			// Instrumentation also reaches this label straight from Refresh.
			if (op >= ARM_SPECIAL) {
				op -= ARM_SPECIAL;
				word = withDispatchOp(word, op);
			}
#endif
#if defined(BMSX_COMPUTED_DISPATCH)
			if constexpr (!Instrumented) {
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
				goto *scalarDispatch[op];
#pragma GCC diagnostic pop
			}
#endif
dispatch_op:
			// A plain if, not if constexpr: the row jumps (dispatch_select)
			// enter the handler labels below, and C++ forbids jumping into a
			// constexpr-if branch. The copy without an entry is dropped.
			if (Instrumented) {
#define DISPATCH_OP() goto dispatch_op
#define DISPATCH_LABEL(name) case static_cast<u8>(Bc::name): DISPATCH_CHARGE(name);
#define DISPATCH_INTERNAL(name) case dispatchByte(DispatchOp::name):
				switch (op) {
#include "machine/cpu/interpreter/opcodes.inl"
				}
#undef DISPATCH_INTERNAL
#undef DISPATCH_LABEL
			} else {
#if defined(BMSX_COMPUTED_DISPATCH)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
				goto *ordinaryTargets[op];
#pragma GCC diagnostic pop
				// The instrumented instantiation keeps these labels without entries.
#define DISPATCH_LABEL(name) op_##name: __attribute__((unused)); DISPATCH_CHARGE(name);
#define DISPATCH_INTERNAL(name) op_##name: __attribute__((unused));
				{
#else
#define DISPATCH_LABEL(name) case static_cast<u8>(Bc::name): DISPATCH_CHARGE(name);
#define DISPATCH_INTERNAL(name) case dispatchByte(DispatchOp::name):
				switch (op) {
#endif
#include "machine/cpu/interpreter/opcodes.inl"
#undef DISPATCH_INTERNAL
#undef DISPATCH_LABEL
				}
			}
#undef DISPATCH_OP
			goto dispatch_continue;

#if defined(BMSX_COMPUTED_DISPATCH)
dispatch_exit: __attribute__((unused));
			// Every entry of the exit row lands here, before its word, as
			// ->vm_inshook runs before the hooked instruction. The word was
			// fetched (ip advanced) but not issued and not charged (charges are
			// at handler labels), so step ip back and publish the frontier in
			// front of it: the preceding word is known even if this word
			// starts a run (ip == window.runStart). The outer loop then re-enters
			// at dispatch_fetch, which restores the ordinary row.
			if constexpr (!Instrumented) {
				--ip;
				PUBLISH_SCALAR_FRONTIER();
			}
			goto dispatch_continue;
#endif


dispatch_block_end: __attribute__((unused));
			// A Refresh is a cache miss, not a timing boundary. Inspect it
			// before deciding whether the next word belongs to this block.
			if constexpr (!Instrumented) {
				if (!SCALAR_EXIT_REQUESTED && ip != window.runStart && registerOp(instructionOp(ip[-1]))) {
					const u32 index = static_cast<u32>(ip - CODE.words());
					if (index % REGISTER_BLOCK_WORDS != 0) {
						if (instructionOp(*ip) == dispatchByte(DispatchOp::Refresh)) refreshWord(*image, CODE, index);
						if (registerOp(instructionOp(*ip))) goto dispatch_word;
					}
				}
				PUBLISH_SCALAR_FRONTIER();
			}
			goto dispatch_continue;

dispatch_enter_window: __attribute__((unused));
			// Continue in another window of this thread (CPU::enterLuaCall,
			// leaveLuaCall), at word enteredIndex of enteredCode.
			// The issuing CALL or RET becomes lastPc, as a published frontier
			// would have made it, and the run starts at the entered word. The
			// frontier stays unpublished and the grant in its register. One
			// shared block, for the reason given below.
			if constexpr (!Instrumented) {
				window.sourcePc = entryPc;
				window.runSource = ip - 1;
				entryPc = &enteredCode->header;
				image = executionImageForDomain(CODE.executionDomainId);
				ip = CODE.words() + enteredIndex;
				window.runStart = ip;
				DISPATCH_NEXT();
			}

dispatch_rebind_frame:
			if constexpr (Instrumented) goto dispatch_continue;
			// After a Lua-to-Lua call or return the next word is the callee's
			// first (or the caller's successor) word, dispatched here: LuaJIT's
			// ins_call ends in `ldr INS, [PC], #4` into the callee's BC_FUNCF
			// and BC_RET's ins_next continues the caller, without a return to
			// the outer loop (vm_arm.dasc).  The helper published the frontier, so RESUME re-derives
			// ip, the grant, history and the final-mark exit; the grant test
			// and the exit row are DISPATCH_NEXT's. One shared block, not a
			// copy per handler: assigning frame/code in CALL and RET made
			// GCC 10 move frame out of its register in every handler. Only a
			// domain change, a frame without bound code or the HALT latch take
			// the full checks below. No boundary is tested here: a boundary
			// frame's return is the special return's, which does not rebind
			// (LuaJIT's BC_RET tests the link type only, vm_arm.dasc).
			{
				CallFrame* const entered = thread->currentFrame;
				if (entered->executionImage == image && entered->code) {
					frame = entered;
					entryPc = &entered->code->header;
					RESUME_SCALAR_FRONTIER();
					DISPATCH_NEXT();
				}
			}
			if (!SCALAR_EXIT_REQUESTED && instructionBudgetRemaining > 0 && !m_heap.finalMarkPending()) {
				frame = thread->currentFrame;
				image = frame->executionImage;
				if (!image) goto dispatch_continue;
				if (image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);
				goto dispatch_fetch;
			}
			goto dispatch_continue;

dispatch_continue:
#undef DISPATCH_BLOCKED
#undef DISPATCH_CONTINUES
#undef ARM_HANDOFF
#undef SCALAR_EXIT_REQUESTED
#undef ENTER_SCALAR_DISPATCH
#undef REQUEST_SCALAR_EXIT
#undef DISPATCH_CHARGE
#undef DISPATCH_REBIND_FRAME
#undef DISPATCH_NEXT
#undef DISPATCH_CONTINUE
#undef DISPATCH_SKIP_NEXT
#undef DISPATCH_JUMP
#undef TRANSFER_WORDS
#undef SET_REGISTER_FAST
#undef STORE_PRIMITIVE
#undef STORE_REGISTER
#undef REG
#undef REGS
#undef CODE
#undef IMAGE
#undef FRAME
			continue;
		} catch (const LuaOutOfMemorySignal&) {
			publishFault();
			deliverLuaFault(LUA_FAULT_REASON_OUT_OF_MEMORY, valueString(luaFaultMessageString(LUA_FAULT_REASON_OUT_OF_MEMORY)));
		} catch (const LuaThrownValueError& error) {
			publishFault();
			deliverLuaFault(LUA_FAULT_REASON_EXPLICIT_ERROR, error.value);
		} catch (const LuaExecutionError& error) {
			publishFault();
			deliverLuaFault(error.reason, valueString(luaFaultMessageString(error.reason)));
		} catch (...) {
			publishFault();
			throw;
		}
	}
}

#undef RESUME_SCALAR_FRONTIER
#undef PUBLISH_SCALAR_FRONTIER
#undef ENTER_PUBLISHED_PC
#undef BIND_RUN
#undef WORD_INDEX
#undef CURRENT_PC
#undef PC_OF
#undef BMSX_COMPUTED_DISPATCH
#undef CHARGE_BUDGET
#undef BUDGET

// Keep both dispatch loops in this translation unit: its ARM code generation
// flags do not apply to the CPU's grant entry point.
template RunResult CPU::runLoop<false>(int);
template RunResult CPU::runLoop<true>(int);

// end repeated-sequence-acceptable

} // namespace bmsx
