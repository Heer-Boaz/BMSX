#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/snapshot.h"
#include "machine/cpu/jit/sljit/abi.h"
#include "machine/cpu/jit/sljit/table_access.h"

#include <bit>
#include <new>
#include "common/scope_exit.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/runtime/execution.h"
#if defined(BMSX_NATIVE_PERF_MAP)
#include "machine/cpu/jit/runtime/perf_map.h"
#endif

namespace bmsx {
namespace {

// One native frame owns the guest FP environment, including guest-runtime
// helpers and linked CALL/RET continuations. Every return to the host restores
// both control and accumulated status. Raw VMOV/VNEG do not consult DN.
void emitFloatEnvironment(sljit_compiler* compiler, bool enter) {
#if (defined(SLJIT_CONFIG_ARM_32) && SLJIT_CONFIG_ARM_32) \
	|| (defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2) \
	|| (defined(SLJIT_CONFIG_ARM_64) && SLJIT_CONFIG_ARM_64)
	constexpr auto scratch = SLJIT_R2;
	const auto reg = static_cast<sljit_u32>(sljit_get_register_index(SLJIT_GP_REGISTER, scratch));
	const auto instruction = [&](sljit_u32 bits) { sljit_emit_op_custom(compiler, &bits, sizeof(bits)); };
#if defined(SLJIT_CONFIG_ARM_64) && SLJIT_CONFIG_ARM_64
	constexpr sljit_u32 readControl = 0xd53b4400u, writeControl = 0xd51b4400u;
	constexpr sljit_u32 readStatus = 0xd53b4420u, writeStatus = 0xd51b4420u;
	if (enter) {
		instruction(readControl | reg); // MRS Xt, FPCR
		sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::floatControlOffset, scratch, 0);
		instruction(readStatus | reg); // MRS Xt, FPSR
		sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::floatStatusOffset, scratch, 0);
		sljit_emit_op1(compiler, SLJIT_MOV32, scratch, 0, SLJIT_IMM, 1u << 25u);
		instruction(writeControl | reg); // DN, nearest-even, gradual underflow, no traps.
	} else {
		sljit_emit_op1(compiler, SLJIT_MOV_U32, scratch, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::floatControlOffset);
		instruction(writeControl | reg);
		sljit_emit_op1(compiler, SLJIT_MOV_U32, scratch, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::floatStatusOffset);
		instruction(writeStatus | reg);
	}
#else
	const auto readControl = 0xeef10a10u | (reg << 12u); // VMRS Rt, FPSCR
	const auto writeControl = 0xeee10a10u | (reg << 12u); // VMSR FPSCR, Rt
	if (enter) {
		instruction(readControl);
		sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::floatControlOffset, scratch, 0);
		sljit_emit_op1(compiler, SLJIT_MOV32, scratch, 0, SLJIT_IMM, 1u << 25u);
	} else
		sljit_emit_op1(compiler, SLJIT_MOV32, scratch, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::floatControlOffset);
	instruction(writeControl);
#endif
#else
	(void)compiler;
	(void)enter;
#endif
}

} // namespace

void NativeBlockAbi::emitRamAddress(sljit_compiler* compiler, sljit_s32 destination, sljit_s32 offset) {
	sljit_emit_op2(compiler, SLJIT_ADD, destination, 0, offset, 0, NativeBlockAbi::ram, 0);
}

sljit_s32 NativeBlockAbi::ramOperand(sljit_compiler*, sljit_s32, sljit_s32 offset) {
	return SLJIT_MEM2(NativeBlockAbi::ram, offset);
}

void NativeBlockAbi::emitRamMask(sljit_compiler* compiler, sljit_s32 destination, sljit_s32 source, u32 mask) {
#if defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2
	const u32 low = static_cast<u32>(std::countr_zero(mask));
	const u32 width = static_cast<u32>(std::popcount(mask));
	static_assert(MAIN_RAM_SIZE <= (1u << 31));
	if (mask != 0u && width < 32u && (mask >> low) == (1u << width) - 1u) {
		const auto rd = static_cast<sljit_u32>(sljit_get_register_index(SLJIT_GP_REGISTER, destination));
		const auto rn = static_cast<sljit_u32>(sljit_get_register_index(SLJIT_GP_REGISTER, source));
		// UBFX rd, rn, #low, #width (T1).
		sljit_u32 ubfx = ((0xF3C0u | rn) << 16) | ((low >> 2u) << 12) | (rd << 8) | ((low & 3u) << 6) | (width - 1u);
		sljit_emit_op_custom(compiler, &ubfx, sizeof(ubfx));
		if (low != 0u) sljit_emit_op2(compiler, SLJIT_SHL, destination, 0, destination, 0, SLJIT_IMM, low);
		return;
	}
#endif
	sljit_emit_op2(compiler, SLJIT_AND, destination, 0, source, 0, SLJIT_IMM, mask);
}

