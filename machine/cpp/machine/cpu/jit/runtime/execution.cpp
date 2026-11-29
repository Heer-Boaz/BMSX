#include "machine/cpu/jit/runtime/execution.h"

#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/sljit/gate.h"

namespace bmsx {

void NativeCpuRunState::publishRegisterBase() noexcept {
	const u32 basis = state.registerBase;
	if (basis == cpu->m_registerBase) return;
	cpu->m_registerBase = basis;
	cpu->m_registers = cpu->m_backingSlots.subspan(basis, state.windowWidth - basis);
}

void NativeCpuRunState::publishActivation(u32 pc) noexcept {
	publishRegisterBase();
	cpu->m_pc = pc;
}

NativeCpuRunState::NativeCpuRunState(CPU& owner)
	: cpu(&owner) {
	state.memory = &owner.m_memory;
	state.cop0Words = owner.m_cop0Words.data();
	state.ram = owner.m_memory.ramData();
}

#if defined(BMSX_NATIVE_GATE_PROFILE)
NativeCpuRunState::~NativeCpuRunState() {
	auto& profile = cpu->m_nativeGateProfile;
	auto& jumps = profile.exits[static_cast<size_t>(NativeBlockExit::RegisterJump)];
	jumps.entries += directRegisterJumpResumes;
	jumps.resumes += directRegisterJumpResumes;
	profile.directRegisterJumpResumes += directRegisterJumpResumes;
}
#endif

// Entry from scalar execution. A native-to-native edge already has the
// grant and transfers only the activation state affected by that edge.
void NativeCpuRunState::enter(Blua32ExecutionImage& image, int budget) {
	backingStart = cpu->m_cop0Words[COP0_BACKING] - RAM_BASE;
	backingEnd = backingStart + cpu->m_cop0Words[COP0_CAPACITY] * THREAD_STACK_SLOT_BYTES;
	auto& watches = cpu->m_memory.ramWriteWatches();
	if (watches.historyEpoch() & 1u) watches.consumeHistoryWrites(backingStart, backingEnd - backingStart);
	cartridgeSlot = cpu->m_memory.cartridgeController().selectedSlot(cpu->m_executionBusSignals);
	codeImage = &image;
	codeRoot = image.nativeCodeLookup->root(cartridgeSlot);
	static_assert(SYSTEM_ROM_BASE == 0u);
	// With aligned destinations, all 32-bit PCs are below UINT32_MAX.
	registerJumpLimit = UINT32_MAX;
	state.constants = image.constPool;
	state.registers = &cpu->m_registers;
	state.remainingCycles = budget;
	state.registerBase = cpu->m_registerBase;
	state.windowWidth = cpu->m_cop0Words[COP0_CAPACITY];
	state.exitCode = nativeBlockGate().dispatch;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	state.diagnosticOpcodes = {};
#endif
}

} // namespace bmsx
