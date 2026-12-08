#pragma once

#include "machine/runtime/runtime.h"

#include <stdexcept>

namespace bmsx::test {

// A host call run to its return, composed from the frame owner's two drivers
// (the IDE's advanceGuest, ide/runtime/guest_advance.ts).
inline ConstValueSpan callGuestClosure(Runtime& runtime, u32 closure, BuiltinArgsView args = {}) {
	auto& machine = runtime.machine;
	auto& cpu = machine.cpu;
	auto& scheduler = machine.scheduler;
	if (scheduler.acceptedCpuCycles() != 0 || scheduler.isCpuSliceActive() || machine.gxGpu.backendServiceBlocksMachine())
		throw std::runtime_error("External Lua closure execution requires a settled CPU and device frontier.");
	runtime.history.stop();
	cpu.beginCompletionCall(closure, args);
	FrameState grant{};
	grant.cycleBudgetRemaining = grant.cycleBudgetGranted = MAX_CPU_SLICE_CYCLES;
	for (;;) {
		if (machine.gxGpu.backendServiceBlocksMachine() || machine.systemController.cpuHeld()) break;
		const i64 before = scheduler.nowCycles();
		if (cpu.isHaltedUntilIrq()) {
			runtime.cpuExecution.runStoppedCpu(runtime, grant);
			if (cpu.isHaltedUntilIrq() && scheduler.nowCycles() == before) break;
			continue;
		}
		const auto result = runtime.cpuExecution.runWithBudget(runtime, grant, CpuRunKind::Direct);
		if (result == CpuExecutionResult::Returned || result == CpuExecutionResult::ExecutionStopped || !cpu.isHaltedUntilIrq()) break;
	}
	return runtime.readCompletionValues();
}

} // namespace bmsx::test