NativeBlockGate::NativeBlockGate() {
	constexpr auto state = SLJIT_S2; // The cache has been published on every gate entry.
	auto* compiler = sljit_create_compiler(nullptr);
	if (!compiler)
		throw std::bad_alloc();
	ScopeExit release([&] { sljit_free_compiler(compiler); });
	sljit_emit_enter(compiler, 0, NativeBlockAbi::signature, NativeBlockAbi::scratches, NativeBlockAbi::saveds,
		NativeBlockAbi::stackBytes);
	// Arguments arrive in S0/S1/S2. Only the raw entry window is passed by
	// the caller; C++ continuations bind the active frame's own window.
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_S2, 0);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_S1, 0);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::stateOffset, SLJIT_S0, 0);
	emitFloatEnvironment(compiler, true);
	NativeBlockAbi::loadState(compiler, state);
	sljit_emit_op1(compiler, SLJIT_MOV_P, NativeBlockAbi::ram, 0, SLJIT_MEM1(state),
		offsetof(NativeBlockRunState, ram));
	auto* bindWindow = sljit_emit_label(compiler);
	NativeBlockAbi::loadState(compiler, state);
	sljit_emit_op1(compiler, SLJIT_MOV_P, NativeBlockAbi::words, 0, SLJIT_MEM1(SLJIT_R1), ValueSpan::wordsOffset());
	sljit_emit_op1(compiler, SLJIT_MOV_P, NativeBlockAbi::tags, 0, SLJIT_MEM1(SLJIT_R1), ValueSpan::tagsOffset());
	sljit_emit_op1(compiler, SLJIT_MOV, SLJIT_MEM1(state), offsetof(NativeBlockRunState, registerCapacity),
		SLJIT_MEM1(SLJIT_R1), ValueSpan::sizeOffset());
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_MEM1(state),
		offsetof(NativeBlockRunState, remainingCycles));
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset, SLJIT_MEM1(state),
		offsetof(NativeBlockRunState, registerTop));
	sljit_emit_ijump(compiler, SLJIT_JUMP, SLJIT_R0, 0);
	auto* returned = sljit_emit_label(compiler);
	emitFloatEnvironment(compiler, false);
	sljit_emit_return(compiler, SLJIT_MOV_P, SLJIT_R0, 0);
	auto* completed = sljit_emit_label(compiler);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, 0);
	sljit_set_label(sljit_emit_jump(compiler, SLJIT_JUMP), returned);
	auto* dispatched = sljit_emit_label(compiler);
	sljit_emit_op1(compiler, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), offsetof(NativeBlockExitSite, exit));
	auto* call = sljit_emit_cmp(compiler, SLJIT_EQUAL, SLJIT_R1, 0, SLJIT_IMM, static_cast<int>(NativeBlockExit::Call));
	auto* ret = sljit_emit_cmp(compiler, SLJIT_EQUAL, SLJIT_R1, 0, SLJIT_IMM, static_cast<int>(NativeBlockExit::Return));
	// General bus access can invoke host/device observers. Return the already
	// charged descriptor to C++ with the host FP environment restored; that
	// owner executes it once before ordinary CPU redispatch. Inline RAM and
	// end-silent DeviceLocal writes never pass through this boundary.
	for (const auto busExit : {NativeBlockExit::ReadMemory, NativeBlockExit::WriteMemory, NativeBlockExit::WriteWords})
		sljit_set_label(sljit_emit_cmp(compiler, SLJIT_EQUAL, SLJIT_R1, 0, SLJIT_IMM, static_cast<int>(busExit)), returned);
	auto* cold = sljit_emit_label(compiler);
	NativeBlockAbi::loadState(compiler, state);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_R0, 0);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R0, 0, state, 0);
	sljit_emit_icall(compiler, SLJIT_CALL, SLJIT_ARGS2(P, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(&CPU::dispatchNativeExit));
	sljit_set_label(sljit_emit_cmp(compiler, SLJIT_EQUAL, SLJIT_R0, 0, SLJIT_IMM, 0), returned);
	auto* resume = sljit_emit_label(compiler);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, frame));
	sljit_emit_op2(compiler, SLJIT_ADD, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, offsetof(CallFrame, registers));
	sljit_set_label(sljit_emit_jump(compiler, SLJIT_JUMP), bindWindow);
	// Restore the original CALL/RET descriptor before semantic dispatch.
	// Declined transitions still own the original, unplaced grant.
	auto* declined = sljit_emit_label(compiler);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R0, 0, NativeBlockAbi::transitionExit, 0);
	sljit_set_label(sljit_emit_jump(compiler, SLJIT_JUMP), cold);
	// Both helpers run outside the region that just published its cache.
	// Success selects either a live continuation (which binds the receiving
	// frame) or the gate's return label. A null result still owns the
	// original semantic exit.
	const auto emitTransfer = [&](auto helper) {
		auto* label = sljit_emit_label(compiler);
		sljit_emit_op1(compiler, SLJIT_MOV_P, NativeBlockAbi::transitionExit, 0, SLJIT_R0, 0);
		sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_R0, 0);
		sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R0, 0, state, 0);
		sljit_emit_icall(compiler, SLJIT_CALL, SLJIT_ARGS2(P, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(helper));
		sljit_set_label(sljit_emit_cmp(compiler, SLJIT_EQUAL, SLJIT_R0, 0, SLJIT_IMM, 0), declined);
		sljit_set_label(sljit_emit_jump(compiler, SLJIT_JUMP), resume);
		return label;
	};
	auto* callEntry = emitTransfer(&CPU::tryCallNativeFrame);

	auto* retEntry = emitTransfer(&CPU::tryReturnNativeFrame);
	auto* nativeReturn = emitNativeReturn(compiler, bindWindow, retEntry);
	sljit_set_label(ret, nativeReturn);
	auto* fixedResidentCall = emitFixedResidentCall(compiler, bindWindow, callEntry);
	sljit_set_label(call, fixedResidentCall);
	// Ordinary exits carry the exact outstanding charge and top floor in
	// their descriptor. Linked edges and scalar boundaries already applied them.
	auto* publish = sljit_emit_label(compiler);
	sljit_emit_op2(compiler, SLJIT_SUB32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset,
		SLJIT_MEM1(SLJIT_R0), offsetof(NativeBlockExitSite, cycles));
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), offsetof(NativeBlockExitSite, registerTop));
	auto* noTop = sljit_emit_cmp(compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	auto* retained = sljit_emit_cmp(compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset);
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset, SLJIT_R1, 0);
	auto* leave = sljit_emit_label(compiler);
	NativeBlockAbi::loadState(compiler, state);
	sljit_set_label(noTop, leave);
	sljit_set_label(retained, leave);
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(state),
		offsetof(NativeBlockRunState, remainingCycles), SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset);
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(state),
		offsetof(NativeBlockRunState, registerTop), SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset);
	sljit_emit_ijump(compiler, SLJIT_JUMP, SLJIT_MEM1(state), offsetof(NativeBlockRunState, exitCode));
	// Only a side exit with live virtual frames visits this gate. All dirty
	// value lanes already occupy their thread slots. Reuse the normal debit
	// and delivery entries after binding the frames to that same storage.
	auto* inlinePublish = sljit_emit_label(compiler);
	sljit_set_label(sljit_emit_op_addr(compiler, SLJIT_MOV_ADDR, state, 0), publish);
	auto* bindFrames = sljit_emit_jump(compiler, SLJIT_JUMP);
	auto* inlineLeave = sljit_emit_label(compiler);
	sljit_set_label(sljit_emit_op_addr(compiler, SLJIT_MOV_ADDR, state, 0), leave);
	sljit_set_label(bindFrames, sljit_emit_label(compiler));
	constexpr auto site = NativeBlockAbi::transitionExit;
	sljit_emit_op1(compiler, SLJIT_MOV_P, site, 0, SLJIT_R0, 0);
	NativeBlockAbi::loadState(compiler, SLJIT_R0);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(site), offsetof(NativeBlockExitSite, activation));
	sljit_get_local_base(compiler, SLJIT_R2, 0, NativeBlockAbi::inlineHomesOffset);
	sljit_emit_icall(compiler, SLJIT_CALL, SLJIT_ARGS3V(P, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(&NativeCpuRunState::materializeInline));
	NativeBlockAbi::loadState(compiler, SLJIT_R2);
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, frame));
	constexpr auto window = offsetof(CallFrame, registers);
	sljit_emit_op1(compiler, SLJIT_MOV_P, NativeBlockAbi::words, 0, SLJIT_MEM1(SLJIT_R1), window + ValueSpan::wordsOffset());
	sljit_emit_op1(compiler, SLJIT_MOV_P, NativeBlockAbi::tags, 0, SLJIT_MEM1(SLJIT_R1), window + ValueSpan::tagsOffset());
	sljit_emit_op1(compiler, SLJIT_MOV_P, SLJIT_R0, 0, site, 0);
	sljit_emit_ijump(compiler, SLJIT_JUMP, state, 0);
	auto* lengthProbe = emitTableLengthProbe(compiler);
	auto* iteratorScan = emitTableIteratorScan(compiler);
	auto* snapshotRestore = emitNativeSnapshotRestore(compiler);
	entry = sljit_generate_code(compiler, 0, nullptr);
	if (!entry)
		throw std::bad_alloc();
#if defined(BMSX_NATIVE_PERF_MAP)
	const auto freeCode = [](void* code) { sljit_free_code(code, nullptr); };
	std::unique_ptr<void, decltype(freeCode)> codeOwner(entry, freeCode);
#endif
	exit = reinterpret_cast<void*>(sljit_get_label_addr(returned));
	complete = reinterpret_cast<void*>(sljit_get_label_addr(completed));
	dispatch = reinterpret_cast<void*>(sljit_get_label_addr(dispatched));
	publishSegment = reinterpret_cast<void*>(sljit_get_label_addr(publish));
	leaveSegment = reinterpret_cast<void*>(sljit_get_label_addr(leave));
	publishInline = reinterpret_cast<void*>(sljit_get_label_addr(inlinePublish));
	leaveInline = reinterpret_cast<void*>(sljit_get_label_addr(inlineLeave));
	tableLengthProbe = reinterpret_cast<void*>(sljit_get_label_addr(lengthProbe));
	restoreSnapshot = reinterpret_cast<void*>(sljit_get_label_addr(snapshotRestore));
	tableIteratorScan = reinterpret_cast<void*>(sljit_get_label_addr(iteratorScan));
#if defined(BMSX_NATIVE_PERF_MAP)
	auto start = static_cast<sljit_uw>(SLJIT_FUNC_ADDR(entry));
#if defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2
	start &= ~sljit_uw{1};
#endif
	const std::array boundaries{
		start, sljit_get_label_abs_addr(returned), sljit_get_label_abs_addr(completed), sljit_get_label_abs_addr(dispatched),
		sljit_get_label_abs_addr(cold), sljit_get_label_abs_addr(declined), sljit_get_label_abs_addr(callEntry),
		sljit_get_label_abs_addr(retEntry), sljit_get_label_abs_addr(nativeReturn), sljit_get_label_abs_addr(fixedResidentCall),
		sljit_get_label_abs_addr(publish), sljit_get_label_abs_addr(leave),
		sljit_get_label_abs_addr(inlinePublish), sljit_get_label_abs_addr(inlineLeave),
		sljit_get_label_abs_addr(lengthProbe), sljit_get_label_abs_addr(iteratorScan), sljit_get_label_abs_addr(snapshotRestore),
		start + sljit_get_generated_code_size(compiler)
	};
	constexpr std::array names{
		"bmsx_native_gate_entry", "bmsx_native_gate_return_to_cpp", "bmsx_native_gate_complete", "bmsx_native_gate_dispatch",
		"bmsx_native_gate_cold_dispatch", "bmsx_native_gate_declined", "bmsx_native_gate_call",
		"bmsx_native_gate_ret", "bmsx_native_gate_native_return", "bmsx_native_gate_fixed_resident_call",
		"bmsx_native_gate_publish", "bmsx_native_gate_leave", "bmsx_native_gate_publish_inline", "bmsx_native_gate_leave_inline",
		"bmsx_native_table_length_probe", "bmsx_native_table_iterator_scan", "bmsx_native_gate_restore_snapshot"
	};
	static_assert(boundaries.size() == names.size() + 1);
	std::array<NativePerfMapRange, names.size()> ranges;
	for (size_t i = 0; i < ranges.size(); ++i)
		ranges[i] = {boundaries[i], boundaries[i + 1] - boundaries[i], names[i]};
	recordNativePerfMap(ranges);
	codeOwner.release();
#endif
}
NativeBlockGate::~NativeBlockGate() {
	sljit_free_code(entry, nullptr);
}
const NativeBlockGate& nativeBlockGate() {
	static const NativeBlockGate gate;
	return gate;
}

} // namespace bmsx
